function listSummary() {
  const count = remaining(groceries()).length;
  if(purchases.length)return purchases.some(p=>p.review)?'Check your purchases':count+' left · '+purchases.length+' waiting to sync';
  if(stockChecks().length)return (count?count+' to buy · ':'')+'Check what’s left';
  return count ? count+' '+(count===1?'item':'items')+' left to buy this week' : 'Nothing left to buy';
}
function tick(action,value,checked,name) {
  return btn(action,'<span>'+(checked ? icon('check',16) : '')+'</span>','tick',value,
    `role="checkbox" aria-label="${esc(name)}" aria-checked="${checked}"`);
}
function groceryRow(row) {
  const {id,held,bought,assumed,left,need,extra} = row;
  const more = [held && units(id,held)+' at home',
    bought && (id==='seasoning'?'Bought':units(id,bought)+' bought')].filter(Boolean);
  if(left&&row.source.length){
    const {meal,key}=row.source[0];
    const when=key.startsWith('shop:')?'':dayOf(key)===first&&slotOf(key)===2?' tonight':' · '+dayName(dayOf(key));
    more.push(esc(recipes[meal.id].name)+when+(row.source.length>1?' + '+(row.source.length-1):''));
  }
  const info = more.length ? '<small>'+more.join(' · ')+'</small>' : '';
  const count = (left || assumed) ? units(id,left || need)
    : stockFor(id).check?'Check':id==='seasoning' ? '' : extra ? units(id,extra)+' extra' : 'Covered';
  const title = `<span><b>${foods[id]}</b>${info}</span><strong>${count}</strong>${icon('right',16)}`;
  const check=assumed?'':savingItem(id)?savingMark(foods[id]):left?tick('bought',id,false,'Buy '+quantity(id,left)):
    btn('stock',icon('edit',17),'square',id,'aria-label="Adjust '+esc(foods[id])+'"');
  return `<li class="list-row ${left?'':'done'}" data-item="${id}">${check}${btn('stock',title,'details',id)}</li>`;
}
function taskName(who){return who===2?'Either':display(who)}
function openTask(t){
  taskOwner='all';listTab='Tasks';go('Lists');
  const id=t.slice(5);
  const item=home.tasks.find(x=>x.id===id);
  if(!item){
    // A warm push click can precede the matching long poll.
    fetch('/api/state',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(s=>{
      if(!s||screenTab!=='Lists'||listTab!=='Tasks'||sheet.open)return;
      receive(s);
      if(home.tasks.some(x=>x.id===id))focusTask(id);
      else{notify('That task was removed.');seenThrough(t,home.revision)}
    }).catch(()=>notify('Reconnect to open this task.'));
    return;
  }
  focusTask(id);
}
function taskViewport(){
  const view=window.visualViewport, top=view?.offsetTop||0;
  const start=Math.max(top,$('#kitchenBar').getBoundingClientRect().bottom);
  const nav=wide.matches?innerHeight:($('nav').getBoundingClientRect().top||innerHeight);
  const end=Math.min(top+(view?.height||innerHeight),nav);
  return row=>{
    const box=row?.getBoundingClientRect();
    return !!box?.height&&box.top>=start&&box.bottom<=end;
  };
}
function focusTask(id){
  const row=$('[data-task="'+CSS.escape(id)+'"]');
  if(!row)return;
  const details=row.closest('details');if(details)details.open=true;
  row.classList.add('highlight-task');
  if(!taskViewport()(row))row.scrollIntoView({block:'center'});
  row.querySelector('.details')?.focus({preventScroll:true});
  seenThrough('task:'+id,home.revision);
}
function manualRow(item,i,kind) {
  const {text,done,who,id,due}=item,task=kind==='tasks';
  const date=task&&due&&(done||due<first||due>days[1])?`<small class="${due<first&&!done?'late':''}">${esc(planDate(due))}</small>`:'';
  const source=!task&&item.recipe&&recipes[item.recipe]?'<small>'+esc(recipes[item.recipe].name)+'</small>':'';
  const label = `<span><b>${esc(text)}</b>${date}${source}${item.repeat?'<small>Repeats '+item.repeat+'</small>':''}</span>${task?'<small class="assignee">'+(who===2?icon('house',15):avatar(who))+esc(taskName(who))+'</small>':''}${icon('right',16)}`;
  const mark=task&&id?`data-task="${esc(id)}"`:'';
  return `<li class="list-row ${done?'done':''}" ${mark}>${task?taskMark(item,i):savingItem(extraKey(item,i))?savingMark(text):tick('tick',i,done,text)}${btn('manual',label,'details',i)}${task&&id&&unread('task:'+id)?'<i class="task-dot" aria-hidden="true"></i>':''}</li>`;
}
function items(title,rows) {
  return rows ? `<section class="list-group"><h2>${title}</h2><ul>${rows}</ul></section>` : '';
}
let taskOwner='all';
const adding={extras:'',tasks:'',who:home.actor,when:'today',changed:false};
const listKey='pe-masa.list.'+home.actor;
function preferredList(){
  try{return localStorage.getItem(listKey)==='Tasks'?'Tasks':'Groceries'}catch{return 'Groceries'}
}
function chooseList(name){
  try{localStorage.setItem(listKey,name)}catch{}
  listTab=name;go('Lists');
}
function useTaskDefaults(){
  if(adding.changed||adding.tasks)return;
  adding.who=home.taskDefaults?.who??home.actor;
  adding.when=home.taskDefaults?.when||'today';
}
const dueChoices=[['today','Today'],['tomorrow','Tomorrow'],['none','No date']];
function taskOptions(){
  useTaskDefaults();
  const chip=(action,value,label,selected)=>btn(action,esc(label),'chip',value,'aria-pressed="'+(value===selected)+'"');
  return '<div class="task-options"><div class="choices" role="group" aria-label="Assign to">'+
    [home.actor,partner(),2].map(w=>chip('assign',w,w===home.actor?'Me':taskName(w),adding.who)).join('')+
    '</div><div class="choices" role="group" aria-label="Due date">'+
    dueChoices.map(([v,label])=>chip('deadline',v,label,adding.when)).join('')+'</div></div>';
}
function setTaskOption(action,value){
  adding.changed=true;
  if(action==='assign')adding.who=Number(value);else adding.when=value;
  for(const b of document.querySelectorAll('#quickAdd [data-do="'+action+'"]'))b.setAttribute('aria-pressed',String(b.dataset.value===value));
}
const linesOf=text=>text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
function quickAdd(kind){
  const task=kind==='tasks',text=adding[kind],n=linesOf(text).length;
  return `<form id="quickAdd" data-kind="${kind}"><div class="quick-add">
    <textarea name="quick" rows="${Math.max(1,Math.min(n,4))}" autocomplete="off" placeholder="${task?'Add a task':'Add an item or paste a list'}" aria-label="${task?'Add a task, one per line':'Add groceries, one item per line'}" enterkeyhint="done">${esc(text)}</textarea>
    <button class="primary" aria-label="${task?'Add task':'Add groceries'}" ${n?'':'disabled'}>${icon('plus',20)}<span>${n>1?n:''}</span></button></div>${task?taskOptions()+'<span class="sr-only" role="status"></span>':''}</form>`;
}
function listInput(field){
  const f=field.form,raw=field.value;
  adding[f.dataset.kind]=raw;
  const n=linesOf(raw).length;
  f.querySelector('button').disabled=!n;
  f.querySelector('button span').textContent=n>1?n:'';
  field.rows=Math.min(Math.max(1,n),4);
}
function submitQuick(form){
  const {kind}=form.dataset,task=kind==='tasks';
  const unique=new Set(task?[]:home.extras.filter(x=>!x.done).map(x=>x.text.toLocaleLowerCase()));
  const lines=linesOf(form.elements.quick.value).filter(x=>{
    if(task)return true;
    const k=x.toLocaleLowerCase();
    if(unique.has(k))return false;
    unique.add(k);return true;
  });
  if(!lines.length)return notify('Already on your shopping list.');
  if(lines.length>60||lines.some(s=>[...s].length>120)||lines.length+home[kind].length>500){
    notify(lines.length+home[kind].length>500?(!task&&home.extras.some(x=>x.done)?'500 items on this list. Clear bought items to make room.':'This list holds up to 500 items.'):'Use up to 60 lines with 120 characters each.');return;
  }
  const {who,when}=adding,raw=adding[kind];
  const change=task?{action:'add-task',kind,entry:{who,when,text:lines.join('\n')}}:{action:'add-groceries',kind,message:lines.join('\n')};
  commit(change,()=>{
    if(adding[kind]===raw){adding[kind]='';form.elements.quick.value='';listInput(form.elements.quick)}
    if(task&&who===adding.who&&when===adding.when)adding.changed=false;
    const host=$('.lists');
    if(!host||!form.isConnected)return render();
    refreshLists();
    if(!task&&lines.length>1)notify('Added '+lines.length+' items');
    if(task){
      const what=lines.length===1?'Task':lines.length+' tasks';
      const msg=what+' for '+(who===2?'either of you':who===home.actor?'you':taskName(who))+(when==='none'?'':' · '+dueChoices.find(c=>c[0]===when)[1]);
      const id=home.tasks.at(-1)?.id;
      const row=id&&$('[data-task="'+CSS.escape(id)+'"]');
      if(lines.length===1&&taskViewport()(row)){
        notify();
        form.querySelector('[role=status]').textContent=msg;
        row.classList.add('highlight-task');
        setTimeout(()=>row.classList.remove('highlight-task'),1600);
      }else notify(msg,()=>{
        if(!row)taskOwner='all';
        form.elements.quick.blur();render();
        if(id)focusTask(id);
      },'Show');
    }
  });
}
function refreshLists(){
  const host=$('.lists');
  if(!host)return;
  const content=document.createElement('template');content.innerHTML=listsView();
  const next=content.content.firstElementChild;
  host.className=next.className;
  for(const name of ['.list-title','.check-on-tasks','.list-results'])host.querySelector(name).replaceWith(next.querySelector(name));
  paintDots();visibleAlert();
}
// Keep the iPhone keyboard open when choosing an owner, date or another item.
document.addEventListener('mousedown',e=>{
  if(e.target.closest('#quickAdd[data-kind=tasks] button')&&document.activeElement?.name==='quick')e.preventDefault();
});
// The iOS keyboard can report Shift on its blue Done key. Reserve
// Shift+Enter for physical keyboards. A multiline paste stays intact.
function quickReturn(e){
  if(e.target.form?.id!=='quickAdd'||e.target.name!=='quick'||e.isComposing)return;
  const field=e.target;
  if(e.type==='keydown'){
    field.newLine=e.key==='Enter'&&e.shiftKey&&!document.body.classList.contains('keyboard-open');
    if(e.key!=='Enter'||field.newLine)return;
  }else if(!['insertLineBreak','insertParagraph'].includes(e.inputType)||field.newLine)return;
  e.preventDefault();
  if(!working)submitQuick(field.form);
}
document.addEventListener('keydown',quickReturn);
document.addEventListener('beforeinput',quickReturn);
document.addEventListener('keyup',e=>{if(e.target.name==='quick')e.target.newLine=false});
// Keep task writes separate from modal saves. Send one intended state at a
// time and re-find its ID after every response, even if another tab edited it.
const taskWrites=new Map(), taskProblems=new Map();
let ticking=null;
function taskMark(item,i,action='tick'){
  const pending=taskWrites.has(item.id), name=(action==='tick'?'':'Complete ')+item.text;
  const label=name+(unread('task:'+item.id)?' · New':'')+(pending?' · Saving':'');
  if(!pending)return tick(action,i,item.done,label);
  return btn(action,'<span>'+icon('clock',16)+'</span>','tick saving',i,
    'role="checkbox" disabled aria-busy="true" aria-checked="'+!item.done+'" aria-label="'+esc(label)+'"');
}
function retryTask(id){
  const job=taskProblems.get(id);
  if(!job||job.changed)return;
  taskProblems.delete(id);taskWrites.set(id,job);paintTasks();drainTasks();
}
function taskIssues(){
  return [...taskProblems.entries()].map(([id,p])=>'<div class="stale line" role="status"><span>'+esc(p.text)+
    (p.changed?' changed. Check the latest list.':' · Save unconfirmed.')+'</span>'+
    (p.changed?'':btn('task-retry','Retry','plain',id))+btn('task-dismiss','Dismiss','plain',id)+'</div>').join('');
}
function paintTasks(){
  if(sheet.open||working)return;
  if(screenTab==='Lists'&&listTab==='Tasks')refreshLists();
  else if(['Today','Week','Camera'].includes(screenTab)&&!document.activeElement?.matches('input,textarea'))draw();
}
function tickTask(index,withUndo=true){
  const item=home.tasks[index];
  if(!item||taskWrites.has(item.id))return;
  // Old installations could have rows without an ID. The first save gives
  // them one under the original revision, without retrying against an index.
  if(!item.id)return commit({action:'tick',kind:'tasks',index});
  taskProblems.delete(item.id);
  taskWrites.set(item.id,{...item,withUndo});
  paintTasks();drainTasks();
}
function sameTask(a,b){
  return a&&b&&a.id===b.id&&a.text===b.text&&a.who===b.who&&a.due===b.due&&a.repeat===b.repeat;
}
async function drainTasks(){
  if(ticking||working||!taskWrites.size)return;
  let finished;
  ticking=new Promise(done=>finished=done);
  try{
    while(taskWrites.size&&!working){
      const [id,job]=taskWrites.entries().next().value;
      let saved,changed=false;
      try{
        for(let attempt=0;attempt<3;attempt++){
          const base=deferred&&deferred.revision>home.revision?deferred:home;
          const index=base.tasks.findIndex(t=>t.id===id),item=base.tasks[index];
          if(!sameTask(item,job)){changed=true;break}
          if(item.done!==job.done){saved=item;break}
          const res=await postJSON('/api/change',{actor:base.actor,revision:base.revision,kind:'tasks',action:'tick',id,index,expected:job.done,expectedDue:job.due||''});
          if(res.status===401||res.status===403){location.replace('/');return}
          if(!res.ok&&res.status!==409)throw Error();
          const state=await res.json();
          if(state.actor!==home.actor){location.replace('/');return}
          receive(state);
          if(res.ok){saved=state.tasks.find(t=>t.id===id);break}
        }
      }catch{ /* Keep the intended state for an explicit retry. */ }
      taskWrites.delete(id);
      if(!saved)taskProblems.set(id,{...job,changed});
      paintTasks();
      if(sheet.open||working)continue;
      if(!saved){
        if(changed)notify('A task changed. Check Tasks.');
        else notify('Task save unconfirmed',()=>retryTask(id),'Retry',true);
        continue;
      }
      if(!taskWrites.size&&!taskProblems.size)notify(job.repeat?'Next · '+planDate(saved.due):job.done?'Reopened':'Task complete',job.withUndo?()=>{
        const i=home.tasks.findIndex(t=>t.id===id);
        if(!sameTask(home.tasks[i],saved)||home.tasks[i].done!==saved.done){notify('That task has changed.');return}
        if(job.repeat)return commit({action:'put',kind:'tasks',index:i,entry:job},()=>{render();notify('Original date restored')});
        tickTask(i,false);
      }:null);
    }
  }finally{ticking=null;finished();if(!working)wake()}
}
function editDue(value){
  const field=sheet.querySelector('[name=due]');
  modal.due=value;field.value=value;
  for(const b of sheet.querySelectorAll('[data-do=edit-due]'))b.setAttribute('aria-pressed',String(b.dataset.value===value));
}
const aisles=[
 ['Fruit & vegetables',['tomatoes','onion','peppers','mixed_peppers','parsley','lemon']],
 ['Meat & sausages',['beef','pork','sausages']],
 ['Dairy & eggs',['eggs','feta','gouda','parmesan']],
 ['Bread',['lavash']],
 ['Pantry',['chili','beans','rice','spaghetti','tuna','paprika','oil','sunflower','fryingOil','sumac','seasoning','tomato_paste']]
];
function shoppingGroups(all){
  const groups=aisles.map(()=>[]);groups.push([]);
  const put=(ids,html)=>{
    const aisle=aisles.findIndex(([,keys])=>ids.length&&ids.every(id=>keys.includes(id)));
    groups[aisle<0?aisles.length:aisle].push(html);
  };
  for(const row of all)if(row.left&&!inCart(row.id))put([row.id],groceryRow(row));
  home.extras.forEach((item,i)=>{if(!item.done&&!inCart(extraKey(item,i)))put(manualMatch(item.text).choices,manualRow(item,i,'extras'))});
  return groups.map((group,i)=>items(aisles[i]?.[0]||'Other items',group.join(''))).join('');
}
function completed(title,count,html,open=false){
  return count?`<details class="completed" ${open?'open':''}><summary>${title} · ${count}</summary><ul>${html}</ul></details>`:'';
}
function handwrittenItems(){
  return days.flatMap(onDay).map(key=>{
    const a=thread(key).agreed;
    if(!a||a.cooked||a.listed||!personal(a.id))return '';
    const lines=missingLines(a.id);
    if(!lines.length)return '';
    return '<div class="check-purchase"><b>'+esc(mealName(a))+' · '+dayName(dayOf(key))+'</b><p>'+
      esc(lines.join(' · '))+'</p><div>'+btn('list-lines','Add '+lines.length+' to groceries','secondary',key)+btn('have-lines','Have everything','plain',key)+'</div></div>';
  }).join('');
}
function shoppingView(rows,left){
  const all=Object.values(rows);
  const uncertain=all.filter(x=>!x.left&&!x.assumed&&stockFor(x.id).check);
  const covered=all.filter(x=>!x.left&&!x.assumed&&!stockFor(x.id).check);
  const basics=all.filter(x=>x.assumed).map(groceryRow).join('');
  const done=home.extras.filter(x=>x.done).length;
  const extra=home.extras.map((x,i)=>x.done?manualRow(x,i,'extras'):'').join('');
  const changes=days.flatMap(onDay).filter(k=>thread(k).pending&&(thread(k).agreed||thread(k).pending.from));
  const pending=changes.map(k=>btn('open','<span>Proposed for '+soon(dayOf(k))+' · '+esc(mealName(thread(k).pending))+'<small>Groceries stay the same until you agree.</small></span>'+icon('right',16),'pending-plan',k)).join('');
  const handwritten=handwrittenItems();
  const leftovers=covered.length&&!all.some(x=>x.need);
  const sorted=!!(all.length||home.extras.length),check=stockPrompt();
  const copyOnly=left===0&&check&&mayNeed(rows).length?btn('copy',icon('copy',17)+'Copy amounts to check','plain wide'):'';
  const controls=`<div class="to-shop"><div class="line">
    ${navigator.share?btn('share-list',icon('share',18)+'Share list',site.rewe?'plain':'secondary')+btn('copy',icon('copy',17),'plain square','','aria-label="Copy remaining groceries"'):btn('copy',icon('copy',17)+'Copy remaining','plain')}
    ${site.rewe?btn('basket',icon('bag',18)+'Shop at REWE','secondary'):''}
  </div></div>`;
  const emptyList=`<div class="empty-list">${art('market')}
    <h2>${leftovers?'Nothing on the list':sorted?'All covered':'Your shopping list is empty'}</h2>
    <p>${leftovers?'Your saved amounts are below. Tap an ingredient to change what’s left.':sorted?'Nothing left to buy.':'Add ingredients from Recipes or agree on a meal together.'}</p>
    ${leftovers?'':sorted&&!site.rewe?'':sorted?link('https://www.rewe.de/shop/checkout/basket','Open REWE','secondary'):btn('tab',icon('recipes',18)+'Choose a recipe','secondary','Recipes')}
  </div>`;
  const detail=all.length?stockDetail(rows[focusedItem]||all.find(x=>x.left)||all[0]):'';
  return `<div class="list-layout ${detail?'has-detail':''}">
    <section class="shopping-list">
      ${purchaseIssues()}
      ${check}
      ${copyOnly}
      ${handwritten}
      ${pending}
      ${left?controls+shoppingGroups(all):purchases.length||check||handwritten?'':emptyList}
      ${pendingPurchases()}
      ${Object.keys(home.shoppingFor||{}).map(id=>btn('shop-recipe',esc(recipes[id].name)+' · Remove request','plain wide',id)).join('')}
      ${completed('Awaiting a check',uncertain.length,uncertain.map(groceryRow).join(''))}
      ${completed('Covered & extra',covered.length,covered.map(groceryRow).join(''),!!leftovers&&!left)}
      ${completed('Bought extras',done,extra)}
      ${done?btn('clear-bought','Clear bought extras ('+done+')','plain wide','',''+(purchases.length?'disabled':'')):''}
      ${basics?'<details class="basic"><summary>Pantry basics · assumed at home</summary><ul>'+basics+'</ul></details>':''}
    </section>
    ${detail?'<aside class="breakdown">'+detail+'</aside>':''}
  </div>`;
}
function stockDetail(row) {
  const {id,source,need,left,extra,assumed,bought,held} = row;
  const product = packLink(id);
  const example = product ? link('https://www.rewe.de/shop/p/'+product[1],'REWE · '+product[0],'product') : '';
  const amount=n=>id==='eggs'?n+(n===1?' egg':' eggs'):id==='lemon'?n+(n===1?' lemon':' lemons'):units(id,n);
  const meals = source.map(({meal,count,key})=>`<div class="origin">${img(meal.id)}<span><b>${esc(recipes[meal.id].name)}</b><small>${key.startsWith('shop:')?'Shopping only':dayName(dayOf(key))+' · '+slots[slotOf(key)]}</small></span><b>${amount(count)}</b></div>`).join('');
  const line = stockFor(id).check?'Check how much is left':extra ? units(id,extra)+' extra' : assumed ? 'Assumed at home' : left ? units(id,left)+' to buy' : 'Covered';
  const actions = stockFor(id).check ? btn('check-stock','Check amounts','secondary wide') : btn('stock',icon('edit',17)+'Adjust quantities','secondary wide',id);
  return `<div class="origin-list"><h2>${foods[id]}</h2><p>${line}</p>${meals}
    ${!need ? empty('No longer needed for a planned meal.') : ''}
    ${held||bought ? empty(amount(held)+' at home · '+amount(bought)+' bought') : ''}
    ${actions}${example}</div>`;
}
function tasksView(){
  const showTask=x=>taskOwner==='all'||x.who===Number(taskOwner);
  const groups=['Overdue','Today','Tomorrow','Later','No date','Done'].map(()=>[]);
  home.tasks.forEach((t,i)=>{
    if(!showTask(t))return;
    const d=t.due;
    groups[t.done?5:!d?4:d<first?0:d===first?1:d===days[1]?2:3].push({t,i});
  });
  const rows=group=>group.sort((a,b)=>(a.t.due||'').localeCompare(b.t.due||'')||b.i-a.i)
    .map(({t,i})=>manualRow(t,i,'tasks')).join('');
  const open=['Overdue','Today','Tomorrow','Later','No date'].map((name,i)=>items(name,rows(groups[i]))).join('');
  const clear=taskOwner==='all'?btn('clear','Clear completed tasks','plain'):'';
  return `<section class="tasks">${taskIssues()}
    ${open||'<div class="empty-list">'+art('notebook')+'<h2>No open tasks</h2>'+(taskOwner==='all'?'':btn('who-filter','See all tasks','plain','all'))+'</div>'}
    ${completed('Done',groups[5].length,rows(groups[5])+clear)}</section>`;
}
function taskFilter(){
  if(!home.tasks.length&&taskOwner==='all')return '';
  const options=['all',home.actor,partner(),2].map(w=>{
    const count=home.tasks.filter(t=>!t.done&&(w==='all'||w===t.who)).length;
    const name=w==='all'?'All':w===home.actor?'Mine':taskName(w);
    return `<option value="${w}" ${String(w)===taskOwner?'selected':''}>${esc(name)} · ${count}</option>`;
  });
  return `<label class="task-filter"><select name="taskFilter" aria-label="Show tasks for">${options}</select>${icon('down',15)}</label>`;
}
document.addEventListener('change',e=>{
  if(e.target.name!=='taskFilter')return;
  taskOwner=e.target.value;refreshLists();$('[name=taskFilter]')?.focus({preventScroll:true});
});
function listsView(){
  const task=listTab==='Tasks',rows=task?{}:groceries(),left=remaining(rows).length;
  return `<div class="lists ${task||!Object.keys(rows).length?'compact':''}">
    <div class="switcher" role="group" aria-label="Lists">
    ${['Groceries','Tasks'].map(label=>btn('list',label,'',label,'aria-pressed="'+(listTab===label)+'"')).join('')}</div>
    <div class="list-title"><h1 class="display">${task?'Shared tasks':left?left+' to buy':purchases.some(p=>p.review)?'Check purchases':purchases.length?'In your cart':'Groceries'}</h1>
     ${task?taskFilter():left||purchases.length?art('market'):''}</div>
    <div class="check-on-tasks">${task?stockPrompt(true):''}</div>
    ${quickAdd(task?'tasks':'extras')}
    <div class="list-results">${task?tasksView():shoppingView(rows,left)}</div>
  </div>`;
}
