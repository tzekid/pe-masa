// An outing keeps one identity when either the date or the destination changes.
let tripKey='',incomingReply=null;
function todayOuting(){
  const rows=onOutingDay(first);
  const meal=thread(priority(first)),ask=meal.pending||meal.ask;
  const reply=rows.find(({o})=>waiting(o)&&future(o.pending));
  if(ask?.by===partner())return '';
  if(reply)return reply.o.id;
  if(ask)return '';
  const mine=rows.find(({o})=>o.pending?.by===home.actor&&future(o.pending));
  if(mine)return mine.o.id;
  const next=rows.find(({o,p})=>o.agreed===p&&future(p));
  if(next&&(!meal.agreed||meal.agreed.time<=clock()||next.time<meal.agreed.time))return next.o.id;
  return '';
}
const trips=()=>home.outings||[];
const trip=id=>trips().find(o=>o.id===id);
const tripTarget=o=>'outing:'+o.id;
const proposed=o=>o.pending||o.agreed||o.before;
const whenKey=p=>p.date+' '+p.time;
const future=p=>p&&whenKey(p)>today()+' '+clock();
const planDate=d=>d===first?'Today':d===days[1]?'Tomorrow':stamp(d)+(d.slice(0,4)!==first.slice(0,4)?' '+d.slice(0,4):'');
const planWhen=p=>planDate(p.date)+' at '+p.time;
const planSummary=p=>p.name+' · '+planWhen(p);
const placeScene=kind=>({coffee:'bistro',eat:'bistro',drinks:'bistro',outdoors:'park',trip:'travel',see:'sights',other:'map-art',address:'town'}[kind]||'map-art');
const canVisit=p=>p&&!p.archived&&!isAddress(p);
const waiting=o=>o.pending&&o.pending.by!==home.actor;
function statusOf(o){
  if(o.closed)return o.closed;
  if(!o.pending)return 'Agreed';
  if(!future(o.pending))return 'Time passed';
  if(waiting(o))return o.agreed?'Change to review':'Your turn';
  return 'Waiting for '+people[partner()];
}
function appearances(o){
  if(o.closed)return [];
  const dates=[];
  if(o.agreed)dates.push(o.agreed);
  if(o.pending&&o.agreed?.date!==o.pending.date)dates.push(o.pending);
  return dates;
}
function onOutingDay(date){
  const events=[];
  for(const o of trips())for(const p of appearances(o))if(p.date===date)events.push({o,p,time:p.time});
  return events.sort((a,b)=>a.time.localeCompare(b.time));
}
function outingsForPlace(id){
  return trips().filter(o=>!o.closed&&[o.pending,o.agreed].some(p=>p&&p.spot===id&&p.date>=first))
    .sort((a,b)=>whenKey(proposed(a)).localeCompare(whenKey(proposed(b))));
}
function planButton(p,compact=false){
  if(!canVisit(p))return '';
  const plans=outingsForPlace(p.id);
  if(plans.length){
    const summary=plans.slice(0,compact?1:plans.length).map(upcoming=>{
    const v=upcoming.pending?.spot===p.id?upcoming.pending:upcoming.agreed;
    const state=v===upcoming.agreed?'Agreed':waiting(upcoming)?'Reply':'Sent';
    const date=v.date===first?'Today':new Date(v.date).toLocaleDateString('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});
    const label=compact?'<span>'+date+'</span><b>'+v.time+'</b>':icon('calendar',16)+esc(state+' · '+planWhen(v));
    return btn('o-open',label,'planned'+(compact?' compact':''),upcoming.id,'aria-label="'+esc(state+' · '+planSummary(v))+'"');
    }).join('');
    return compact?summary:summary+btn('o-new',icon('plus',15)+'Plan another visit','plain wide plan-again',p.id);
  }
  return btn('o-new',icon('calendar',17)+(compact?'Plan':'Suggest a day'),compact?'plan-spot':'primary wide propose-spot',p.id,
    'aria-label="Plan an outing to '+esc(p.name)+'"');
}
function tripRow(o,p){
  const moving=o.pending&&o.agreed;
  const sameDay=moving&&o.agreed.date===o.pending.date;
  const changed=moving&&o.agreed.spot!==o.pending.spot?' at '+o.pending.name:'';
  const status=!moving?statusOf(o):p===o.agreed?'Agreed · Move to '+(sameDay?o.pending.time:planDate(o.pending.date))+changed+'?':
    'Move from '+planDate(o.agreed.date)+(waiting(o)?' · Reply':' · Sent');
  return btn('o-open',art(placeScene(p.category))+`<span><b>${esc(p.name)}</b>
    <small>${p.time} · ${esc(status)}</small></span>`+icon('right',17),'agenda-row trip-row'+(tripKey===o.id?' current':''),o.id,'data-date="'+p.date+'"'+(moving&&!sameDay&&p===o.agreed?' data-original="true"':''));
}
function upcomingDays(){
  const dates=new Set();
  for(const o of trips())for(const p of appearances(o))if(p.date>days.at(-1))dates.add(p.date);
  if(!dates.size)return '';
  return '<h2 class="later">Coming up</h2>'+[...dates].sort().map(date=>
    `<section class="day"><h3 class="day-name"><span class="day-number">${Number(date.slice(8))}<small>${stamp(date).split(' ').at(-1)}</small></span>${new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})} ${date.slice(0,4)!==first.slice(0,4)?date.slice(0,4):''}</h3>${onOutingDay(date).map(({o,p})=>tripRow(o,p)).join('')}</section>`).join('');
}
function dayStrip(date){
  const keys=onDay(date),rows=onOutingDay(date);
  if(!tripKey&&!keys.includes(activeKey))keys.push(activeKey);
  if(keys.length+rows.length<2)return '';
  const items=rows.map(({o,p})=>({time:p.time,html:btn('o-open',icon('places',16)+esc(p.name)+' · '+p.time+
    (o.pending?(p===o.agreed?' · Agreed':waiting(o)?' · Reply':' · Sent'):''),'day-link',o.id,'data-date="'+date+'" aria-pressed="'+(tripKey===o.id)+'"')}));
  for(const key of keys){
    const row=thread(key),m=row.agreed||row.pending;
    items.push({time:m?.time||hours[slotOf(key)],html:btn('open',icon('today',16)+slots[slotOf(key)]+(m?' · '+m.time:'')+(row.pending||row.ask?(row.agreed?' · Agreed':'')+((row.pending||row.ask).by===home.actor?' · Sent':' · Reply'):''),'day-link',key,'aria-pressed="'+(!tripKey&&key===activeKey)+'"')});
  }
  return '<div class="day-strip" aria-label="Plans on '+stamp(date)+'">'+items.sort((a,b)=>a.time.localeCompare(b.time)).map(x=>x.html).join('')+'</div>';
}
function nextInvites(){
  const list=trips().filter(o=>!o.closed&&(o.pending&&o.pending.date>=first||o.agreed?.date>=first&&o.agreed.date<=days[1]))
    .sort((a,b)=>Number(!!waiting(b))-Number(!!waiting(a))||whenKey(proposed(a)).localeCompare(whenKey(proposed(b))));
  if(!list.length)return '';
  const summaries=list.map(o=>{
    const v=proposed(o);
    return btn('o-open',art(placeScene(v.category))+`<span><small>${esc(statusOf(o))}</small><b>${esc(v.name)}</b>
       <span>${planWhen(v)}</span></span>`+icon('right',18),'next-invite'+(waiting(o)?' awaiting':''),o.id);
  });
  return `<section class="upcoming" aria-label="Your outings">${summaries[0]}${summaries.length>1?'<details><summary>'+ (summaries.length-1)+' more '+(summaries.length===2?'outing':'outings')+'</summary>'+summaries.slice(1).join('')+'</details>':''}</section>`;
}
// Match the calendar's one-hour meals and two-hour outings, across midnight too.
function overlapHint(date,time,skip,minutes=120){
  if(!time||!date)return '';
  const instant=(day,t)=>Date.parse(day+'T'+t+':00Z')/60000;
  const start=instant(date,time),entries=[];
  function check(d,t,title,length){
    const at=instant(d,t);
    if(start<at+length&&at<start+minutes)entries.push(title+' at '+t+(d!==date?' on '+stamp(d):''));
  }
  for(const [key,row] of Object.entries(home.meals)){
    const meal=row.agreed;
    if(meal&&key!==skip)check(dayOf(key),meal.time,mealName(meal),60);
  }
  for(const o of trips()){
    const p=o.agreed;
    if(p&&!o.closed&&o.id!==skip)check(p.date,p.time,p.name,120);
  }
  return entries.length?'Overlaps with '+entries.join(', '):'';
}
function conflictLine(key,time,summary=false){
  const text=overlapHint(dayOf(key),time,key,60);
  return '<p class="meal-conflict" '+(summary?'':'id="mealConflict"')+' role="status">'+esc(text)+'</p>';
}
function outingActions(o){
  if(o.closed)return '';
  const mine=o.pending?.by===home.actor;
  const yes=waiting(o)&&future(o.pending)?btn('o-yes',icon('check')+'Accept · '+o.pending.time,'primary wide',o.id):'';
  const edit=o.pending?(mine?'Edit invitation':'Suggest a change'):'Suggest a change';
  const no=o.pending?(mine?'Withdraw':o.agreed?'Keep plan':'Decline'):'Cancel outing';
  return `${yes}<div class="trip-actions">${btn('o-change',icon('calendar',16)+edit,'secondary',o.id)}${btn('o-stop',no,'plain',o.id)}</div>`;
}
function outingView(o){
  const back=screenTab==='Places'?btn('o-back',icon('back',17)+'Places','plain return-places'):
    o?.closed?btn('tab',icon('back',17)+'Today','plain return-places','Today'):'';
  if(!o)return `<section class="focus">${back}${empty('This outing is no longer available.')}${btn('week','View our week','secondary')}</section>`;
  const p=proposed(o),prior=o.agreed||o.before;
  const me=p.by===home.actor;
  const title=o.closed||(o.pending?(me?'Waiting for '+people[partner()]:people[p.by]+(prior?' suggests a change':' invited you')):'You’re going together');
  const compare=o.pending&&prior?`<div class="original"><small>${o.agreed?'Still agreed':'Previous suggestion'}</small><b>${esc(planSummary(prior))}</b>
    ${o.agreed?mapLinks(prior):''}</div>`:'';
  const reminder=!o.closed&&o.pending?(!future(p)?'That time has passed. Suggest a different time.':overlapHint(p.date,p.time,o.id)):'';
  const target=tripTarget(o);
  const draft=drafts[draftKey(target)]||'';
  const messages=(o.chat||[]).slice();
  if(!o.closed&&p.note){
    const i=messages.findLastIndex(r=>r.offer&&r.text===p.note&&r.by===p.by);
    if(i>=0)messages.splice(i,1);
  }
  const lines=messages.map(r=>r.event?`<p class="event">${esc(r.event)}</p>`:
    `<div class="message ${r.by===home.actor?'mine':''}"><small>${display(r.by)} · ${esc(r.at)}</small><p>${esc(r.text)}</p></div>`);
  const latest=[],earlier=[];
  let shown=0;
  for(let i=lines.length-1;i>=0;i--){
    if(messages[i].event||messages[i].offer||shown>=2)earlier.unshift(lines[i]);
    else{latest.unshift(lines[i]);shown++}
  }
  const history=earlier.length?'<details><summary>Plan history</summary>'+earlier.join('')+'</details>':'';
  return `<section class="focus outing-focus">${back}
   <article class="outing-card">
    <div class="ticket-head">${o.agreed&&!o.pending?'<span class="avatar agreed">'+icon('check',16)+'</span>':avatar(p.by)} <b>${esc(title)}</b></div>
    <div class="ticket-scene"><div><h1 class="display${p.name.split(/\s/).some(w=>w.length>14)?' wide-title':''}">${esc(p.name)}</h1>
      <p>${esc(p.address||'')}</p></div>${art(placeScene(p.category))}</div>
    <div class="ticket-time">${icon('calendar')} ${planWhen(p)}</div>
    ${!o.closed&&p.note?'<p class="personal-note">'+esc(p.note)+'</p>':''}
    ${compare}${reminder?empty(esc(reminder)):''}
    ${!o.closed&&!o.pending?mapLinks(p):''}
    ${outingActions(o)}
    ${p.spot&&!o.closed?btn('o-place',icon('places',17)+'View place','plain wide',p.spot):''}
   </article>
   <section class="chat outing-chat" aria-label="Outing conversation">
    ${lines.length?'<div class="thread">'+history+latest.join('')+'</div>':''}
    ${o.closed?'':`<form id="outingReply" class="compose"><input aria-label="Reply about the outing" name="outingText" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Message ${people[partner()]}…" value="${esc(draft)}"><button aria-label="Send reply" ${draft.trim()?'':'disabled'}>${icon('send')}</button></form>`}
   </section>
  </section>`;
}

function openTrip(id,fromCalendar=false,anchor=''){
  const o=trip(id);
  if(!o){notify('This outing is no longer available.');return}
  const here=!fromCalendar&&screenTab==='Places';
  const date=anchor||proposed(o).date;
  go(here?'Places':date===first?'Today':'Week',tripTarget(o),date);
}
function tripChoices(search){
  const rows=book.items.filter(p=>canVisit(p)&&fold([p.name,p.address,...p.tags].join(' ')).includes(fold(search)));
  rows.sort((a,b)=>Number(both(b))-Number(both(a))||Number(!!a.visited)-Number(!!b.visited));
  return rows.map(p=>btn('o-select',art(placeScene(p.category))+'<span><b>'+esc(p.name)+'</b><small>'+
    esc([both(p)?'♥ Both want to go':'',p.address||categoryName(p)].filter(Boolean).join(' · '))+'</small></span>'+icon('right',17),'spot-choice',p.id)).join('')||
    empty(search?'No matches in your saved places.':'Save a café, a walk or somewhere new to visit together.');
}
function chooseTripPlace(){
  const m=modal;
  const loading=book.rev<home.placeRevision;
  if(loading&&!book.error)queueMicrotask(loadPlaces);
  const title=m.draft.date?'Choose a place · '+planDate(m.draft.date):'Choose a place';
  return dialogBody(title,
    loading?(book.error?btn('o-retry','Reload saved places','secondary wide'):empty('Loading saved places…')):
    `<label class="find-place">${icon('search',18)}<input type="search" placeholder="Search saved places" aria-label="Search saved places" id="tripSearch" value="${esc(m.query)}"></label>
    <div id="tripChoices">${tripChoices(m.query)}</div>`,
    loading?'':'<div class="foot">'+btn('o-add',icon('plus',17)+'Save a new place','secondary wide')+'</div>',m.parent?'o-back-sheet':'');
}
function pickTrip(draft,parent){
  show({type:'tripPick',draft,query:'',parent});
}
function suggestedHours(category){
  return ({coffee:['10:00','15:00','16:30'],eat:['12:30','19:00','20:00'],drinks:['18:00','20:00','21:00'],
    outdoors:['10:00','14:00','17:00'],trip:['08:00','09:00','10:00'],see:['10:00','14:00','16:00']})[category]||['11:00','15:00','19:00'];
}
function selectSpot(draft,p){
  if(!canVisit(p)){notify('Choose a place to visit.');return}
  draft.spot=p.id;
  draft.placeVersion=p.version;
  const choices=suggestedHours(p.category);
  if(!draft.time){
    draft.time=choices[1];
    if(draft.date===first&&draft.time<=clock())draft.time=choices.find(t=>t>clock())||'';
  }
  if(!draft.date)draft.date=draft.time>clock()?first:days[1];
  show(draft);
}
function startOuting(spot,date='',o=null){
  const p=o&&proposed(o);
  const m={type:'tripEdit',id:o?.id||newPlaceID(),version:o?.version||0,spot:p?.spot||spot,
    date:p?.date||date,time:p?.time||'',message:''};
  const item=byID(m.spot);
  if(!m.spot)return pickTrip(m,modal?.type==='planner'?modal:null);
  if(book.rev>=home.placeRevision&&canVisit(item))selectSpot(m,item);
  else{
    m.restoreSpot=true;
    pickTrip(m,null);
  }
}
function timingProblem(m){
  if(!m.date||!m.time)return 'Choose a date and time.';
  if(!future(m))return 'Pick a time that’s still ahead.';
  const o=trip(m.id);
  if(o&&[o.pending,o.agreed].some(p=>p&&p.spot===m.spot&&p.date===m.date&&p.time===m.time&&p.name===byID(m.spot)?.name&&p.address===byID(m.spot)?.address&&(p.link||'')===(byID(m.spot)?.link||'')&&JSON.stringify(p.pin||null)===JSON.stringify(byID(m.spot)?.pin||null)))return 'Change the place, day or time.';
  return '';
}
function inviteEditor(){
  const m=modal,p=byID(m.spot);
  if(!p)return dialogBody('Place unavailable',empty('Check your saved places.'),btn('review','See latest','primary wide'));
  const dayBtns=days.map((d,i)=>btn('o-day','<small>'+(i?stamp(d).split(' ')[0]:'Today')+'</small><b>'+Number(d.slice(8))+'</b>',
    'date-tile',d,'aria-label="'+esc(stamp(d))+'" aria-pressed="'+(m.date===d)+'"')).join('');
  const times=suggestedHours(p.category).map(t=>btn('o-hour',t,'chip',t,'aria-pressed="'+(t===m.time)+'"'+(m.date===first&&t<=clock()?' disabled':''))).join('');
  const note=timingProblem(m);
  const prior=trip(m.id);
  const original=prior&&(prior.agreed||prior.pending);
  return dialogBody(m.version?'Suggest a change':'Plan an outing',`<div class="trip-compose">
    ${btn('o-switch',art(placeScene(p.category))+'<span><b>'+esc(p.name)+'</b><small>'+esc(p.address||categoryName(p))+'</small></span><strong>Change</strong>','spot-choice chosen-spot')}
    ${original?'<p class="baseline">'+(prior.agreed?'Still agreed':'Suggested')+' · '+esc(planSummary(original))+'</p>':''}
    <div class="line date-line"><b>${esc(planDate(m.date))}</b><label>${icon('calendar',16)} Other date<input id="tripDate" aria-label="Choose another date" type="date" min="${first}" max="${shift(first,365)}" value="${m.date}"></label></div>
    <div class="date-strip">${dayBtns}</div>
    <div class="line trip-time"><label for="tripTime">Time in ${esc(localZone)}</label><input id="tripTime" aria-label="Outing time" type="time" value="${m.time}" required></div>
    <div class="choices trip-hours">${times}</div>
    <p id="tripHint" class="hint" role="status">${esc(note||overlapHint(m.date,m.time,m.id))}</p>
    <input id="inviteNote" aria-label="Optional invitation message" maxlength="500" placeholder="Add a message for ${people[partner()]}…" value="${esc(m.message)}" autocomplete="off">
    </div>`,footer((m.version?'Send change to ':'Invite ')+people[partner()]+(m.time?' · '+m.time:''),!!note));
}
function confirmOuting(){
  const {name,cancel,keep,mine}=modal;
  const label=cancel?'Cancel outing':keep?(mine?'Withdraw change':'Keep original plan'):mine?'Withdraw invitation':'Decline invitation';
  return dialogBody(label+'?',`<p>${esc(name)}</p><p>${keep?'Your agreed plan stays in the calendar.':'This will leave both calendars.'} ${people[partner()]} will get an update.</p>`,footer(label));
}
function tripAction(action,id,anchor){
  const m=modal;
  const o=trip(id);
  switch(action){
    case 'o-new':startOuting(id);break;
    case 'o-for-day':startOuting('',id);break;
    case 'o-open':openTrip(id,false,anchor);break;
    case 'o-back':go('Places');break;
    case 'o-place':showPlace(id);break;
    case 'o-change':if(o)startOuting('', '',o);break;
    case 'o-stop':if(o)show({type:'tripStop',id,version:o.version,name:planSummary(proposed(o)),cancel:!o.pending,keep:!!o.pending&&!!o.agreed,mine:o.pending?.by===home.actor});break;
    case 'o-yes':if(o)commit({action:'outing.accept',id,outingVersion:o.version});break;
    case 'o-back-sheet':show(m.parent);break;
    case 'o-add':editPlace(null,m);break;
    case 'o-retry':book.error=false;show();break;
    case 'o-switch':pickTrip({...m},m);break;
    case 'o-select':selectSpot(m.draft,byID(id));break;
    case 'o-day':setTripDate(m,id);break;
    case 'o-hour':m.time=id;show();break;
  }
}
function submitTrip(m){
  if(m.type==='tripPick')return true;
  if(m.type==='tripStop'){
    commit({action:m.cancel?'outing.cancel':'outing.pass',id:m.id,outingVersion:m.version},()=>{
      render(true);notify(m.keep?'Original plan kept':'Outing removed from your calendar');
    });
    return true;
  }
  if(m.type!=='tripEdit')return false;
  const problem=timingProblem(m);
  if(problem){$('#tripHint').textContent=problem;return true}
  commit({action:'outing.propose',id:m.id,outingVersion:m.version,
    spot:m.spot,placeVersion:m.placeVersion,date:m.date,time:m.time,message:m.message},()=>openTrip(m.id));
  return true;
}
function sendTripReply(form){
  const o=trip(tripKey),message=form.elements.outingText.value.trim();
  if(!o||!message)return;
  const k=draftKey(tripTarget(o));
  commit({action:'outing.reply',id:o.id,message,outingVersion:o.version},()=>{
    if(drafts[k]?.trim()===message)delete drafts[k];
    saveDrafts();render();$('#outingReply')?.scrollIntoView({block:'nearest'});
  });
}
document.addEventListener('input',e=>{
  const field=e.target,m=modal;
  if(field.id==='tripSearch'){m.query=field.value;$('#tripChoices').innerHTML=tripChoices(m.query)}
  if(field.id==='inviteNote')m.message=field.value;
  if(field.id==='tripTime'){
    m.time=field.value;
    const hint=timingProblem(m),submit=sheet.querySelector('.foot button.primary');
    $('#tripHint').textContent=hint||overlapHint(m.date,m.time,m.id);
    submit.disabled=!!hint||waitingReview;
    submit.textContent=(m.version?'Send change to ':'Invite ')+people[partner()]+(m.time?' · '+m.time:'');
    for(const choice of sheet.querySelectorAll('[data-do=o-hour]'))choice.setAttribute('aria-pressed',String(m.time===choice.dataset.value));
  }
  if(field.name==='outingText'&&tripKey){
    drafts[draftKey('outing:'+tripKey)]=field.value;
    saveDrafts();field.form.querySelector('button').disabled=!field.value.trim();
  }
});
function setTripDate(m,date){
  if(date<first||date>shift(first,365)){
    show();$('#tripHint').textContent='Choose a date in the next 365 days.';return;
  }
  m.date=date;
  const choices=suggestedHours(byID(m.spot).category);
  if(date===first&&m.time<=clock())m.time=choices.find(t=>t>clock())||'';
  if(date!==first&&!m.time)m.time=choices[1];
  show();
}
document.addEventListener('change',e=>{
  if(e.target.id==='tripDate'&&modal?.type==='tripEdit')setTripDate(modal,e.target.value);
});
