function listSummary() {
  const count = remaining(groceries()).length;
  if(purchases.length)return count+' left · '+purchases.length+' waiting to sync';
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
  const info = more.length ? '<small>'+more.join(' · ')+'</small>' : '';
  const count = (left || assumed) ? units(id,left || need)
    : id==='seasoning' ? '' : extra ? units(id,extra)+' extra' : 'Covered';
  const title = `<span><b>${foods[id]}</b>${info}</span><strong>${count}</strong>${icon('right',16)}`;
  const check = assumed ? '' : tick('bought',id,!left, (left?'Buy ':'Review ')+quantity(id,left||need));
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
function focusTask(id){
  const row=$('[data-task="'+CSS.escape(id)+'"]');
  if(!row)return;
  const details=row.closest('details');if(details)details.open=true;
  row.classList.add('highlight-task');
  row.scrollIntoView({block:'center'});
  row.querySelector('.details')?.focus({preventScroll:true});
  seenThrough('task:'+id,home.revision);
}
function manualRow(item,i,kind) {
  const {text,done,who,id,due}=item,task=kind==='tasks';
  const date=task&&due?`<small class="${due<first&&!done?'late':''}">${due<first&&!done?'Overdue · ':''}${esc(planDate(due))}</small>`:'';
  const label = `<span><b>${esc(text)}</b>${date}</span>${task?'<small class="assignee">'+(who===2?icon('house',15):avatar(who))+esc(taskName(who))+'</small>':''}${icon('right',16)}`;
  const mark=task&&id?`data-task="${esc(id)}"`:'';
  return `<li class="list-row ${done?'done':''}" ${mark}>${tick('tick',i,done,text)}${btn('manual',label,'details',i)}${task&&id&&unread('task:'+id)?'<i class="task-dot" aria-label="New"></i>':''}</li>`;
}
function items(title,rows) {
  return rows ? `<section class="list-group"><h2>${title}</h2><ul>${rows}</ul></section>` : '';
}
let taskOwner='all';
const adding={extras:'',tasks:'',who:2,due:''};
function taskOptions(){
  const chip=(action,value,label,selected)=>btn(action,esc(label),'chip',value,'aria-pressed="'+(value===selected)+'"');
  return '<div class="task-options"><div class="choices" role="group" aria-label="Assign to">'+
    [home.actor,partner(),2].map(w=>chip('assign',w,taskName(w),adding.who)).join('')+
    '</div><div class="choices" role="group" aria-label="Due date">'+
    [['','No date'],[first,'Today'],[days[1],'Tomorrow']].map(([d,label])=>chip('deadline',d,label,adding.due)).join('')+'</div></div>';
}
document.addEventListener('focusin',e=>{
  if(e.target.form?.id==='quickAdd'&&e.target.form.dataset.kind==='tasks')e.target.form.classList.add('choosing');
});
function setTaskOption(action,value){
  if(action==='assign')adding.who=Number(value);else adding.due=value;
  for(const b of document.querySelectorAll('#quickAdd [data-do="'+action+'"]'))b.setAttribute('aria-pressed',String(b.dataset.value===value));
}
const linesOf=text=>text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
function quickAdd(kind){
  const task=kind==='tasks',text=adding[kind];
  const field=task?`<input name="quick" maxlength="120" type="text" enterkeyhint="done" value="${esc(text)}" placeholder="Add a task" aria-label="Add a task" autocomplete="off">`:
    `<textarea name="quick" rows="1" autocomplete="off" placeholder="Add an item or paste a list" aria-label="Add groceries, one item per line" enterkeyhint="done">${esc(text)}</textarea>`;
  return `<form id="quickAdd" data-kind="${kind}"><div class="quick-add">${field}
    <button class="primary" aria-label="${task?'Add task':'Add groceries'}" ${text.trim()?'':'disabled'}>${icon('plus',20)}<span></span></button></div>${task?taskOptions():''}</form>`;
}
function listInput(field){
  const f=field.form,raw=field.value;
  adding[f.dataset.kind]=raw;
  const n=linesOf(raw).length;
  f.querySelector('button').disabled=!n;
  f.querySelector('button span').textContent=n>1?n:'';
  if(field.tagName==='TEXTAREA')field.rows=Math.min(Math.max(1,n),4);
}
function submitQuick(form){
  const {kind}=form.dataset,task=kind==='tasks';
  const lines=linesOf(form.elements.quick.value);
  if(!lines.length)return;
  if(lines.length>60||lines.some(s=>[...s].length>120)||lines.length+home[kind].length>500){
    notify(lines.length+home[kind].length>500?'This list holds up to 500 items.':'Use up to 60 lines with 120 characters each.');return;
  }
  const who=adding.who, due=adding.due,raw=adding[kind];
  const change=task?{action:'add-task',kind,entry:{who,due,text:lines[0],done:false}}:{action:'add-groceries',kind,message:lines.join('\n')};
  commit(change,()=>{
    if(adding[kind]===raw){adding[kind]='';form.elements.quick.value='';listInput(form.elements.quick)}
    if(task&&!adding.tasks){
      if(due&&due===adding.due)setTaskOption('deadline','');
      if(!form.contains(document.activeElement))form.classList.remove('choosing');
    }
    if(task&&taskOwner!=='all'&&Number(taskOwner)!==who)taskOwner='all';
    // Keep the real control mounted, including focus and any next item already typed.
    const host=$('.lists');
    if(!host||!form.isConnected)return render();
    const content=document.createElement('template');content.innerHTML=listsView();
    const next=content.content.firstElementChild;
    host.className=next.className;
    host.querySelector('.list-results').replaceWith(next.querySelector('.list-results'));
    host.querySelector('.list-title').replaceWith(next.querySelector('.list-title'));
    if(!task&&lines.length>1)notify('Added '+lines.length+' items');
    if(task)notify(who===2?'Added for either of you':'Assigned to '+display(who));
    paintDots();
  });
}
document.addEventListener('keydown',e=>{
  if(e.target.form?.id==='quickAdd'&&e.target.name==='quick'&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey){
    e.preventDefault();if(!working)submitQuick(e.target.form);
  }
});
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
function completed(title,count,html){
  return count?`<details class="completed"><summary>${title} · ${count}</summary><ul>${html}</ul></details>`:'';
}
function shoppingView(rows,left){
  const all=Object.values(rows);
  const covered=all.filter(x=>!x.left&&!x.assumed);
  const basics=all.filter(x=>x.assumed).map(groceryRow).join('');
  const done=home.extras.filter(x=>x.done).length;
  const extra=home.extras.map((x,i)=>x.done?manualRow(x,i,'extras'):'').join('');
  const sorted=!!(all.length||home.extras.length);
  const controls=`<div class="to-shop"><div class="line">
    ${navigator.share?btn('share-list',icon('share',18)+'Share list',site.rewe?'plain':'secondary')+btn('copy',icon('copy',17),'plain square','','aria-label="Copy remaining groceries"'):btn('copy',icon('copy',17)+'Copy remaining','plain')}
    ${site.rewe?btn('basket',icon('bag',18)+'Shop at REWE','secondary','',purchases.length?'disabled':''):''}
  </div></div>`;
  const emptyList=`<div class="empty-list">${art('market')}
    <h2>${sorted?'All covered':'Your shopping list is empty'}</h2>
    <p>${sorted?'Nothing left to buy.':'Ingredients appear here when you agree on a recipe.'}</p>
    ${sorted&&!site.rewe?'':sorted?link('https://www.rewe.de/shop/checkout/basket','Open REWE','secondary'):btn('tab',icon('recipes',18)+'Choose a recipe','secondary','Recipes')}
  </div>`;
  const detail=all.length?stockDetail(rows[focusedItem]||all.find(x=>x.left)||all[0]):'';
  return `<div class="list-layout ${detail?'has-detail':''}">
    <section class="shopping-list">
      ${left?controls+shoppingGroups(all):purchases.length?'':emptyList}
      ${pendingPurchases()}
      ${completed('Covered & extra',covered.length+done,covered.map(groceryRow).join('')+extra)}
      ${basics?'<details class="basic"><summary>Pantry basics · assumed at home</summary><ul>'+basics+'</ul></details>':''}
    </section>
    ${detail?'<aside class="breakdown">'+detail+'</aside>':''}
  </div>`;
}
function stockDetail(row) {
  const {id,source,need,left,extra,assumed,bought,held} = row;
  const product = packLink(id);
  const example = product ? link('https://www.rewe.de/shop/p/'+product[1],'REWE · '+product[0],'product') : '';
  const meals = source.map(({meal,count,key})=>`<div class="origin">${img(meal.id)}<span><b>${esc(recipes[meal.id].name)}</b><small>${dayName(dayOf(key))} · ${slots[slotOf(key)]}</small></span><b>${units(id,count)}</b></div>`).join('');
  const line = extra ? units(id,extra)+' extra' : assumed ? 'Assumed at home' : left ? units(id,left)+' to buy' : 'Covered';
  const actions = btn('stock',icon('edit',17)+'Adjust quantities','secondary wide',id);
  return `<div class="origin-list"><h2>${foods[id]}</h2><p>${line}</p>${meals}
    ${!need ? empty('No longer needed for a planned meal.') : ''}
    ${held||bought ? empty(units(id,held)+' at home · '+units(id,bought)+' bought') : ''}
    ${actions}${example}</div>`;
}
function tasksView(){
  const showTask=x=>taskOwner==='all'||x.who===Number(taskOwner);
  const rows=done=>home.tasks.map((x,i)=>({x,i})).filter(({x})=>x.done===done&&showTask(x))
    .sort((a,b)=>(a.x.due||'z').localeCompare(b.x.due||'z')).map(({x,i})=>manualRow(x,i,'tasks')).join('');
  const count=owner=>home.tasks.filter(x=>!x.done&&(owner==='all'||owner===x.who)).length;
  const total=home.tasks.filter(x=>x.done&&showTask(x)).length;
  const filters=home.tasks.length?'<div class="owner-filters">'+['all',home.actor,partner(),2].map(v=>
    btn('who-filter',(v==='all'?'All':v===home.actor?'Mine':taskName(v))+' '+count(v),'chip',v,'aria-pressed="'+(String(v)===taskOwner)+'"')).join('')+'</div>':'';
  return `<section class="tasks">${filters}
    ${items('To do',rows(false))||'<div class="empty-list">'+art('notebook')+'<h2>No open tasks</h2>'+(taskOwner==='all'?'':btn('who-filter','See all tasks','plain','all'))+'</div>'}
    ${completed('Done',total,rows(true)+(taskOwner==='all'?btn('clear','Clear completed tasks','plain') : ''))}</section>`;
}
function listsView(){
  const task=listTab==='Tasks',rows=groceries(),left=remaining(rows).length;
  return `<div class="lists ${task||!Object.keys(rows).length?'compact':''}">
    <div class="switcher" role="group" aria-label="Lists">
    ${['Groceries','Tasks'].map(label=>btn('list',label,'',label,'aria-pressed="'+(listTab===label)+'"')).join('')}</div>
    <div class="list-title"><h1 class="display">${task?'Shared tasks':left?left+' to buy':purchases.length?'In your cart':'Groceries'}</h1>
     ${(task?home.tasks.length:left||purchases.length)?art(task?'notebook':'market'):''}</div>
    ${quickAdd(task?'tasks':'extras')}
    <div class="list-results">${task?tasksView():shoppingView(rows,left)}</div>
  </div>`;
}
