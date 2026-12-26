let working=false,controller=null,nextPoll,deferred=null,waitingReview=false,failures=0;
const syncLabel=document.getElementById('sync');
const postJSON=(path,body)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},
  signal:AbortSignal.timeout(14000),body:JSON.stringify(body)});
function applyUpdate(state) {
  if (state.actor!==home.actor) {location.replace('/');return false}
  if (state.revision<home.revision || state.revision===home.revision&&state.seen<=home.seen&&state.stockDay===home.stockDay) return false;
  const dataChanged=state.revision!==home.revision||state.stockDay!==home.stockDay;
  home=state;indexCards();
  if(dataChanged){delta='';if(!retainUndo)notify()}
  updateBell();
  paintDots();
  if(!dataChanged&&modal?.type==='updates')show();
  return dataChanged;
}
function reviewNotice(){
  if(!sheet.open||!deferred||!modal)return;
  const type=modal.type;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let affected=false;
  const draft=type==='tripEdit'||type==='tripStop'?modal:type==='tripPick'?modal.draft:null;
  if(type==='card'||type==='removeCard'||(type==='dishEdit'&&!tasting(modal.id))){
    affected=!!modal.id&&(!same(home.book?.[modal.id],deferred.book?.[modal.id])||!same(home.meals,deferred.meals));
    if(affected)waitingReview=true;
  }else if(draft){
    const current=deferred.outings.find(o=>o.id===draft.id);
    affected=waitingReview||!!(draft.version&&draft.version!==current?.version);
    if(affected)waitingReview=true;
  }else if(type==='placeEdit'||type==='deletePlace'){
    affected=waitingReview || !!(modal.version && deferred.updates.some(u=>u.rev>home.revision && u.target==='place:'+modal.id && !['placeReply','placeHeart'].includes(u.kind)));
  }else if(type==='editor'||type==='remove'||type==='planner'){
    const key=modal.key||(type==='planner'?modal.date+'/'+modal.slot:activeKey);
    affected=!same(home.meals[key],deferred.meals[key])||modal.to&&!same(home.meals[modal.to],deferred.meals[modal.to]);
  }else if(['cooking','stockReview','shopReview','clearBought','undoMeal'].includes(type)){
    affected=!same(home.stock,deferred.stock)||!same(home.meals,deferred.meals)||!same(home.extras,deferred.extras)||!same(home.shoppingFor,deferred.shoppingFor)||!same(home.book,deferred.book);
  }else if(type==='manual')affected=!same(home[modal.kind],deferred[modal.kind]);
  else if(type==='stock')affected=!same(home.shoppingFor,deferred.shoppingFor)||!same(home.stock[modal.id],deferred.stock[modal.id])||!same(home.meals,deferred.meals);
  else if(type==='basket')affected=!same(home.stock,deferred.stock)||!same(home.extras,deferred.extras)||!same(home.meals,deferred.meals);
  if(!affected&&!waitingReview)return;
  if(['stock','cooking','stockReview','shopReview','clearBought','undoMeal'].includes(type)||type==='editor'||type==='card'||type==='removeCard'||(type==='dishEdit'&&!tasting(modal.id))){
    waitingReview=true;
    sheet.querySelectorAll('.foot button.primary,[data-do=finish-only],[data-do=keep-stock]').forEach(button=>button.disabled=true);
  }
  if(draft){
    for(const node of sheet.querySelectorAll('button.primary, [data-do=o-select], [data-do=o-switch], [data-do=o-add]'))node.disabled=true;
  }
  const archive=sheet.querySelector('[data-do="p-archive"]');
  if(archive)archive.disabled=true;
  const footer=sheet.querySelector('.modal-head');
  if(sheet.querySelector('.stale'))return;
  const text=['card','dishEdit'].includes(modal.type)?[...sheet.querySelectorAll('input,textarea')].map(e=>e.value).join('\n'):modal.type==='manual'?modal.text:modal.type==='editor'&&modal.v?.group==='custom'?modal.name:draft?.message||(modal.type==='placeEdit'?modal.note:'');
  const clipboard=text?.trim()?`<details><summary>Save your text</summary><textarea readonly rows="2" aria-label="Your draft">${esc(text)}</textarea>${btn('keep-text','Copy draft','plain')}</details>`:'';
  footer.insertAdjacentHTML('afterend',`<div role="status" class="stale">${esc(deferred.updates.find(x=>x.rev>home.revision)?.title||'The plan changed')}. ${modal.type==='basket'?'Reopen to check quantities.':'Your edit is still here.'} ${btn('review',modal.type==='basket'?'Refresh basket':'See latest and close edit','plain')}${clipboard}</div>`);
}
function receive(state){
  if (state.revision<home.revision)return;
  if (state.actor!==home.actor){location.replace('/');return}
  if(state.revision===home.revision&&state.stockDay===home.stockDay){applyUpdate(state);return}
  if(!working&&modal?.type==='notes'){
    const m=modal,prior=home.notes?.[m.target.slice(7)];
    newNotice(state,home.revision);
    if(applyUpdate(state))repaintAfterSheet=true;
    deferred=null;
    if(home.notes?.[m.target.slice(7)]!==prior)loadNotes(m);
    return;
  }
  const known=deferred?.revision||home.revision;
  if (state.revision>known)newNotice(state,known);
  if(!working&&modal?.type==='kitchen'&&personal(modal.id)){
    const id=modal.id,prior=recipes[id],next=state.book?.[id];
    if(next&&prior?.version===next.version&&(prior.cover!==next.cover||prior.tag!==next.tag)){
      // Only replace the picture. Keep the current step, focus and running timers.
      recipes[id]={...prior,cover:next.cover,tag:next.tag};
      const photo=sheet.querySelector('.cook-image');
      if(photo){
        photo.outerHTML=cookingPicture(id,recipes[id]);
        const controls=sheet.querySelector('.cover-actions');
        if(controls)controls.outerHTML=pictureActions(id);
      }
    }
  }
  if(!working && state.placeRevision!==home.placeRevision && screenTab!=='Places' &&
     ['meals','stock','tasks','extras','outings','book','shoppingFor','favourites','recent'].every(k=>JSON.stringify(home[k])===JSON.stringify(state[k]))){
    deferred=null;applyUpdate(state);if(modal?.type==='updates')show();return;
  }
  // Refresh only the rows while the quick-add field owns focus. A full
  // redraw interrupts typing and deferring reverts the just-saved checkbox.
  if(!working&&!sheet.open&&screenTab==='Lists'&&document.activeElement?.matches('#quickAdd textarea')){
    if(deferred?.revision>state.revision)state=deferred;
    deferred=null;
    if(applyUpdate(state))refreshLists();
    return;
  }
  if(working || sheet.open || document.activeElement?.matches('input,textarea')){
    if(modal?.type==='kitchen'&&state.updates.some(u=>u.target===noteKey(modal.id)&&!u.read))sheet.querySelector('.recipe-notes')?.classList.add('has-news');
    deferred=state;
    reviewNotice();
    if(modal?.type==='updates'){
      const oldSlot=thread(activeKey);
      if(applyUpdate(state)){
        repaintAfterSheet=true;
        if(screenTab==='Today'&&!showDetail&&!present(oldSlot))activeKey=priority(first);
      }
      deferred=null;show();
    }
    return;
  }
  const old=thread(activeKey);
  const before=groceries();
  deferred=null;
  if(!applyUpdate(state))return;
  if(thread(activeKey).agreed && JSON.stringify(old.agreed)!==JSON.stringify(thread(activeKey).agreed))delta=listChange(before,groceries());
  if(screenTab==='Today'&&!showDetail&&!present(old))activeKey=priority(first);
  render();
}
function flush(){
  if(deferred&&!working&&(modal?.type==='notes'||!sheet.open&&!document.activeElement?.matches('input,textarea')))receive(deferred);
  if(!sheet.open&&!document.activeElement?.matches('input,textarea'))finishPush();
  sendPurchases();
}
function wake(){
  clearTimeout(nextPoll);controller?.abort();controller=null;
  sendPurchases();
  if(document.hidden)return;
  if(!navigator.onLine){failures=1;syncLabel.textContent='Offline · Purchases will sync when you reconnect.';return}
  nextPoll=setTimeout(refresh,20);
}
let refreshDay=false;
async function refresh(){
  if(document.hidden)return;
  if(!sheet.open&&today()!==first){
    refreshDay=true;
    first=today();days=Array.from({length:7},(_,i)=>shift(first,i));
    if(screenTab==='Today'||screenTab==='Week')go('Today');
    else if(screenTab==='Lists')refreshLists();
  }
  const current=deferred||home;
  if(working)return;
  const request=new AbortController();controller=request;
  let delay=100;
  const cutoff=setTimeout(()=>request.abort(),30000);
  try{
    const immediate=pendingRev>current.revision||failures>0||refreshDay;
    const res=await fetch(immediate?'/api/state':'/api/state?wait=1',{headers:{'X-Household-Version':[current.actor,current.revision,current.seen].join('-')},signal:request.signal,cache:'no-store'});
    if(controller!==request)return;
    if([401,403].includes(res.status)){location.replace('/');return}
    if(!res.ok)throw Error();
    if(res.status!==204){
      const data=await res.json();
      if(controller!==request)return;
      if(immediate&&pendingRev>data.revision)pendingRev=0;
      refreshDay=false;
      receive(data);
    }
    failures=0;syncLabel.textContent='';
    finishPush();
  }catch{
    if(request.signal.aborted && controller!==request)return;
    syncLabel.textContent='Reconnecting… Showing the last saved version.';
    delay=Math.min(30000,2000*2**Math.min(failures++,4));
  }finally{
    clearTimeout(cutoff);
    if(controller===request&&!document.hidden)nextPoll=setTimeout(refresh,delay);
  }
}
function canMerge(change,old,fresh){
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(change.action?.startsWith('outing.'))return false;
  if(change.action?.startsWith('place.'))return false;
  if(['reply','recipe.reply','add-task','add-groceries'].includes(change.action))return true;
  if(change.kind==='tasks'&&change.action==='tick'&&change.id){
    const item=fresh.tasks.find(t=>t.id===change.id);
    return !!item&&item.done===change.expected&&same(item,old.tasks[change.index]);
  }
  if(['restore-stock','reopen'].includes(change.action))return true;
  if(['check-stock','use-stock'].includes(change.action))return same(old.stock,fresh.stock)&&old.stockDay===fresh.stockDay&&same(old.book,fresh.book);
  if(['cook','uncook'].includes(change.action))return change.key!=='shopping'&&same(old.stock,fresh.stock)&&same(old.meals[change.key],fresh.meals[change.key]);
  if(change.action==='favourite')return same(old.book,fresh.book)&&same(old.favourites,fresh.favourites);
  if(change.action==='shop-dish')return same(old.book,fresh.book)&&same(old.shoppingFor,fresh.shoppingFor)&&
    same(old.stock,fresh.stock)&&same(old.meals,fresh.meals);
  if(change.action==='clear-bought')return same(old.extras,fresh.extras);
  if(change.action==='restore-bought')return true; // server verifies batch, actor, time and space
  const from=change.proposal?.from||old.meals[change.key]?.pending?.from?.key;
  if(from&&!same(old.meals[from],fresh.meals[from]))return false;
  if(change.key)return same(old.meals[change.key],fresh.meals[change.key])&&same(old.book,fresh.book);
  if(change.action?.startsWith('card.'))return same(old.book,fresh.book)&&same(old.meals,fresh.meals);
  if(change.kind)return same(old[change.kind],fresh[change.kind]);
  if(change.action==='stock')return same(old.stock[change.id],fresh.stock[change.id])&&
    same(old.meals,fresh.meals)&&same(old.shoppingFor,fresh.shoppingFor)&&old.stockDay===fresh.stockDay;
  return false;
}
async function commit(change,after=()=>render()){
  if(working)return;
  working=true;
  document.body.classList.add('working');
  const saving=sheet.open?sheet:$('#sync');
  saving.setAttribute('aria-busy','true');
  const feedback=document.createElement('span');
  feedback.className='save-progress';feedback.role='status';feedback.textContent='Saving…';
  (sheet.open?sheet.querySelector('.modal-head'):saving)?.append(feedback);
  clearTimeout(nextPoll);controller?.abort();controller=null;
  try {
    // A held task must not block an answer. Both writes use the household
    // revision. On a conflict, retry only the same task or unchanged offer.
    if(ticking&&!['accept','reopen'].includes(change.action))await ticking;
    let source=deferred?.revision>home.revision&&canMerge(change,home,deferred)?deferred:home;
    for(let attempt=0;attempt<2;attempt++){
      const request={...change,revision:source.revision,actor:home.actor};
      if(attempt&&change.kind==='tasks'&&change.action==='tick'&&change.id)
        request.index=source.tasks.findIndex(t=>t.id===change.id);
      const response=await postJSON(change.draft&&change.photo?'/api/drafts':'/api/change',request);
      if(response.status===401){location.replace('/');return}
      if(response.status===422){
        const {message}=await response.json();
        if(!sheet.open){notify(message);return}
        sheet.querySelector('.request-error')?.remove();
        sheet.querySelector('.modal-head').insertAdjacentHTML('afterend','<p class="request-error stale" role="alert">'+esc(message)+'</p>');
        return;
      }
      if(!response.ok&&response.status!==409)throw Error();
      const update=await response.json();
      if(update.actor!==home.actor){location.replace('/');return}
      if(update.placeData){acceptPlaces(update.placeData);delete update.placeData}
      if(response.status===409){
        if(!attempt && canMerge(change,home,update)){source=update;continue}
        if(sheet.open){
          deferred=update;
          if(update.duplicate && modal.type==='placeEdit'){
            const f=change.place;
            modal.duplicate=book.items.find(p=>p.id!==modal.id && (f.link&&p.link===f.link||fold(p.name)===fold(f.name)&&p.address===f.address))||null;
            modal.problem=modal.duplicate?'':'Already saved. Check your shared list.';
            show();return;
          }
          if(change.action==='outing.propose'&&!update.outings.some(o=>o.id===change.id&&o.version!==change.outingVersion)){
            waitingReview=true;
            const head=sheet.querySelector('.modal-head');
            head.insertAdjacentHTML('afterend','<div class="stale" role="status">That place changed. '+btn('review','See latest','plain')+'</div>');
            sheet.querySelector('.foot button.primary').disabled=true;return;
          }
          if(change.action==='place.import'||change.action==='place.add'){
            modal.problem='Already saved. Close to see your shared places.';show();return;
          }
          waitingReview=true;reviewNotice();
          const button=sheet.querySelector('.foot button.primary');
          if(button)button.disabled=true;
          return;
        }
        applyUpdate(update);deferred=null;render();
        notify('This changed. Check the latest version and try again.');return;
      }
      newNotice(update,home.revision);
      applyUpdate(update);
      if(deferred?.revision<=home.revision)deferred=null;
      after();return;
    }
  } catch {
    const message='Couldn’t confirm the change. Check your connection and try again.';
    if(sheet.open){
      const area=sheet.querySelector('.inner');
      if(!area.querySelector('[role=alert]:not(:empty)'))area.insertAdjacentHTML('afterbegin','<p role="alert">'+message+'</p>');
      area.scrollTop=0;
    }else notify(message);
  } finally{
    saving.removeAttribute('aria-busy');feedback.remove();
    document.body.classList.remove('working');
    working=false;flush();finishPush();wake();drainTasks();
  }
}
async function logout(){
  closeSheet();
  try{
    const r=await postJSON('/auth/logout',{});
    if(!r.ok)throw Error();
    try {sessionStorage.removeItem(storageKey);sessionStorage.removeItem(kitchenKey);sessionStorage.removeItem(cartKey);localStorage.removeItem(kitchenKey);localStorage.removeItem(cartKey)}catch{}
    navigator.clearAppBadge?.().catch(()=>{});
    location.replace('/');
  }catch{notify('Couldn’t sign out. Reconnect and try again.')}
}
document.addEventListener('visibilitychange',()=>{wake();visibleAlert()});
document.addEventListener('focusout',()=>setTimeout(flush,200));
window.addEventListener('online',wake);
window.addEventListener('offline',wake);
window.addEventListener('pageshow',e=>{
  if(!e.persisted)return;
  // Revalidate the session and catch up without destroying a warm shopping trip.
  failures=1;enterAlerts();syncKitchen();wake();
  if(screenTab==='Recipes'||draftEntries.some(waitingDraft))fetchDrafts();
});
