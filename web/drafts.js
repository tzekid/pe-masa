// Private drafts are fetched separately from the household's long poll.
// A draft is only put in the local recipe index for the cook and their timers.
let draftCheck=0,draftPoll,editingDraft=false;
// Keep a chosen plate picture in this tab only. It never enters a revision request.
const plateChoices=new Map();
const draftFor=id=>draftEntries.find(d=>'draft-'+d.id===id);
const waitingDraft=d=>d&&['queued','running'].includes(d.state);
function draftList(){
  if(!draftEntries.length)return '';
  return `<section class="mine"><h2>Private drafts</h2>${draftEntries.map(d=>{
    const title=d.dish.name||d.source.split('\n')[0].slice(0,55)||'Scanned recipe';
    const subtitle=waitingDraft(d)?'Preparing…':d.state==='question'?'One question':d.state==='failed'?'Needs a look':'Ready to cook';
    return btn('draft-open',icon(waitingDraft(d)?'clock':'recipes')+'<span><b>'+esc(title)+'</b><small>'+subtitle+'</small></span>'+icon('right',18),'draft-link','draft-'+d.id);
  }).join('')}</section>`;
}
function scheduleDraftPoll(){
  clearTimeout(draftPoll);
  if(!document.hidden&&draftEntries.some(waitingDraft))draftPoll=setTimeout(fetchDrafts,2500);
}
function setDrafts(list){
  let reset=false;
  for(const d of draftEntries){
    const key='draft-'+d.id;
    if(!list.some(next=>next.id===d.id))plateChoices.delete(key);
    if(!list.some(next=>next.id===d.id&&next.state==='ready'&&next.version===d.version)){
      delete recipes[key];
      if(kitchen.timers.some(t=>t.id===key))continue;
      if(kitchen.progress[key]){
        delete kitchen.progress[key];if(kitchen.last===key)kitchen.last='';
        if(modal?.type==='kitchen'&&modal.id===key)closeSheet();
        reset=true;
      }
    }
  }
  draftEntries=list;
  indexDrafts();
  if(reset){saveKitchen();syncKitchen()}
  const host=$('#drafts');if(host)host.innerHTML=draftList();
  scheduleDraftPoll();
}
async function fetchDrafts(){
  if(editingDraft||document.hidden||(!assisted&&!draftEntries.length))return;
  const seq=++draftCheck, owner=modal;
  try{
    const r=await fetch('/api/drafts',{cache:'no-store',signal:AbortSignal.timeout(9000)});
    if([401,403].includes(r.status)){location.replace('/');return}
    if(!r.ok)throw Error();
    const data=await r.json();
    if(seq!==draftCheck)return;
    if(data.actor!==home.actor){location.replace('/');return}
    const wasWaiting=owner?.type==='draft'&&!owner.discard&&waitingDraft(owner.entry);
    setDrafts(data.drafts);
    if(modal===owner&&wasWaiting){
      const d=draftFor(owner.id);
      if(!d){closeSheet();notify('This draft is no longer available.')}
      else if(!waitingDraft(d))openDraft(owner.id);
    }
  }catch{
    if(seq===draftCheck&&waitingDraft(modal?.entry))draftError('Reconnecting… Your draft is saved.');
  }finally{if(seq===draftCheck)scheduleDraftPoll()}
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(draftPoll);
  else if(screenTab==='Recipes'||draftEntries.some(waitingDraft))fetchDrafts();
});
function draftError(text){
  const area=$('#draft-problem');
  if(area){area.textContent=text;if(text)area.scrollIntoView({block:'nearest'})}
  else notify(text);
}
const draftProblem='<p id="draft-problem" role="alert"></p>';
function newDraft(){show({type:'captureRecipe'})}
function photoPicker(label){
  return `<label class="photo-pick">${icon('plus',17)}<span>${label}</span><input type="file" name="dishPhoto" accept="image/*" aria-label="${label}"></label>
    <div id="photo-picked" hidden><img alt="Selected photo"><button type="button" class="plain" data-do="draft-clear">Remove</button></div>`;
}
function coverChoice(m){
  if(m.photo)return '<div class="plate-preview"><img alt="Your chosen photo" src="data:image/jpeg;base64,'+m.photo+'">Your photo'+btn('draft-clear','Remove','plain')+'</div>';
  return (assisted?'<label class="cover-choice"><input type="checkbox" name="illustrate" '+(m.illustrate?'checked':'')+'>OpenAI cover</label>':'')+
    '<label class="photo-pick">'+icon('plus',15)+'My photo<input type="file" name="dishPhoto" accept="image/*" aria-label="Use my own cover photo"></label>';
}
function captureRecipe(){
  return dialogBody('New recipe',`<label class="field"><b class="label">How do you make it?</b>
    <textarea name="source" rows="5" maxlength="5000" placeholder="Lemon spaghetti for two. A handful of parmesan. No cream…"></textarea></label>
    <div class="capture-tools">${photoPicker('Add a recipe photo')}</div>
    <small>Type, paste or dictate. OpenAI receives your note and photo. Only you see the draft.</small>${draftProblem}`,
    '<div class="foot"><button class="primary wide">Make a draft</button>'+btn('draft-manual','Write by hand','plain wide')+'</div>');
}
// The canvas export strips metadata, including the location of the photo.
async function processPhoto(input){
  const file=input.files[0];if(!file)return;
  const m=modal,token=m.imageJob={};
  const submit=sheet.querySelector('.foot .primary');
  submit.disabled=true;
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    image.src=url;await image.decode();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    let scale=Math.min(1,1440/Math.max(image.width,image.height));
    for(let i=0;i<5;i++,scale*=.78){
      canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const photo=canvas.toDataURL('image/jpeg',.84);
      if(photo.startsWith('data:image/jpeg;base64,')&&photo.length<=400023){
        if(modal!==m||token!==m.imageJob)return;
        m.photo=photo.split(',')[1];
        if(m.type==='draft'){
          m.illustrate=false;plateChoices.set(m.id,m.photo);
          $('.plate-choice').innerHTML=coverChoice(m);
        }else{$('#photo-picked img').src=photo;$('#photo-picked').hidden=false}
        draftError('');return;
      }
    }
    throw Error();
  }catch{if(modal===m&&token===m.imageJob)draftError('Choose a smaller photo or a screenshot.')}
  finally{
    URL.revokeObjectURL(url);
    if(modal===m&&token===m.imageJob){submit.disabled=m.type==='cover'&&!m.photo;delete m.imageJob}
  }
}
document.addEventListener('change',e=>{
  if(e.target.name==='dishPhoto')processPhoto(e.target);
  if(e.target.name==='illustrate'){
    modal.illustrate=e.target.checked;
    if(modal.illustrate)plateChoices.delete(modal.id);
    else plateChoices.set(modal.id,'');
  }
});
function openDraft(id,finished=false){
  const entry=draftFor(id);
  if(!entry){notify('Reopen Recipes to see your latest drafts.');return}
  show({type:'draft',id,entry,finished,illustrate:assisted&&!plateChoices.has(id),photo:plateChoices.get(id)||undefined});
}
function amountText(p){
  return !p.amount?'':(p.guess?'≈ ':'')+p.amount+(p.unit&&p.unit!=='piece'?' '+p.unit:'');
}
function draftSource(d){
  return d.source?'<details class="original"><summary>Your note</summary><p>'+esc(d.source)+'</p></details>':'';
}
const discardDraft=()=>btn('draft-discard','Discard draft','plain wide');
function draftSheet(){
  const m=modal,d=m.entry,r=d.dish;
  const options=d.state==='question'||d.state==='failed';
  if(m.discard)return dialogBody('Discard this draft?',empty('Your note and any scan will be removed.'),
    '<div class="foot">'+btn('draft-delete','Discard draft','primary wide')+btn('draft-open','Keep draft','plain wide',m.id)+'</div>');
  if(waitingDraft(d))return dialogBody('Preparing your draft',
    `<div class="draft-wait">${art('notebook')}<p>You can close this and come back to Recipes.</p></div>${draftProblem}`,
    '<div class="foot">'+btn('close','Back to recipes','primary wide')+discardDraft()+'</div>');
  if(options){
    const question=d.state==='question';
    return dialogBody(question?'One question':'Draft paused',
      `<p class="question">${esc(question?r.question:d.problem)}</p>
      ${question?r.options.map(o=>btn('draft-answer',esc(o)+icon('right',18),'secondary wide ask-option',o)).join(''):''}
      <label class="field"><b class="label">${question?'Or reply in your own words':'Clarify your note'}</b>
      <textarea name="revision" rows="2" maxlength="900" placeholder="Add a detail…"></textarea></label>
      ${draftSource(d)}${!question?btn('draft-manual','Write by hand','plain wide'):''}${draftProblem}`,
      '<div class="foot"><button class="primary wide">'+(question?'Send reply':'Try again')+'</button>'+discardDraft()+'</div>');
  }
  const hint=r.match&&Object.hasOwn(recipes,r.match)?r.match:Object.keys(home.book||{}).find(k=>fold(recipes[k].name)===fold(r.name));
  const suggested=r.parts.some(p=>p.guess);
  const title=m.finished?'After cooking':'Private draft';
  const lines=r.parts.map((p,i)=>`<li>${btn('draft-amount','<span>'+esc(p.item)+'</span><b>'+esc(amountText(p))+' '+icon('edit',14)+'</b>',p.guess?'estimate':'',i)}</li>`).join('');
  const method=r.method.map(s=>`<li><b>${esc(s.title)}</b>${s.minutes?'<small>'+icon('clock',15)+' '+s.minutes+' min</small>':''}<p>${esc(s.body)}</p></li>`).join('');
  const adjust=`<div class="revision"><label class="field"><b class="label">${m.finished?'What would you change next time?':'Ask for a change'}</b><textarea name="revision" maxlength="900" rows="2" placeholder="Less lemon next time…"></textarea></label>
  ${btn('draft-revise','Revise draft','secondary wide')}<small>The draft and this change go to OpenAI.</small></div>`;
  const active=kitchen.timers.some(t=>t.id===m.id);
  return dialogBody(title,
    `<div class="draft-summary"><div><h3 class="display">${esc(r.name)}</h3><span>${icon('clock',16)} ${r.minutes} min · Serves ${r.servings}</span></div>${art('notebook')}</div>
     ${hint?`<div class="similar"><b>Already in your cookbook?</b>${btn('draft-existing','See '+esc(recipes[hint].name)+' · '+esc(portion(hint))+icon('right',16),'plain wide',hint)}<small>Saving this draft makes a separate dish.</small></div>`:''}
     ${r.cue?'<p class="cook-cue">'+esc(r.cue)+'</p>':''}
     ${d.problem?'<p role="status" class="cook-cue">'+esc(d.problem)+'</p>':''}
     ${m.finished&&assisted?adjust:''}
     <div class="switcher cook-tabs draft-tabs">${['Ingredients','Steps'].map((l,i)=>btn('draft-tab',l,'',i,'aria-pressed="'+(!!i===!!m.steps)+'"')).join('')}</div>
     ${m.steps?'<ol class="draft-method">'+method+'</ol>':'<ul class="draft-parts">'+lines+'</ul>'+(suggested?empty('Highlighted amounts are estimates. Tap one to adjust it.'):'')+dishNutrition(r)}
     ${btn('draft-edit',icon('edit',16)+'Edit recipe','plain wide')}
     ${m.finished?'':assisted?adjust:''}
     ${draftSource(d)}${discardDraft()}${draftProblem}`,
     '<div class="foot"><div class="plate-choice">'+coverChoice(m)+'</div>'+
      '<div class="line">'+btn('draft-cook',active?'Resume cooking':m.finished?'Cook again':'Cook first','secondary wide')+
      btn('draft-publish','Save for both','primary wide','',active?'disabled':'')+'</div></div>');
}
// Per whole egg or lemon, otherwise per 100 g. Omit totals for partial matches.
function servingMacros(r){
  if(!r.parts)return '';
  const labels={eggs:[76,6.6,.4,5.6],rice:[134,3,28,.8],feta:[276,16.8,1,23],
    spaghetti:[359,13.5,70.2,2],parmesan:[402,32.4,0,30],lemon:[17,.6,5,.2],oil:[884,0,0,100]};
  const total=[0,0,0,0];
  for(const p of r.parts){
    if(p.food==='water'||/^(salt|salz|sare|tuz)( to taste)?$/i.test(p.item))continue;
    const label=labels[p.food];if(!label)return '';
    label.forEach((v,i)=>total[i]+=v*p.amount/(p.unit==='piece'?1:100));
  }
  if(!total[0])return '';
  return total.map(n=>Math.round(n/r.servings));
}
function dishNutrition(r){
  const values=servingMacros(r);if(!values)return '';
  const [kcal,protein,carbs,fat]=values;
  return `<div class="cook-nutrition"><b>≈ ${kcal} kcal per serving</b><small>${protein} g protein · ${carbs} g carbs · ${fat} g fat</small></div>`;
}
function editDish(id,r,index){
  const entry=tasting(id)?modal.entry:null;
  show({type:'dishEdit',id,entry,parent:modal,version:entry?.version||r.version,
    copy:!entry&&activeCard(id),row:index,dish:structuredClone(r)});
  if(index!==undefined)sheet.querySelector('[data-prop=amount]').select();
}
function dishEditor(){
  const {dish:r,id,entry,copy,row}=modal;
  const single=row!==undefined;
  const input=(key,label,value,max,required=true)=>`<label class="field"><b class="label">${label}</b>
    <input data-prop="${key}" maxlength="${max}" ${required?'required':''} value="${esc(value)}"></label>`;
  const number=(key,label,value,min,max,decimal=false)=>`<label class="field"><b class="label">${label}</b>
    <input data-prop="${key}" type="number" inputmode="${decimal?'decimal':'numeric'}" step="${decimal?'any':1}" min="${min}" max="${max}" required value="${value}"></label>`;
  const part=(p,i)=>`<div class="dish-line" data-part="${i}">
    ${input('item','Ingredient',p.item,80)}
    <div class="dish-pair">${number('amount','Amount',p.amount,0,9999,true)}${input('unit','Unit',p.unit,16,false)}
    ${single||r.parts.length===1?'':btn('draft-drop',icon('close',18),'square',i,'aria-label="Remove ingredient '+(i+1)+'"')}</div>
    ${p.guess?'<small>Estimated amount</small>':''}</div>`;
  const method=(s,i)=>`<div class="dish-line" data-step="${i}">${input('title','Step '+(i+1),s.title,64)}
    <textarea data-prop="body" aria-label="Instructions for step ${i+1}" rows="3" maxlength="430" required>${esc(s.body)}</textarea>
    <div class="dish-pair">${number('minutes','Timer in minutes · 0 for none',s.minutes,0,720)}
    ${r.method.length===1?'':btn('draft-drop-step',icon('close',18),'square',i,'aria-label="Remove step '+(i+1)+'"')}</div></div>`;
  const content=single?part(r.parts[row],row):`${copy?empty('This dish is in your plans. Changes will go into a new recipe.'):''}
    ${input('name','Name',r.name,64)}
    <div class="dish-pair">${number('minutes','Minutes',r.minutes,1,720)}${number('servings','Servings',r.servings,1,24)}</div>
    <label class="field"><b class="label">How you like it</b><textarea data-prop="cue" maxlength="240" rows="2">${esc(r.cue)}</textarea></label>
    <h3>Ingredients</h3>${r.parts.map(part).join('')}
    ${r.parts.length<24?btn('draft-add','Add ingredient','secondary wide'):''}
    <h3>Steps</h3>${r.method.map(method).join('')}
    ${r.method.length<24?btn('draft-add-step','Add step','secondary wide'):''}
    ${entry||copy?'':btn('card-remove','Remove recipe','plain wide',id)}`;
  return dialogBody(single?'Edit ingredient':copy?'Save a copy':'Edit recipe',content+draftProblem,
    footer(entry?'Update draft':copy?'Save a copy':'Save changes'),'close');
}
document.addEventListener('input',e=>{
  if(modal?.type!=='dishEdit')return;
  const el=e.target,k=el.dataset.prop;if(!k)return;
  const r=modal.dish,a=el.closest('[data-part]'),s=el.closest('[data-step]');
  const row=a?r.parts[a.dataset.part]:s?r.method[s.dataset.step]:r;
  row[k]=el.type==='number'&&el.value!==''?Number(el.value):el.value;
  if(a){
    if(k==='item')row.food='';
    if(k!=='item'){row.guess=false;a.querySelector('small')?.remove()}
  }
});
function pictureActions(id){
  const state=recipes[id].cover;
  return `<div class="cover-actions">${btn('draft-cover',state==='failed'?'Retry or add a photo':state?'Change picture':'Add a picture','plain',id)}</div>`;
}
function coverSheet(){
  const r=modal.card,present=['generated','photo'].includes(r.cover);
  const generate=assisted&&!present&&r.cover!=='painting';
  return dialogBody('Recipe picture',
    `${present?'<div class="cook-image">'+img(modal.id,'dish')+'</div>':''}
    ${photoPicker('Choose a photo')}<small>Your photo stays in your shared cookbook.</small>
    ${generate?btn('draft-generate','Make a cover','secondary wide')+'<small>OpenAI receives the recipe to create a picture.</small>':''}
    ${r.cover?btn('draft-remove',r.cover==='painting'?'Cancel cover':'Remove picture','plain wide'):''}${draftProblem}`,
    footer('Save photo',true),'close');
}
async function changeRecipe(action,fields={}){
  const m=modal,cover=m.type==='cover',d=m.entry;
  if(working||editingDraft||m.imageJob)return;
  editingDraft=true;draftCheck++;
  document.body.classList.add('working');
  const data=cover?{id:m.id,tag:m.card.tag||'',version:m.card.version}:{id:d?.id,version:d?.version};
  try{
    const response=await postJSON(cover?'/api/cover':'/api/drafts',{actor:home.actor,action,...data,...fields});
    if([401,403].includes(response.status)){location.replace('/');return}
    if(response.status===409){
      draftError(cover?'The picture or recipe changed. Reopen it to try again.':'This draft changed. Reopen it from Recipes.');
      return;
    }
    if(response.status===422){draftError((await response.json()).message);return}
    if(!response.ok)throw Error();
    const update=await response.json();
    if(update.actor!==home.actor){location.replace('/');return}
    if(cover){
      applyUpdate(update);repaintAfterSheet=true;
      if(modal===m)openKitchen(m.id);
    }else{
      setDrafts(update.drafts);
      if(modal===m){
        if(action==='discard')closeSheet();
        else openDraft('draft-'+update.selected);
      }
    }
  }catch{draftError('Couldn’t confirm the change. Check Recipes before trying again.')}
  finally{
    editingDraft=false;document.body.classList.remove('working');
    scheduleDraftPoll();
  }
}
function submitDraft(form){
  const f=form.elements,m=modal;
  if(m.type==='captureRecipe'){
    const text=f.source.value.trim();
    if(!text&&!m.photo){draftError('Add a note or a photo of a recipe.');f.source.focus();return}
    return changeRecipe('new',{text,scan:m.photo});
  }
  if(m.type==='cover')return m.photo&&changeRecipe('photo',{photo:m.photo});
  if(m.type==='dishEdit'){
    if(m.entry)return changeRecipe('edit',{dish:m.dish});
    const id=m.copy?'card-'+crypto.randomUUID().replaceAll('-',''):m.id;
    return commit({action:'card.save',id,version:m.copy?0:m.version,dish:m.dish},()=>{
      delete kitchen.progress[id];if(kitchen.last===id)kitchen.last='';saveKitchen();
      go('Recipes');openKitchen(id);
    });
  }
  if(!f.revision)return;
  const text=f.revision.value.trim();
  if(!text&&m.entry.state!=='failed'){draftError('What would you like to change?');f.revision.focus();return}
  if(kitchen.timers.some(t=>t.id===m.id))return draftError('Finish your timers before revising.');
  return changeRecipe('revise',{text});
}
function draftAction(action,value){
  if(editingDraft)return;
  const m=modal;
  if(m?.imageJob&&action!=='clear')return;
  if(action==='open')return openDraft(value);
  if(action==='cover')return show({type:'cover',card:recipes[value],id:value,parent:m});
  if(action==='clear'){
    if(m.type==='draft'){
      delete m.photo;plateChoices.set(m.id,'');$('.plate-choice').innerHTML=coverChoice(m);return;
    }
    delete m.photo;delete m.imageJob;$('#photo-picked').hidden=true;
    sheet.querySelector('[name=dishPhoto]').value='';
    sheet.querySelector('.foot .primary').disabled=m.type==='cover';return;
  }
  if(action==='manual'){
    const original=sheet.querySelector('[name=source]')?.value||m.entry?.source;
    return show({type:'card',version:0,original});
  }
  if(m.type==='cover')return changeRecipe(action);
  if(m.type==='dishEdit'){
    const step=action.endsWith('-step'),rows=step?m.dish.method:m.dish.parts;
    if(action.startsWith('drop'))rows.splice(Number(value),1);
    else rows.push(step?{title:'',body:'',minutes:0}:{item:'',unit:'',food:'',amount:0,guess:false});
    show();
    if(action.startsWith('add'))sheet.querySelector(`[data-${step?'step':'part'}="${rows.length-1}"] input`).focus();
    return;
  }
  const {id,entry:d}=m,f=$('#dialogForm').elements;
  if(action==='tab'){
    m.steps=value==='1';m.illustrate=!!f.illustrate?.checked;
    const text=f.revision?.value;show();
    if(text)sheet.querySelector('[name=revision]').value=text;
    return;
  }
  if(action==='answer')return changeRecipe('revise',{text:value});
  if(action==='revise')return submitDraft($('#dialogForm'));
  if(action==='cook')return openKitchen(id,true);
  if(action==='existing')return openKitchen(value);
  if(kitchen.timers.some(t=>t.id===id))return draftError('Finish your timers before changing this draft.');
  if(action==='discard'){m.discard=true;show();return}
  if(action==='delete')return changeRecipe('discard');
  if(f.revision?.value.trim()){
    draftError('Apply or clear your change first.');f.revision.focus();return;
  }
  if(action==='edit'||action==='amount')return editDish(id,d.dish,action==='amount'?Number(value):undefined);
  if(action==='publish'){
    const key='card-'+d.id;
    return commit({action:'card.save',id:key,version:0,draft:d.id,edition:d.version,photo:m.photo,illustrate:!m.photo&&!!f.illustrate?.checked},()=>{
      draftCheck++;setDrafts(draftEntries.filter(row=>row.id!==d.id));
      saveKitchen();go('Recipes');openKitchen(key);
    });
  }
}
