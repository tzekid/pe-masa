// Only this signed-in cook can resume. Retain position, never recipe text.
const kitchenKey='pe-masa.kitchen.'+home.actor;
const resumeID=home.resume;
const recipeGuide=id=>{
  if(personal(id))return cardGuide(kitchen.progress[id]?.edition||recipes[id]);
  const [ingredients,method]=guides.recipes[id];
  return {ingredients:guides.ingredients[ingredients],steps:guides.methods[method]};
};
const kitchen={progress:{},timers:[],last:''};
try{
  let saved=JSON.parse(sessionStorage.getItem(kitchenKey));
  if(installed)try{
    const disk=JSON.parse(localStorage.getItem(kitchenKey));
    if(disk?.at>(saved?.at||0))saved=disk;
    if(disk&&(disk.resume!==resumeID||disk.at<=Date.now()-12*3600000))localStorage.removeItem(kitchenKey);
  }catch{}
  if(saved&&saved.resume===resumeID&&saved.at>Date.now()-12*3600000){
    for(const [id,p] of Object.entries(saved.progress)){
      if(!Array.isArray(p.checked)||!Object.hasOwn(recipes,id))continue;
      if(personal(id)&&p.version!==recipes[id].version)continue;
      if(recipeGuide(id).steps[p.step])kitchen.progress[id]={checked:p.checked,step:p.step,edition:personal(id)?recipes[id]:undefined,version:p.version};
    }
    kitchen.timers=saved.timers.filter(t=>Object.hasOwn(kitchen.progress,t.id)&&Number.isFinite(t.end)&&recipeGuide(t.id).steps[t.step]?.timer).slice(0,2);
    if(kitchen.progress[saved.last])kitchen.last=saved.last;
  }
}catch{}
function saveKitchen(){
  const data=JSON.stringify({...kitchen,resume:resumeID,at:Date.now()},(key,v)=>key==='edition'?undefined:v);
  try{sessionStorage.setItem(kitchenKey,data)}catch{}
  if(installed)try{localStorage.setItem(kitchenKey,data)}catch{}
}
const minutesLeft=ms=>Math.max(0,Math.ceil(ms/1000));
function timeLeft(t){return t.paused??Math.max(0,t.end-Date.now())}
function dial(ms){
  const n=minutesLeft(ms);
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
const alerting=new WeakSet();
function timerAlertButton(t,index){
  if(t.done||t.paused&&!t.alert||(!pushState?.enabled&&!t.alert))return '';
  const label=alerting.has(t)?'Saving…':t.uncertain==='arm'?'Retry alert':t.uncertain?'Retry cancel':t.alert?'Alert set':'Alert me';
  return btn('k-alert',icon('bell',16)+label,'timer-alert',index,
    'aria-pressed="'+!!(t.alert&&!t.uncertain)+'" '+(alerting.has(t)?'disabled':''));
}
function refreshTimerButtons(){
  for(const node of document.querySelectorAll('[data-alarm]')){
    const i=Number(node.dataset.alarm),t=kitchen.timers[i];
    if(!t)continue;
    node.innerHTML=timerAlertButton(t,i);
    for(const button of node.parentElement.querySelectorAll('[data-do=k-stop],[data-do=k-pause]'))button.disabled=alerting.has(t);
  }
  const hint=$('#alarmHint');
  if(hint)hint.textContent=pushState?.enabled?'Keep this open for sound. Alerts need a connection.':'Keep this open with sound on for the timer.';
}
function clearTimerAlerts(){
  for(const t of kitchen.timers){delete t.alert;delete t.rearm;delete t.uncertain}
  saveKitchen();refreshTimerButtons();
}
async function setTimerAlert(t,enable){
  if(alerting.has(t))return;
  const alert=t.alert||(enable?{timer:crypto.randomUUID().replaceAll('-',''),device:pushState?.device}:null);
  if(!alert?.device)return;
  // Persist the ID before the request. A suspended page can be evicted before the response.
  if(enable)t.alert=alert;
  t.uncertain=enable?'arm':'cancel';
  alerting.add(t);saveKitchen();refreshTimerButtons();
  try{
    const response=await fetch('/api/timer',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({actor:home.actor,...alert,delay:enable?Math.max(1,timeLeft(t)):0}),
      keepalive:true,signal:AbortSignal.timeout(6000)});
    if(!response.ok){
      if(enable&&response.status===409)delete t.alert;
      throw Error();
    }
    if(!enable)delete t.alert;
    delete t.uncertain;
    const text=enable?'Alert set for this device.':'Alert cancelled.';
    const area=$('#kitchenAlert');
    if(area){area.className='sr-only';area.textContent=text}
  }catch{
    if(!t.alert)delete t.uncertain;
    const text=enable?'Alert unconfirmed. Keep this open for sound.':'An alert may still arrive.';
    const area=$('#kitchenAlert');
    if(area){area.className='hint';area.textContent=text}else notify(text);
  }finally{
    alerting.delete(t);saveKitchen();refreshTimerButtons();
  }
}
function openTimer(key){
  const t=kitchen.timers.find(t=>t.alert?.timer===key);
  if(!t){notify('This timer has ended.');return}
  openKitchen(t.id,true,t.step);
}
let kitchenInterval,sound,screenLock,locking=false;
async function keepScreen(){
  const needed=()=>!document.hidden&&(modal?.type==='kitchen'&&modal.steps||kitchen.timers.some(t=>!t.paused&&timeLeft(t)>0));
  if(!needed()){
    if(screenLock)await screenLock.release().catch(()=>{});
    screenLock=null;return;
  }
  if(screenLock||locking||!navigator.wakeLock)return;
  locking=true;
  try{
    const token=await navigator.wakeLock.request('screen');
    if(needed())screenLock=token;else await token.release();
    token.addEventListener('release',()=>{if(screenLock===token)screenLock=null});
  }catch{}finally{locking=false}
}
function unlockAudio(){
  try{sound??=new AudioContext();sound.resume().catch(()=>{})}catch{}
}
function ring(){
  if(!sound)return;
  sound.resume().catch(()=>{});
  for(let i=0;i<3;i++){
    const o=sound.createOscillator(),v=sound.createGain(),s=sound.currentTime+i*.27;
    o.frequency.value=i===1?990:740;
    v.gain.setValueAtTime(.14,s);
    v.gain.exponentialRampToValueAtTime(.001,s+.25);
    o.connect(v);v.connect(sound.destination);o.start(s);o.stop(s+.26);
  }
}
function tickKitchen(){
  let running=false;
  kitchen.timers.forEach((t,index)=>{
    const ms=timeLeft(t);
    const label=ms?(t.paused?'Paused · ':'')+dial(ms):'Time’s up';
    for(const el of document.querySelectorAll('[data-kclock="'+index+'"]'))if(el.textContent!==label)el.textContent=label;
    if(!ms&&!t.done){
      t.done=true;
      if(!document.hidden&&Date.now()-t.end<3000)ring();
      saveKitchen();refreshTimerButtons();
      const alert=$('#kitchenAlert')||$('#kitchenBar');
      if(alert)alert.setAttribute('role','status');
      if(alert?.id==='kitchenAlert')alert.textContent=recipeGuide(t.id).steps[t.step].timer+' · Time’s up';
      const pause=$('[data-do=k-pause][data-value="'+index+'"]');
      if(pause)pause.hidden=true;
      const stop=$('[data-do=k-stop][data-value="'+index+'"]');
      if(stop)stop.textContent='Done';
    }
    if(ms&&!t.paused)running=true;
  });
  if(!running){clearTimeout(kitchenInterval);keepScreen()}
  else if(!document.hidden){
    const deadlines=kitchen.timers.filter(t=>!t.done&&!t.paused).map(t=>((timeLeft(t)-1)%1000)+1);
    kitchenInterval=setTimeout(tickKitchen,Math.max(16,Math.min(...deadlines)));
  }
}
function syncKitchen(){
  const bar=$('#kitchenBar');
  const firstTimer=kitchen.timers[0];
  const id=firstTimer?.id||kitchen.last;
  bar.hidden=!id||modal?.type==='kitchen';
  const resume=kitchen.timers.map((t,i)=>btn('k-timer',icon('clock',18)+esc(recipeGuide(t.id).steps[t.step].timer)+' <b data-kclock="'+i+'"></b>','timer-pill',i)).join('');
  bar.innerHTML=resume||(!id?'':'<div class="resume-pill">'+btn('k-resume',icon('recipes',18)+'Resume '+esc((kitchen.progress[id]?.edition||recipes[id]).name),'timer-pill',id)+btn('k-hide',icon('close',17),'','','aria-label="Hide cooking shortcut"')+'</div>');
  clearTimeout(kitchenInterval);
  if(kitchen.timers.length&&!document.hidden)tickKitchen();
  keepScreen();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncKitchen();else{clearTimeout(kitchenInterval);keepScreen()}});
function openKitchen(id,steps=false,step){
  if(personal(id)&&!kitchen.timers.some(t=>t.id===id)){
    if(!recipes[id]){kitchen.last='';delete kitchen.progress[id];saveKitchen();closeSheet();notify('That recipe was removed.');return}
    if(kitchen.progress[id]?.edition?.version!==recipes[id].version)delete kitchen.progress[id];
  }
  const p=kitchen.progress[id]??={checked:[],step:0,edition:personal(id)?recipes[id]:undefined,version:recipes[id].version};
  if(step!==undefined)p.step=step;
  if(steps){kitchen.last=id;saveKitchen()}
  show({type:'kitchen',id,steps,v:variant(id)});
}
function cookingPicture(id,r){
  const picture=recipes[id]?.cover;
  const status=picture==='painting'?'Making a cover…':picture==='failed'?'Cover unavailable':picture==='generated'?'Generated cover':'';
  return `<div class="cook-image">${img(id,'dish')}<b>${icon('clock',16)} ${r.minutes} min${r.servings?' · Serves '+r.servings:''}</b>${status?'<small>'+status+'</small>':''}</div>`;
}
function kitchenSheet(){
  const {id,steps}=modal,g=recipeGuide(id),p=kitchen.progress[id],r=p.edition||recipes[id];
  const changed=personal(id)&&recipes[id]?.version!==r.version;
  const step=g.steps[p.step],n=g.steps.length;
  const tabs=`<div class="switcher cook-tabs">${[wide.matches&&steps?'Overview':'Ingredients','Steps'].map((v,i)=>btn('k-view',v,'',i,'aria-pressed="'+(!!i===steps)+'"')).join('')}${tasting(id)?'':notesButton(id)}</div>`;
  const top=cookingPicture(id,r);
  const list=g.ingredients.map(([name,amount,note],i)=>`<li><label><input type="checkbox" data-ingredient="${i}" ${p.checked.includes(i)?'checked':''}>
   <span>${esc(name)}${note?'<small>'+esc(note)+'</small>':''}</span><b>${esc(amount)}</b></label></li>`).join('');
  const [kcal,protein,carbs,fat]=r.half||[];
  const adjust=personal(id)||['tantuni','pork'].includes(id)?'':`<details class="adjust-recipe" ${modal.adjust?'open':''}><summary>Adjust recipe <span>${portion(id)}</span></summary>${controls(modal.v)}</details>`;
  const macros=`<div class="cook-nutrition"><b>${kcal} kcal per ${id==='tantuni'?'2 wraps':'half pan'}</b><small>${protein} g protein · ${carbs} g carbs · ${fat} g fat</small></div>`;
  const details=personal(id)?`<section class="prep">${r.cue?'<p class="cook-cue">'+esc(r.cue)+'</p>':''}<ul>${list}</ul>${dishNutrition(r)}</section>${changed?empty('This recipe changed. Finish your timer to see the latest version.'):cardActions(id)}`:`${adjust}<section class="prep"><h3>${id==='tantuni'?'For 4 wraps':'For the whole pan'}</h3>
   <ul>${list}</ul>${macros}${site.cookbook?link(site.cookbook+id+'.html','Open in the cookbook','plain wide'):''}</section>`;
  const active=kitchen.timers.some(t=>t.id===id&&t.step===p.step);
  const timers=kitchen.timers.map((t,i)=>`<div class="clock-row">
    <span><b>${esc(recipeGuide(t.id).steps[t.step].timer)}</b><strong role="timer" data-kclock="${i}">${t.done?'Time’s up':''}</strong></span>
    <div data-alarm="${i}">${timerAlertButton(t,i)}</div>
    ${t.done?'':btn('k-pause',t.paused?'Resume':'Pause','plain',i)}
    ${btn('k-stop',t.done?'Done':'Stop','plain',i)}</div>`).join('');
  const start=step.seconds&&!active?(kitchen.timers.length<2?btn('k-start',icon('clock')+'Start '+dial(step.seconds*1000),'secondary wide'):empty('Stop a timer to start another.')):'';
  const peek=`<aside class="prep glance"><h3>Ingredients</h3>${btn('k-amounts','Ingredient amounts '+icon('down',16),'plain wide','','aria-controls="glance-list" aria-expanded="'+!!modal.peek+'"')}<ul id="glance-list">${list}</ul></aside>`;
  const upNext=p.step+1<n?'<div class="up-next"><small>Next</small> '+esc(g.steps[p.step+1].title)+'</div>':'';
  const body=`<div class="cook-work"><section class="instruction" aria-live="polite">
    <small>Step ${p.step+1} of ${n}</small><progress max="${n}" value="${p.step+1}"></progress>
    <h3>${esc(step.title)}</h3><p>${esc(step.body)}</p>${start}${upNext}</section>${peek}</div>`;
  const actions=steps?btn('k-prev',icon('back',20),'square','','aria-label="Previous step"'+(p.step?'':' disabled'))+
    btn(p.step+1<n?'k-next':'k-finish',p.step+1<n?'Next step '+icon('right',18):'Finish cooking','primary wide'):
    (changed?'':tasting(id)?btn('draft-open','Back to draft','secondary',id):btn('k-plan','Plan','secondary',id))+btn('k-view',p.step?'Resume cooking':'Start cooking','primary wide',1);
  return dialogBody(esc(r.name),(!steps?top:'')+tabs+(steps?body:details),
    `<div class="foot kitchen-foot"><div id="kitchenAlert" role="status" class="sr-only"></div>${timers}${timers?'<small id="alarmHint"></small>':''}<div class="line">${actions}</div></div>`);
}
function kitchenAction(action,value){
  if(action==='k-hide'){kitchen.last='';saveKitchen();syncKitchen();return}
  if(action==='k-resume')return openKitchen(value,true);
  if(action==='k-timer'){
    unlockAudio();
    const t=kitchen.timers[+value];return openKitchen(t.id,true,t.step);
  }
  if(action==='k-view'&&modal?.type==='notes')return openKitchen(modal.id,!!modal.fromStep);
  if(modal?.type!=='kitchen')return;
  const {id}=modal,p=kitchen.progress[id];
  const t=kitchen.timers[+value];
  switch(action){
    case 'k-share':{
      const r=p.edition||recipes[id],guide=recipeGuide(id);
      const ingredients=guide.ingredients.map(([name,amount,note])=>[amount,name,note].filter(Boolean).join(' '));
      const steps=guide.steps.map((step,i)=>(i+1)+'. '+(step.seconds?dial(step.seconds*1000)+' · ':'')+step.body);
      return shareText([r.name,ingredients.join('\n'),steps.join('\n')].join('\n\n'));
    }
    case 'k-amounts':{
      modal.peek=!modal.peek;
      $('.glance button').setAttribute('aria-expanded',String(modal.peek));
      if(modal.peek)$('#glance-list').scrollIntoView({block:'nearest'});
      return;
    }
    case 'k-plan':return plan(first,id);
    case 'k-view':return openKitchen(id,value==='1');
    case 'k-prev':if(p.step>0)openKitchen(id,true,p.step-1);return;
    case 'k-next':if(p.step+1<recipeGuide(id).steps.length)openKitchen(id,true,p.step+1);return;
    case 'k-finish':
      if(kitchen.timers.some(t=>t.id===id)){
        $('#kitchenAlert').className='hint';$('#kitchenAlert').textContent='Stop or dismiss this recipe’s timers first.';return;
      }
      delete kitchen.progress[id];if(kitchen.last===id)kitchen.last='';saveKitchen();if(tasting(id)&&draftFor(id)?.state==='ready')return openDraft(id,true);closeSheet();return;
    case 'k-start':
      if(kitchen.timers.length>=2||kitchen.timers.some(timer=>timer.id===id&&timer.step===p.step))return;
      unlockAudio();
      kitchen.timers.push({id,step:p.step,end:Date.now()+recipeGuide(id).steps[p.step].seconds*1000});break;
    case 'k-alert':
      if(t&&!t.done)setTimerAlert(t,t.uncertain?t.uncertain==='arm':!t.alert);
      return;
    case 'k-stop':
      if(!t||alerting.has(t))return;
      if(t.alert&&!t.done)setTimerAlert(t,false);
      kitchen.timers.splice(+value,1);
      if(personal(id)&&!recipes[id]&&!kitchen.timers.some(t=>t.id===id)){
        delete kitchen.progress[id];kitchen.last='';saveKitchen();closeSheet();notify('That recipe was removed.');return;
      }
      break;
    case 'k-pause':
      if(!t||alerting.has(t)||t.done)return;
      unlockAudio();
      if(t.paused){
        t.end=Date.now()+t.paused;delete t.paused;
        if(t.rearm&&(t.alert||pushState?.enabled))setTimerAlert(t,true);
        delete t.rearm;
      }else if(timeLeft(t)){
        t.paused=timeLeft(t);
        if(t.alert){t.rearm=true;setTimerAlert(t,false)}
      }
      break;
  }
  saveKitchen();show();
}
document.addEventListener('change',e=>{
  if(modal?.type!=='kitchen'||!e.target.matches('[data-ingredient]'))return;
  const p=kitchen.progress[modal.id],i=Number(e.target.dataset.ingredient);
  p.checked=e.target.checked?[...p.checked,i]:p.checked.filter(n=>n!==i);
  saveKitchen();
});
