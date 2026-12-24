// The page stays interactive in a dead aisle. Only purchases can wait.
// The server still compares revisions on every write, including a retry.
const cartKey='pe-masa.cart.'+home.actor;
let purchases=[],sending=null,retryBuy,retries=0,synced=0;
const changedItems=new Set();
try{
  let saved=JSON.parse(sessionStorage.getItem(cartKey));
  if(installed)try{
    const disk=JSON.parse(localStorage.getItem(cartKey));
    if(disk?.at>(saved?.at||0))saved=disk;
  }catch{}
  if(saved?.resume===resumeID&&Array.isArray(saved.items)&&
    (saved.at?saved.at>Date.now()-12*3600000:saved.day===first))purchases=saved.items;
  else if(saved)saveCart();
}catch{}
const inCart=key=>purchases.some(p=>p.key===key);
const extraKey=(item,i)=>'extra:'+(item.id||i);
function pendingPurchases(){
  const review=changedItems.size?`<div class="stale line" role="status"><span>List changed. Check again: ${esc([...changedItems].join(', '))}</span>${btn('dismiss-changes',icon('close'),'square','','aria-label="Dismiss changes"')}</div>`:'';
  return review+(purchases.length?empty('Only on this device for now. Keep the list open to share these purchases when you reconnect.'):'')+items('Waiting to sync',purchases.map(p=>`<li class="list-row pending-buy">
    ${icon('clock',18)}<span>${esc(p.label)}</span>${btn('cancel-buy','Undo','plain',p.key,p===sending||p.saved?'disabled':'')}</li>`).join(''));
}
function saveCart(){
  const saved=purchases.length?JSON.stringify({resume:resumeID,at:Date.now(),items:purchases}):'';
  for(const name of installed?['sessionStorage','localStorage']:['sessionStorage']){
    try{if(saved)window[name].setItem(cartKey,saved);else window[name].removeItem(cartKey)}catch{}
  }
}
function redrawCart(){
  if(screenTab!=='Lists'||listTab!=='Groceries'||sheet.open)return;
  // Leave the composer, selection and software keyboard alone.
  const template=document.createElement('template');
  template.innerHTML=listsView();
  for(const name of ['.list-title','.list-results'])$('.lists '+name)?.replaceWith(template.content.querySelector(name));
}
function cancelBuy(key){
  if(purchases.some(p=>p.key===key&&(p===sending||p.saved)))return;
  purchases=purchases.filter(p=>p.key!==key);saveCart();redrawCart();
}
function buy(item){
  if(inCart(item.key))return;
  changedItems.delete(item.label);
  purchases.push(item);saveCart();redrawCart();sendPurchases();
}
function buyExtra(item,index){
  buy({key:extraKey(item,index),label:item.text,who:item.who,revision:home.revision,index,id:item.id});
}
const sources=row=>row.source.map(s=>s.key+' '+s.meal.id+' '+s.count).sort().join('|');
function buyStock(row){
  buy({key:row.id,label:quantity(row.id,row.left),held:row.held,bought:row.bought,need:row.need,sources:sources(row)});
}
// Already satisfied after a lost response is a success. Never replay a toggle
// against a different row or replace somebody else's stock adjustment.
function purchaseChange(p){
  if(p.key.startsWith('extra:')){
    const i=p.id?home.extras.findIndex(x=>x.id===p.id):p.index;
    const item=home.extras[i];
    if(!item||item.text!==p.label||item.who!==p.who||item.id!==p.id)return null;
    if(item.done)return true;
    if(!p.id&&p.revision!==home.revision)return null;
    return {action:'tick',kind:'extras',index:i};
  }
  const row=groceries()[p.key];
  if(!row||row.assumed||p.sources!==sources(row)||row.need!==p.need)return null;
  if(!row.left&&row.bought===p.need-p.held&&p.held===row.held)return true;
  if(row.held!==p.held||row.bought!==p.bought||!row.left)return null;
  return {action:'stock',id:p.key,stock:{held:p.held,bought:p.need-p.held,assumed:false}};
}
function sendPurchases(){
  clearTimeout(retryBuy);
  if(!sending&&purchases.length&&navigator.onLine&&!document.hidden)retryBuy=setTimeout(sendPurchase,40);
}
async function sendPurchase(){
  if(sending||!purchases.length||!navigator.onLine||document.hidden||working||sheet.open||
     document.activeElement?.matches('input,textarea'))return;
  const p=purchases[0],change=p.saved||purchaseChange(p);
  if(p.saved&&p.saved>home.revision)return;
  let delay=40;
  sending=p;
  redrawCart();
  try{
    if(change&&!p.saved&&change!==true){
      const base=home.revision;
      const response=await postJSON('/api/change',{...change,revision:home.revision,actor:home.actor});
      if(response.status===401||response.status===403){location.replace('/');return}
      if(!response.ok&&response.status!==409)throw Error();
      const state=await response.json();
      if(state.actor!==home.actor){location.replace('/');return}
      if(response.status===409){receive(state);return}
      // Older lists have no IDs. Only our own confirmed non-structural write
      // can advance their expected revision without another identity check.
      for(const row of purchases)if(!row.id&&row.revision===base)row.revision=state.revision;
      p.saved=state.revision;saveCart();receive(state);
      if(home.revision<state.revision)return; // A composer is still focused.
    }
    purchases.shift();saveCart();retries=0;
    if(!change)changedItems.add(p.label);
    else synced++;
    if(purchases.length)return;
    const count=synced;synced=0;
    if(sheet.open||screenTab!=='Lists'||listTab!=='Groceries')return;
    if(count>1)notify(count+' items synced');
    else if(change&&typeof change==='object'){
      const rev=home.revision;
      notify('Bought '+p.label,()=>{
        if(home.revision!==rev){notify('List changed. Check the latest quantities.');return}
        if(change.kind)commit(change);
        else commit({...change,stock:{...change.stock,bought:p.bought}});
      });
    }
  }catch{
    delay=Math.min(30000,2000*2**Math.min(retries++,4));
  }finally{
    sending=null;
    redrawCart();
    if(purchases.length&&!document.hidden&&navigator.onLine)retryBuy=setTimeout(sendPurchase,delay);
  }
}
