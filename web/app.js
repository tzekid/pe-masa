const wide=matchMedia('(min-width:740px)');
wide.addEventListener('change',()=>{
  draw();
  if(modal?.type==='kitchen'&&modal.steps)show();
});
let activeKey = priority(first);
let screenTab = 'Today', listTab = 'Groceries', showDetail = false;
let delta = '', focusedItem = null;
let undo = null, noticeTimer, retainUndo=false;
function notify(text='',revert=null,label='Undo',keepOnChange=false) {
  clearTimeout(noticeTimer);
  undo=revert;retainUndo=keepOnChange;
  $('#status').innerHTML = esc(text)+(undo?btn('undo',label):'');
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
    if(finishPush())return;
    if(pendingNotice){const u=pendingNotice;pendingNotice=null;if(unread(u.target))showNotice(u)}
    if(repaintAfterSheet || (screenTab==='Places'&&!tripKey&&book.dirty))draw();
    else if(screenTab==='Places'&&book.rev<home.placeRevision&&!book.error)loadPlaces();
    visibleAlert();
  });
}
function dismissSheet(){
  if(working||editingDraft)return;
  const type=modal?.type;
  if((type==='card'&&changedCard())||
     (type==='dishEdit'&&modal.originalDish!==JSON.stringify(modal.dish))||
     (type==='placeEdit'&&modal.originalPlace!==placeFields(modal))){
    if(type==='card')rememberCard();
    show({type:'discardEdits',parent:modal});return;
  }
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
  hideOffer();pushTarget='';pendingRev=0;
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
  if(tab==='Recipes')fetchDrafts();
}
function openMealKey(key) {
  go(screenTab==='Today' && dayOf(key)===first ? 'Today':'Week',key);
}
function decision(action,key=activeKey,proposal) {
  const before=groceries(), prior=thread(key).agreed;
  commit({action,key,proposal},()=>{
    activeKey=key;tripKey='';
    screenTab=dayOf(key)===first && screenTab==='Today'?'Today':'Week';
    showDetail=true;
    delta=listChange(before,groceries());
    render(true);
    if(action==='accept'){
      const batch=home.revision;
      notify(slots[slotOf(key)]+' agreed',()=>commit({action:'reopen',key,batch},()=>{
        delta='';render();notify('Suggestion reopened for both of you');
      }),'Undo',true);
    }else if(action==='cancel'&&prior)notify(slots[slotOf(key)]+' cancelled',()=>{
      if(selected(thread(key))||!days.includes(dayOf(key)))return notify('Check the latest plan.');
      show({type:'editor',mode:'edit',key,name:prior.name||'',v:variant(prior.id),time:prior.time,cook:prior.cook});
    },'Propose again');
    else if (!thread(key).agreed && delta) notify(delta);
  });
}
function show(next) {
  const top = !next && $('.inner')?.scrollTop;
  const old = document.activeElement;
  const focus = !next && old?.matches(':focus-visible') && old.dataset.do;
  endSelector();
  if(next&&screenTab==='Camera')pauseCamera();
  if (next) modal=next;
  sheet.classList.toggle('pull-sheet',['kitchen','notes','profile','updates'].includes(modal.type));
  sheet.innerHTML = modals[modal.type]();
  if (!sheet.open) sheet.showModal();
  if(next&&['captureRecipe','draft','dishEdit','cover','kitchen','manual','placeEdit','stockReview'].includes(modal.type)){
    const title=$('#sheetTitle');title.tabIndex=-1;title.focus({preventScroll:true});
  }
  if(modal.type==='settings'&&pushState&&!pushState.enabled)snoozeAlerts();
  syncKitchen();
  if(modal.type==='kitchen')refreshTimerButtons();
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
  if(modal.type==='manual'&&next&&(modal.kind!=='tasks'||modal.index===null))sheet.querySelector('[name="entry"]').focus();
  if(modal.type==='card'&&modal.form){
    const fields=$('#dialogForm').elements;
    for(const [name,value] of Object.entries(modal.form))fields.namedItem(name).value=value;
    $('.inner').scrollTop=modal.scroll;
    (fields.namedItem(modal.field)||sheet.querySelector('[data-do=card-remove]'))?.focus({preventScroll:true});
  }
  if (modal.type==='copy') $('#copyText').select();
  if (modal.type==='stock') updateBalance();
  if ($('#dinnerPreview'))previewDinners();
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
  const free = [2,0,1].find(i=>(date!==first||hours[i]>=clock())&&!present(thread(date+'/'+i)));
  show({type:'planner',date,slot:id ? 2 : free ?? 2,id});
}
function updateBalance() {
  if(!$('#balance'))return;
  const {amount,basic}=$('#dialogForm').elements;
  const {id,need}=groceries()[modal.id];
  const add=modal.mode==='add', submit=$('#dialogForm .foot .primary');
  amount.disabled=!!basic?.checked;
  submit.disabled=waitingReview||!amount.validity.valid;
  const n=amount.valueAsNumber, total=n+(add?onHand(id):0);
  const left=need-total;
  submit.textContent=add?(amount.validity.valid?'Add '+stockUnits(id,n):'Add purchase'):
    basic?.checked?'Keep as a pantry basic':'Save current count';
  $('#balance').textContent=basic?.checked?'Always treated as in stock.':
    !amount.validity.valid?(amount.value?'Enter a whole number from '+amount.min+' to '+amount.max+'.':add?'Enter just what you bought.':'Enter the total you have now.'):
    (add&&stockFor(id).check?'Up to ':'')+stockUnits(id,total)+(add?' after purchase':' at home')+
      (!need?'':left===0?' · All covered':' · '+units(id,Math.abs(left))+(left>0?' to buy':' extra'));
}
function updateStock(id,values) {
  focusedItem=id;
  const previous=stockFor(id);
  const recount=!!previous.check;
  commit({action:'stock',id,stock:values,recount,day:home.stockDay},()=>{
    const batch=home.revision;
    render();
    notify('Updated '+foods[id],recount?()=>restoreStock(batch):()=>undoPurchase(id,previous,values),'Undo',true);
  });
}
function editStock(id) {
  if(purchases.some(p=>p.key===id))return notify('Sync this purchase before changing it.');
  if(wide.matches)repaintAfterSheet=true;
  focusedItem=id;
  const row=groceries()[id];
  show({type:'stock',id,mode:row.left?'add':'count',add:'',count:onHand(id),basic:row.assumed,
    season:row.assumed?'have':row.bought?'bought':'buy'});
}
function listName() { return listTab==='Tasks'?'tasks':'extras'; }
async function copyList() {
  return copyText(shoppingText(),'Remaining groceries');
}
async function shareText(text,url){
  if(!text)return;
  try{await navigator.share(url?{text,url}:{text})}
  catch(error){
    if(error.name!=='AbortError')show({type:'copy',value:[text,url].filter(Boolean).join('\n'),label:'Copy to share'});
  }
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
function handle(action,value,anchor,rev) {
  if(action.startsWith('draft-'))return draftAction(action.slice(6),value);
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
    case 'tab': if(value==='Places')book.focus=''; if(value==='Lists')listTab=purchases.length?'Groceries':preferredList(); go(value); break;
    case 'meal-used': modal.key=value;show();break;
    case 'finish-only': if(!waitingReview&&!purchases.length)submitCooking(null,true);break;
    case 'toggle-dinners': {
      const boxes=[...sheet.querySelectorAll('.dinner-row input')];
      const check=!boxes.some(box=>box.checked);
      boxes.forEach(box=>box.checked=check);
      previewDinners();break;
    }
    case 'check-stock':return openStockReview(value);
    case 'still-have': {
      const field=$('#dialogForm').elements.namedItem(value);
      field.value=field.max;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      break;
    }
    case 'keep-stock':return saveStockReview(null);
    case 'cooked-now':
      if(kitchen.timers.some(t=>t.id===value))return notify('Stop or dismiss the recipe timer first.');
      return reviewCooking(value,activeKey);
    case 'uncook': undoCooking(value);break;
    case 'clear-bought': show({type:'clearBought'});break;
    case 'shop-recipe': show({type:'shopReview',id:value,parent:modal});break;
    case 'pin-recipe': commit({action:'favourite',id:value,enabled:!home.favourites?.[value]},()=>{repaintAfterSheet=true;show()});break;
    case 'discard-edits':closeSheet();break;
    case 'show-invite': show({type:'settings',invite:true});break;
    case 'later-invite': snoozeAlerts();break;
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
    case 'settings': openSettings();break;
    case 'update': openTarget(value,rev);break;
    case 'enable-alert': setPush('on');break;
    case 'disable-alert': setPush('off');break;
    case 'test-alert': setPush('test');break;
    case 'hide-notice': pendingNotice=null;sheet.querySelector('.sheet-alert')?.remove();$('#nudge').replaceChildren();break;
    case 'review': {
      const current=modal;
      closeSheet();flush();
      if(current?.type==='basket')openBasket();
      else if(current?.type==='stockReview'&&!current.id&&stockChecks().length)openStockReview();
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
    case 'move': modal.to=value+modal.key.slice(10);show();break;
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
    case 'edit-due':editDue(value);break;
    case 'add-for-day':show({type:'manual',kind:'tasks',index:null,who:home.actor,due:value,text:'',parent:modal});break;
    case 'task-retry':notify();retryTask(value);break;
    case 'task-dismiss':taskProblems.delete(value);paintTasks();break;
    case 'repeat-task':modal.repeat=value;show();break;
    case 'task-tick':tickTask(Number(value));break;
    case 'owner': modal.who=Number(value); show(); break;
    case 'cook': modal.cook=Number(value); show(); break;
    case 'hour': modal.time=value; show(); break;
    case 'eggs': case 'combo': case 'base': case 'top': case 'size': changeVariant(action,value); break;
    case 'who-filter':taskOwner=value;render();break;
    case 'list': chooseList(value); break;
    case 'shopping': listTab='Groceries'; go('Lists'); break;
    case 'bought': {
      const row=groceries()[value];
      if(!row)return;
      if(row.left)return buyStock(row);
      editStock(value);
      break;
    }
    case 'stock': editStock(value); break;
    case 'season': modal.season=value; show(); break;
    case 'have-lines': {
      const change={action:'have-ingredients',kind:'extras',meal:value,sequence:thread(value).agreed.calendar.sequence};
      return commit({...change,listed:true},()=>{
        render();notify('Ingredients already at home',()=>commit({...change,listed:false}),'Undo',true);
      });
    }
    case 'list-lines':
      return addRecipeLines(thread(value).agreed.id,value,()=>{render();notify('Added recipe ingredients')});
    case 'stock-mode': {
      if(waitingReview||value===modal.mode)break;
      const fields=$('#dialogForm').elements;
      modal[modal.mode]=fields.amount.value;
      if(fields.basic)modal.basic=fields.basic.checked;
      modal.mode=value;
      show();break;
    }
    case 'stock-empty': case 'covered': case 'buy-needed': case 'add-pack': {
      const fields=$('#dialogForm').elements,row=groceries()[modal.id];
      if(fields.basic)fields.basic.checked=false;
      fields.amount.value=action==='stock-empty'?0:action==='covered'?row.need:
        action==='buy-needed'?row.left:Number(fields.amount.value)+Number(value);
      updateBalance();break;
    }
    case 'copy': copyList(); break;
    case 'share-list': shareText(shoppingText());break;
    case 'add-buy': addPurchase(value);break;
    case 'cancel-buy': cancelBuy(value);break;
    case 'dismiss-changes': changedItems.clear();redrawCart();break;
    case 'manual': {
      const index=value===''?null:Number(value);
      const kind=listName();
      const item=home[kind][index];
      if(kind==='tasks'&&item?.id)seenThrough('task:'+item.id,home.revision);
      show({type:'manual',kind,index,due:item?.due||'',repeat:item?.repeat,who:item?.who ?? home.actor,text:item?.text ?? ''});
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
      if(kind==='tasks')return tickTask(index);
      if(kind==='extras'&&!home.extras[index].done)return buyExtra(home.extras[index],index);
      const change={action,kind,index};
      commit(change,()=>{
        render();
        notify(home[kind][index].done?'Checked off':'Reopened',()=>commit(change));
      });
      break;
    }
    case 'undo': {const revert=undo;notify();if(revert)revert();break}
    case 'clear': show({type:'clear'}); break;
  }
}
function submitSheet(form) {
  if(['captureRecipe','draft','dishEdit','cover'].includes(modal.type))return submitDraft(form);
  if(modal.type==='card')return saveCard(form);
  if(modal.type==='notes'){postNote();return}
  if(submitTrip(modal)||submitPlaceForm(modal))return;
  const fields=form.elements;
  switch (modal.type) {
    case 'clearBought': return clearBought();
    case 'shopReview': return submitShop();
    case 'stockReview': return saveStockReview(fields);
    case 'cooking': return submitCooking(fields);
    case 'undoMeal':return undoCooking(modal.key,true);
    case 'clear': commit({action:'clear',kind:'tasks'}); break;
    case 'editor': {
      const {key,v,cook,to=key}=modal,meal=proposedMeal(route(v),fields.time.value,cook,modal.name);
      return decision('propose',to,to===key?meal:{...meal,from:key});
    }
    case 'stock': {
      const {id,season,mode}=modal;
      const row=groceries()[id];
      if(id==='seasoning')return updateStock(id,{held:0,bought:season==='bought'?row.need:0,assumed:season==='have'});
      const n=fields.amount.valueAsNumber;
      if(mode==='add'){
        closeSheet();
        return buyStock(row,n);
      }
      const assumed=!!fields.basic?.checked,total=assumed?0:n;
      return updateStock(id,{held:Math.min(99999,total),bought:Math.max(0,total-99999),assumed});
    }
    case 'manual': {
      const {kind,index,who}=modal;
      const text=fields.entry.value.trim();
      if (!text) return;
      const i=index ?? home[kind].length;
      commit({action:'put',kind,index:i,entry:{text,who,due:fields.due?.value||'',repeat:modal.repeat||'',done:home[kind][i]?.done ?? false}});
      break;
    }
    default: closeSheet();
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-do]');
  if (working||editingDraft) return;
  const recipe=event.target.closest('a[data-recipe]');
  if(recipe&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){
    event.preventDefault();
    openKitchen(recipe.dataset.recipe,recipe.dataset.step==='true');return;
  }
  if (button) {
    if (button.dataset.do!=='undo') notify();
    handle(button.dataset.do,button.dataset.value,button.dataset.date,Number(button.dataset.rev)||0);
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
    case 'due':editDue(value);break;
    case 'entry':
      modal.text=value;
      form.querySelector('.foot button').disabled=!value.trim();
      break;
    case 'mealName':
    case 'time': {
      if(field.name==='mealName')modal.name=value;
      else modal.time=value;
      const m=thread(modal.key);
      const target=modal.to||modal.key;
      const candidate=proposedMeal(route(modal.v),modal.time,modal.cook,modal.name);
      form.querySelector('.foot button').disabled=waitingReview||!candidate.time || candidate.id==='custom'&&!candidate.name || (target===modal.key?[m.pending,m.agreed].some(a=>sameMeal(a,candidate)):occupied(target));
      if($('#cookStart'))$('#cookStart').textContent=candidate.time?'Start at '+startTime(candidate):'';
      form.querySelector('#mealConflict').textContent=overlapHint(dayOf(target),modal.time,target,60);
      for (const b of form.querySelectorAll('[data-do="hour"]')) b.setAttribute('aria-pressed',String(b.dataset.value===modal.time));
      break;
    }
    case 'amount': case 'basic': if(modal?.type==='stock')updateBalance(); break;
  }
});
document.addEventListener('submit',event=>{
  event.preventDefault();
  if (working||editingDraft) return;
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
// iPhone's software keyboard can pan the visual viewport without resizing
// the layout viewport. Keep the dialog's actions inside the visible rectangle.
function fitKeyboard(){
  const view=window.visualViewport;
  // Standalone WebKit subtracts the pan from innerHeight as the page
  // moves. The layout viewport still describes the full sheet.
  const layout=document.documentElement.clientHeight;
  const typing=view&&view.scale===1&&layout-view.height>125;
  document.body.classList.toggle('keyboard-open',!!typing);
  if(typing){
    document.body.style.setProperty('--view-top',view.offsetTop+'px');
    sheet.style.setProperty('--visible',view.height+'px');
    sheet.style.setProperty('--covered',Math.max(0,layout-view.height-view.offsetTop)+'px');
  }
}
window.visualViewport?.addEventListener('resize',fitKeyboard);
window.visualViewport?.addEventListener('scroll',fitKeyboard);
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
// Only reading sheets can be pulled away. Leave form fields, maps, text
// selection and iPhone edge gestures to the browser.
let pull;
sheet.addEventListener('pointerdown',e=>{
  if(wide.matches||working||!e.isPrimary||e.pointerType!=='touch'||e.target.closest('button,a,input,textarea')||
     e.clientX<22||e.clientX>innerWidth-22||getSelection()?.type==='Range')return;
  const step=e.target.closest('.instruction');
  if(!step&&!e.target.closest('.pull-sheet .modal-head'))return;
  pull={owner:modal,id:e.pointerId,x:e.clientX,y:e.clientY,step};
  sheet.setPointerCapture(e.pointerId);
});
sheet.addEventListener('pointermove',e=>{
  if(!pull||pull.id!==e.pointerId||pull.owner!==modal||pull.step)return;
  sheet.style.transform='translateY('+Math.max(0,e.clientY-pull.y)+'px)';
});
function releasePull(e){
  if(!pull||pull.id!==e.pointerId)return;
  const {x,y,owner,step}=pull;
  pull=null;
  sheet.style.transform='';
  if(owner!==modal||working||e.type!=='pointerup')return;
  const dx=e.clientX-x,dy=e.clientY-y;
  if(step){
    if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.6)kitchenAction(dx<0?'k-next':'k-prev');
  }else if(dy>72&&dy>Math.abs(dx))dismissSheet();
}
for(const name of ['pointerup','pointercancel','lostpointercapture'])sheet.addEventListener(name,releasePull);
sheet.addEventListener('cancel',e=>{e.preventDefault();dismissSheet();});
tripKey=todayOuting();
// Recovery also works when Lock Screen alerts are turned off.
let workerRegistration;
function registerWorker(){
  return workerRegistration??=navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'})
    .catch(error=>{workerRegistration=null;throw error});
}
if('serviceWorker' in navigator)registerWorker().catch(()=>{});
scheduleDraftPoll();
if(purchases.length&&!location.hash){screenTab='Lists';listTab='Groceries';tripKey=''}
render();

enterAlerts();
openFromURL();
const firstPanel=screenTab==='Camera'?$('#deco-panel'):$('#view');
if(document.querySelector('nav button')&&firstPanel.childElementCount)$('#starting')?.remove();
wake();
