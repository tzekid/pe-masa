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
const waitingForSignal=p=>p.review||p.offline||retries>0||!navigator.onLine;
const inCart=key=>purchases.some(p=>p.key===key&&waitingForSignal(p));
const savingItem=key=>purchases.some(p=>p.key===key&&!waitingForSignal(p));
function savingMark(label){
  return '<button class="tick saving" disabled aria-busy="true" aria-label="Saving '+esc(label)+'"><span>'+icon('clock',16)+'</span></button>';
}
const extraKey=(item,i)=>'extra:'+(item.id||i);
function purchaseIssues(){
  const review=changedItems.size?`<div class="stale line" role="status"><span>List changed. Check again: ${esc([...changedItems].join(', '))}</span>${btn('dismiss-changes',icon('close'),'square','','aria-label="Dismiss changes"')}</div>`:'';

  const conflicts=purchases.filter(p=>p.review).map(p=>{
    const row=stockFor(p.key),amount=purchaseAmount(p),added=row.bought+amount;
    const empty=!row.assumed&&!row.held&&!row.bought;
    return '<div class="check-purchase"><b>'+esc(p.label)+'</b><p>The list changed. '+
      (empty?'Did you buy this?':
      (row.assumed?'This is a pantry basic.': 'Already recorded: '+esc(quantity(p.key,row.held+row.bought))+'.')+
      ' Did you buy more?')+'</p><div>'+btn('add-buy','Add '+esc(units(p.key,amount)||'purchase'),'secondary',p.key,added>99999?'disabled':'')+
      btn('cancel-buy',empty?'No, skip it':'Keep current amount','plain',p.key)+'</div></div>';
  }).join('');
  return review+conflicts;
}
function pendingPurchases(){
  const waiting=purchases.filter(p=>!p.review&&waitingForSignal(p));
  return (waiting.length?empty(navigator.onLine&&!retries?'Saving purchases…':'Only on this device for now. Keep the list open to share these purchases when you reconnect.'):'')+items('Waiting to sync',waiting.map(p=>`<li class="list-row pending-buy">
    ${icon('clock',18)}<span>${esc(p.label)}</span>${btn('cancel-buy','Undo','plain',p.key,p===sending||p.saved?'disabled':'')}</li>`).join(''));
}
function addPurchase(key){
  const item=purchases.find(p=>p.key===key&&p.review);
  if(!item||!Object.hasOwn(foods,key))return;
  const prior=stockFor(key),{held,bought}=prior;
  const stock={held,bought:bought+purchaseAmount(item),assumed:false};
  commit({action:'stock',id:key,stock},()=>{
    cancelBuy(key);
    notify('Added '+item.label,()=>undoPurchase(key,prior,stock),'Undo',true);
  });
}
function undoPurchase(id,prior,written){
  const row=stockFor(id);
  if(row.held!==written.held||row.bought!==written.bought||!!row.assumed!==!!written.assumed)
    return notify('Quantities changed. Check groceries before undoing.');
  commit({action:'stock',id,stock:{held:prior.held,bought:prior.bought,assumed:!!prior.assumed}});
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
  if(purchases.some(p=>p.key===item.key))return;
  item.purchase=crypto.randomUUID();
  changedItems.delete(item.label);
  item.offline=!navigator.onLine;
  purchases.push(item);saveCart();redrawCart();sendPurchases();
}
function buyExtra(item,index){
  buy({key:extraKey(item,index),label:item.text,who:item.who,revision:home.revision,index,id:item.id});
}
const sources=row=>row.source.map(s=>s.key+' '+s.meal.id+' '+s.count).sort().join('|');
// Older carts only stored the exact shortage.
const purchaseAmount=p=>p.amount??(p.need-p.held-p.bought);
function buyStock(row,amount=row.left){
  buy({key:row.id,label:quantity(row.id,amount),amount,assumed:row.assumed,held:row.held,bought:row.bought,need:row.need,sources:sources(row)});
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
  // The POST may have committed just before reception dropped. A different
  // shopper recording the same quantity is a different purchase.
  if(p.purchase&&stockFor(p.key).purchase===p.purchase)return true;
  const row=groceries()[p.key];
  if(!row||!!row.assumed!==!!p.assumed||p.sources!==sources(row)||row.need!==p.need)return null;
  if(row.held!==p.held||row.bought!==p.bought||purchaseAmount(p)<=0||p.bought+purchaseAmount(p)>99999)return null;
  return {action:'stock',id:p.key,purchase:p.purchase,stock:{held:p.held,bought:p.bought+purchaseAmount(p),assumed:false}};
}
function sendPurchases(){
  clearTimeout(retryBuy);
  if(!sending&&purchases.some(p=>!p.review)&&navigator.onLine&&!document.hidden)retryBuy=setTimeout(sendPurchase,40);
}
async function sendPurchase(){
  if(sending||!purchases.length||!navigator.onLine||document.hidden||working||sheet.open||
     document.activeElement?.matches('input,textarea')&&!document.activeElement.matches('#quickAdd textarea'))return;
  const p=purchases.find(item=>!item.review);
  if(!p)return;
  const change=p.saved||purchaseChange(p);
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
    // A changed plan can invalidate quantities while a shopper is offline.
    // Keep the intended increment until they explicitly reconcile it.
    if(!p.key.startsWith('extra:')&&!change){
      p.review=true;saveCart();synced=0;retries=0;return;
    }
    purchases=purchases.filter(item=>item!==p);saveCart();retries=0;
    if(!change)changedItems.add(p.label);
    else synced++;
    if(purchases.length)return;
    const count=synced;synced=0;
    if(sheet.open||screenTab!=='Lists'||listTab!=='Groceries')return;
    if(count>1)notify(count+' items synced');
    else if(change&&typeof change==='object'){
      const rev=home.revision;
      notify('Bought '+p.label,()=>{
        if(!change.kind)return undoPurchase(p.key,p,change.stock);
        const index=p.id?home.extras.findIndex(row=>row.id===p.id):p.index;
        const row=home.extras[index];
        if((!p.id&&home.revision!==rev)||!row?.done||row.text!==p.label||row.who!==p.who)
          return notify('List changed. Check the latest items.');
        commit({...change,index});
      },'Undo',true);
    }
  }catch{
    delay=Math.min(30000,2000*2**Math.min(retries++,4));
  }finally{
    sending=null;
    redrawCart();
    if(purchases.some(item=>!item.review)&&!document.hidden&&navigator.onLine)retryBuy=setTimeout(sendPurchase,delay);
  }
}
