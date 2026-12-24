// The person, the browser and the Home Screen app can each have different
// permissions. Only timing lives here. The server still owns registrations.
const needsInstall=ios&&!installed;
const reminderKey=optKey+(needsInstall?'.browser':'.device');
const dayMs=86400000;
let memoryReminder={},inviteStart=null,inviteTimer,visibleVisit=false;
let storage='localStorage';
function reminder(value){
  if(value)memoryReminder=value;
  while(storage){
    try{
      const store=window[storage];
      if(value)store.setItem(reminderKey,JSON.stringify(value));
      else{
        const raw=store.getItem(reminderKey);
        let saved;
        try{saved=JSON.parse(raw)}catch{}
        memoryReminder=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
      }
      return memoryReminder;
    }catch{storage=storage==='localStorage'?'sessionStorage':null}
  }
  return memoryReminder;
}
function hideOffer(){
  $('#device-offer')?.replaceChildren();
}
function snoozeAlerts(){
  hideOffer();
  const now=Date.now();
  reminder({seen:now,asked:now});
}
function cancelInvite(){
  clearTimeout(inviteTimer);
  inviteStart=null;
}
function safeToInvite(){
  return !document.hidden&&!sheet.open&&!working&&!alertBusy&&!pushTarget&&!pendingNotice&&
    screenTab!=='Camera'&&!kitchen.timers.length&&!$('#nudge .live-update')&&
    !document.activeElement?.matches('input,textarea,[contenteditable]')&&
    ![...document.querySelectorAll('main textarea, main input[type=text], main input[type=search], main input:not([type])')].some(e=>e.value.trim());
}
function enterAlerts(){
  if(visibleVisit||document.hidden)return;
  visibleVisit=true;
  const now=Date.now(), {seen,asked,returning}=reminder();
  // Preserve a missed opportunity across an editor, deep link or offline open.
  const last=Number.isFinite(asked)&&asked>0?Math.min(now,asked):0;
  const away=Number.isFinite(seen)&&seen>0&&now-seen>=3*dayMs&&now-last>=3*dayMs;
  reminder({seen:now,asked:last,returning:away||returning===true});
  if((needsInstall||supported)&&!location.hash&&safeToInvite())inviteStart=performance.now();
  initPush();
}
function leaveAlerts(){
  hideOffer();
  cancelInvite();
  if(visibleVisit)reminder({...reminder(),seen:Date.now()});
  visibleVisit=false;
}
function offerReplyAlert(){
  return !!pushState&&!pushState.enabled&&(needsInstall||supported);
}
function reconcileInvite(){
  const reply=$('.reply-alert');
  if(reply)reply.hidden=!offerReplyAlert();
  if(pushState?.enabled){
    hideOffer();
    // If permission is later lost, the next visit can explain how to restore it.
    reminder({seen:Date.now()});
    cancelInvite();
  }
  if(inviteStart===null||!pushState)return;
  const seq=alertCheck;
  clearTimeout(inviteTimer);
  inviteTimer=setTimeout(()=>{
    if(seq!==alertCheck||inviteStart===null||performance.now()-inviteStart>4000)return;
    cancelInvite();
    if(!safeToInvite()||!pushState||pushState.enabled)return;
    const {asked,returning}=reminder();
    if(asked&&needsInstall&&pushState.elsewhere)return;
    if(asked&&!returning&&Date.now()-asked<7*dayMs)return;
    const offer=$('#device-offer');
    if(!offer)return;
    offer.innerHTML=btn('show-invite',icon('bell',18)+(needsInstall?'Add pe masă to your Home Screen':'Get notified about your plans'),'plain')+btn('later-invite','Not now','plain');

  },Math.max(0,400-(performance.now()-inviteStart)));
}
for(const event of ['pointerdown','keydown','wheel','click','touchstart'])
  document.addEventListener(event,cancelInvite,{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>document.hidden?leaveAlerts():enterAlerts());
window.addEventListener('pagehide',leaveAlerts);

function notificationPreview(){
  return '<div class="alert-example"><div><img src="/icon-192.png" width="46" height="46" alt="">'+
    '<div><b>pe masă</b><span>Example</span><p>A new note on a recipe.</p></div></div></div>';
}
function installPreview(){
  return '<div class="install-preview"><img src="/icon-180.png" width="62" height="62" alt=""><div><b>pe masă</b><small>Open your plans in one tap on your '+(isPad?'iPad':'iPhone')+'.</small></div></div>';
}
function invitationSheet(){
  const name=esc(people[partner()]);
  let title='Want a heads-up?', body='', action='', later='Not now';
  if(needsInstall){
    title='Add to Home Screen';
    body=pushState?.elsewhere?
      '<p>Already have the sunflower icon? Open it on your Home Screen to manage notifications from '+name+'.</p>'+
        '<details><summary>How to add the icon</summary>'+installGuide()+'</details>':
      installGuide();
    later='Got it';
  }else if(pushState?.enabled){
    title='Notifications are on';
    body='<p>You’ll get updates from '+name+' on this device. Want to try one now?</p>';
    action=btn('test-alert',icon('bell')+'Send me a test','secondary wide');
    later='Done';
  }else if(Notification.permission==='denied'){
    title='Notifications are off';
    body=blockedGuide();
    action=btn('retry-alerts','Check again','primary wide');
  }else if(pushState){
    const reconnect=selectedAlerts();
    const permitted=Notification.permission==='granted';
    if(reconnect||permitted)title='Connect notifications?';
    body='<p>Get notified when '+name+' suggests dinner, leaves a recipe note or updates a shared task.</p>';
    action=btn('enable-alert',icon('bell')+(reconnect?'Reconnect this device':permitted?'Connect this device':'Turn on notifications'),'primary wide');
  }else{
    title='Check notifications';
    action=btn('retry-alerts','Try again','primary wide');
  }
  return dialogBody(title,'<div class="alert-invite">'+(needsInstall?installPreview():notificationPreview())+body+
    '<p role="status" id="push-message">'+esc(alertError)+'</p></div>',
    '<div class="foot alert-actions">'+action+btn('close',later,action?'plain wide':'primary wide')+'</div>');
}
