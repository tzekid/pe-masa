'use strict';
// Access starts with a deliberate tap. No audio leaves the browser before a hold.
(()=>{
 const mic=el('mic'),hold=el('hold'),off=el('disarm'),hint=el('voiceHint'),level=el('level');
 const supported=!!(navigator.mediaDevices?.getUserMedia&&window.AudioWorkletNode&&window.AudioContext);
 let resource=null,lease=null,armed=false,opening=false,pressed=false,generation=0,limit,notice='';
 const live=()=>signed&&watching&&mode==='live'&&!document.hidden;
 const unavailable=()=>audioState==='muted'?'The Mac speaker is muted.':audioState==='offline'?'The speaker helper is offline.':audioState==='busy'?'Someone else is talking.':'';
 function draw(){
   el('voice').hidden=!live();
   const reason=!supported?'Open Camera in Safari to use your microphone.':unavailable();
   const blocked=!!reason&&!pressed;
   mic.hidden=armed||blocked;mic.disabled=opening;
   mic.textContent=opening?'Checking microphone…':'Enable microphone';
   off.hidden=!resource||pressed;
   hold.hidden=!armed||blocked;
   hold.classList.toggle('speaking',pressed&&!!lease);
   el('talkLabel').textContent=pressed?(lease?'Speaking · release to stop':'Connecting…'):'Hold to talk';
   hint.textContent=pressed?(lease?'Sending to the Mac. Release to stop.':'Connecting to the Mac…'):
     reason||notice||(resource?'Mic ready for 30 seconds. Audio is sent only while you hold.':armed?'Hold to use your microphone, up to 20 seconds.':'Your voice will play on the Mac during live view.');
 }
 function release(local){
   if(!local)return;
   local.stream?.getTracks().forEach(t=>t.stop());
   local.node?.disconnect();local.source?.disconnect();
   local.ctx?.close().catch(()=>{});
 }
 function end(message='',disarm=false){
   const old=lease;
   generation++;clearTimeout(limit);
   lease=null;pressed=false;opening=false;notice=message;
   if(disarm)armed=false;
   const local=resource;resource=null;
   if(local?.node)local.node.port.onmessage=null;
   release(local);
   if(old)post('/talk/stop',{id:old.id},true).catch(()=>{});
   level.style.transform='scaleX(0)';draw();
 }
 async function prepareAudio(turn){
   const ctx=new AudioContext(),local={ctx};
   resource=local;
   const ready=ctx.resume().catch(()=>{});
   try{
     const tracks=await navigator.mediaDevices.getUserMedia({video:false,audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
     local.stream=tracks;
     if(turn!==generation){release(local);return}
     const track=tracks.getAudioTracks()[0];track.enabled=false;
     track.onended=()=>{if(resource===local)end('Microphone disconnected.',true)};
     await ready;
     await ctx.audioWorklet.addModule('/samples.js');
     if(turn!==generation){release(local);return}
     const node=new AudioWorkletNode(ctx,'deco-speech',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
     local.node=node;local.source=ctx.createMediaStreamSource(tracks);
     local.source.connect(node);node.connect(ctx.destination);
     return local;
   }catch(error){
     release(local);
     if(turn===generation)end(error.name==='NotAllowedError'?'Allow microphone access for Camera. If needed, open it in Safari.':'Microphone unavailable. Check this device and try again.',true);
   }
 }
 mic.onclick=async()=>{
   if(!live()||opening||unavailable())return;
   const turn=++generation;opening=true;notice='';draw();
   const local=await prepareAudio(turn);
   if(!local||turn!==generation)return;
   if(!live()||unavailable())return end('',true);
   armed=true;opening=false;draw();
   limit=setTimeout(()=>end('Mic released. Hold to reconnect.'),30000);
 };
 async function begin(){
   if(!armed||pressed||opening||!live()||unavailable())return;
   const turn=++generation;
   clearTimeout(limit);pressed=true;notice='';draw();
   const local=resource||await prepareAudio(turn);
   if(!local||generation!==turn)return;
   try{
     await local.ctx.resume();
     if(turn!==generation||!live())return;
     const grant=await json('/talk/start');
     if(turn!==generation||!live()){
       post('/talk/stop',{id:grant.id},true).catch(()=>{});return;
     }
     lease=grant;draw();
     let seq=0,inflight=0;
     local.node.port.onmessage=({data})=>{
       if(turn!==generation||!pressed||!lease)return;
       const n=seq++;
       if(n>=100||inflight>=4)return end('Connection too slow. Hold again to retry.');
       level.style.transform='scaleX('+Math.min(1,data.level*3)+')';
       inflight++;
       fetch('/talk/pcm',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(1500),
         headers:{'Content-Type':'application/octet-stream','X-Voice-ID':grant.id,'X-Sequence':String(n)},body:data.buffer})
         .then(r=>{if(!r.ok)throw Error()})
         .catch(()=>{if(turn===generation)end('Voice interrupted. Hold again to retry.')})
         .finally(()=>{inflight--});
     };
     local.stream.getAudioTracks()[0].enabled=true;
     local.node.port.postMessage(true);
     limit=setTimeout(()=>end('20 seconds reached. Hold again to continue.'),19500);
   }catch{if(generation===turn)end('Couldn’t start. Check the speaker and try again.')}
 }
 function finish(){if(pressed)end()}
 off.onclick=()=>end('Microphone off.',true);
 hold.oncontextmenu=e=>e.preventDefault();
 hold.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0)return;
   e.preventDefault();hold.setPointerCapture(e.pointerId);begin();
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])hold.addEventListener(type,finish);
 hold.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)begin()}};
 hold.onkeyup=e=>{if(e.key===' '||e.key==='Enter')finish()};
 hold.onblur=finish;
 window.addEventListener('blur',finish);
 window.addEventListener('pagehide',()=>end('',true));
 document.addEventListener('visibilitychange',()=>{if(document.hidden)end('',true)});
 document.addEventListener('viewerstate',()=>{
   if(!live()||['muted','offline'].includes(audioState)||audioState==='busy'&&!pressed&&resource){
     if(resource||armed||opening||pressed)return end('',true);
   }
   draw();
 });
 draw();
})();
