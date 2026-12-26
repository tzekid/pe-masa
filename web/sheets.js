let modal = null;
const footer = (label,disabled=false) => `<div class="foot"><button class="primary wide" ${disabled?'disabled':''}>${label}</button></div>`;
function dialogBody(title,body,end='',back='') {
  return `<form id="dialogForm" class="modal">
    <div class="modal-head">${back?btn(back,icon('back'),'square','','aria-label="Back"'):''}<h2 id="sheetTitle"${modal?.invite?' tabindex="-1" autofocus':''}>${title}</h2>
      ${modal?.type==='kitchen'&&!modal.steps&&!tasting(modal.id)&&navigator.share?btn('k-share',icon('share'),'square','','aria-label="Share recipe"'):''}
      ${btn('close',icon('close'),'square','','aria-label="Close"')}</div>
    <div class="inner">${body}</div>${end}</form>`;
}
function openProfile(){
  const m={type:'profile'};show(m);
  fetch('/api/calendar',{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null).then(info=>{
    if(modal!==m||info?.actor!==home.actor)return;
    const label=$('#subscription-state');
    if(label)label.textContent=!info.generation?'Set up a private subscription':info.fetched?'Last requested '+updateTime(info.fetched):'Waiting for first request';
  }).catch(()=>{});
}
function profileSheet() {
  const note=pushState?.enabled?'On for this device':ios&&!installed?'Set up Home Screen alerts':'Manage this device';
  const action=(id,key,name,description,mark='')=>btn(id,icon(key)+`<span><b>${name}</b><small ${mark}>${description}</small></span>`+icon('right',17),'setting-link');
  return dialogBody(people[home.actor],
    `<div class="household"><div>${avatar(home.actor)}${avatar(partner())}</div><span>Shared with <b>${people[partner()]}</b><small>Unsent replies stay on this device.</small></span></div>
    ${needsInstall?action('settings','share','Add to Home Screen','Install pe masă and set up alerts'):action('settings','bell','Notifications',note)}
    ${action('calendar-open','calendar','Apple Calendar','Manage your private subscription','id="subscription-state"')}
    ${!installed&&!needsInstall?'<details class="install"><summary>Add pe masă to your Home Screen</summary>'+installGuide()+'</details>':''}
    ${btn('logout','Sign out','plain wide sign-out')}`);
}
function plannerSheet() {
  const {date,slot} = modal;
  const id=modal.selection?route(modal.selection.v):modal.id;
  const dayPick = id ? '<div class="line date-line"><b>'+dayName(date)+'</b><small>'+stamp(date)+'</small></div>'+dateRail(date,'date') : '';
  const pick = group('slot','Meal',slots.map((s,i)=>[i,s]),slot);
  const key = date+'/'+slot;
  const current = thread(key), meal = selected(current);
  const same = meal && id===meal.id;
  const occupied = meal || current.ask || current.apart;
  const currentTitle = meal ? esc(mealName(meal))+' · '+meal.time : current.ask ? 'Open question' : 'Eating separately';
  const actions = id ? btn('pick-day',meal && !same?'Suggest a change':'Set time & details','primary wide',key) :
    btn('pick-day',icon('plus')+'Suggest a meal','primary wide',key)+
    btn('ask',icon('chat')+'Ask '+people[partner()]+' to choose','secondary wide',key)+
    btn('apart','Eating separately','plain wide',key);
  const open = occupied ? btn('open','View '+currentTitle,id?'secondary wide':'primary wide',key) : '';
  const outing=id?'':btn('o-for-day',art('map-art')+'<span>Plan an outing</span>'+icon('right',17),'spot-choice outing-start',date)+
    btn('add-for-day',icon('lists',20)+'Add a task','secondary wide',date);
  return dialogBody(id?esc(id==='custom'?modal.selection.name||'Other meal':recipes[id].name):'Make a plan',dayPick+
    (id?'':kicker(dayName(date)===stamp(date)?stamp(date):dayName(date)+' · '+stamp(date)))+pick+
    (occupied && !id ? open : actions+open)+outing);
}
function dishes() {
  return `<div class="dish-picker">${[...Object.keys(home.book||{}),...defaults].map(id=>btn('dish',
    img(id)+`<span><b>${esc(recipes[id].name)}</b><small>${portion(id)} · ${recipes[id].minutes} min</small></span>`+icon('right',17),'pick',id)).join('')}${btn('dish',icon('edit')+'Other meal','plain wide','custom')}</div>`;
}
function controls(v) {
  if(v.group==='saved')return empty(Object.keys(recipes[v.id]?.needs||{}).length?
    'Matched ingredients go to Groceries when you agree.':'Add ingredients to Groceries from the recipe.');
  if (v.group==='tantuni') return empty('4 beef wraps · 400 g steak, sumac onions and tomatoes');
  if (v.group==='pork') return empty('4 pork neck steaks · 700 g in total');
  if (v.group==='chili') {
    const toppings = [['eggs','Fried eggs'],['brats','Sausages'],['both','Both']];
    if (v.base==='chili') toppings.push(['tuna','Mexican tuna']);
    return group('base','Base',[['chili','Chili con carne'],['beans','Kidney beans']],v.base)
      + group('top','Topping',toppings,v.top,'grid2')
      + (v.base==='chili'?group('size','Tin size',['500','750','800'].map(g=>[g,g+' g']),v.size):empty('500 g drained beans'));
  }
  const combo = v.group==='rice' ? group('combo','In the pan',[
    ['scramble','Rice, eggs & feta'],['egg-rice','Eggs & rice'],['egg-feta','Eggs & feta'],
    ['rice-feta','Rice & feta'],['eggs','Just eggs']
  ],v.combo,'grid2') : '';
  if (v.combo==='rice-feta') return combo+empty('250 g rice · 250 g feta');
  return combo+`<div class="line stepper"><strong>Eggs</strong>
    <div>${btn('eggs',icon('minus',18),'square',v.eggs-1,'aria-label="One less egg"'+(v.eggs===1?' disabled':''))}
    <output>${v.eggs}</output>
    ${btn('eggs',icon('plus',18),'square',v.eggs+1,'aria-label="One more egg"'+(v.eggs===10?' disabled':''))}</div>
    ${btn('eggs',v.eggs===10?'Use 5':'Use 10','plain',v.eggs===10?5:10)}</div>`;
}
function occupied(key){
  const m=thread(key);
  return !!(m.pending||m.agreed||m.apart||m.ask);
}
function editorSheet() {
  const {key,mode,v,time,cook} = modal;
  const m = thread(key);
  if (!v) return dialogBody('Choose a meal',kicker(dateLine(key))+dishes(),'',
    mode==='switch'?'back-editor':modal.planner?'back-day':'');
  const id = route(v);
  const timeOnly = mode==='time';
  const to=modal.to||key, moving=to!==key, taken=moving&&occupied(to);
  const custom=id==='custom';
  const options = timeOnly ? '' : custom ? `<label class="field"><b class="label">What are we having?</b><input name="mealName" required maxlength="80" autocomplete="off" placeholder="Leftovers or sushi" value="${esc(modal.name)}"></label><p class="hint">Add groceries yourself for this meal.</p>` : controls(v);
  const serving = `<label class="line serving"><span>${custom?'Eat at':'Serve at<small id="cookStart">'+(time?'Start at '+startTime({id,time}):'')+'</small>'}</span><input aria-label="Serve at" type="time" name="time" required value="${time}"></label>`;
  const peoplePick = group('cook',custom?'Who’s taking care of it?':'Who cooks?',[...people,'Together'].map((p,i)=>[i,p]),cook);
  const title = timeOnly?m.agreed&&!m.pending?'Change time or day':'Change time':'Meal details';
  const chips = hours[slotOf(key)].split(':').map(Number);
  const times = [-30,0,30,60].map(n=>new Date((chips[0]*60+chips[1]+n)*60000).toISOString().slice(11,16));
  const when =  `<div class="choices times">${times.map(t=>btn('hour',t,'chip',t,'aria-pressed="'+(time===t)+'"')).join('')}</div>`;
  const item = `<div class="chosen">${custom?icon('eat',24):img(id)}<span><b>${custom?timeOnly?esc(modal.name):'Other meal':esc(recipes[id].name)}</b>
    <small>${dateLine(to)}${custom?'':' · '+recipes[id].minutes+' min'}</small></span>
    ${timeOnly?'':btn('switch','Change dish','plain')}</div>`;
  const existing = m.agreed && (moving || !sameMeal(m.agreed,proposedMeal(id,time,cook,modal.name)))
    ? empty('The current plan stays until '+people[partner()]+' agrees.') : '';
  const day = timeOnly&&m.agreed&&!m.pending ? dateRail(dayOf(to),'move')+(taken?empty('There’s already a plan for that meal.'):'') : '';
  const unchanged = taken || !moving&&[m.agreed,m.pending].some(a=>sameMeal(a,proposedMeal(id,time,cook,modal.name)));
  return dialogBody(title,item+options+day+serving+when+conflictLine(to,time)+(timeOnly?'':peoplePick)+existing,
    footer('Suggest to '+people[partner()],unchanged||!time||custom&&!modal.name.trim()),modal.planner?'back-day':'');
}
function removalSheet() {
  const m = thread(activeKey), request = m.pending || m.ask;
  const decline = request?.by === home.actor ? 'Withdraw' : m.agreed ? 'Keep current plan' : 'Pass for now';
  const yes = request ? btn('pass',decline,'primary wide') : btn('cancel','Cancel meal','primary wide');
  const detail = request ? m.agreed?'The agreed meal and groceries will stay the same.':'You can suggest something else later.' :
    'The list will update. Anything you bought stays recorded.';
  return dialogBody(request?'Close this suggestion?':'Cancel this meal?',`<p>${detail}</p>${yes}`+
    (request && m.agreed ? '' : btn('apart','Eating separately','secondary wide')));
}
function stockUnits(id,n){
  return n+' '+(id==='eggs'?(n===1?'egg':'eggs'):id==='lemon'?(n===1?'lemon':'lemons'):'g');
}
function stockSheet() {
  const row = groceries()[modal.id];
  const {id,held,bought,need,assumed,source} = row;
  const sources = source.map(s=>`<p class="hint">${esc(recipes[s.meal.id].name)} · ${(s.key.startsWith('shop:')?'Shopping only':dayName(dayOf(s.key)))} · ${units(id,s.count)}</p>`).join('');
  const unit = id==='eggs'?'eggs':id==='lemon'?'pcs':'g';
  const product = packLink(id);
  const pack=products[id];
  const add=site.rewe&&pack?.amount&&['eggs','g'].includes(pack.unit)?
    btn('add-pack','+1 pack ('+pack.amount+' '+pack.unit+')','chip',pack.amount):'';
  const store = product ? link('https://www.rewe.de/shop/p/'+product[1],'REWE · '+product[0],'product') : '';
  const pending=stockFor(id).check;
  if(id==='seasoning')return dialogBody(foods[id],sources+
    (pending?empty('Saving settles the earlier check.'):'')+
    group('season','Salt and pepper',[['have','At home'],['buy','To buy'],['bought','Bought']],modal.season),footer('Save'));
  const buying=modal.mode==='add';
  const option=(key,text)=>btn('stock-mode',text,'',key,'aria-pressed="'+(modal.mode===key)+'"');
  const modes='<div class="stock-mode" role="group" aria-label="Update groceries">'+
    option('add','Add purchase')+option('count','Count at home')+'</div>';
  const context=(assumed?'Pantry basic':stockUnits(id,held+bought)+' recorded')+(need?' · '+stockUnits(id,need)+' needed':'');
  const note=pending?'<p class="hint" id="countNote">'+(buying?'The earlier check stays open.':'This replaces the saved total and settles earlier checks.')+'</p>':'';
  const basic=!buying&&['sumac','paprika','oil','fryingOil','sunflower'].includes(id)?
    '<label class="line stock-field"><span>Keep as a pantry basic</span><input type="checkbox" name="basic" '+(modal.basic?'checked':'')+'></label>':'';
  const how=unit==='g'?'How much':'How many';
  const field='<label class="line stock-field"><span>'+how+(buying?' did you buy?':' do you have now?')+
    '</span><span><input type="number" step="1" min="'+(buying?1:0)+'" max="'+(buying?99999-bought:199998)+
    '" inputmode="numeric" name="amount" value="'+esc(modal[modal.mode])+'" required> <span>'+unit+'</span></span></label>';
  const tools=buying?(row.left&&(!add||pack.amount!==row.left)?btn('buy-needed','Buy '+stockUnits(id,row.left),'chip'):'')+add:
    (need?btn('covered','Have enough','chip'):'')+btn('stock-empty','None left','chip');
  return dialogBody(foods[id],modes+'<p class="stock-summary">'+context+'</p>'+field+
    '<div class="line pack-tools">'+tools+'</div>'+basic+'<p id="balance" role="status"></p>'+note+
    (assumed&&buying?empty('Adding a purchase starts tracking this item by quantity.'):'')+
    (buying?store:'')+sources,footer(buying?'Add purchase':'Save current count'));
}
function manualSheet() {
  const {kind,index,who,text} = modal;
  const task = kind==='tasks';
  const title = (index===null?'Add':'Edit')+(task?' task':' item');
  const owners=task?group('owner','Assign to',[home.actor,partner(),2].map(w=>[w,w===home.actor?'Me':taskName(w)]),who)+
    group('edit-due','Due date',[[today(),'Today'],[shift(today(),1),'Tomorrow'],['','No date']],modal.due)+
    `<label class="line task-date">Choose date<input type="date" name="due" value="${esc(modal.due||'')}"></label>`+
    (home.tasks[index]?.done?'':group('repeat-task','Repeat',[['','Never'],['daily','Daily'],['weekly','Weekly']],modal.repeat||'')) :'';
  return dialogBody(title,
    `<label class="field"><span class="label">${task?'Task':'Item and amount'}</span>
    <input type="text" required maxlength="120" name="entry" autocomplete="off" placeholder="${task?'Water the plants':'Dog food, 2 cans'}" value="${esc(text)}"></label>`
    +owners+(index!==null?btn('delete','Delete','plain'):''),
    footer(index===null?title:'Save',!text.trim()));
}
const modals = {
  cooking:cookingReview,shopReview,stockReview,
  undoMeal:()=>dialogBody('Restore this meal?',empty('Groceries changed after cooking. Your current quantities will stay as they are. Check what’s left to buy after restoring the meal.'),footer('Restore meal and keep quantities')),
  clearBought:()=>dialogBody('Clear '+home.extras.filter(x=>x.done).length+' bought extras?',empty('Only checked manual items will be cleared. Pantry quantities, shopping requests and open items will stay.'),footer('Clear bought extras')),
  captureRecipe:captureRecipe, draft:draftSheet, dishEdit:dishEditor, cover:coverSheet,
  card:cardSheet,
  discardEdits:()=>dialogBody('Discard your changes?',empty('These edits haven’t been saved.')+
    btn('close','Keep editing','primary wide')+btn('discard-edits','Discard changes','plain wide')),
  removeCard:()=>dialogBody('Remove this recipe?',empty('This removes the recipe and its notes for both of you.')+
    btn('card-confirm','Remove recipe','primary wide',modal.id)+btn('close','Keep editing','plain wide')),
  notes:notesSheet,calendar:calendarSheet,kitchen:kitchenSheet,
  tripPick:chooseTripPlace,tripEdit:inviteEditor,tripStop:confirmOuting,
  viewConfirm:()=>dialogBody('Show this place?',empty(mapNotice)+btn('p-allow-view','Load map','primary wide')),
  mapConfirm:()=>dialogBody('Open the map?',empty(mapNotice)+btn('p-confirm-map','Load map','primary wide'),'','p-cancel-pin'),
  placeEdit:placeEditor,
  locationChange:()=>dialogBody('Update the location?',
    '<p>The address changed. The previous map location is still attached.</p>'+
    btn('p-new-address','Use the new address only','primary wide')+
    btn('p-old-pin','Keep the map location','secondary wide'),'','p-cancel-pin'), placeFilters, pinSelect:pickPinSheet, placeImport:importSheet,
  samePin:()=>dialogBody('At this pin',modal.ids.map(id=>btn('p-view',esc(byID(id).name)+icon('right'),'secondary wide',id)).join('')),
  deletePlace:()=>dialogBody('Delete this place?', '<p>Both of you will lose this place and its replies. This cannot be undone.</p>',footer('Delete for both of us')),
  updates:updateSheet, settings:settingsSheet, basket:basketSheet, profile:profileSheet, planner:plannerSheet, editor:editorSheet, remove:removalSheet,
  stock:stockSheet, manual:manualSheet,
  clear:()=>dialogBody('Clear completed tasks?','<p>Open tasks will stay.</p>',footer('Clear completed tasks')),
  copy:()=>dialogBody(esc(modal.label||'Copy'),'<textarea id="copyText" readonly rows="6">'+esc(modal.value)+'</textarea>',footer('Done'))
};
