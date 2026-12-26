// A recipe can be open independently of an agreement. Never infer a purchase
// or a cooked meal from the date, a recipe preview or another person's reply.
function finishLocal(id){
  delete kitchen.progress[id];
  if(kitchen.last===id)kitchen.last='';
  saveKitchen();
  if(tasting(id)&&draftFor(id)?.state==='ready')return openDraft(id,true);
  closeSheet();
}
// Only the saved count is known for sure. Show the planned use separately.
function stockChecks(){
  return Object.keys(foods).filter(id=>stockFor(id).check);
}
function mealChecks(){
  const groups=new Map();
  for(const id of stockChecks()){
    const check=stockFor(id).check;
    const parts=check.parts||{[check.review?'inventory':check.key||'earlier']:check};
    for(const [key,part] of Object.entries(parts)){
      if(!groups.has(key))groups.set(key,{key,dish:part.dish,ids:[]});
      groups.get(key).ids.push(id);
    }
  }
  return [...groups.values()].sort((a,b)=>a.key.localeCompare(b.key));
}
function checkContext(group){
  if(group.key==='inventory')return 'Saved amounts';
  if(group.key==='earlier')return 'Earlier meals';
  const date=dayOf(group.key);
  return (date===shift(first,-1)?'Yesterday':stamp(date))+' · '+esc(group.dish);
}
function openStockReview(key){
  const all=mealChecks();
  if(!all.length)return;
  // A saved count is independent of every named meal. Older, undated
  // meal parts can overlap a named meal, so keep those reviews separate.
  const dinners=all.filter(g=>g.key!=='inventory');
  const canGroup=dinners.length>1&&!dinners.some(g=>g.key==='earlier');
  const previous=modal?.type==='stockReview'?modal:null;
  const batch=canGroup&&(all.length===dinners.length||key==='dinners'||previous?.batch);
  const groups=batch?dinners:all;
  const group=groups.find(g=>g.key===key)||(groups.length===1?groups[0]:null);
  show({type:'stockReview',groups,group,ids:group?.ids,batch,canGroup,
    skipped:previous?.skipped||[],adjusted:previous?.adjusted||{}});
}
// The normal list contains definite shortages. Show the difference if all
// the uncertain amounts were used, without committing either scenario.
function mayNeed(rows){
  return stockChecks().map(id=>{
    const {check}=stockFor(id),row=rows[id];
    const n=Math.min(row.need-row.left,Math.max(0,(check.review?reviewBalance(id):check.amount)-row.extra));
    return n?quantity(id,n):'';
  }).filter(Boolean);
}
function shoppingText(){
  const rows=groceries(),lines=remaining(rows),possible=mayNeed(rows);
  if(possible.length)lines.push('','Check at home before buying',...possible);
  return lines.join('\n');
}
function stockPrompt(compact=false){
  const ids=stockChecks();
  if(!ids.length)return '';
  const groups=mealChecks();
  const title=groups.length===1?checkContext(groups[0]):groups.length+' checks · '+groups.slice(0,2).map(g=>g.dish?esc(g.dish):checkContext(g)).join(', ');
  const count=ids.length===1?'1 ingredient':ids.length+' ingredients';
  const names=ids.slice(0,2).map(id=>esc(foods[id])).join(', ')+(ids.length>2?' + '+(ids.length-2)+' more':'');
  const possible=mayNeed(groceries());
  if(compact&&!possible.length){
    const summary=groups.length===1?title:groups.length+' checks';
    return btn('check-stock',icon('bag',17)+'<span>Groceries · '+summary+'</span>'+icon('right',16),'stock-prompt compact-check quiet-check');
  }
  const hint=possible.length?'You may need'+
    '<span class="check-amounts">'+possible.map(x=>'<span>'+esc(x)+'</span>').join('')+'</span>':names;
  return btn('check-stock',icon('bag',21)+'<span><small>'+title+'</small><b>Check '+count+'</b>'+
    (compact?'':'<span>'+hint+'</span>')+'</span>'+icon('right',18),'stock-prompt'+(compact?' compact-check':''));
}
function onHand(id){
  const s=stockFor(id);
  return s.assumed?0:s.held+s.bought;
}
function reviewBalance(id){
  const total=onHand(id);
  return Math.min(total,stockFor(id).check?.balance||total);
}
function seasoningField(have=true){
  return '<label class="line stock-field"><span>'+esc(foods.seasoning)+'<small>Still have some</small></span><input type="checkbox" name="seasoning" '+(have?'checked':'')+'></label>';
}
// Estimates stop at the old balance. When the original portions already
// exceeded it, ask before an edited total draws on newer purchases.
function dinnerTotals(form){
  const used={},planned={},changed={},extraUsed={},errors=[],earlierCounts=[],newer=[];
  let cooked=0;
  for(const [i,g] of modal.groups.entries()){
    const selected=form.elements.namedItem('meal'+i).checked;
    if(selected)cooked++;
    for(const food of g.ids){
      // Salt and pepper share one supply. A skipped meal cannot empty it.
      if(food==='seasoning'){
        used[food]=Math.max(used[food]||0,selected?(modal.adjusted[g.key]?.[food]||0):0);
        continue;
      }
      const check=stockFor(food).check;
      const standard=Math.min(check.amount,check.parts?.[g.key]?.amount??check.amount);
      const amount=modal.adjusted[g.key]?.[food]??standard;
      used[food]=(used[food]||0)+(selected?amount:0);
      if(selected){
        planned[food]=(planned[food]||0)+standard;
        if(amount!==standard)changed[food]=true;
      }
    }
  }
  for(const [food,n] of Object.entries(used)){
    const earlier=stockFor(food).check.amount,available=onHand(food);
    if(n<=earlier)continue;
    // An explicit "used up" covers the whole supply, even if both cooks bought it.
    if(food!=='seasoning'&&!changed[food]){
      used[food]=earlier;
      continue;
    }
    const summary=foods[food]+' · '+stockUnits(food,n)+' across meals, ';
    if(n>available){
      errors.push(summary+stockUnits(food,available)+' available. Adjust a meal before saving.');
    }else if(planned[food]>earlier){
      earlierCounts.push(summary+stockUnits(food,available)+' recorded. You had '+stockUnits(food,earlier)+' before newer purchases.');
      newer.push(['eggs','lemon'].includes(food)?stockUnits(food,n-earlier):quantity(food,n-earlier));
    }
    extraUsed[food]=n-earlier;
  }
  const confirm=newer.length>0&&!errors.length;
  if(confirm&&!form.elements.includeNewer.checked)errors.push(...earlierCounts,'Adjust the meals or confirm below.');
  return {used,cooked,extraUsed,errors,confirm,newer};
}
function previewDinners(keepChoice=false){
  const form=$('#dialogForm'),choice=form.elements.includeNewer;
  if(!keepChoice)choice.checked=false;
  const {used,cooked,errors,confirm,newer}=dinnerTotals(form);
  choice.closest('label').hidden=!confirm;
  if(confirm)$('#newerAmount').textContent='Use '+newer.join(', ')+' from newer purchases';
  modal.skipped=modal.groups.filter((g,i)=>!form.elements.namedItem('meal'+i).checked).map(g=>g.key);
  const items=Object.entries(used).filter(([,n])=>n).map(([id,n])=>quantity(id,n)+(id==='seasoning'?' (used up)':''));
  $('#dinnerPreview').textContent=errors.length?errors.join(' '):items.length?'Using '+items.join(', '):'All amounts stay the same.';
  const skipped=modal.groups.length-cooked,save=form.querySelector('.foot .primary');
  save.disabled=waitingReview||!!purchases.length||!!errors.length;
  save.textContent='Save'+(cooked?' · '+cooked+' cooked':'')+(skipped?' · '+skipped+' skipped':'');
  form.querySelector('[data-do=toggle-dinners]').textContent=cooked?'Skip all':'Select all';
}
function dinnerSheet(groups){
  const rows=groups.map((g,i)=>'<div class="dinner-row"><label><input type="checkbox" name="meal'+i+
    '" '+(modal.skipped.includes(g.key)?'':'checked')+'><span>'+checkContext(g)+'</span></label>'+
    btn('check-stock',modal.adjusted[g.key]?'Adjusted':'Adjust','plain',g.key,'aria-label="Adjust '+checkContext(g)+'"')+'</div>').join('');
  return dialogBody('Which meals did you cook?',empty('Uncheck meals you skipped. Adjust the amounts, then save everything together.')+
    rows+btn('toggle-dinners','Skip all','plain')+'<p id="dinnerPreview" role="status"></p>'+
    '<label class="line stock-field" hidden><span id="newerAmount"></span><input type="checkbox" name="includeNewer"></label>'+
    (purchases.length?empty('Sync your purchases before updating groceries.'):''),
    footer('Save meals',!!purchases.length));
}
function saveDinners(){
  const {used,extraUsed,cooked,errors}=dinnerTotals($('#dialogForm'));
  if(errors.length)return;
  commit({action:'check-stock',meal:'dinners',used,extraUsed,day:home.stockDay},()=>{
    const batch=home.revision;
    render();
    notify(cooked?'Meals checked · groceries updated':'Meals skipped · amounts kept',()=>restoreStock(batch),'Undo',true);
  });
}
function stockReview(){
  const {id,ids,groups,group}=modal;
  if(!id&&!group){
    if(modal.batch)return dinnerSheet(groups);
    if(modal.canGroup){
      const meals=groups.filter(g=>g.key!=='inventory');
      return dialogBody('What to check?',empty('Check meals and older counts separately.')+
        btn('check-stock','<span>Review '+meals.length+' meals<small>'+meals.map(checkContext).join('<br>')+'</small></span>'+icon('right',16),'pending-plan','dinners')+
        btn('check-stock','Saved amounts'+icon('right',16),'pending-plan','inventory'));
    }
    return dialogBody(groups.some(g=>g.key==='inventory')?'What to check?':'Which meal?',empty('Check one at a time. The others will stay here.')+
      groups.map(g=>btn('check-stock','<span>'+checkContext(g)+'<small>'+g.ids.map(k=>esc(foods[k])).join(', ')+'</small></span>'+icon('right',16),'pending-plan',g.key)).join(''));
  }
  const inventory=group?.key==='inventory';
  const rows=ids.map(food=>{
    const total=inventory?reviewBalance(food):onHand(food);
    const added=onHand(food)-total;
    const adjusted=modal.adjusted?.[group?.key]?.[food];
    if(food==='seasoning')return seasoningField(!adjusted);
    const check=stockFor(food).check;
    const amount=id?recipes[id].needs[food]:check.parts?.[group.key]?.amount??check.amount;
    const count=adjusted??(inventory?0:Math.min(total,id?amount:Math.min(check.amount,amount)));
    const suffix=units(food,1).endsWith(' g')?' g':'';
    const name=esc(foods[food]),shown=total+suffix;
    const sub=inventory?(added?'Earlier · '+shown+'<br>Keeping '+added+suffix+' just bought':'Last count · '+shown):shown+' recorded · <output>'+ (total-count)+suffix+' left</output>';
    const input='<input type="number" inputmode="numeric" name="'+food+'" aria-label="'+name+(inventory?' left':' used')+(suffix?' in grams':'')+'" min="0" max="'+total+'" value="'+count+'" '+(inventory?'data-left':'data-unit="'+suffix+'"')+' required>';
    if(inventory)return '<div class="line stock-field"><span>'+name+'<small>'+sub+'</small>'+
      btn('still-have','Keep '+shown,'plain',food)+'</span><span>'+input+suffix+'</span></div>';
    return '<label class="line stock-field"><span>'+name+'<small>'+sub+'</small></span><span>'+input+suffix+'</span></label>';
  }).join('');
  if(modal.batch){
    const skipped=modal.skipped.includes(group.key);
    return dialogBody('What did you use?',kicker(checkContext(group))+
      empty(skipped?'This meal is skipped. Applying amounts will include it.':'Review the totals on the next screen before saving.')+
      rows+btn('keep-stock','Skip this meal','plain wide'),footer('Apply to review'),'check-stock');
  }
  const separate=inventory&&ids.some(food=>reviewBalance(food)<onHand(food));
  const text=separate?'How much of the earlier amount is left? We’ll keep what you just bought.':
    inventory?'Tap Keep or enter what’s left. Leave zero for anything you used up.':
    'Adjust what you used. If you skipped the meal, keep everything.';
  const keep=id?'Finish without changing groceries':inventory?'Keep all saved amounts':'Nothing used · keep everything';
  return dialogBody(inventory?'How much is left?':'What did you use?',kicker(id?esc(recipes[id].name):checkContext(group))+
    empty(text)+rows+(purchases.length?empty('Sync your purchases before updating groceries.'):'')+
    btn('keep-stock',keep,'plain wide','',!id&&purchases.length?'disabled':''),
    footer(separate?'Clear earlier amounts':inventory?'Mark all used up':'Update groceries',!!purchases.length),groups?.length>1?'check-stock':'');
}
function usedAmount(fields,food){
  const input=fields?.namedItem(food);
  if(!input)return 0;
  if(food==='seasoning')return input.checked?0:onHand(food);
  return input.hasAttribute('data-left')?reviewBalance(food)-Number(input.value):Number(input.value);
}
document.addEventListener('input',e=>{
  const field=e.target;
  if(field.name==='includeNewer')return previewDinners(true);
  if(field.closest('.dinner-row'))return previewDinners();
  if(field.matches('.stock-field input[data-left]')){
    const form=field.form;
    const inputs=[...form.querySelectorAll('[data-left]')];
    const zero=inputs.filter(input=>input.valueAsNumber===0).length;
    form.querySelector('.foot .primary').textContent=zero===inputs.length?
      (inputs.some(f=>onHand(f.name)>Number(f.max))?'Clear earlier amounts':'Mark all used up'):
      zero?'Save · '+zero+' used up':'Save amounts left';
  }
  if(!field.matches('.stock-field input[data-unit]'))return;
  const left=onHand(field.name)-field.valueAsNumber;
  field.closest('label').querySelector('output').textContent=field.validity.valid?left+field.dataset.unit+' left':'Check amount';
});
function restoreStock(batch){
  commit({action:'restore-stock',batch},()=>{render();notify('Previous amounts restored')});
}
function saveStockReview(fields){
  if(waitingReview)return;
  const {id,ids}=modal;
  if(id&&!fields)return finishLocal(id);
  if(purchases.length)return;
  if(!ids){
    if($('#dinnerPreview'))saveDinners();
    return;
  }
  const used=Object.fromEntries(ids.map(food=>[food,usedAmount(fields,food)]));
  if(modal.batch){
    // Applying a draft must not commit one meal and reset the other ticks.
    const {key}=modal.group;
    modal.skipped=modal.skipped.filter(k=>k!==key);
    if(fields)modal.adjusted[key]=used;
    else modal.skipped.push(key);
    return openStockReview();
  }
  const action=id?'use-stock':'check-stock';
  commit({action,id,used,meal:modal.group?.key,day:home.stockDay},()=>{
    const batch=home.revision;
    if(id)finishLocal(id);
    render();
    notify(Object.values(used).some(Boolean)?'Groceries updated':'Amounts kept',()=>restoreStock(batch),'Undo',true);
  });
}
function reviewCooking(id,chosen){
  if(tasting(id)||!Object.keys(recipes[id].needs).length)return finishLocal(id);
  const keys=Object.keys(home.meals).filter(key=>{
    const m=thread(key);
    const eligible=chosen?key===chosen:dayOf(key)===today()||
      (['Today','Week'].includes(screenTab)&&activeKey===key);
    return eligible&&m.agreed?.id===id&&!m.agreed.cooked&&!m.pending;
  }).sort();
  if(!chosen&&home.shoppingFor?.[id])keys.push('shopping');
  if(!keys.length){
    const ids=Object.keys(recipes[id].needs).filter(food=>onHand(food));
    if(!ids.length)return finishLocal(id);
    return show({type:'stockReview',ids,id,parent:modal});
  }
  const key=keys.includes(activeKey)&&screenTab!=='Recipes'?activeKey:keys.find(k=>dayOf(k)===today())||keys[0];
  show({type:'cooking',id,key,keys,parent:modal});
}
function cookingReview(){
  const {id,key,keys}=modal;
  const name=k=>k==='shopping'?'Shopping only · No meal planned':stamp(dayOf(k))+' · '+slots[slotOf(k)]+' · '+thread(k).agreed.time;
  const meal=keys.length>1?group('meal-used','Which meal?',keys.map(k=>[k,name(k)]),key):kicker(name(key));
  const rows=Object.entries(recipes[id].needs).map(([food,need])=>{
    const {held,bought,assumed}=stockFor(food),total=held+bought;
    if(assumed)return '';
    if(food==='seasoning')return total?seasoningField():'';
    const unit=['eggs','lemon','seasoning'].includes(food)?'':' g';
    return '<label class="line stock-field"><span>'+esc(foods[food])+'<small>'+total+unit+' on hand</small></span>'+
      '<span><input type="number" inputmode="numeric" name="'+esc(food)+'" min="0" max="'+total+'" value="'+Math.min(need,total)+'" required> '+unit+'</span></label>';
  }).join('');
  return dialogBody('Finish '+esc(recipes[id].name)+'?',meal+
    empty('Check what you used. This removes the dish from your shopping list.'+(rows?' Change the amounts below if needed.':''))+
    rows+(purchases.length?empty('Sync your purchases before updating groceries.'):'')+
    btn('finish-only','Mark cooked without using stock','plain wide','',purchases.length||waitingReview?'disabled':''),
    footer(rows?'Update groceries':'Mark as cooked',!!purchases.length));
}
function cookMessage(action,key){
  const meal=thread(key).agreed;
  return {action,key,id:meal.id,sequence:meal.calendar?.sequence||0};
}
function submitCooking(fields,skip=false){
  const {key,id}=modal;
  const used=Object.fromEntries(Object.keys(recipes[id].needs).map(food=>[food,skip?0:usedAmount(fields,food)]));
  const solo=key==='shopping';
  const meal=solo?{action:'cook',key,id,sequence:home.shoppingFor[id]}:cookMessage('cook',key);
  commit({...meal,used},()=>{
    const sequence=home.revision;
    finishLocal(id);render();
    notify(skip?'Dish cooked · amounts unchanged':'Dish cooked · groceries updated',()=>solo?
      commit({action:'uncook',key,id,sequence},()=>{render();notify('Shopping request and groceries restored')}):
      undoCooking(key));
  });
}
function undoCooking(key,keepCounts=false){
  const done=thread(key).agreed?.cooked;
  if(!done)return;
  if(!keepCounts&&Object.entries(done).some(([food,row])=>{
    const v=stockFor(food);
    return v.held!==row.held||v.bought!==row.bought||v.assumed||JSON.stringify(v.check)!==JSON.stringify(row.check);
  }))return show({type:'undoMeal',key});
  commit({...cookMessage('uncook',key),keepCounts},()=>{
    render();notify(keepCounts?'Meal restored · current quantities kept':'Meal and groceries restored');
  });
}
function shopActions(id){
  const favourite=!!home.favourites?.[id];
  const pinned=btn('pin-recipe',favourite?'Unpin favourite':'Pin as favourite','plain wide',id);
  if(!Object.keys(recipes[id].needs).length)return pinned;
  const agreed=days.flatMap(onDay).some(k=>thread(k).agreed?.id===id&&!thread(k).agreed.cooked);
  return (agreed?btn('shopping','See groceries','secondary wide'):
    btn('shop-recipe',home.shoppingFor?.[id]?'Remove from shopping list':'Add ingredients to groceries','secondary wide',id))+pinned;
}
function shopReview(){
  const {id}=modal, adding=!home.shoppingFor?.[id],rows=groceries();
  const lines=Object.entries(recipes[id].needs).map(([food,count])=>{
    const row=rows[food],s=stockFor(food);
    const more=food==='seasoning'&&row?.need?0:Math.max(0,count-(row?.extra||0));
    const label=s.assumed?'Pantry basic':!more?'Covered':units(food,more)||'Add';
    return '<li class="line"><b>'+esc(foods[food])+'</b><span>'+label+'</span></li>';
  }).join('');
  return dialogBody(esc(recipes[id].name),adding?empty('Add these quantities without making a plan. If you both agree on this dish later, it will only count once.')+
    '<ul class="shop-preview">'+lines+'</ul>':empty('Remove this dish’s request from Groceries? Purchases and manual items stay.'),
    footer(adding?'Add ingredients':'Remove from list'));
}
function submitShop(){
  const {id}=modal;
  commit({action:'shop-dish',id,enabled:!home.shoppingFor?.[id]},()=>{listTab='Groceries';go('Lists')});
}
function clearBought(){
  commit({action:'clear-bought'},()=>{
    const batch=home.revision;
    render();
    // This undo is a server-checked batch, independent of array positions.
    notify('Bought items cleared',()=>commit({action:'restore-bought',batch}),'Undo',true);
  });
}
