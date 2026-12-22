// Recipe conversations follow the dish, while a dinner reply stays on its date.
function noteKey(id){
  if(personal(id))return 'recipe:'+id;
  const family=variant(id).group;
  return 'recipe:'+({menemen:'menemen-5',rice:'scramble-5',chili:'chili-eggs-800'}[family]||id);
}
function notesButton(id){
  const target=noteKey(id);
  return btn('recipe-notes',icon('chat',16)+'Notes','recipe-notes plain'+(unread(target)?' has-news':''),target,'aria-label="Notes on '+esc(recipes[id].name)+'"');
}
function openNotes(id){
  const parent=modal?.type==='kitchen'?modal:null;
  const m={type:'notes',fromStep:!!parent?.steps,id:parent?.id||id,target:noteKey(id),items:[],loaded:false};
  show(m);loadNotes(m);
}
function notesSheet(){
  const m=modal, draft=drafts[draftKey(m.target)]||'';
  const head=`<div class="notes-head">${img(m.id)}<div><b>${esc((kitchen.progress[m.id]?.edition||recipes[m.id]).name)}</b></div>${btn('k-view',m.fromStep?'Back to step':'Recipe','plain',0)}</div>`;
  const clocks=kitchen.timers.map((t,i)=>btn('k-timer',icon('clock',18)+esc(recipeGuide(t.id).steps[t.step].timer)+' <b data-kclock="'+i+'"></b>','timer-pill',i)).join('');
  return dialogBody('Recipe notes',head+'<div class="note-stream" aria-live="polite"><p class="hint">Loading notes…</p></div>',
    `<div class="foot note-foot">${clocks?'<div class="note-clocks">'+clocks+'</div>':''}<div class="compose"><input name="recipeText" maxlength="500" required placeholder="Leave a note for ${people[partner()]}…" aria-label="Recipe note" autocomplete="off" enterkeyhint="send" value="${esc(draft)}"><button aria-label="Send recipe note" ${draft.trim()?'':'disabled'}>${icon('send')}</button></div></div>`);
}
function notesVisible(rev){
  const m=modal;
  if(m?.type!=='notes'||!m.loaded)return false;
  const last=$('.note-stream .message:last-child')?.getBoundingClientRect();
  const view=$('#sheet .inner').getBoundingClientRect();
  return last&&last.bottom>view.top&&last.bottom<=view.bottom+1&&
    home.updates.every(u=>u.target!==m.target||u.rev>rev||u.rev<=(m.items.at(-1)?.rev||0));
}
async function loadNotes(m,earlier=false,follow=false){
  if(modal!==m||m.type!=='notes')return;
  const serial=m.serial=(m.serial||0)+1;
  const stream=$('.note-stream'),view=sheet.querySelector('.inner');
  try{
    const r=await fetch('/api/notes?id='+encodeURIComponent(m.id)+(earlier?'&before='+m.items[0].rev:''),{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw Error();
    const rows=await r.json();
    if(modal!==m||serial!==m.serial)return;
    const atBottom=view.scrollHeight-view.scrollTop-view.clientHeight<48;
    const oldHeight=view.scrollHeight,top=view.scrollTop;
    const fresh=rows.slice(0,30).reverse();
    if(earlier||!m.loaded||!fresh.some(n=>m.items.find(x=>x.rev===n.rev))){
      m.more=rows.length>30;
      if(!earlier)m.items=[];
    }
    const items=new Map(m.items.map(n=>[n.rev,n]));
    for(const n of fresh)items.set(n.rev,n);
    m.items=[...items.values()].sort((a,b)=>a.rev-b.rev);
    m.loaded=true;
    stream.innerHTML=(m.more?btn('older-notes','Earlier notes','plain wide'):'')+
      (m.items.map(n=>`<div class="message ${n.by===home.actor?'mine':''}"><small>${esc(display(n.by))} · ${esc(updateTime(n.at))}</small>${m.id===n.id?'':'<small>'+esc(recipes[n.id]?.name||'Recipe')+' · '+portion(n.id)+'</small>'}<p>${esc(n.text)}</p></div>`).join('')||
      `<div class="empty-list">${art('notebook')}<h3>What should we remember?</h3><p>Leave a tip for next time. ${people[partner()]} will see it here.</p></div>`);
    if(earlier)view.scrollTop=top+view.scrollHeight-oldHeight;
    else if(atBottom||follow)view.scrollTop=view.scrollHeight;
    visibleAlert();
  }catch{
    if(modal===m&&serial===m.serial){
      stream.innerHTML=empty('Couldn’t load your notes.')+btn('reload-notes','Try again','secondary');
      m.loaded=false;
    }
  }
}
function postNote(){
  const m=modal,field=sheet.querySelector('[name=recipeText]'),message=field.value.trim();
  if(!message)return;
  commit({action:'recipe.reply',id:m.id,message},()=>{
    if(field.value.trim()===message){
      field.value='';delete drafts[draftKey(m.target)];saveDrafts();
      sheet.querySelector('.compose button').disabled=true;
    }
    repaintAfterSheet=true;loadNotes(m,false,true);
  });
}
document.addEventListener('input',e=>{
  if(modal?.type!=='notes'||e.target.name!=='recipeText')return;
  drafts[draftKey(modal.target)]=e.target.value;saveDrafts();
  sheet.querySelector('.compose button').disabled=!e.target.value.trim();
});
document.addEventListener('scroll',e=>{if(modal?.type==='notes'&&e.target.matches?.('#sheet .inner'))visibleAlert()},{capture:true,passive:true});
