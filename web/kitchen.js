// Progress and deadlines belong to this phone tab, never to the other cook.
const kitchenKey='pe-masa.kitchen.'+home.actor;
const recipeGuide=id=>{
  if(personal(id))return cardGuide(kitchen.progress[id]?.edition||recipes[id]);
  const [ingredients,method]=guides.recipes[id];
  return {ingredients:guides.ingredients[ingredients],steps:guides.methods[method]};
};
const kitchen={progress:{},timers:[],last:''};
try{
  const saved=JSON.parse(sessionStorage.getItem(kitchenKey));
  if(saved&&saved.at>Date.now()-12*3600000){
    for(const [id,p] of Object.entries(saved.progress)){
      if(!Array.isArray(p.checked)||!Object.hasOwn(recipes,id))continue;
      if(personal(id)&&p.edition?.version!==recipes[id].version)continue;
      if(recipeGuide(id).steps[p.step])kitchen.progress[id]={checked:p.checked,step:p.step,edition:personal(id)?recipes[id]:undefined};
    }
    kitchen.timers=saved.timers.filter(t=>kitchen.progress[t.id]&&recipeGuide(t.id).steps[t.step]?.timer).slice(0,2);
    if(kitchen.progress[saved.last])kitchen.last=saved.last;
  }
}catch{}
function saveKitchen(){
  try{sessionStorage.setItem(kitchenKey,JSON.stringify({...kitchen,at:Date.now()}))}catch{}
}
const minutesLeft=ms=>Math.max(0,Math.ceil(ms/1000));
function timeLeft(t){return t.paused??Math.max(0,t.end-Date.now())}
function dial(ms){
  const n=minutesLeft(ms);
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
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
      t.done=true;ring();saveKitchen();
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
  if(!running){clearInterval(kitchenInterval);keepScreen()}
}
function syncKitchen(){
  const bar=$('#kitchenBar');
  const firstTimer=kitchen.timers[0];
  const id=firstTimer?.id||kitchen.last;
  bar.hidden=!id||modal?.type==='kitchen';
  const resume=kitchen.timers.map((t,i)=>btn('k-timer',icon('clock',18)+esc(recipeGuide(t.id).steps[t.step].timer)+' <b data-kclock="'+i+'"></b>','timer-pill',i)).join('');
  bar.innerHTML=resume||(!id?'':'<div class="resume-pill">'+btn('k-resume',icon('recipes',18)+'Resume '+esc((kitchen.progress[id]?.edition||recipes[id]).name),'timer-pill',id)+btn('k-hide',icon('close',17),'','','aria-label="Hide cooking shortcut"')+'</div>');
  clearInterval(kitchenInterval);
  if(kitchen.timers.length){kitchenInterval=setInterval(tickKitchen,400);tickKitchen()}
  keepScreen();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncKitchen();else keepScreen()});
function openKitchen(id,steps=false,step){
  if(personal(id)&&!kitchen.timers.some(t=>t.id===id)){
    if(!home.book?.[id]){kitchen.last='';delete kitchen.progress[id];saveKitchen();closeSheet();notify('That recipe was removed.');return}
    if(kitchen.progress[id]?.edition?.version!==recipes[id].version)delete kitchen.progress[id];
  }
  const p=kitchen.progress[id]??={checked:[],step:0,edition:personal(id)?recipes[id]:undefined};
  if(step!==undefined)p.step=step;
  if(steps){kitchen.last=id;saveKitchen()}
  show({type:'kitchen',id,steps,v:variant(id)});
}
function kitchenSheet(){
  const {id,steps}=modal,g=recipeGuide(id),p=kitchen.progress[id],r=p.edition||recipes[id];
  const changed=personal(id)&&home.book?.[id]?.version!==r.version;
  const step=g.steps[p.step],n=g.steps.length;
  const tabs=`<div class="switcher cook-tabs">${[wide.matches&&steps?'Overview':'Ingredients','Steps'].map((v,i)=>btn('k-view',v,'',i,'aria-pressed="'+(!!i===steps)+'"')).join('')}${notesButton(id)}</div>`;
  const top=`<div class="cook-image">${img(id,'dish')}<b>${icon('clock',16)} ${r.minutes} min</b></div>`;
  const list=g.ingredients.map(([name,amount,note],i)=>`<li><label><input type="checkbox" data-ingredient="${i}" ${p.checked.includes(i)?'checked':''}>
   <span>${esc(name)}${note?'<small>'+esc(note)+'</small>':''}</span><b>${esc(amount)}</b></label></li>`).join('');
  const [kcal,protein,carbs,fat]=r.half||[];
  const adjust=personal(id)||['tantuni','pork'].includes(id)?'':`<details class="adjust-recipe" ${modal.adjust?'open':''}><summary>Adjust recipe <span>${portion(id)}</span></summary>${controls(modal.v)}</details>`;
  const macros=`<div class="cook-nutrition"><b>${kcal} kcal per ${id==='tantuni'?'2 wraps':'half pan'}</b><small>${protein} g protein · ${carbs} g carbs · ${fat} g fat</small></div>`;
  const details=personal(id)?`<section class="prep"><ul>${list}</ul></section>${changed?empty('This recipe changed. Finish your timer to see the latest version.'):cardActions(id)}`:`${adjust}<section class="prep"><h3>${id==='tantuni'?'For 4 wraps':'For the whole pan'}</h3>
   <ul>${list}</ul>${macros}${site.cookbook?link(site.cookbook+id+'.html','Open in the cookbook','plain wide'):''}</section>`;
  const active=kitchen.timers.some(t=>t.id===id&&t.step===p.step);
  const timers=kitchen.timers.map((t,i)=>`<div class="clock-row">
    <span><b>${esc(recipeGuide(t.id).steps[t.step].timer)}</b><strong role="timer" data-kclock="${i}">${t.done?'Time’s up':''}</strong></span>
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
    (changed?'':btn('k-plan','Plan','secondary',id))+btn('k-view',p.step?'Resume cooking':'Start cooking','primary wide',1);
  return dialogBody(esc(r.name),(!steps?top:'')+tabs+(steps?body:details),
    `<div class="foot kitchen-foot"><div id="kitchenAlert" role="status" class="sr-only"></div>${timers}${timers?'<small>Keep this open with sound on for the timer.</small>':''}<div class="line">${actions}</div></div>`);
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
      delete kitchen.progress[id];if(kitchen.last===id)kitchen.last='';saveKitchen();closeSheet();return;
    case 'k-start':
      if(kitchen.timers.length>=2||kitchen.timers.some(timer=>timer.id===id&&timer.step===p.step))return;
      unlockAudio();
      kitchen.timers.push({id,step:p.step,end:Date.now()+recipeGuide(id).steps[p.step].seconds*1000});break;
    case 'k-stop':
      kitchen.timers.splice(+value,1);
      if(personal(id)&&!home.book?.[id]&&!kitchen.timers.some(t=>t.id===id)){
        delete kitchen.progress[id];kitchen.last='';saveKitchen();closeSheet();notify('That recipe was removed.');return;
      }
      break;
    case 'k-pause':
      unlockAudio();
      if(t.paused){t.end=Date.now()+t.paused;delete t.paused}
      else if(timeLeft(t))t.paused=timeLeft(t);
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
