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
function checkContext(ids){
  if(ids.some(id=>stockFor(id).check.review))return 'Saved amounts';
  const firstCheck=stockFor(ids[0]).check;
  if(!firstCheck.key||ids.some(id=>stockFor(id).check.key!==firstCheck.key))return 'Recent meals';
  const date=dayOf(firstCheck.key);
  return (date===shift(first,-1)?'Yesterday':stamp(date))+' · '+esc(firstCheck.dish);
}
// The normal list contains definite shortages. Show the difference if all
// the uncertain amounts were used, without committing either scenario.
function mayNeed(rows){
  return stockChecks().map(id=>{
    const {check}=stockFor(id),row=rows[id];
    const n=Math.min(row.need-row.left,Math.max(0,(check.review?onHand(id):check.amount)-row.extra));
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
  const count=ids.length===1?'1 ingredient':ids.length+' ingredients';
  const names=ids.slice(0,2).map(id=>esc(foods[id])).join(', ')+(ids.length>2?' + '+(ids.length-2)+' more':'');
  const possible=compact?[]:mayNeed(groceries());
  const hint=possible.length?'You may need'+
    '<span class="check-amounts">'+possible.map(x=>'<span>'+esc(x)+'</span>').join('')+'</span>':names;
  return btn('check-stock',icon('bag',21)+'<span><small>'+checkContext(ids)+'</small><b>Check '+count+'</b>'+
    (compact?'':'<span>'+hint+'</span>')+'</span>'+icon('right',18),'stock-prompt'+(compact?' compact-check':''));
}
function onHand(id){
  const s=stockFor(id);
  return s.assumed?0:s.held+s.bought;
}
function stockReview(){
  const {id,ids}=modal;
  const review=!id&&ids.some(food=>stockFor(food).check.review);
  const rows=ids.map(food=>{
    const total=onHand(food);
    const count=Math.min(total,id?recipes[id].needs[food]:stockFor(food).check.amount);
    const suffix=units(food,1).endsWith(' g')?' g':'';
    return '<label class="line stock-field"><span>'+esc(foods[food])+'<small>'+total+suffix+' recorded · <output>'+ (total-count)+suffix+' left</output></small></span>'+
      '<span><input type="number" inputmode="numeric" name="'+food+'" aria-label="'+esc(foods[food])+' used'+(suffix?' in grams':'')+'" min="0" max="'+total+'" value="'+count+'" data-unit="'+suffix+'" required> '+suffix+'</span></label>';
  }).join('');
  return dialogBody('What did you use?',kicker(id?esc(recipes[id].name):checkContext(ids))+
    empty(review?'Some counts are a week old or undated. Enter what you used since the last count. Keep the amounts if nothing changed.':'These are the planned amounts. Adjust what you used, or keep everything if you skipped the meal.')+
    rows+(purchases.length?empty('Sync your purchases before updating groceries.'):'')+
    btn('keep-stock',id?'Finish without changing groceries':'Nothing used · keep everything','plain wide','',!id&&purchases.length?'disabled':''),
    footer('Update groceries',!!purchases.length));
}
document.addEventListener('input',e=>{
  const field=e.target;
  if(!field.matches('.stock-field input[data-unit]'))return;
  const left=field.max-field.valueAsNumber;
  field.closest('label').querySelector('output').textContent=field.validity.valid?left+field.dataset.unit+' left':'Check amount';
});
function saveStockReview(fields){
  if(waitingReview)return;
  const {id,ids}=modal;
  if(id&&!fields)return finishLocal(id);
  if(purchases.length)return;
  const used=Object.fromEntries(ids.map(food=>[food,fields?Number(fields.namedItem(food).value):0]));
  const action=id?'use-stock':'check-stock';
  commit({action,id,used,day:home.stockDay},()=>{
    const batch=home.revision;
    if(id)finishLocal(id);
    render();
    notify(Object.values(used).some(Boolean)?'Groceries updated':'Amounts kept',()=>{
      commit({action:'restore-stock',batch},()=>{render();notify('Previous amounts restored')});
    },'Undo',true);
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
  const used=Object.fromEntries(Object.keys(recipes[id].needs).map(food=>[food,skip?0:Number(fields.namedItem(food)?.value||0)]));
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
