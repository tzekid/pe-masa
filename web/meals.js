function agendaRow(key) {
  const m=thread(key),meal=m.agreed||m.pending,request=m.pending||m.ask;
  const title=meal?mealName(meal):m.ask?'Open question':m.apart?'Eating separately':'Conversation';
  const next=request ? (request.by===home.actor?'Waiting':'Reply') : '';
  const subtitle=[slots[slotOf(key)],meal?.time,m.agreed&&m.pending?'Change proposed':meal&&responsible(meal),next].filter(Boolean).join(' · ');
  return btn('open', (meal && meal.id!=='custom' ? img(meal.id) : icon(meal?'eat':'chat',23)) +
    `<span><b>${esc(title)}</b><small>${esc(subtitle)}</small></span>`+icon('right',17),
    'agenda-row'+(key===activeKey&&!tripKey ? ' current':''),key);
}
function agenda() {
  const nextOpen = days.find(date=>onDay(date).length<3);
  const section = date => {
    const keys = onDay(date);
    const label = dayName(date);
    const detail = date===first || date===days[1] ? ' · '+stamp(date) : '';
    const weekday = new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'});
    const title = `<span class="day-name"><span class="day-number">${Number(date.slice(8))}<small>${stamp(date).split(' ').at(-1)}</small></span><span>${detail?label:weekday}</span></span>`;
    const add = `<span class="plus">${icon('plus',18)}${date===nextOpen?'Plan':''}</span>`;
    const row=btn('plan',title+' '+add,'add-day',date,`aria-label="${label}${detail} Plan a meal or outing"`);
    const entries=keys.map(key=>({time:(thread(key).agreed||thread(key).pending)?.time||hours[slotOf(key)],html:agendaRow(key)}));
    for(const {o,p,time} of onOutingDay(date))entries.push({time,html:tripRow(o,p)});
    entries.sort((a,b)=>a.time.localeCompare(b.time));
    const tasks=dueTasks(date);
    if(tasks)entries.push({html:tasks});
    return `<section class="day ${date===first?'today':''}"><h2 class="date-head">${row}</h2>${entries.map(i=>i.html).join('')}</section>`;
  };
  return `<aside class="agenda" aria-label="Weekly plans"><div class="week-title"><h1 class="display">Our week</h1>${wide.matches?'':btn('tab','Today','plain','Today')}${btn('calendar-open',icon('calendar',19)+'Sync','plain','','aria-label="Sync with Apple Calendar"')}</div>${wide.matches?'':replyQueue('')}${days.map(section).join('')}${upcomingDays()}</aside>`;
}
function chat(key) {
  const messages = thread(key).chat;
  const renderMessage = message => {
    if (message.event) return `<p class="event">${esc(message.event)}</p>`;
    const {by,text,at} = message;
    return `<div class="message ${by===home.actor?'mine':''}"><small>${display(by)} · ${at}</small><p>${esc(text)}</p></div>`;
  };
  const earlier = messages.length>3 ? `<details><summary>Earlier replies (${messages.length-3})</summary>
    <div class="thread">${messages.slice(0,-3).map(renderMessage).join('')}</div></details>` : '';
  const history = messages.length && messages.every(m=>m.event)
    ? '<details><summary>Plan history</summary><div class="thread">'+messages.slice().reverse().map(renderMessage).join('')+'</div></details>'
    : earlier + messages.slice(-3).map(renderMessage).join('');
  const draft = drafts[draftKey(key)] || '';
  const label = messages.length||thread(key).ask||selected(thread(key))?'Reply about '+slots[slotOf(key)].toLowerCase():'Message '+people[partner()]+' about '+slots[slotOf(key)].toLowerCase();
  return `<section class="chat" aria-label="${slots[slotOf(key)]} conversation">
    ${history ? '<div class="thread">'+history+'</div>' : ''}
    <form id="reply" class="compose"><input aria-label="${label}" name="text" autocomplete="off" maxlength="500" required placeholder="${label}…" value="${esc(draft)}" enterkeyhint="send">
      <button aria-label="Send reply" ${draft.trim()?'':'disabled'}>${icon('send',21)}</button></form></section>`;
}
function dateLine(key,meal) {
  const when = dayOf(key)===first && slotOf(key)===2 ? 'Tonight' : dayName(dayOf(key))+' · '+slots[slotOf(key)];
  return when + (meal ? ' at '+meal.time : '');
}
function requestTitle(key,meal) {
  const name = esc(mealName(meal));
  if (dayOf(key) === first && slotOf(key) === 2) return name+' tonight?';
  return name+' for '+slots[slotOf(key)].toLowerCase()+'?';
}
function changeLinks(m) {
  const own = m.pending?.by === home.actor;
  const reject = m.pending ? own?'Withdraw':m.agreed?'Keep '+m.agreed.time:'Pass' : 'Cancel';
  return `<div class="minor">${btn('time',m.agreed&&!m.pending?'Time or day':'Change time')}${btn('edit','Edit meal')}${btn('remove',reject)}</div>`;
}
function beforeChange(m) {
  if (!m.pending || !m.agreed) return '';
  const a = m.agreed;
  return `<div class="prior"><span><small>Still agreed</small>${esc(mealName(a))} · ${a.id==='custom'?'':portion(a.id)+' · '}${a.time} · ${responsible(a)}</span>${a.id==='custom'?'':cookbook(a.id)}</div>`;
}
function differences(p,a){
  if(!a)return [];
  const out=[];
  if(mealName(a)!==mealName(p))out.push(['Dish',mealName(a),mealName(p)]);
  if(a.id!=='custom'&&p.id!=='custom'&&portion(a.id)!==portion(p.id))out.push(['Amount',portion(a.id),portion(p.id)]);
  if(a.time!==p.time)out.push(['Time',a.time,p.time]);
  if(a.cook!==p.cook)out.push([p.id==='custom'?'Who':'Cook',display(a.cook),display(p.cook)]);
  return out;
}
function proposalWords(key,p,previous){
  const diff=differences(p,previous);
  const own=p.by===home.actor;
  const first=diff[0]?.[0];
  const who=p.cook===home.actor;
  const dinner=slotOf(key)===2&&dayOf(key)===today();
  const when=dinner?' tonight':'';
  let title=requestTitle(key,p),accept='Yes, '+p.time;
  if(diff.length>1){
    title='Change '+slots[slotOf(key)].toLowerCase()+'?';
    accept='Yes to changes';
  } else if(p.cook===2&&(!first||first==='Cook')){
    title='Cook together'+when+'?';
    accept='Yes, let’s cook';
  } else if(first==='Cook'||(!previous&&p.cook!==p.by)){
    title=who?'Can you cook'+when+'?':people[p.by]+' offers to cook';
    accept=who?'Yes, I’ll cook':'Yes, '+people[p.cook]+' cooks';
  } else if(first==='Time')title='How about '+p.time+'?';
  else if(first==='Amount'){title='Make it '+portion(p.id)+'?';accept='Yes, '+portion(p.id)}
  else if(first==='Dish')accept='Yes to '+esc(mealName(p).toLowerCase());
  if(p.id==='custom'){
    title=first?('Change '+slots[slotOf(key)].toLowerCase()+'?'):requestTitle(key,p);
    accept=who&&(!previous||diff.some(row=>row[0]==='Who'))?'Yes, I’ll handle it':first?'Yes to changes':'Yes, '+p.time;
  }
  if(p.from){
    title='Move '+esc(mealName(p))+' to '+soon(dayOf(key))+'?';accept='Yes, move it';
    diff.unshift(['Day',dayName(dayOf(p.from.key)),dayName(dayOf(key))]);
  }
  if(own)title=esc(mealName(p));
  const changes=diff.map(([k,a,b])=>`<div><span>${k}</span><span>${esc(a)} <span aria-label="to">→</span> <b>${esc(b)}</b></span></div>`).join('');
  return {title,accept,changes:changes?'<div class="diff">'+changes+'</div>':'',describe:!own&&(p.id==='custom'?!!first:first==='Time'||first==='Amount'||first==='Cook'||diff.length>1||(!previous&&p.cook!==p.by))};
}
function mealPhoto(id,pending){
  return `<div class="photo">${img(id,'dish')}
    <span class="duration">${icon('clock',16)} ${recipes[id].minutes} min</span>
    ${cookbook(id,pending?'Recipe':'Ingredients','book')}</div>`;
}
function invitation(key,m) {
  const meal = selected(m);
  const {id,time,cook} = meal;
  const custom=id==='custom';
  const pending = !!m.pending;
  const own = pending && meal.by === home.actor;
  const words=pending?proposalWords(key,meal,m.agreed||m.before):null;
  const title=pending?words.title:esc(mealName(meal));
  const timeline=dateLine(key,meal);
  const by=pending ? (own ? 'Waiting for '+people[partner()] : people[meal.by]+(words.changes?' proposes':' asks'))+' · '+dateLine(key) : 'Agreed · '+timeline;
  const badge = pending ? avatar(meal.by) : '<span class="avatar agreed">'+icon('check',16)+'</span>';
  const movedTo=pending?null:days.flatMap(onDay).find(k=>thread(k).pending?.from?.key===key);
  const later=dayOf(key)!==first;
  const shopFirst=!pending&&!custom&&!meal.cooked&&(later||cook===partner());
  const review=!pending&&!custom&&!meal.cooked&&!meal.listed&&personal(id)&&missingLines(id).length;
  const rows=shopFirst?groceries():{};
  const left=Object.values(rows).filter(r=>r.left&&!inCart(r.id)&&r.source.some(s=>s.key===key)).length;
  const outstanding=shopFirst?remaining(rows).length:0;
  const uncertain=Object.keys(recipes[id]?.needs||{}).some(food=>stockFor(food).check);
  const shopLabel=uncertain?'Check what’s left':left?'See what to buy · '+left:
    purchases.length?'Check pending purchases':outstanding?'Shopping list · '+outstanding+' left':
    stockChecks().length?'Check groceries':'Groceries · All covered';
  const call = meal.cooked ? btn('uncook','Cooked · Undo','secondary wide',key) : shopFirst ?
    review?cookbook(id,icon('bag',20)+'Review ingredients','primary wide'):btn('shopping',icon('bag',20)+shopLabel,'primary wide') : own ? '' : pending
    ? btn('yes',icon('check',22)+words.accept,'primary wide')
    : custom?'':cookbook(id,icon('recipes')+'Start cooking','primary wide',true);
  const quickFinish=!pending&&!custom&&!meal.cooked&&!later&&Object.keys(recipes[id].needs).length
    ?btn('cooked-now','Mark as cooked','plain cooked-now',id):'';
  const lead=meal.cooked?'Cooked':pending ? (words.describe ? esc(mealName(meal))+' · '+time : (custom?'At ':'Serve at ')+time) : custom?'Agreed for '+time:'Start at '+startTime(meal);
  const groceriesLink = shopFirst?'':review?cookbook(id,'Review ingredients','shopping'):!pending && !custom ? btn('shopping',
    icon('bag',22)+`<span><b>Groceries</b><small>${esc(stockChecks().length?listSummary():delta||listSummary())}</small></span>`+icon('right',19),'shopping') : '';
  return `<article class="invite ${pending?'pending':'settled'}${words?.changes || m.agreed && pending?' changing':''}">
    ${custom?'<div class="custom-meal">'+art('bistro')+'</div>':mealPhoto(id,pending)}
    <div class="letter">
      <p class="by">${badge} ${by}</p>
      <h1 class="display">${title}</h1>
      <p class="facts"><strong>${lead}</strong>${custom?'':'<span>'+portion(id)+'</span>'}<span>${responsible(meal)}</span></p>
      ${words?.changes||''}
      ${beforeChange(m)}
      ${pending?conflictLine(key,meal.time,true):''}
      ${call}
      ${shopFirst||quickFinish?'<div class="cook-tools">'+(shopFirst?cookbook(id,icon('recipes',17)+'Start cooking','plain',true):'')+quickFinish+'</div>':''}
      ${movedTo?btn('open','Move to '+soon(dayOf(movedTo))+' suggested'+icon('right',16),'plain wide',movedTo):''}
      ${meal.cooked?'':changeLinks(m)}
      ${own?btn('settings',icon('bell',17)+'Get notified when '+people[partner()]+' replies','reply-alert','',offerReplyAlert()?'':'hidden'):''}
    </div>
    ${groceriesLink}
  </article>`;
}
function openMeal(key,m) {
  const own = m.ask?.by === home.actor;
  const by = m.ask ? (own ? 'Waiting for '+people[partner()] : people[m.ask.by]+' asks')+' · '+m.ask.at : dateLine(key);
  const title = m.apart ? 'Eating separately' : m.ask ? question(key) : 'What’s for '+slots[slotOf(key)].toLowerCase()+'?';
  const choose=m.ask?btn('respond',icon('chat',25)+'<b>Reply</b>','choice-question'):
    btn('ask',icon('chat',25)+'<b>Ask '+people[partner()]+'</b><small>to choose</small>','choice-question');
  const picks=[...new Set([...Object.keys(home.favourites||{}),...Object.keys(home.book||{}).reverse().slice(0,2),...defaults])].slice(0,5);
  const recent=(home.recent||[]).filter(id=>recipes[id]);
  const again=recent.length?'<details class="cook-again"><summary>Cook again</summary>'+recent.map(id=>btn('suggest',img(id)+esc(recipes[id].name)+' · '+portion(id),'pick',id)).join('')+'</details>':'';
  const start = `<div class="suggestions">${picks.map(id=>btn('suggest',
    '<span class="dish-crop">'+img(id,'tile-photo')+'<small>'+recipes[id].minutes+' min</small></span><b>'+esc(recipes[id].name)+'</b>','tile',id)).join('')}${choose}</div>`;
  return `<article class="blank">${m.ask||m.apart?'<p class="by">'+by+'</p>':''}
    <h2 class="display">${title}</h2>${m.ask ? '<p>'+dateLine(key)+'</p>' : ''}
    ${own ? btn('choose',icon('plus',18)+'Suggest a meal','secondary wide') : start}
    ${m.ask ? btn('remove',own?'Withdraw question':'Pass','plain wide') : ''}
    ${again}<div class="other-meal">${btn('choose','Our recipes','plain')}${btn('suggest',icon('edit',17)+'Other meal','plain','custom')}${btn('o-for-day',icon('places',17)+'Go out','plain',dayOf(key))}</div>
    ${!m.ask && !m.apart ? btn('apart','Eating separately','plain wide') : ''}</article>`;
}
function mealView(key) {
  const m = thread(key);
  return `<section class="focus" aria-label="${dateLine(key)}">${selected(m) ? invitation(key,m) : openMeal(key,m)}${chat(key)}</section>`;
}
// Decisions are derived from open proposals, independently of notification reads.
function decisions(){
  const rows=[];
  for(const key of days.flatMap(onDay)){
    const m=thread(key),r=m.pending||m.ask;
    if(r?.by!==partner())continue;
    rows.push({date:dayOf(key),key,time:m.pending?.time||hours[slotOf(key)],name:m.pending?mealName(r):question(key),detail:targetName(key)+(m.pending?' · '+r.time+' · '+responsible(r):'')});
  }
  for(const o of trips()){
    if(o.closed||!waiting(o)||!future(o.pending))continue;
    const p=o.pending;
    rows.push({date:p.date,key:tripTarget(o),time:p.time,name:p.name,detail:planWhen(p)});
  }
  return rows.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
}
function replyQueue(active){
  const pending=decisions().filter(d=>d.key!==active);
  if(!pending.length)return '';
  const row=({key,name,detail})=>btn('update',avatar(partner())+'<span><b>'+esc(name)+'</b><small>'+esc(detail)+'</small></span>'+icon('right',17),'reply-row',key);
  return `<details class="action-queue"><summary>${icon('chat',18)}Needs your reply <b>${pending.length}</b>${icon('down',16)}</summary>${pending.map(row).join('')}</details>`;
}
function dateRail(date,action='day'){
  const pending=decisions();
  return '<div class="rail'+(action==='date'?' day-choices':'')+'" role="group" aria-label="Choose a day">'+days.map((d,i)=>{
    const count=onDay(d).length+onOutingDay(d).length;
    const reply=pending.some(x=>x.date===d);
    return btn(action,'<span>'+(i||action==='day'?stamp(d).split(' ')[0]:'Today')+'</span><b>'+Number(d.slice(8))+'</b>',
      (count?'booked ':'')+(reply?'due':''),d,'aria-pressed="'+(date===d)+'" aria-label="'+stamp(d)+(i?'':', today')+(count?', '+count+(count===1?' plan':' plans'):'')+(reply?', needs your reply':'')+'"');
  }).join('')+'</div>';
}
function viewDay(date){
  if(date===first)return go('Today');
  const key=priority(date),m=thread(key),r=m.pending||m.ask;
  const rows=onOutingDay(date);
  const next=rows.find(({o})=>waiting(o)&&future(o.pending))||rows.find(({p})=>future(p))||rows[0];
  const useTrip=next&&r?.by!==partner()&&(waiting(next.o)||!present(m)||(!r&&m.agreed&&next.time<m.agreed.time));
  go('Week',useTrip?tripTarget(next.o):key,date);
}
function dueTasks(date){
  const order=t=>t.who===home.actor?0:t.who===2?1:2;
  const due=home.tasks.filter(t=>!t.done&&t.due&&(t.due===date||date===first&&t.due<first))
    .sort((a,b)=>a.due.localeCompare(b.due)||order(a)-order(b));
  if(!due.length)return '';
  const row=t=>'<div class="due-item">'+taskMark(t,home.tasks.indexOf(t),'task-tick')+btn('update','<span><b>'+esc(t.text)+'</b><small>'+
    (t.due<first?'Overdue · ':t.due===first?'Due today · ':'Due · ')+esc(taskName(t.who))+'</small></span>'+icon('right',16),
    'agenda-row due-row'+(t.due<first?' late':''),t.id?'task:'+t.id:'tasks')+'</div>';
  const more=due.length>2?btn('update','All '+due.length+' tasks due'+icon('right',16),'plain wide','tasks'):'';
  return '<div class="due-tasks">'+due.slice(0,2).map(row).join('')+more+'</div>';
}
function schedule(){
  const week=screenTab==='Week'&&!showDetail;
  const o=tripKey&&trip(tripKey);
  const date=o?(appearances(o).some(p=>p.date===viewedDate)?viewedDate:proposed(o).date):dayOf(activeKey);
  const title=date===first?'Today':date===days[1]?'Tomorrow':stamp(date);
  const action=wide.matches?'':btn('tab',icon('week',18)+'Week','plain','Week');
  const top=`<div class="plan-heading"><h1 class="display">${title}${date===first||date===days[1]?'<small>'+stamp(date).split(' ').slice(1).join(' ')+'</small>':''}</h1>${action}${btn('plan',icon('plus',17)+'Plan','secondary',date,'aria-label="Plan on '+stamp(date)+'"')}</div>`;
  const focus=tripKey?outingView(o):mealView(activeKey);
  const inRange=days.includes(date);
  const header=inRange?top+(!wide.matches?dateRail(date):'')+dayStrip(date):btn('week',icon('back',17)+'Our week','back');
  return `<div class="schedule">${!week||wide.matches?'<div class="day-focus">'+header+taskIssues()+stockPrompt(true)+replyQueue(tripKey?'outing:'+tripKey:activeKey)+focus+(!wide.matches?dueTasks(date):'')+'</div>':''}${week||wide.matches?agenda():''}</div>`;
}
let nutritionOpen=false,recipeSort='usual';
function recipesView() {
  const personalIDs=Object.keys(home.book||{}).sort((a,b)=>recipes[b].version-recipes[a].version);
  const items=[...personalIDs,...defaults].map(id=>({id,r:recipes[id],macros:recipes[id].half||servingMacros(recipes[id])}));
  if(recipeSort==='time')items.sort((a,b)=>a.r.minutes-b.r.minutes);
  if(recipeSort==='protein')items.sort((a,b)=>(b.macros?.[1]??-1)-(a.macros?.[1]??-1));
  const covers=items.map(({id,r,macros})=>{
    const own=personal(id),portionName=own?'serving':id==='tantuni'?'2 wraps':'half pan';
    const batch=own&&!r.servings?r.ingredients.length+(r.ingredients.length===1?' ingredient':' ingredients'):portion(id);
    const description=r.cover==='painting'?'Making cover…':r.cover==='failed'?'Cover unavailable':
      macros?(own?'≈ ':'')+macros[0]+' kcal per '+portionName:batch;
    return `<article${own?' class="own-recipes"':''}>
      <div class="photo">${img(id,'dish',own)}<span class="duration" data-batch=" · ${batch}">${icon('clock',15)} ${r.minutes} min</span></div>
      <h2><a class="shelf-link" href="/#open=dish:${id}" data-recipe="${id}" aria-label="Open ${esc(r.name)} recipe">${esc(r.name)} ${icon('right',15)}</a></h2>
      <p>${description}</p>
      ${macros?`<dl ${nutritionOpen?'':'hidden'}>${['Protein','Carbs','Fat'].map((label,i)=>'<div><dt>'+label+'</dt><dd>'+macros[i+1]+' g</dd></div>').join('')}</dl>`:''}
      <div class="line"><small>${description===batch?'':'<span>Full recipe</span>'+batch}</small>${notesButton(id)}${btn('schedule',icon('plus',17)+'Plan','secondary',id,'aria-label="Plan '+esc(r.name)+'"')}</div>
    </article>`;
  });
  return `<section class="library">
    <div class="line"><h1 class="display">Recipes</h1>${btn('card-edit',icon('plus',17)+'Add','secondary add-card','','aria-label="Add a recipe"')}
      ${btn('nutrition','Nutrition'+icon('down',16),'secondary','','aria-pressed="'+nutritionOpen+'" aria-expanded="'+nutritionOpen+'" aria-controls="covers"')}
    </div>
    <div class="recipe-sort" role="group" aria-label="Recipe order">${[['usual','All'],['time','Quickest'],['protein','Most protein']].map(([value,label])=>btn('sort-recipes',label,'chip',value,'aria-pressed="'+(value===recipeSort)+'"')).join('')}</div>
    <div id="drafts">${draftList()}</div><div id="covers" class="cards">${covers.join('')}</div>
  </section>`;
}
