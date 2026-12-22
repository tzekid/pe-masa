const wide=matchMedia('(min-width:740px)');
wide.addEventListener('change',()=>{
  draw();
  if(modal?.type==='kitchen'&&modal.steps)show();
});
let activeKey = priority(first);
let screenTab = 'Today', listTab = 'Groceries', showDetail = false;
let delta = '', focusedItem = null;
let undo = null, noticeTimer;
function notify(text='',revert=null) {
  clearTimeout(noticeTimer);
  undo=revert;
  $('#status').innerHTML = esc(text)+(undo?btn('undo','Undo'):'');
  if (text) noticeTimer = setTimeout(()=>notify(),undo?7000:3600);
}
let repaintAfterSheet=false;
function closeSheet() {
  if(modal?.type==='settings'&&pushState&&!pushState.enabled)snoozeAlerts();
  endSelector();
  if (sheet.open) sheet.close();
  sheet.replaceChildren();
  modal=null;
  syncKitchen();
  waitingReview=false;
  queueMicrotask(()=>{
    flush();
    if(sheet.open)return;
    if(pushTarget&&!working){const t=pushTarget;pushTarget='';openTarget(t);return}
    if(pendingNotice){const u=pendingNotice;pendingNotice=null;if(unread(u.target))showNotice(u)}
    if(repaintAfterSheet || (screenTab==='Places'&&!tripKey&&book.dirty))draw();
    else if(screenTab==='Places'&&book.rev<home.placeRevision&&!book.error)loadPlaces();
    visibleAlert();
  });
}
function dismissSheet(){
  if(working)return;
  if(modal?.parent)show(modal.parent);
  else closeSheet();
}
function draw() {
  repaintAfterSheet=false;
  resetMap();
  header();
  const panel=$('#deco-panel'),view=$('#view');
  panel.hidden=screenTab!=='Camera';
  if(screenTab==='Camera'){
    view.replaceChildren();
    if(!$('#deco-frame'))panel.innerHTML=decoPage();
    $('#deco-care').innerHTML=decoCare();
  }else view.innerHTML = screenTab==='Places'?(tripKey?outingView(trip(tripKey)):placesView()):screenTab==='Lists' ? listsView() : screenTab==='Recipes' ? recipesView() : schedule();
  paintDots();visibleAlert();
  if(incomingReply){
    const u=incomingReply;incomingReply=null;
    if(u.target===currentTarget()&&!tripReplyVisible())showNotice(u);
  }
  const active=$('.day-strip [aria-pressed=true]');
  if(active)active.parentElement.scrollLeft=Math.max(0,active.offsetLeft-active.parentElement.offsetLeft-4);
  if(screenTab==='Places'&&!tripKey){
    const thread=$('.place-chat .thread');
    if(thread)thread.scrollTop=thread.scrollHeight;
    if(book.pendingReply && book.rev>=home.placeRevision){
      const u=book.pendingReply;
      book.pendingReply=null;
      if(u.target===currentTarget()&&!book.followReply&&!placeReplyVisible())showNotice(u);
    }
    if(book.followReply && book.rev>=home.placeRevision){
      book.followReply=false;
      requestAnimationFrame(()=>$('.place-chat .message:last-child')?.scrollIntoView({block:'center'}));
    }
    mountAtlas();
  }
}
function render(reset=false) {
  const previous = document.activeElement;
  const old = previous?.closest('[data-do]')?.dataset;
  const focus = previous?.matches(':focus-visible') && old;
  const y = window.scrollY;
  closeSheet();
  draw();
  if (reset) {
    main.focus({preventScroll:true});
    window.scrollTo(0,0);
  } else {
    if (focus) document.querySelector(`[data-do="${CSS.escape(old.do)}"][data-value="${CSS.escape(old.value)}"]`)?.focus({preventScroll:true});
    window.scrollTo(0,y);
  }
}
let viewedDate=first;
function go(tab,key,anchor='') {
  if(screenTab==='Camera'&&tab!=='Camera')pauseCamera();
  viewedDate=anchor||(key&&!key.startsWith('outing:')?dayOf(key):tab==='Today'?first:'');
  $('#nudge').replaceChildren();
  if(tab!=='Places'){filters.near=null;book.focus='';book.followReply=false;book.pendingReply=null}
  tripKey=key?.startsWith('outing:')?key.slice(7):'';
  if(!key&&tab==='Today')tripKey=todayOuting();
  if(tripKey)key=null;
  screenTab=tab;
  showDetail=!!(key||tripKey);
  if (key || tab==='Today') activeKey=key || priority(first);
  delta='';
  notify();
  render(true);
}
function openMealKey(key) {
  go(screenTab==='Today' && dayOf(key)===first ? 'Today':'Week',key);
}
function decision(action,key=activeKey,proposal) {
  const before=groceries();
  commit({action,key,proposal},()=>{
    activeKey=key;tripKey='';
    screenTab=dayOf(key)===first && screenTab==='Today'?'Today':'Week';
    showDetail=true;
    delta=listChange(before,groceries());
    render(true);
    if (!thread(key).agreed && delta) notify(delta);
  });
}
function show(next) {
  const top = !next && $('.inner')?.scrollTop;
  const old = document.activeElement;
  const focus = !next && old?.matches(':focus-visible') && old.dataset.do;
  endSelector();
  if(next&&screenTab==='Camera')pauseCamera();
  if (next) modal=next;
  sheet.innerHTML = modals[modal.type]();
  if (!sheet.open) sheet.showModal();
  if(modal.type==='settings'&&pushState&&!pushState.enabled)snoozeAlerts();
  syncKitchen();
  if(modal.type==='pinSelect')chooseOnMap();
  if(modal.type==='tripPick'&&modal.draft.restoreSpot&&book.rev>=home.placeRevision){
    modal.draft.restoreSpot=false;
    const saved=byID(modal.draft.spot);
    if(canVisit(saved)){selectSpot(modal.draft,saved);return}
  }
  reviewNotice();showPending();
  if (top) $('.inner').scrollTop=top;
  if (focus) {
    const buttons = [...sheet.querySelectorAll('button')];
    const same = buttons.find(b=>b.dataset.do===focus && b.dataset.value===old.dataset.value);
    (same || buttons.find(b=>b.dataset.do===focus))?.focus({preventScroll:true});
  }
  if (modal.type==='manual' && next) sheet.querySelector('[name="entry"]').focus();
  if (modal.type==='copy') $('#copyText').select();
  if (modal.type==='stock') updateBalance();
}
function editMeal(key,mode,id) {
  const current = selected(thread(key));
  const dish = id || current?.id;
  const planner=modal?.type==='planner'?modal:null;
  const previous=planner?.selection;
  show({type:'editor',mode,key,planner,name:previous?.name??current?.name??'',v:previous?.v||(dish?variant(dish):null),
    cook:previous?.cook??current?.cook??home.actor,time:previous?.time??current?.time??hours[slotOf(key)]});
}
function plan(date,id) {
  const free = [2,0,1].find(i=>!present(thread(date+'/'+i)));
  show({type:'planner',date,slot:id ? 2 : free ?? 2,id});
}
function updateBalance() {
  if (!$('#balance')) return;
  const {held,bought} = $('#dialogForm').elements;
  const {id,need} = groceries()[modal.id];
  const left=need-Number(held.value)-Number(bought.value);
  $('#balance').textContent = left===0?'All covered':units(id,Math.abs(left))+(left>0?' to buy':' extra');
}
function updateStock(id,values) {
  focusedItem=id;
  const previous=stockFor(id);
  commit({action:'stock',id,stock:values},()=>{
    render();
    notify((values.bought>previous.bought?'Bought ':'Updated ')+foods[id],
      ()=>commit({action:'stock',id,stock:previous}));
  });
}
function editStock(id) {
  focusedItem=id;
  const row=groceries()[id];
  show({type:'stock',id,season:row.assumed?'have':row.bought?'bought':'buy'});
}
function listName() { return listTab==='Tasks'?'tasks':'extras'; }
async function copyList() {
  return copyText(remaining(groceries()).join('\n'),'Remaining groceries');
}
async function copyText(text,label){
  try {
    await navigator.clipboard.writeText(text);
    notify(label+' copied');
  } catch { show({type:'copy',value:text,label:'Copy '+label.toLowerCase()}); }
}
function changeVariant(field,value) {
  const v=modal.v;
  v[field]=field==='eggs'?Number(value):value;
  if (v.base==='beans') {
    v.size='500';
    if (v.top==='tuna') v.top='eggs';
  }
  if(modal.type==='kitchen'){
    modal.id=route(v);
    kitchen.progress[modal.id]??={checked:[],step:0};
    modal.adjust=true;
  }
  show();
}
function handle(action,value,anchor) {
  if(action.startsWith('card-'))return cardAction(action,value);
  if(action.startsWith('k-'))return kitchenAction(action,value);
  if(action.startsWith('calendar-'))return calendarAction(action);
  if(action.startsWith('o-'))return tripAction(action,value,anchor);
  if(action.startsWith('p-'))return placeAction(action,value);
  switch (action) {
    case 'care-task':{
      taskOwner='all';listTab='Tasks';go('Lists');
      const field=$('#quickAdd [name=quick]');
      if(!field.value){field.value=value;listInput(field)}
      field.focus();break;
    }
    case 'tab': if(value==='Places')book.focus=''; if(value==='Lists'){listTab='Groceries';taskOwner='all'} go(value); break;
    case 'day': viewDay(value);break;
    case 'week': go('Week'); break;
    case 'open': openMealKey(value); break;
    case 'read-all': markAll();break;
    case 'updates': openUpdates();break;
    case 'inbox-filter':modal.only=value==='1';show(modal);break;
    case 'retry-alerts':initPush(true);break;
    case 'recipe-notes':openNotes(value.replace('recipe:',''));flush();break;
    case 'older-notes':loadNotes(modal,true);break;
    case 'reload-notes':loadNotes(modal);break;
    case 'settings': show({type:'settings',back:modal?.type==='profile'?'profile':modal?.type==='updates'?'updates':''});initPush();break;
    case 'update': openTarget(value);break;
    case 'enable-alert': setPush('on');break;
    case 'disable-alert': setPush('off');break;
    case 'test-alert': setPush('test');break;
    case 'hide-notice': pendingNotice=null;sheet.querySelector('.sheet-alert')?.remove();$('#nudge').replaceChildren();break;
    case 'review': {
      const current=modal;
      closeSheet();flush();
      if(current?.type==='basket')openBasket();
      else if(current?.type==='editor'&&days.includes(dayOf(current.key)))openMealKey(current.key);
      break;
    }
    case 'keep-text':{
      const field=sheet.querySelector('.stale textarea');
      field.focus();field.select();
      navigator.clipboard?.writeText(field.value).then(()=>{const b=sheet.querySelector('[data-do=keep-text]');if(b)b.textContent='Copied'}).catch(()=>{});
      break;
    }
    case 'basket': openBasket();break;
    case 'pick-product': selectProduct(value);break;
    case 'basket-send': handoffBasket();break;
    case 'match-products': loadBasket(true);break;
    case 'profile': openProfile(); break;
    case 'logout': logout(); break;
    case 'suggest': editMeal(activeKey,'edit',value); break;
    case 'close': dismissSheet(); break;
    case 'plan': plan(value); break;
    case 'schedule': plan(first,value); break;
    case 'sort-recipes':recipeSort=value;if(value==='protein')nutritionOpen=true;render();break;
    case 'nutrition': {
      nutritionOpen=!nutritionOpen;
      const button=$('[data-do="nutrition"]');
      button.setAttribute('aria-pressed',String(nutritionOpen));
      button.setAttribute('aria-expanded',String(nutritionOpen));
      for(const row of document.querySelectorAll('#covers dl'))row.hidden=!nutritionOpen;
      break;
    }
    case 'date': modal.date=value; show(); break;
    case 'slot': modal.slot=Number(value);if(modal.selection)modal.selection.time=hours[modal.slot];show(); break;
    case 'pick-day': editMeal(value,'edit',modal.id); break;
    case 'back-day': {
      const {planner,v,time,cook,name}=modal;
      if(v)planner.selection={v,time,cook,name};
      show(planner);break;
    }
    case 'ask': case 'apart': decision(action,value || activeKey); break;
    case 'choose': case 'edit': case 'time': editMeal(activeKey,action); break;
    case 'remove': show({type:'remove'}); break;
    case 'respond': $('#reply input')?.focus();break;
    case 'pass': case 'cancel': decision(action); break;
    case 'yes': decision('accept'); break;
    case 'switch': modal.last=modal.v; modal.v=null; modal.mode='switch'; show(); break;
    case 'back-editor': modal.v=modal.last; show(); break;
    case 'dish': modal.v=variant(value); show(); break;
    case 'assign': case 'deadline': setTaskOption(action,value);break;
    case 'owner': modal.who=Number(value); show(); break;
    case 'cook': modal.cook=Number(value); show(); break;
    case 'hour': modal.time=value; show(); break;
    case 'eggs': case 'combo': case 'base': case 'top': case 'size': changeVariant(action,value); break;
    case 'who-filter':taskOwner=value;render();break;
    case 'list': listTab=value; go('Lists'); break;
    case 'shopping': listTab='Groceries'; go('Lists'); break;
    case 'bought': {
      const row=groceries()[value];
      if (!row.left && !row.bought) { editStock(value); break; }
      updateStock(value,{held:row.held,bought:row.left?row.bought+row.left:0,assumed:false});
      break;
    }
    case 'stock': editStock(value); break;
    case 'season': modal.season=value; show(); break;
    case 'covered': {
      const fields=$('#dialogForm').elements;
      fields.held.value=Math.max(0,groceries()[modal.id].need-Number(fields.bought.value));
      updateBalance();
      break;
    }
    case 'copy': copyList(); break;
    case 'manual': {
      const index=value===''?null:Number(value);
      const kind=listName();
      const item=home[kind][index];
      if(kind==='tasks'&&item?.id)seenThrough('task:'+item.id,home.revision);
      show({type:'manual',kind,index,due:item?.due||'',who:item?.who ?? home.actor,text:item?.text ?? ''});
      break;
    }
    case 'delete': {
      const {kind,index}=modal;
      const entry=home[kind][index];
      commit({action:'delete',kind,index},()=>{
        render();
        notify('Removed '+entry.text,()=>commit({action:'insert',kind,index,entry}));
      });
      break;
    }
    case 'tick': {
      const kind=listName(), index=Number(value);
      const change={action,kind,index};
      commit(change,()=>{
        render();
        notify(home[kind][index].done?'Checked off':'Reopened',()=>commit(change));
      });
      break;
    }
    case 'undo': if (undo) undo(); notify(); break;
    case 'clear': show({type:'clear'}); break;
  }
}
function submitSheet(form) {
  if(modal.type==='card')return saveCard(form);
  if(modal.type==='notes'){postNote();return}
  if(submitTrip(modal)||submitPlaceForm(modal))return;
  const fields=form.elements;
  switch (modal.type) {
    case 'clear': commit({action:'clear',kind:'tasks'}); break;
    case 'editor': {
      const {key,v,cook}=modal;
      return decision('propose',key,proposedMeal(route(v),fields.time.value,cook,modal.name));
    }
    case 'stock': {
      const {id,season}=modal;
      return updateStock(id,id==='seasoning'
        ? {held:0,bought:season==='bought'?groceries()[id].need:0,assumed:season==='have'}
        : {held:Number(fields.held.value),bought:Number(fields.bought.value),assumed:false});
    }
    case 'manual': {
      const {kind,index,who}=modal;
      const text=fields.entry.value.trim();
      if (!text) return;
      const i=index ?? home[kind].length;
      commit({action:'put',kind,index:i,entry:{text,who,due:fields.due?.value||'',done:home[kind][i]?.done ?? false}});
      break;
    }
    default: closeSheet();
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-do]');
  if (working) return;
  const recipe=event.target.closest('a[data-recipe]');
  if(recipe&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
    event.preventDefault();
    openKitchen(recipe.dataset.recipe,recipe.dataset.step==='true');return;
  }
  if (button) {
    if (button.dataset.do!=='undo') notify();
    handle(button.dataset.do,button.dataset.value,button.dataset.date);
  } else if (event.target===sheet) {
    const box=sheet.getBoundingClientRect();
    if (event.clientY<box.top || event.clientY>box.bottom ||
        event.clientX<box.left || event.clientX>box.right) dismissSheet();
  }
});
document.addEventListener('input',event=>{
  const field=event.target;
  const form=field.form;
  if (!form) return;
  const value=field.value;
  switch(field.name) {
    case 'text':
      drafts[draftKey(activeKey)]=value;
      form.querySelector('button').disabled=!value.trim();
      saveDrafts();
      break;
    case 'quick':listInput(field);break;
    case 'shortNote':drafts[draftKey('place-note:'+book.focus)]=value;saveDrafts();break;
    case 'due':modal.due=value;break;
    case 'entry':
      modal.text=value;
      form.querySelector('.foot button').disabled=!value.trim();
      break;
    case 'mealName':
    case 'time': {
      if(field.name==='mealName')modal.name=value;
      else modal.time=value;
      const m=thread(modal.key);
      const candidate=proposedMeal(route(modal.v),modal.time,modal.cook,modal.name);
      form.querySelector('.foot button').disabled=waitingReview||!candidate.time || candidate.id==='custom'&&!candidate.name || [m.pending,m.agreed].some(a=>sameMeal(a,candidate));
      if($('#cookStart'))$('#cookStart').textContent=candidate.time?'Start at '+startTime(candidate):'';
      form.querySelector('#mealConflict').textContent=overlapHint(dayOf(modal.key),modal.time,modal.key,60);
      for (const b of form.querySelectorAll('[data-do="hour"]')) b.setAttribute('aria-pressed',String(b.dataset.value===modal.time));
      break;
    }
    case 'held': case 'bought': updateBalance(); break;
  }
});
document.addEventListener('submit',event=>{
  event.preventDefault();
  if (working) return;
  const form=event.target;
  if (form.id==='quickAdd')return submitQuick(form);
  if (form.id==='dialogForm') {if(!waitingReview)submitSheet(form);return;}
  if (form.id==='outingReply')return sendTripReply(form);
  if (form.id==='placeReply')return sendPlaceReply(form);
  if (form.id==='placeNote')return saveQuickNote(form);
  if (form.id!=='reply') return;
  const text=form.elements.text.value.trim();
  if (!text) return;
  const key=activeKey;
  commit({action:'reply',key,message:text},()=>{
    if (drafts[draftKey(key)]?.trim()===text) delete drafts[draftKey(key)];
    saveDrafts();
    render();
    $('.compose')?.scrollIntoView({block:'nearest'});
  });
});
window.visualViewport?.addEventListener('resize',()=>{
  document.body.classList.toggle('keyboard-open',innerHeight-window.visualViewport.height>130 && window.visualViewport.scale===1);
});
document.addEventListener('keydown',e=>{
  if(working||e.isComposing||e.defaultPrevented||e.altKey||e.shiftKey)return;
  if(e.metaKey||e.ctrlKey){
    if(e.key==='Enter'&&!sheet.open&&e.target.form?.id==='placeNote'){e.preventDefault();e.target.form.requestSubmit();return}
    if(e.key==='Enter'&&sheet.open&&!e.repeat){
      const submit=sheet.querySelector('button:not([type]),button[type=submit]');
      if(submit&&!submit.disabled){e.preventDefault();submit.click()}
    }
    return;
  }
  if(e.target.matches('input,textarea,select,[contenteditable]'))return;
  if(!sheet.open&&e.key==='/'&&screenTab==='Places'&&$('#placeSearch')){
    e.preventDefault();$('#placeSearch').focus();
  }else if(modal?.type==='kitchen'&&modal.steps&&!e.repeat&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();kitchenAction(e.key==='ArrowLeft'?'k-prev':'k-next');
  }
});
sheet.addEventListener('cancel',e=>{e.preventDefault();dismissSheet();});
tripKey=todayOuting();
render();

enterAlerts();
openFromURL();
wake();
