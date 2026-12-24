let pushState=null, alertBusy=false, seenTimer;
const isPad=/iPad/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const ios=isPad||/iPhone|iPod/.test(navigator.userAgent);
const installed=matchMedia('(display-mode: standalone)').matches || navigator.standalone===true;
const supported='Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
const unread=(target)=>home.updates.some(u=>!u.read && u.target===target);
const unreadCount=()=>new Set(home.updates.filter(u=>!u.read).map(u=>u.target)).size;
function updateBell(){
  const bell=$('#bell'),count=unreadCount();
  bell.innerHTML=icon('bell',22)+(count?'<span>'+count+'</span>':'');
  bell.setAttribute('aria-label','Updates'+(count?', '+count+' unread':''));
  if(navigator.setAppBadge && supported && Notification.permission==='granted') navigator.setAppBadge(count).catch(()=>{});
}
function targetName(t){
  if(t==='notifications')return 'Notifications';
  if(t==='calendar')return 'Calendar';
  if(t.startsWith('outing:'))return 'Outing';
  if(t==='places'||t.startsWith('place:'))return 'Places';
  if(t.startsWith('recipe:'))return 'Recipe notes';
  if(t.startsWith('dish:'))return 'Recipes';
  if(t==='tasks'||t.startsWith('task:'))return 'Tasks';
  if(t==='groceries')return 'Groceries';
  if(!/^\d{4}-\d\d-\d\d\/[012]$/.test(t))return 'Updates';
  return dayName(dayOf(t))+' · '+slots[slotOf(t)];
}
function currentTarget(){
  if(modal?.type==='notes')return modal.target;
  if(tripKey)return 'outing:'+tripKey;
  if(screenTab==='Places'){
    if(book.error||book.rev<home.placeRevision)return '';
    return book.focus && byID(book.focus)?'place:'+book.focus:'places';
  }
  if(screenTab==='Lists')return listTab==='Tasks'&&taskOwner!=='all'?'':listTab.toLowerCase();
  if(screenTab==='Today'||screenTab==='Week'&&(wide.matches||showDetail))return activeKey;
  return '';
}
let taskSeenTimer;
function visibleTasks(){
  clearTimeout(taskSeenTimer);
  if(screenTab!=='Lists'||listTab!=='Tasks'||document.hidden||sheet.open)return;
  const rev=home.revision;
  taskSeenTimer=setTimeout(()=>{
    if(document.hidden||sheet.open||screenTab!=='Lists'||listTab!=='Tasks')return;
    const visible=taskViewport();
    for(const row of document.querySelectorAll('li[data-task]')){
      const target='task:'+row.dataset.task;
      if(unread(target)&&visible(row))seenThrough(target,rev);
    }
  },1800);
}
function mealReplyVisible(){
  const last=$('.focus .chat .thread > .message:last-child')?.getBoundingClientRect();
  const edge=wide.matches?innerHeight:$('nav').getBoundingClientRect().top;
  return !!last&&last.bottom>0&&last.bottom<=edge+1;
}
function visibleAlert(){
  visibleTasks();
  clearTimeout(seenTimer);
  const target=currentTarget();
  if(!target||document.hidden||sheet.open&&modal?.type!=='notes'||!unread(target))return;
  const rev=home.revision;
  seenTimer=setTimeout(async()=>{
    if(document.hidden||sheet.open&&modal?.type!=='notes'||currentTarget()!==target||!unread(target))return;
    if(target.startsWith('recipe:')&&!notesVisible(rev))return;
    if(target.startsWith('place:') && home.updates.some(u=>!u.read && u.target===target && u.kind==='placeReply') && !placeReplyVisible())return;
    if(target.startsWith('outing:')){
      const card=$('.outing-card');
      if(!card||card.getBoundingClientRect().bottom<=0)return;
      const latest=home.updates.find(u=>u.target===target);
      if(latest?.kind==='outing.reply'&&!tripReplyVisible())return;
    }
    if(target.includes('/')){
      const el=$('.focus');
      if(!el||el.getBoundingClientRect().bottom<=0)return;
      const latest=home.updates.find(u=>u.target===target);
      if(latest?.kind==='reply'&&!mealReplyVisible())return;
    }
    await seenThrough(target,rev);
  },1400);
}
async function seenThrough(target,rev){
  try{
    const r=await postJSON('/api/seen',{target,rev});
    if(!r.ok)return;
    for(const u of home.updates)if(u.target===target&&u.rev<=rev&&!u.read){u.read=true;home.seen++}
    if($('#nudge .live-update')?.dataset.value===target&&!unread(target))$('#nudge').replaceChildren();
    if(target.startsWith('task:')&&!unread(target))$('[data-task="'+CSS.escape(target.slice(5))+'"] .task-dot')?.remove();
    updateBell();paintDots();
    if(modal?.type==='updates')show();
    const reg=await navigator.serviceWorker?.getRegistration();
    const list=await reg?.getNotifications();
    for(const n of list||[])if(n.data?.target===target&&n.data.rev<=rev)n.close();
  }catch{}
}
function tripReplyVisible(){
  const last=$('.outing-chat .message:last-child')?.getBoundingClientRect();
  return last&&last.bottom>0&&last.bottom<=(wide.matches?innerHeight:$('nav').getBoundingClientRect().top);
}
function paintDots(){
  for (const b of document.querySelectorAll('nav .tab,.switcher button,.agenda-row,.recipe-notes,.task-news')){
    const name=b.dataset.value||'';
    const on=home.updates.some(u=>{
      if(u.read)return false;
      if(u.target.startsWith('recipe:')||u.target.startsWith('dish:'))return name==='Recipes'||name===u.target;
      if(u.target.startsWith('task:'))return name==='Lists'||name==='Tasks'||name===u.target;
      if(u.target.startsWith('outing:')){
        return name==='Today'||name===u.target.slice(7)&&!b.dataset.original;
      }
      return (
      name==='Places'?u.target==='places'||u.target.startsWith('place:'):
      name==='Lists'?['tasks','groceries'].includes(u.target):
      name==='Week'?u.target.includes('/')&&dayOf(u.target)!==first:
      name==='Today'?u.target.includes('/'):
      u.target===name.toLowerCase());
    });
    b.classList.toggle('has-news',on);
  }
}
function placeReplyVisible(){
  const reply=$('.place-chat .message:last-child');
  const box=reply?.getBoundingClientRect();
  const frame=$('.place-chat .thread')?.getBoundingClientRect();
  const bottom=wide.matches?innerHeight:$('nav').getBoundingClientRect().top;
  return box && box.bottom>Math.max(0,frame.top) && box.bottom<=Math.min(bottom,frame.bottom+1);
}
function newNotice(state,base){
  const u=state.updates.find(u=>u.rev>base&&!u.read);
  if(!u)return;
  if(sheet.open){
    if(modal?.type==='notes'&&u.target===modal.target)return;
    if(modal?.type!=='updates'){pendingNotice=u;showPending()}
    return;
  }
  if(u.target===currentTarget() && !document.activeElement?.matches('input,textarea')){
    if(u.kind==='placeReply'){
      // Wait until the updated thread has a measurable position.
      book.pendingReply=u;
      return;
    }
    if(u.kind==='outing.reply'){incomingReply=u;return}
    else if(u.kind!=='reply')return;
  }
  showNotice(u);
}
function updateButton(u,content,cls){
  return btn('update',content,cls,u.target,'data-rev="'+Number(u.rev)+'"');
}
function showNotice(u){
  const n=$('#nudge');
  n.innerHTML=updateButton(u,icon('bell',18)+'<span><small>'+esc(targetName(u.target))+'</small>'+esc(u.title)+'</span>'+icon('right',16),'live-update')
    +btn('hide-notice',icon('close',17),'dismiss','','aria-label="Dismiss update"');

}
let pendingNotice=null,pushTarget='',pendingRev=0;
// A tap can beat both a suspended tab's long poll and a pending local edit.
function followPush(target,rev=0){
  if(!target||typeof target!=='string')return;
  cancelInvite();
  pushTarget=target;pendingRev=Number.isSafeInteger(rev)?rev:0;
  if(!finishPush()&&pendingRev>home.revision){
    if(sheet.open&&!['kitchen','notes','profile','settings','updates'].includes(modal?.type))
      notify('Finish your edit to open the update.');
    wake();
  }
}
function finishPush(){
  if(!pushTarget||working)return false;
  if(pendingRev>home.revision){
    if(!deferred||deferred.revision<pendingRev||!['kitchen','notes','profile','settings'].includes(modal?.type))return false;
    closeSheet();
    return false; // closeSheet flushes the deferred state, then routes once.
  }
  const target=pushTarget,rev=pendingRev;pushTarget='';pendingRev=0;
  openTarget(target,rev);return true;
}
function showPending(){
  sheet.querySelector('.sheet-alert')?.remove();
  if(!pendingNotice||!sheet.open||modal?.type==='updates')return;
  const u=pendingNotice;
  if(u.target===modal?.target)return;
  const safe=['notes','kitchen','profile','settings'].includes(modal.type);
  const title=esc(u.title);
  const msg=safe?updateButton(u,icon('bell',17)+'<span>'+title+'</span>'+icon('right',16),'live-update'):icon('bell',17)+'<span>'+title+'</span>';
  sheet.querySelector('.modal-head')?.insertAdjacentHTML('afterend','<div class="sheet-alert" role="status">'+msg+btn('hide-notice',icon('close',17),'dismiss','','aria-label="Dismiss update"')+'</div>');
}
function openTarget(t,rev=0){
  cancelInvite();
  if(modal?.target===t&&modal?.type==='notes'){loadNotes(modal);return}
  if(!working&&['kitchen','notes'].includes(modal?.type)){
    pendingNotice=null;closeSheet();flush();
  }
  if(working || sheet.open && !['updates','settings','profile'].includes(modal?.type)){
    pushTarget=t;pendingRev=rev;
    notify('Finish your edit to open the update.');return;
  }
  $('#nudge').replaceChildren();
  if(t.startsWith('timer:')){openTimer(t.slice(6));return}
  if(t.startsWith('task:')){openTask(t);return}
  // Settings and past meals have no visible conversation to acknowledge.
  // Only a tap on an actual update counts, never opening settings by itself.
  const meal=/^\d{4}-\d\d-\d\d\/[012]$/.test(t);
  const pastMeal=meal&&!days.includes(dayOf(t));
  if((pastMeal||['notifications','calendar','alerts','recipes','deco'].includes(t))&&
     home.updates.some(u=>u.target===t&&u.rev===rev&&!u.read))seenThrough(t,rev);
  if(t==='notifications'){openSettings();return}
  if(t.startsWith('recipe:')){
    const id=t.slice(7);
    if(!Object.hasOwn(recipes,id))return openUpdates();
    go('Recipes');openNotes(id);return;
  }
  if(t==='calendar'){openCalendar();return}
  if(t==='deco'&&site.camera){go('Camera');return}
  if(t.startsWith('dish:')){
    const id=t.slice(5);
    go('Recipes');
    if(personal(id)&&!home.book?.[id]){notify('That recipe is no longer available.');return}
    if(Object.hasOwn(recipes,id)){openKitchen(id);seenThrough(t,home.revision)}
    return;
  }
  if(t==='recipes'){go('Recipes');return}
  if(t==='week'){go('Week');return}
  if(t==='plan-outing'){go('Week');startOuting('');return}
  if(t.startsWith('outing:')){
    const id=t.slice(7);
    if(!trip(id)){
      if(modal?.type==='updates')closeSheet();
      go('Week');notify('Checking the latest outing…');
      fetch('/api/state',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(s=>{
        if(s)receive(s);
        if(screenTab!=='Week'||sheet.open||showDetail)return;
        if(trip(id))openTarget(t);else notify('That outing is no longer available.');
      }).catch(()=>notify('Reconnect to open this plan.'));
      return;
    }
    openTrip(id,true);
    if(home.updates.find(u=>u.target===t)?.kind==='outing.reply')$('.outing-chat .message:last-child')?.scrollIntoView({block:'center'});
    visibleAlert();return;
  }
  if(t==='places'||t.startsWith('place:')){
    filters=initialFilters();book.map=false;
    book.followReply=home.updates.find(u=>u.target===t)?.kind==='placeReply';
    showPlace(t==='places'?'':t.slice(6));return;
  }
  if(t==='alerts'){openUpdates();return}
  if(t==='groceries'||t==='tasks'){
    taskOwner='all';
    listTab=t==='tasks'?'Tasks':'Groceries';go('Lists');return;
  }
  if(pastMeal||!meal){if(modal?.type!=='updates')openUpdates();return}
  go(dayOf(t)===first?'Today':'Week',t);
  if(home.updates.find(u=>u.target===t)?.kind==='reply') $('.focus .chat .thread > .message:last-child')?.scrollIntoView({block:'center'});
  visibleAlert();
}
function updateTime(when){
  const at=new Date(when);
  const zone={timeZone:timezone};
  const date=at.toLocaleDateString('sv-SE',zone);
  const label=date===first?'Today':date===shift(first,-1)?'Yesterday':at.toLocaleDateString('en-GB',{...zone,day:'numeric',month:'short'});
  return label+' '+at.toLocaleTimeString('en-GB',{...zone,hour:'2-digit',minute:'2-digit'});
}
function updateSheet(){
  const only=!!modal.only;
  const feed=home.updates.filter(u=>!only||!u.read).map(u=>{
    const time=u.kind==='existing'?'Earlier':updateTime(u.when);
    const dest=targetName(u.target);
    const glyph=u.target==='notifications'?'bell':u.target.startsWith('recipe:')?'recipes':u.target.startsWith('task:')?'lists':u.target.startsWith('place')?'places':u.target.startsWith('outing:')||u.target==='calendar'?'calendar':u.target==='tasks'?'lists':u.target==='groceries'?'bag':'today';
    return updateButton(u,`<i class="update-icon" ${u.read?'':'aria-label="Unread" role="img"'}>${icon(glyph,18)}</i><span><small class="update-meta"><span>${esc(dest)}</span><time>${time}</time></small><b>${esc(u.title)}</b><small>${esc(u.detail)}</small></span>`+icon('right',18),
      'update-row'+(u.read?'':' fresh'));
  });
  const label=pushState?.enabled?'Manage notifications':needsInstall?'Set up Home Screen alerts':
    supported&&Notification.permission==='granted'?'Connect notifications':'Turn on notifications';
  const settings=btn('settings',icon('bell',17)+label+icon('right',16),'notice-setting');
  const more=feed.length>10?'<details><summary>Older updates</summary>'+feed.slice(10).join('')+'</details>':'';
  const mark=unreadCount()?btn('read-all','Mark all as read','plain wide'):'';
  const filter=home.updates.length?'<div class="switcher activity-filter">'+['All','Unread'].map((v,i)=>btn('inbox-filter',v,'',i,'aria-pressed="'+(!!i===only)+'"')).join('')+'</div>':'';
  return dialogBody('Updates',filter+(feed.length?feed.slice(0,10).join('')+more+mark:only?empty('You’re caught up.'):empty('You’ll see new plans, places and replies from '+people[partner()]+' here.')),
    '<div class="foot activity-settings">'+settings+'</div>');
}
function installGuide(){
  return '<ol class="install-guide"><li>In Safari, tap <b>'+icon('share',17)+' Share</b>.'+(isPad?'':' If it’s hidden, open the page menu or <b>More (…)</b>.')+'</li>'+
    '<li>Choose <b>Add to Home Screen</b>. Tap <b>View More</b> if needed.</li>'+
    '<li>Keep <b>Open as Web App</b> on and tap <b>Add</b>.</li></ol>'+
    '<p>Open the sunflower icon. Sign in with your passkey if asked, then choose whether to get alerts.</p>';
}
function blockedGuide(){
  return ios?'<p>In <b>Settings → Notifications → pe masă</b>, turn on <b>Allow Notifications</b>. Come back here to finish.</p>':
    '<p>Open the site settings for <b>'+esc(location.hostname)+'</b> in your browser. Set <b>Notifications</b> to <b>Allow</b>, then come back here.</p>';
}
const optKey='pe-masa.alerts.'+home.actor;
let alertError='',alertCheck=0;
function selectedAlerts(){try{return localStorage.getItem(optKey)==='yes'}catch{return false}}
function alertStatus(){
  if(!pushState)return '';
  const status=pushState.enabled?'Connected':supported&&Notification.permission==='granted'?'Not connected':'Off';
  return '<div class="delivery-status"><div>'+avatar(home.actor)+'<span>This device</span><b>'+status+'</b></div>'+
    '<div>'+avatar(partner())+'<span>'+people[partner()]+'</span><b>'+(pushState.partner?'Device registered':'No device yet')+'</b></div></div>';
}
function settingsSheet(){
  if(alertBusy)return dialogBody('Notifications','<p role="status">Checking this device…</p>','',modal.back);
  if(modal.invite)return invitationSheet();
  let body;
  const intro='<p>Get alerts for recipe notes, meal decisions, outings, places, messages and shared tasks. Grocery checkmarks stay quiet.</p>';
  if(needsInstall)body=installPreview()+installGuide();
  else if(!supported)body='<p>Updates are available inside pe masă. For Lock Screen alerts, open the Home Screen app on iPhone or iPad.</p>';
  else if(Notification.permission==='denied')body=blockedGuide()+btn('retry-alerts','Check again','secondary wide');
  else if(pushState?.enabled)body=intro+
    btn('test-alert',icon('bell')+'Send a test to this device','primary wide')+
    '<label class="lock-choice"><input type="checkbox" id="show-detail" '+(pushState.details?'checked':'')+'>Show meal details on the Lock Screen</label>'+
    btn('disable-alert','Turn off on this device','plain wide');
  else body=intro+btn('enable-alert',icon('bell')+(Notification.permission==='granted'?'Connect this device':'Turn on notifications'),'primary wide','',pushState?'':'disabled')+
    empty('Private by default. Messages and task names stay inside pe masă.');
  return dialogBody(needsInstall&&modal.back!=='updates'?'Add to Home Screen':'Notifications',(needsInstall?'':alertStatus())+body+'<p id="push-message" role="status">'+esc(alertError)+'</p>'+(alertError&&!pushState?btn('retry-alerts','Check connection','secondary wide'):'')+(needsInstall?'':empty('Each of you needs to connect your own device.')),'',modal.back);
}
function settingsOrigin(){
  const back=modal?.type==='profile'?'profile':modal?.type==='updates'?'updates':'';
  return {back,only:back==='updates'&&modal.only};
}
function openSettings(){
  show({type:'settings',...settingsOrigin()});
  initPush();
}
function openUpdates(){
  $('#nudge').replaceChildren();
  show({type:'updates',only:modal?.back==='updates'&&modal.only});
}
async function checkPush(seq){
  alertError='';
  try {
    const response=await fetch('/api/alerts',{cache:'no-store',signal:AbortSignal.timeout(9000)});
    if(!response.ok)throw Error();
    const status=await response.json();
    if(seq!==alertCheck)return;
    if(status.actor!==home.actor){location.replace('/');return}
    const available=supported&&!needsInstall&&Notification.permission!=='denied';
    const reg=available?await registerWorker():null;
    const sub=reg&&Notification.permission==='granted'?await reg.pushManager.getSubscription():null;
    const current=sub?await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.toJSON().endpoint)):null;
    const matches=current&&status.device===Array.from(new Uint8Array(current),n=>n.toString(16).padStart(2,'0')).join('');
    if(seq!==alertCheck)return;
    pushState={...status,enabled:!!matches&&status.enabled,elsewhere:status.elsewhere||status.enabled&&!matches};
    // Only restore a subscription the same profile explicitly enabled on this device.
    if(sub&&!pushState.enabled&&selectedAlerts()){
      const r=await postJSON('/api/alerts',{actor:home.actor,action:'on',subscription:sub.toJSON(),details:status.details});
      if(!r.ok)throw Error();
      const saved=await r.json();if(seq!==alertCheck)return;
      pushState=saved;
    }
  }catch{if(seq===alertCheck){alertError='Couldn’t check this device. Reconnect and try again.';pushState=null}}
}
async function initPush(retry=false){
  if(alertBusy)return;
  const seq=++alertCheck;
  await checkPush(seq);
  if(seq!==alertCheck)return;
  if(retry&&pushState&&supported&&Notification.permission==='denied')alertError='Notifications are still off in Settings.';
  reconcileInvite();
  refreshTimerButtons();
  if(modal?.type==='settings'||modal?.type==='updates') show();
}
async function setPush(action,details=false){
  if(alertBusy||!pushState)return;
  alertBusy=true;alertError='';
  const seq=++alertCheck,owner=modal;
  let message='';
  const status=text=>{if(modal===owner&&$('#push-message'))$('#push-message').textContent=text};
  sheet.querySelectorAll('[data-do="enable-alert"],[data-do="test-alert"],[data-do="disable-alert"],#show-detail').forEach(b=>b.disabled=true);
  try{
    let sub;
    status('Checking this device…');
    if(action==='on'){
      const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
      if(permission!=='granted'){
        if(modal===owner&&owner.invite)closeSheet();
        message='Notifications are off.';
        return;
      }
      const reg=await navigator.serviceWorker.ready;
      const raw=pushState.publicKey.replace(/-/g,'+').replace(/_/g,'/');
      const key=Uint8Array.from(atob(raw.padEnd(Math.ceil(raw.length/4)*4,'=')),c=>c.charCodeAt(0));
      sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    }
    const r=await postJSON('/api/alerts',{actor:home.actor,action,details,subscription:sub?.toJSON()});
    if(!r.ok){
      const reason=r.status===422?(await r.json()).message:'';
      if(reason.startsWith('This subscription expired')){
        try{localStorage.removeItem(optKey)}catch{}
        const reg=await navigator.serviceWorker.getRegistration();
        await (await reg?.pushManager.getSubscription())?.unsubscribe();
      }
      throw new Error(reason);
    }
    pushState=await r.json();
    if(action==='off')clearTimerAlerts();
    if(action==='on'||action==='off'){
      try{localStorage.setItem(optKey,action==='on'?'yes':'no')}catch{}
    }
    if(action==='off'){
      snoozeAlerts();
      const reg=await navigator.serviceWorker.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
      navigator.clearAppBadge?.().catch(()=>{});
    }
    if(action==='test')message='Test sent. Check Notification Centre on this device.';
    else if(!owner.invite)message=action==='on'?'Connected. Send a test to check delivery.':'Saved.';
  }catch(error){
    await checkPush(seq);
    message=error.message?.startsWith('This subscription')||error.message?.startsWith('The push service')?error.message:
      action==='on'&&Notification.permission==='granted'?'Alerts are allowed, but this device didn’t connect. Try again shortly.':
      'Couldn’t confirm delivery. Check notification settings and try again.';
  }finally{
    alertBusy=false;
    reconcileInvite();
    if(modal?.type==='settings'){
      show();
      if(message)status(message);
    }
  }
}
function openFromURL(){
  if(location.hash)cancelInvite();
  if(location.hash==='#save-place'||location.hash.startsWith('#save-place=')){
    let text=location.hash.slice('#save-place='.length);
    history.replaceState(null,'','/');
    if(working||sheet.open){notify('Finish your edit to save a place.');return}
    showPlace('');editPlace();
    if(text){
      // Shortcuts may pass either an encoded input or the whole Maps URL.
      if(!/^https:\/\//i.test(text))try{text=decodeURIComponent(text)}catch{text=''}
      applyMapText(modal,text.length<=4300?text:'');
      // A shared link is an unchanged preview until the first manual edit.
      modal.originalPlace=placeFields(modal);
    }
    return;
  }
  if(!location.hash.startsWith('#open='))return;
  const params=new URLSearchParams(location.hash.slice(1));
  history.replaceState(null,'','/');
  followPush(params.get('open'),Number(params.get('rev')));
}
navigator.serviceWorker?.addEventListener('message',e=>{
  if(e.data?.open)followPush(e.data.open,e.data.rev);
  wake();
});
document.addEventListener('change',e=>{if(e.target.id==='show-detail')setPush('details',e.target.checked)});
window.addEventListener('scroll',visibleAlert,{passive:true});
document.addEventListener('scroll',e=>{if(e.target.matches?.('.place-chat .thread'))visibleAlert()},{capture:true,passive:true});

window.addEventListener('hashchange',openFromURL);

async function markAll(){
  const rev=home.revision;
  const targets=new Set(home.updates.filter(u=>!u.read).map(u=>u.target));
  try{
    await Promise.all([...targets].map(async target=>{
      const r=await postJSON('/api/seen',{target,rev});
      if(!r.ok)throw Error();
    }));
    for(const u of home.updates)if(!u.read && u.rev<=rev){u.read=true;home.seen++}
    updateBell();paintDots();if(modal?.type==='updates')show();
    const reg=await navigator.serviceWorker?.getRegistration();
    for(const n of await reg?.getNotifications()||[])if(n.data?.rev<=rev)n.close();
  }catch{notify('Reopen updates to check what was read.')}
}
