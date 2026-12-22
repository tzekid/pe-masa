// The link exists only in this open sheet. Calendar refreshes don't depend
// on a browser cookie, and the subscription URL never enters shared state.
function openCalendar(){
  const m={type:'calendar',data:null,back:modal?.type==='profile'?'profile':''};
  show(m);
  calendarRequest(m);
}
async function calendarRequest(m,action=''){
  if(m.busy)return;
  m.busy=true;m.error='';
  if(action)show();
  try{
    const res=action?await postJSON('/api/calendar',{action,actor:home.actor,generation:m.data.generation||''}):
      await fetch('/api/calendar',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(res.status===401){location.reload();return}
    if(!res.ok){
      if(res.status===422){m.error=(await res.json()).message;m.data=null;m.confirm='';return}
      throw Error();
    }
    const next=await res.json();
    if(next.actor!==home.actor){location.reload();return}
    if(!action&&m.data?.link&&m.data.generation===next.generation)next.link=m.data.link;
    if(m.data?.generation!==next.generation){m.copied=false;m.manual=false}
    m.data=next;m.confirm='';m.disabled=action==='disable';
  }catch{
    m.error='Couldn’t check your calendar link. Reconnect and try again.';
    if(action){m.data=null;m.confirm=''}
  }finally{
    m.busy=false;
    if(m===modal)show();
  }
}
function calendarGuide(){
  const mac=/Mac/.test(navigator.platform)&&!ios;
  const phone=`<ol><li>In Calendar, tap <b>Calendars</b>, then <b>Add Calendar</b>.</li>
    <li>Choose <b>Add Subscription Calendar</b>. Paste the link and tap <b>Find</b>.</li>
    <li>Choose <b>iCloud</b> under Account and tap <b>Done</b>.</li></ol>`;
  const desktop=`<ol><li>In Calendar, choose <b>File → New Calendar Subscription</b>.</li>
    <li>Paste the link and click <b>Subscribe</b>.</li>
    <li>Choose <b>iCloud</b> under Location, then click <b>OK</b>.</li></ol>`;
  return `<section class="calendar-guide"><h3>${mac?'On your Mac':'On iPhone or iPad'}</h3>${mac?desktop:phone}
    <details><summary>${mac?'On iPhone or iPad':'On a Mac'}</summary>${mac?phone:desktop}</details></section>`;
}
function calendarSheet(){
  const m=modal,c=m.data,hold=m.busy?'disabled':'';
  const action=(key,label,style='plain')=>btn('calendar-'+key,label,style,'',hold);
  const title='Apple Calendar';
  if(!c){
    const text=m.error?empty(esc(m.error))+action('reload','Try again','secondary wide'):empty('Checking calendar access…');
    return dialogBody(title,text,'',m.back);
  }
  if(m.confirm){
    const replace=m.confirm==='replace';
    const details=`<p>${replace?'Your old link will stop working. Remove the old subscription in Calendar, then add the new one.':'Your devices won’t receive further changes. Unsubscribe in Apple Calendar to remove downloaded events.'}</p>
      <p class="hint">${people[partner()]}’s access and your shared plans stay as they are.</p>`;
    return dialogBody(replace?'Replace your link?':'Turn off your link?',details,
      '<div class="foot">'+action('confirm',replace?'Replace my link':'Turn off my link','primary wide')+action('keep','Keep current link','plain wide')+'</div>','calendar-keep');
  }
  const enabled=!!c.generation;
  const banner=`<div class="calendar-hero">
    <div><h3>${!enabled?'Your plans together':c.fetched?'Calendar access':'Your private link'}</h3>
    ${!enabled?'<p>See agreed meals and outings in Calendar. Edit plans in pe masă.</p>':
      '<p>'+(c.fetched?'Last requested '+esc(updateTime(c.fetched))+'.':'Waiting for the first calendar request.')+'</p>'}</div>${art('notebook')}</div>`;
  const timing=`<p class="hint">Apple refreshes periodically. Check pe masă for last-minute changes.</p>`;
  const privacy=`<p class="calendar-safe">Anyone with your link can see agreed plans, times, names and locations. Keep it private.</p>`;
  let content=banner;
  if(!enabled){
    if(m.disabled)content=`<p class="calendar-safe" role="status">Link turned off. Remove the subscription in Calendar to clear old events.</p>`+content;
    content+=`<p>Subscribe once. ${people[partner()]} uses a separate link.</p>
     ${privacy}${action('enable',icon('calendar')+'Create my private link','primary wide')}${timing}`;
  }else{
    if(c.link){
      content+=action('copy',icon(m.copied?'check':'copy',18)+(m.copied?'Link copied':'Copy subscription link'),'primary wide');
      if(m.manual)content+=`<label class="field"><b class="label">Select and copy your private link</b><input id="calendarAddress" readonly value="${esc(c.link)}"></label>`;
      content+=`<p class="hint">Copy before closing. If you lose this link, you can replace it here.</p>`+calendarGuide();
    }else if(!c.fetched){
      content+=`<p>Already copied your link? Finish setup in Calendar. If you lost it, replace it below.</p>`+calendarGuide();
    }
    content+=timing;
    if(!c.link)content+=action('reload',m.busy?'Checking…':'Check again','secondary wide');
    content+=`<details class="calendar-manage" ${!c.link&&!c.fetched?'open':''}><summary>Manage my link</summary>
      ${privacy}
      <div class="line">${action('replace','Replace link','secondary')}${action('disable','Turn off','plain')}</div></details>`;
  }
  content+=`<details class="calendar-scope"><summary>Which plans appear?</summary>
    <p>Yesterday, today and upcoming agreements. Meals start at serving time and take one hour on the calendar. Outings take two. Messages and private notes stay in pe masă.</p>
    <p>Pending changes leave the agreed time in place. Cancelled plans disappear on the next refresh.</p></details>`;
  if(m.error)content+=`<p role="alert">${esc(m.error)}</p>`;
  return dialogBody(title,'<div class="calendar-sheet">'+content+'</div>','',m.back);
}
async function calendarAction(action){
  const m=modal;
  if(action==='calendar-open'){openCalendar();return}
  if(m?.type!=='calendar'||m.busy)return;
  switch(action){
    case 'calendar-reload':return calendarRequest(m);
    case 'calendar-enable':return calendarRequest(m,'enable');
    case 'calendar-replace':case 'calendar-disable':m.confirm=action.slice(9);show();break;
    case 'calendar-keep':m.confirm='';show();break;
    case 'calendar-confirm':if(m.confirm)return calendarRequest(m,m.confirm);break;
    case 'calendar-copy':
      try{await navigator.clipboard.writeText(m.data.link);m.copied=true;m.manual=false}
      catch{m.manual=true}
      if(m===modal){show();$('#calendarAddress')?.select()}
      break;
  }
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&modal?.type==='calendar'&&!modal.confirm&&modal.data?.generation)calendarRequest(modal);
});
