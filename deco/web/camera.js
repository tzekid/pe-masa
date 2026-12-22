'use strict';
const el=id=>document.getElementById(id);
el('backHome').href=householdOrigin+'/';
let code=new URLSearchParams(location.hash.slice(1)).get('setup')||'';
const embedded=location.pathname==='/embed';
document.body.classList.toggle('embedded',embedded);
if(embedded)code='';
history.replaceState(null,'',embedded?'/embed':'/');
let audioState='offline';
const informVoice=()=>document.dispatchEvent(new Event('viewerstate'));
let signed=false,watching=false,version=0,oldURL=null,lastTime=0,lastFresh=0,opts=null,guest=false;
let mode='',capture=null,clearTimer=0;
const ends=ms=>new Date(ms).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})+'.';
const notes={
  permission:['Permission needed','Camera access is off.','Photos and live view need approval on the Mac. Ask for access when someone can click Allow there.'],
  awaiting:['Waiting','Allow camera access on the Mac.','Choose Allow on the Mac, then the live picture will appear here.'],
  offline:['Offline','Waiting for the Mac to connect.','The laptop may be asleep or disconnected.'],
  denied:['Access off','Camera access is off.','On the Mac, allow Camera in System Settings → Privacy & Security → Camera.'],
  busy:['In use','Another app is using the camera.','Try again when the camera is free.'],
  failed:['Unavailable','The camera did not start.','Stop and start again to retry.'],
  'no-camera':['Unavailable','No built-in camera found.','Check that the laptop lid is open.'],
  idle:['Ready','Live view is off.','The camera turns off a few seconds after the last viewer leaves.'],
  approval:['Waiting','Camera access is pending.','Someone at home needs to approve the camera on the Mac.'],
  starting:['Connecting','Starting the camera…','The first picture may take a few seconds.'],
  live:['Live','',''],
  taking:['Taking photo','Waiting for a fresh picture…','Keep this page open for a moment.'],
  photo:['Photo','','Only visible here. The photo clears when you leave this tab or after five minutes.'],
  timeout:['No photo','No picture arrived.','Check that the laptop is awake and try again.'],
  pending:['Busy','A photo is already in progress.','Wait a few seconds, then try again.']
};
const post=(path,data={},keepalive=false)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(data),keepalive});
async function json(path,data){
 const r=await post(path,data);if(!r.ok)throw Error('http'+r.status);return r.json();
}
function resetPicture(){
 clearTimeout(clearTimer);
 el('image').hidden=true;el('image').removeAttribute('src');el('blank').hidden=false;
 if(oldURL)URL.revokeObjectURL(oldURL);oldURL=null;lastTime=0;
}
function picture(data,status){
 const previous=oldURL;oldURL=URL.createObjectURL(data);el('image').src=oldURL;
 el('image').alt=status==='photo'?'Photo from the camera':'Live view';
 el('image').hidden=false;el('blank').hidden=true;show(status);
 if(previous)URL.revokeObjectURL(previous);
}
function show(status){
 if(guest&&['permission','awaiting','denied'].includes(status))status='approval';
 mode=status;informVoice();
 const [title,blank,note]=notes[status]||notes.offline;
 const speakerHint=status==='idle'?(audioState==='muted'?' The Mac speaker is muted.':audioState==='offline'?' The Mac speaker is offline.':''):'';
 el('state').textContent=title;el('state').classList.toggle('live',status==='live');
 el('hint').textContent=note+speakerHint;el('blank').textContent=blank;
 if(status!=='live'&&status!=='photo')resetPicture();
 el('watch').classList.toggle('streaming',watching||status==='taking');
 el('watch').textContent=status==='taking'?'Cancel':watching?'Stop live view':status==='permission'?'Ask Mac for access':status==='approval'?'Check again':'Start live view';
 el('photo').disabled=!['live','idle','photo','timeout'].includes(status);
 el('photoLabel').textContent=status==='photo'?'Retake':'Take photo';
 el('clear').hidden=status!=='photo';
}
function welcome(){
 el('welcome').textContent=code?'Set up your passkey':'Check the camera';
 el('intro').textContent=code?'Save a passkey on this device. You’ll use it to unlock your private camera.':'Use your camera passkey. The camera stays off until you start it.';
 el('signin').textContent=code?'Create passkey':'Use passkey';
}
function locked(){
 watching=false;version++;signed=false;guest=false;mode='';capture?.abort();capture=null;resetPicture();
 informVoice();el('lock').hidden=true;el('viewer').hidden=true;el('gate').hidden=false;welcome();
}
function pause(){
 if(!watching&&!capture&&mode!=='photo')return;
 const pending=watching||!!capture;
 watching=false;version++;capture?.abort();capture=null;show('idle');
 if(pending)post('/pause',{},true).catch(()=>{});
}
function enter(status){
 signed=true;el('gate').hidden=true;el('viewer').hidden=false;el('lock').hidden=false;
 guest=!!status.guest;audioState=status.speaker||'offline';
 el('deadline').textContent='Unlock again after '+ends(status.sessionUntil);
 show(['live','starting'].includes(status.status)?'idle':status.status);
}
async function prepare(){
 el('signin').disabled=true;opts=null;
 try {
  opts=await json('/options',{enroll:!!code,code});el('message').textContent='';
  if(opts.guestUntil){
    el('welcome').textContent='Set up camera access';
    el('intro').textContent='Save a passkey to see the camera. This invitation expires '+ends(opts.guestUntil);
  }
 }catch(e){
  if(code&&e.message==='http403'){
    code='';welcome();await prepare();
    el('message').textContent='This invitation has expired or was already used. If you saved a passkey, you can use it here.';
    return;
  }
  el('message').textContent=e.message==='http410'?'This camera session has ended.':e.message==='http403'?'Open the private setup link in Safari, or use the camera address if you already saved your passkey.':'Could not connect. Tap to retry.';
 }
 el('signin').disabled=false;
}
el('signin').onclick=async()=>{
 if(!window.PublicKeyCredential||!window.SimpleWebAuthnBrowser){el('message').textContent='Open the original link in Safari on your iPhone.';return;}
 if(!opts){await prepare();return;}
 el('signin').disabled=true;el('message').textContent='';
 try {
  const {options,nonce}=opts;
  const response=code?await SimpleWebAuthnBrowser.startRegistration({optionsJSON:options}):await SimpleWebAuthnBrowser.startAuthentication({optionsJSON:options});
  const result=await json('/verify',{nonce,response,code});
  if(result.registered){
   code='';welcome();await prepare();el('message').textContent='Passkey saved. Tap Use passkey to unlock.';return;
  }
  opts=null;enter(await json('/status'));
 }catch(e){
  await prepare();if(opts)el('message').textContent=e.name==='NotAllowedError'?'Passkey cancelled. Try again in Safari.':'Please try your passkey again.';
 }finally{el('signin').disabled=false;}
};
el('lock').onclick=async()=>{locked();await post('/lock').catch(()=>{});await prepare();};
async function frame(v){
 if(v!==version||!watching||document.hidden)return;
 try{
  const r=await post('/view');
  if(v!==version||!watching)return;
  if(r.status===401||r.status===410){locked();await prepare();return;}
  if(!r.ok)throw Error();
  const availability=r.headers.get('X-Speaker')||'offline';
  if(audioState!==availability){audioState=availability;informVoice()}
  if(r.headers.get('Content-Type')==='image/jpeg'){
   const data=await r.blob();if(v!==version||!watching)return;
   const time=Number(r.headers.get('X-Frame-Time'));
   if(time!==lastTime){
    picture(data,'live');lastTime=time;lastFresh=Date.now();
   }
  }else{
   const {status}=await r.json();if(v!==version||!watching)return;
   if(guest && ['permission','awaiting','denied'].includes(status)){watching=false;version++;show('approval');return;}
   show(['live','idle'].includes(status)?'starting':status==='permission'?'awaiting':status);
   if(['failed','denied','no-camera','busy'].includes(status)){watching=false;version++;show(status);post('/pause').catch(()=>{});return;}
  }
 }catch{if(v===version)show('offline');}
 if(v===version && watching)setTimeout(()=>frame(v),oldURL?280:850);
}
async function takePhoto(){
 if(!signed||capture||document.hidden||el('photo').disabled)return;
 const v=++version,controller=new AbortController();
 watching=false;capture=controller;show('taking');
 const timer=setTimeout(()=>controller.abort(),12500);
 try{
  const r=await fetch('/photo',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:'{}',signal:controller.signal});
  if(v!==version||document.hidden)return;
  if(r.status===401||r.status===410){locked();await prepare();return;}
  if(!r.ok||r.headers.get('Content-Type')!=='image/jpeg'){
   const problem=await r.json();if(v===version)show(problem.status||'timeout');return;
  }
  const data=await r.blob();
  if(v!==version||document.hidden)return;
  const stamp=new Date(Number(r.headers.get('X-Frame-Time')));
  const lifetime=Number(r.headers.get('X-Photo-Lifetime'));
  if(!lifetime||lifetime<1){locked();await prepare();return;}
  picture(data,'photo');
  el('state').textContent='Photo · '+stamp.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  clearTimer=setTimeout(()=>{if(v===version)pause();},lifetime);
 }catch{if(v===version)show('timeout');}
 finally{clearTimeout(timer);if(capture===controller)capture=null;}
}
el('photo').onclick=takePhoto;
el('clear').onclick=()=>{pause();el('photo').focus();};
el('watch').onclick=()=>{if(watching||capture){pause();return;}watching=true;show('starting');frame(++version);};
// A status check never wakes the camera or requests a privacy prompt.
async function refreshState(){
 if(!signed||document.hidden||watching||capture)return;
 const v=version;
 try{
  const result=await json('/status'),status=result.status;
  if(v===version)audioState=result.speaker||'offline';
  if(v===version&&mode!=='photo')show(['live','starting'].includes(status)?'idle':status);
 }catch(e){
  if(v!==version)return;
  if(['http401','http410'].includes(e.message)){locked();await prepare();}
  else if(mode!=='photo')show('offline');
 }
}
setInterval(refreshState,5000);
setInterval(()=>{if(watching&&oldURL&&Date.now()-lastFresh>3500)show('offline');},700);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else refreshState();});
window.addEventListener('pagehide',pause);
window.addEventListener('message',e=>{
 if(embedded&&e.origin===householdOrigin&&e.source===parent&&e.data==='pause-deco')pause();
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
(async()=>{welcome();el('signin').disabled=true;
 if(!code){try{enter(await json('/status'));return;}catch{}}
 await prepare();
})();

if(embedded){
 const lock=el('lock');
 el('state').after(lock);
 const resize=()=>parent.postMessage({decoHeight:document.querySelector('main').getBoundingClientRect().height},householdOrigin);
 new ResizeObserver(resize).observe(document.querySelector('main'));
 resize();
}
