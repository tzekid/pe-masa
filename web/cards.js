// A household recipe keeps the quantities exactly as someone typed them.
const personal=id=>id?.startsWith('card-');
function indexCards(initial=false){
  if(!initial)for(const id of Object.keys(recipes)){
    if(!personal(id)||home.book?.[id])continue;
    delete recipes[id];
    if(kitchen.timers.some(t=>t.id===id))continue;
    delete kitchen.progress[id];
    if(kitchen.last===id)kitchen.last='';
    saveKitchen();
  }
  for(const [id,card] of Object.entries(home.book||{}))recipes[id]={...card,needs:{},image:'notebook'};
}
indexCards(true);
function cardGuide(r){
  const steps=r.steps.map((text,i)=>{
    const timing=text.match(/^([1-9]\d{0,2})\s*min\s*[-:]\s*(.+)$/i);
    const title='Step '+(i+1);
    return timing&&Number(timing[1])<=720?{title,body:timing[2],timer:r.name+' · '+title,seconds:Number(timing[1])*60}:{title,body:text};
  });
  return {ingredients:r.ingredients.map(line=>[line,'','']),steps};
}
function activeCard(id){
  return !!id&&Object.values(home.meals).some(t=>t.pending?.id===id||t.agreed?.id===id||t.before?.id===id);
}
function cardSheet(){
  const {id}=modal, r=home.book?.[id], locked=activeCard(id);
  const title=!r?'New recipe':locked?'Save a copy':'Edit recipe';
  return dialogBody(title,
    (locked?empty('This dish is in your plans. Your changes will go into a new recipe.'):'')+
    `<label class="field"><b class="label">Recipe name</b><input name="recipeName" maxlength="64" required value="${esc(r?.name||'')}" placeholder="Lemon spaghetti"></label>
    <label class="card-duration">Time in minutes <input name="duration" type="number" inputmode="numeric" min="1" max="720" required value="${r?.minutes||''}" placeholder="20"></label>
    <label class="field"><b class="label">Ingredients</b><textarea name="ingredients" rows="4" required placeholder="One per line, including amounts&#10;200 g spaghetti&#10;1 lemon">${esc(r?.ingredients.join('\n')||'')}</textarea></label>
    <label class="field"><b class="label">Steps</b><textarea name="directions" rows="5" required placeholder="One step per line">${esc(r?.steps.join('\n')||'')}</textarea></label>
    <small>Start a step with <b>5 min:</b> for a five-minute timer.</small>`+
    (r&&!locked?btn('card-remove','Remove recipe','plain wide',id):''),
    footer(locked?'Save a copy':r?'Save changes':'Save for both of us'));
}
function saveCard(form){
  const f=form.elements, id=modal.id, edit=id&&!activeCard(id);
  const key=edit?id:'card-'+crypto.randomUUID().replaceAll('-','');
  const data={action:'card.save',id:key,version:edit?modal.version:0,name:f.recipeName.value.trim(),
    minutes:Number(f.duration.value),ingredients:linesOf(f.ingredients.value),steps:linesOf(f.directions.value)};
  if(!data.name||!data.ingredients.length||!data.steps.length){
    const missing=!data.name?f.recipeName:!data.ingredients.length?f.ingredients:f.directions;
    missing.focus();missing.setCustomValidity('Enter at least one line.');missing.reportValidity();
    missing.addEventListener('input',()=>missing.setCustomValidity(''),{once:true});return;
  }
  commit(data,()=>{
    delete kitchen.progress[key];if(kitchen.last===key)kitchen.last='';saveKitchen();
    go('Recipes');openKitchen(key,false);
  });
}
function cardActions(id){
  const missing=missingLines(id);
  const add=missing.length?btn('card-items',icon('bag',18)+'Add '+missing.length+' to groceries','secondary wide',id):empty('These ingredients are on your list.');
  return add+btn('card-edit',icon('edit',17)+(activeCard(id)?'Save a copy':'Edit recipe'),'plain wide',id);
}
function missingLines(id){
  const present=new Set(home.extras.filter(x=>!x.done).map(x=>x.text.toLocaleLowerCase()));
  return recipes[id].ingredients.filter(line=>{
    const key=line.toLocaleLowerCase();
    if(present.has(key))return false;
    present.add(key);return true;
  });
}
function cardAction(action,id){
  const r=home.book?.[id];
  if(action==='card-edit'){
    if(kitchen.timers.some(t=>t.id===id)){
      $('#kitchenAlert').className='hint';$('#kitchenAlert').textContent='Stop the timer before editing this recipe.';return;
    }
    show({type:'card',id,version:r?.version||0});return;
  }
  if(action==='card-remove'){
    show({type:'removeCard',id,version:r.version,parent:modal});return;
  }
  if(action==='card-confirm'){
    commit({action:'card.remove',id,version:modal.version},()=>go('Recipes'));return;
  }
  if(action==='card-items'){
    const lines=missingLines(id);
    if(lines.length)commit({action:'add-groceries',kind:'extras',message:lines.join('\n')},()=>{
      repaintAfterSheet=true;show();
    });
  }
}
function ownRecipes(){
  const entries=Object.entries(home.book||{}).sort((a,b)=>recipeSort==='time'?a[1].minutes-b[1].minutes:b[1].version-a[1].version);
  if(!entries.length)return '';
  return '<div class="own-recipes">'+entries.map(([id,r])=>`<article>
    ${art('notebook')}<div><a href="/#open=dish:${id}" data-recipe="${id}" class="shelf-link">${esc(r.name)} ${icon('right',16)}</a>
    <small>${r.minutes} min · ${r.ingredients.length} ${r.ingredients.length===1?'ingredient':'ingredients'}</small></div>
    ${btn('schedule',icon('plus',17)+'Plan','secondary',id)}</article>`).join('')+'</div>';
}
