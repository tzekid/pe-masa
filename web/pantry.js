// A recipe can be open independently of an agreement. Never infer a purchase
// or a cooked meal from the date, a recipe preview or another person's reply.
function finishLocal(id){
  delete kitchen.progress[id];
  if(kitchen.last===id)kitchen.last='';
  saveKitchen();
  if(tasting(id)&&draftFor(id)?.state==='ready')return openDraft(id,true);
  closeSheet();
}
function reviewCooking(id){
  if(tasting(id)||!Object.keys(recipes[id].needs).length)return finishLocal(id);
  const keys=Object.keys(home.meals).filter(key=>{
    const m=thread(key);
    return dayOf(key)>=shift(today(),-1)&&m.agreed?.id===id&&!m.agreed.cooked&&!m.pending;
  }).sort();
  if(home.shoppingFor?.[id])keys.push('shopping');
  if(!keys.length)return finishLocal(id);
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
    btn('finish-only','Close recipe and leave groceries unchanged','plain wide'),
    footer(rows?'Update groceries':'Mark as cooked',!!purchases.length));
}
function cookMessage(action,key){
  const meal=thread(key).agreed;
  return {action,key,id:meal.id,sequence:meal.calendar?.sequence||0};
}
function submitCooking(fields){
  const {key,id}=modal;
  const used=Object.fromEntries(Object.keys(recipes[id].needs).map(food=>[food,Number(fields.namedItem(food)?.value||0)]));
  const solo=key==='shopping';
  const meal=solo?{action:'cook',key,id,sequence:home.shoppingFor[id]}:cookMessage('cook',key);
  commit({...meal,used},()=>{
    const sequence=home.revision;
    finishLocal(id);render();
    notify('Dish cooked · groceries updated',()=>solo?
      commit({action:'uncook',key,id,sequence},()=>{render();notify('Shopping request and groceries restored')}):
      undoCooking(key));
  });
}
function undoCooking(key){
  if(!thread(key).agreed?.cooked)return;
  commit(cookMessage('uncook',key),()=>{render();notify('Meal and groceries restored')});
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
    notify('Bought items cleared',()=>commit({action:'restore-bought',batch}));
  });
}
