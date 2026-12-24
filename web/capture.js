function newPlaceID(){return crypto.randomUUID().replaceAll('-','')}
function placeFields(m){
  return JSON.stringify([m.name,m.address,m.purpose,m.link,m.pin,m.category,m.tags,m.note]);
}
function editPlace(p,parent=null){
  show({type:'placeEdit',parent,id:p?.id||newPlaceID(),version:p?.version||0,name:p?.name||parent?.query||'',address:p?.address||'',
    purpose:p?(isAddress(p)?'address':'visit'):filters.category==='address'?'address':'',attached:p?.address||'',
    link:p?.link||'',pin:p?.pin||null,category:p?.category||(filters.category==='address'?'other':filters.category||'other'),tags:p?p.tags.join(', '):filters.tag,note:p?.note||''});
  modal.originalPlace=placeFields(modal);
}
function locatePlace(m,point){
  m.pin=point;m.attached=m.address.trim();m.accuracy=0;m.duplicate=null;m.options=null;
  m.link='';m.short=false;m.expanded=false;
}
function usefulTags(value){
  const found=new Set();
  return String(value).split(/[#,]/).map(s=>s.trim().replace(/\s+/g,' ')).filter(s=>{
    if(!s||found.has(fold(s)))return false;found.add(fold(s));return true;
  });
}
function applyMapText(m,text){
  const raw=text.match(/https:\/\/[^\s<>"]+/i)?.[0];
  const pt=coords(text);
  m.problem='';m.options=null;m.duplicate=null;
  if(pt){locatePlace(m,pt);show();return}
  const parsed=raw&&readMapURL(raw);
  if(!parsed){
    m.problem='Use an Apple Maps, Google Maps or OpenStreetMap link, or enter an address.';
    show();return;
  }
  const prefix=text.slice(0,text.indexOf(raw)).replace(/[\s·–-]+$/,'').trim();
  if(parsed.address)m.address=parsed.address;
  m.link=raw;m.short=parsed.short;m.expanded=false;
  if(!m.name)m.name=(parsed.title||prefix).slice(0,100);
  m.pin=parsed.pin;m.accuracy=0;m.attached=m.address.trim();
  show();if(!m.name&&!m.short)sheet.querySelector('[name=name]')?.focus({preventScroll:true});
}
function placeEditor(){
  const m=modal;
  const title=m.version?'Edit place':'Save a place';
  const hints=['Date night','Pet friendly','Outside',...tagSet()];
  const used=usefulTags(m.tags);
  const suggest=[...new Set(hints)].slice(0,7).map(tag=>btn('p-suggest','#'+esc(tag),'tag',tag,'aria-pressed="'+used.some(t=>fold(t)===fold(tag))+'"')).join('');
  const address=isAddress(m);
  const choices=Object.entries(categories).filter(([v])=>!['address','other'].includes(v)).map(([v,label])=>btn('p-category',icon(placeIcons[v],16)+label,'chip',v,'aria-pressed="'+(m.category===v)+'"')).join('');
  const linkField=m.link?`<div class="attached"><b>${esc(asMapURL(m.link)?.hostname||'Map link')}</b>${m.short||readMapURL(m.link)?.short&&!m.expanded?btn('p-expand','Find pin','plain'):''}${btn('p-unlink',icon('close'),'square','','aria-label="Remove link"')}</div>`:'';
  const pin=m.pin?`<div class="attached">${icon('places')}<span>${formatPoint(m.pin)}${m.accuracy?'<small>Accuracy ±'+m.accuracy+' m</small>':''}</span>${btn('p-pin','Adjust','plain')}${btn('p-unpin',icon('close'),'square','','aria-label="Remove pin"')}</div>`:'';
  const results=m.options?`<div class="lookup-results">${m.options.map((o,i)=>btn('p-result',`<span><b>${esc(o.name)}</b><small>${esc(o.address)}</small></span>${icon('plus',17)}`,'lookup-result',i)).join('')||empty('No match. Add the city or save it as written.')}<small>Photon · ${attribution}</small></div>`:'';
  const warning=m.duplicate?`<div class="duplicate"><b>Already on your list?</b>${btn('p-existing',esc(m.duplicate.name)+icon('right',17),'plain',m.duplicate.id)}<small>${esc(m.duplicate.address)}${m.duplicate.archived?' · Archived':''}</small></div>`:'';
  const simple=!m.version;
  const hasInput=!!(m.name.trim()||m.address||m.pin||m.link);
  const search=btn('p-search',icon('search',17)+(m.finding?'…':'Search'),'secondary','',m.finding?'disabled':'');
  const body=`<div class="capture ${simple?'quick-capture':''}">
   ${simple?`<div class="discover"><div class="find-address"><input name="name" type="search" enterkeyhint="search" aria-label="Name, address or Maps link" autocomplete="off" placeholder="Name, address or Maps link" value="${esc(m.name)}" maxlength="100">${search}</div>
   <small class="lookup-note">Tap Search to look up this place with Photon.</small>${results}</div>`:''}
   <div class="quick-tools">
    ${btn('p-paste',icon('copy',17)+'Paste link','plain')}
    ${btn('p-gps',icon('locate',17)+(m.locating?'Locating…':'Use my location'),'plain','',m.locating?'disabled':'')}
    ${btn('p-pin',icon('places',17)+'Drop pin','plain')}
   </div>
   ${simple?'':`<label class="field"><b class="label">Name</b><input name="name" autocomplete="off" placeholder="Place name or Maps link" value="${esc(m.name)}" maxlength="100"></label>`}
   ${linkField}
   <div id="saveDetails" ${simple&&!hasInput?'hidden':''}>
   <label class="label" for="place-address">Address or area</label>
   <div class="find-address"><input id="place-address" name="address" value="${esc(m.address)}" maxlength="220" autocomplete="off" placeholder="Street or neighborhood">
    ${simple?'':search}</div>
   ${simple?'':'<small class="lookup-note">Search sends this query to Photon.</small>'+results}${pin}
   <div class="type-choice switcher" role="group" aria-label="Save as">
    ${btn('p-purpose',icon('places',17)+'Place to visit','','visit','aria-pressed="'+!address+'"')}
    ${btn('p-purpose',icon('house',17)+'Saved address','','address','aria-pressed="'+address+'"')}
   </div>
   <div id="venueChoices" class="place-chips" ${address?'hidden':''} aria-label="Category">${choices}</div>
   <small id="addressHelp" ${address?'':'hidden'}>Keep directions handy and skip outing suggestions.</small>
   <details class="more-details" ${!simple||m.tags||m.note||m.more?'open':''}><summary>Tags and a note</summary>
   <label class="field"><b class="label">Tags</b><input name="tags" maxlength="310" value="${esc(m.tags)}" placeholder="Separate with commas" autocomplete="off"></label>
   <div class="tagline">${suggest}</div>
   <label class="field"><b class="label">Note</b><textarea name="note" rows="2" maxlength="500" placeholder="What should we remember?">${esc(m.note)}</textarea></label>
   </details></div>
   ${m.version?btn('p-archive',icon('archive',17)+'Archive place','plain wide'):m.parent?'':btn('p-import','Import from Google Maps','plain wide')}
  </div>`;
  return dialogBody(title,body,`<div class="foot">
   ${warning}${m.problem?'<p role="alert">'+esc(m.problem)+'</p>':''}
   <div class="save-options">
   <button class="primary wide" ${m.finding||m.locating||!hasInput?'disabled':''}>${m.duplicate?'Save as a different place':m.version?'Save changes':m.parent?'Save & continue':'Save for both of us'}</button>
   ${simple&&!m.parent&&!m.duplicate?btn('p-save-plan','Save & plan','secondary wide','',(address||!hasInput?'hidden ':'')+(m.finding||m.locating?'disabled':'')):''}
   </div></div>`,m.parent?'p-cancel-pin':'');
}
function pickPinSheet(){
  return dialogBody('Choose a pin',`<div class="place-map"><div id="pinSelect" aria-label="Move the map under the pin"></div><span class="cross-pin">${icon('places',36)}</span></div>
  <div class="line"><small id="pinReadout">Tap a point or drag the map.</small>${btn('p-recenter',icon('locate',17)+'Find me','plain')}</div>
  <small>${mapNotice}</small>${modal.problem?empty(modal.problem):''}`,footer('Use this pin',true),'p-cancel-pin');
}
async function requestSearch(expand=false){
  const m=modal;
  if(m.finding)return;
  const {name,address,link,pin}=m;
  const query=(m.version?(address||name):fold(name).includes(fold(address))?name:[name,address].filter(Boolean).join(' ')).trim();
  const current=()=>m===modal&&link===m.link&&pin===m.pin&&address===m.address&&name===m.name;
  if(!expand&&query.length<2){m.problem='Enter a place name or address first.';show();return}
  m.finding=true;m.problem='';m.options=null;show();
  let resolved=false;
  try{
    const r=await postJSON('/api/map-lookup',expand?{link:m.link}:{query});
    if(!r.ok)throw Error();
    const data=await r.json();
    if(!current())return;
    if(expand){
      const parsed=data.link&&readMapURL(data.link);
      if(!parsed?.pin&&!parsed?.title&&!parsed?.address)throw Error();
      if(!m.name)m.name=parsed.title;
      if(!m.address)m.address=parsed.address;
      m.pin=parsed.pin;m.attached=m.address.trim();m.expanded=true;m.short=false;resolved=true;
      if(!m.pin)m.problem='Link saved in this form. Use Search or Drop pin to position it.';
    }else m.options=data;
  }catch{if(current())m.problem=expand?'Couldn’t locate this link. Keep it with a name or add a pin.':'Search unavailable. Try again or save it as written.'}
  finally{
    m.finding=false;
    if(m===modal&&(resolved||current())){show();$('.lookup-results')?.scrollIntoView({block:'nearest'})}
    else if(m===modal){
      const search=sheet.querySelector('[data-do="p-search"]');
      search.disabled=false;search.innerHTML=icon('search',17)+'Search';
      sheet.querySelector('.foot button.primary').disabled=!!m.locating;
    }
  }
}
function updateField(field){
  const m=modal;
  if(m?.type!=='placeEdit')return;
  m[field.name]=field.value;
  if(!m.version){
    const filled=!!(m.name.trim()||m.address||m.pin||m.link);
    $('#saveDetails').hidden=!filled;
    sheet.querySelector('.save-options .primary').disabled=!filled||m.finding||m.locating||waitingReview;
    const plan=sheet.querySelector('[data-do=p-save-plan]');
    if(plan)plan.hidden=!filled||isAddress(m);
  }
  if(!m.purpose && ['name','address'].includes(field.name)){
    const address=isAddress(m);
    for(const choice of sheet.querySelectorAll('[data-do="p-purpose"]'))
      choice.setAttribute('aria-pressed',String((choice.dataset.value==='address')===address));
    $('#venueChoices').hidden=address;$('#addressHelp').hidden=!address;
  }
  if(field.name==='tags'){
    const selected=usefulTags(field.value).map(fold);
    for(const chip of sheet.querySelectorAll('[data-do="p-suggest"]'))chip.setAttribute('aria-pressed',String(selected.includes(fold(chip.dataset.value))));
  }
  m.duplicate=null;m.problem='';
  sheet.querySelector('.duplicate')?.remove();
  sheet.querySelector('.foot [role="alert"]')?.remove();
  const submit=sheet.querySelector('.foot button.primary');
  if(submit)submit.textContent=m.version?'Save changes':m.parent?'Save & continue':'Save for both of us';
  if(m.options&&['name','address'].includes(field.name)){m.options=null;sheet.querySelector('.lookup-results')?.remove()}
}
function savePlace(choice){
  const m=modal;
  const name=m.name.trim()||m.address.trim().slice(0,100)||(m.pin?'Pin · '+formatPoint(m.pin):'');
  const tags=usefulTags(m.tags);
  if(!name){m.problem='Give this spot a name or an address.';show();sheet.querySelector('[name=name]').focus();return}
  if([m.name,m.address].some(s=>s.includes('://'))){m.problem='Paste a Maps link or give the place a name.';show();return}
  if(tags.length>10||tags.some(s=>s.length>30)){m.problem='Use up to 10 tags of 30 characters each.';show();return}
  choice??=m.duplicate?.locationChoice;
  if(!choice&&(m.link||m.pin)&&m.address.trim()&&fold(m.attached)!==fold(m.address)){
    show({type:'locationChange',parent:m});return;
  }
  // Apply the decision to the outgoing record only. Keep the form intact on a conflict.
  const link=choice==='replace'?'':m.link,pin=choice==='replace'?null:m.pin;
  if(m.parent&&isAddress(m)){m.problem='Choose “Place to visit” to plan an outing.';show();return}
  const original=byID(m.id);
  const sameLocation=original&&original.name===name&&original.address===m.address.trim()&&original.link===link&&original.pin===pin;
  const duplicate=!sameLocation&&book.items.find(p=>p.id!==m.id && (fold(p.name)===fold(name)||link&&p.link===link||pin&&p.pin&&meters(p.pin,pin)<60));
  if(duplicate&&m.duplicate?.id!==duplicate.id){
    m.duplicate={...duplicate,locationChoice:choice};show();return;
  }
  const place={name,purpose:isAddress(m)?'address':'visit',address:m.address.trim(),category:m.category,tags,note:m.note.trim(),pin,link};
  if(m.parent||m.planAfter&&!isAddress(m)){
    commit({action:'place.add',id:m.id,place,forOuting:true,allowDuplicate:!!duplicate},()=>{
      const saved=byID(m.id);
      if(m.parent)selectSpot(m.parent.draft,saved);
      else startOuting(m.id);
    });return;
  }
  placeChange(m.version?'edit':'add',m,{place,allowDuplicate:!!(sameLocation||duplicate)},()=>{
    book.focus=m.id;
    if(!m.version){filters=initialFilters();book.listY=0;book.map=false;}
  });
}
function captureAction(action,value){
  const m=modal;
  switch(action){
    case 'p-save-plan':m.planAfter=true;savePlace();break;
    case 'p-purpose':m.purpose=value;show();break;
    case 'p-new-address':case 'p-old-pin':{
      const parent=m.parent;
      show(parent);savePlace(action==='p-new-address'?'replace':'keep');break;
    }
    case 'p-detail-map':show({type:'viewConfirm'});break;
    case 'p-allow-view':book.permission=true;render();$('#atlasPane')?.scrollIntoView({block:'nearest'});break;
    case 'p-load-map':book.permission=true;book.map=true;render();break;
    case 'p-fit':resetMap();mountAtlas(true);break;
    case 'p-pin':
      show(book.permission?{type:'pinSelect',parent:m,point:m.pin}:{type:'mapConfirm',parent:m});break;
    case 'p-confirm-map':
      book.permission=true;show({type:'pinSelect',parent:m.parent,point:m.parent.pin});break;
    case 'p-cancel-pin':show(m.parent);break;
    case 'p-recenter':getLocation('picker');break;
    case 'p-search':requestSearch();break;
    case 'p-expand':requestSearch(true);break;
    case 'p-result':{
      const opt=m.options[Number(value)];
      if(!opt)return;
      if(!m.version||!m.name||fold(opt.name).includes(fold(m.name)))m.name=opt.name;
      m.address=opt.address||opt.name;
      if(!opt.address||opt.name.match(/\d/)&&!opt.address.includes(opt.name))m.address=[opt.name,opt.address].filter(Boolean).join(', ').slice(0,220);
      locatePlace(m,opt.pin);m.problem='';show();break;
    }
    case 'p-unlink':m.link='';m.expanded=false;m.short=false;m.duplicate=null;show();break;
    case 'p-unpin':m.pin=null;m.accuracy=0;m.duplicate=null;show();break;
    case 'p-existing':if(m.parent&&canVisit(byID(value)))selectSpot(m.parent.draft,byID(value));else showPlace(value);break;
    case 'p-paste':
      (async()=>{try{const text=await navigator.clipboard.readText();if(m===modal)applyMapText(m,text)}
      catch{if(m===modal){m.problem='Paste the link into the name or address field.';show();sheet.querySelector('[name=name]').focus()}}})();break;
    case 'p-category':m.category=m.category===value?'other':value;show();break;
    case 'p-suggest':{
      const tags=usefulTags(m.tags);
      m.tags=(tags.some(t=>fold(t)===fold(value))?tags.filter(t=>fold(t)!==fold(value)):tags.concat(value)).join(', ');show();break;
    }
    case 'p-import':show({type:'placeImport',rows:[],parent:m?.type==='placeEdit'?m:m?.parent});break;
  }
}
function submitPlaceForm(m){
  if(m.type==='placeEdit'){if(!m.duplicate)m.planAfter=false;savePlace();return true}
  if(m.type==='placeImport'){
    if(m.choice?.size)commit({action:'place.import',imports:[...m.choice].map(i=>m.rows[i])},()=>{
      book.focus='';book.map=false;filters=initialFilters();render(true);notify('Places shared.');
    });
    return true;
  }
  if(m.type==='placeFilters'){filters=m.filters;render(true);return true}
  if(m.type==='pinSelect'){
    if(validPoint(m.point)){const parent=m.parent;
      if(!parent.pin||meters(parent.pin,m.point)>60)locatePlace(parent,m.point);
      else {parent.pin=m.point;parent.accuracy=0;parent.duplicate=null}
      show(parent)}
    return true;
  }
  if(m.type==='deletePlace'){placeChange('delete',m,{},()=>{book.focus=''});return true}
  return false;
}
document.addEventListener('toggle',e=>{
  if(e.target.matches?.('.more-details')&&modal?.type==='placeEdit'&&e.target.isConnected)modal.more=e.target.open;
},true);
document.addEventListener('keydown',e=>{
  // Some browsers clear search fields on Escape before the dialog can
  // ask whether the unsaved place should be discarded.
  if(e.key==='Escape'&&!e.isComposing&&modal?.type==='placeEdit'&&e.target.type==='search'){
    e.preventDefault();dismissSheet();return;
  }
  if(e.key==='Enter'&&!e.isComposing&&modal?.type==='placeEdit'&&!modal.version&&e.target.name==='name'){
    e.preventDefault();
    if(!working&&!waitingReview)requestSearch();
  }
});
document.addEventListener('paste',e=>{
  const text=e.clipboardData?.getData('text/plain')?.trim()||'';
  if(e.target.id==='placeSearch'&&!working&&!modal&&(coords(text)||asMapURL(text))){
    e.preventDefault();editPlace();applyMapText(modal,text);return;
  }
  if(modal?.type!=='placeEdit'||!['name','address'].includes(e.target.name))return;
  if(coords(text)||/https:\/\//i.test(text)){e.preventDefault();applyMapText(modal,text)}
});
document.addEventListener('input',e=>{
  if(e.target.id==='placeSearch'){filters.query=e.target.value;refreshResults()}
  if(e.target.form?.id==='dialogForm'&&e.target.name)updateField(e.target);
  if(e.target.name==='placeText'){
    drafts[draftKey('place:'+book.focus)]=e.target.value;
    saveDrafts();e.target.form.querySelector('button').disabled=!e.target.value.trim();
  }
});
function sendPlaceReply(form){
  const p=byID(book.focus),message=form.elements.placeText.value.trim();
  if(!p||!message)return;
  const k=draftKey('place:'+p.id);
  placeChange('reply',p,{message},()=>{if(drafts[k]?.trim()===message)delete drafts[k];saveDrafts()});
}

// Parse exports in the browser. Only explicitly checked public place fields are posted.
function csvRecords(raw){
  const rows=[];let row=[],s='',quoted=false;
  const sep=raw.split('\n')[0].includes(';')&&!raw.split('\n')[0].includes(',')?';':',';
  for(let i=0;i<raw.length;i++){
    const c=raw[i];
    if(c==='"'){
      if(quoted&&raw[i+1]==='"'){s+='"';i++}else quoted=!quoted;
    }else if(!quoted&&c===sep){row.push(s);s=''}
    else if(!quoted&&c==='\n'){row.push(s.trim());rows.push(row);s='';row=[]}
    else if(c!=='\r')s+=c;
  }
  if(quoted)throw Error();
  if(s||row.length)rows.push(row.concat(s.trim()));
  const start=rows.findIndex(r=>r.some(h=>/^(url|item_content_url|link|google maps url)$/i.test(h.trim())));
  if(start<0)throw Error();
  const header=rows[start].map(h=>fold(h));
  return rows.slice(start+1).map(row=>Object.fromEntries(header.map((k,i)=>[k,row[i]||''])));
}
function parsePlaces(text){
  text=text.trim();
  const isJson=text.startsWith('{')||text.startsWith('[');
  const json=isJson?JSON.parse(text):null;
  const data=isJson?(json.features||json.items||json):csvRecords(text);
  if(!Array.isArray(data))throw Error();
  const out=[],links=new Set(book.items.map(p=>p.link).filter(Boolean));
  for (const row of data){
    if(!row||typeof row!=='object')continue;
    const props=Object.fromEntries(Object.entries(row.properties||row).map(([k,v])=>[fold(k),v]));
    const link=String(props.url||props['google maps url']||props.item_content_url||props.link||'').trim().replace(/^http:\/\//i,'https://');
    const parsed=readMapURL(link);
    if(link&&(!parsed||links.has(link)))continue;
    const xy=row.geometry?.type==='Point'?row.geometry.coordinates:null;
    const pin=parsed?.pin||((xy?.[0]||xy?.[1])&&validPoint({lat:xy[1],lng:xy[0]})?toPin(xy[1],xy[0]):null);
    const name=String(props.title||props.name||props.item_title||props.titel||props.location?.['Business Name']||parsed?.title||'').trim().slice(0,100);
    if(!name||(!pin&&!parsed)||name.includes('://'))continue;
    const address=String(props.address||props.adresse||props.location?.Address||parsed?.address||'').slice(0,220);
    if(book.items.some(p=>fold(p.name)===fold(name)&&fold(p.address)===fold(address)))continue;
    if(link)links.add(link);
    out.push({name,address,link,pin,category:'other',tags:[],note:''});
  }
  return out;
}
function importSheet(){
  const m=modal;
  const rows=m.rows;
  const count=m.choice?.size||0;
  const visible=rows.map((p,i)=>`<label class="import-row"><input type="checkbox" data-index="${i}" ${m.choice.has(i)?'checked':''}><span><b>${esc(p.name)}</b><small>${esc(p.address||(p.link?'Maps link':formatPoint(p.pin)))}</small></span></label>`).join('');
  return dialogBody('Import places',
    `<p>Choose a Saved list CSV or a Maps GeoJSON file from ${link('https://takeout.google.com/','Google Takeout','inline-map')}. Unzip it first.</p>
    ${m.fileName?'<div class="loaded-file"><b>'+esc(m.fileName)+'</b>'+btn('p-import','Change file','plain')+'</div>':'<input id="import-file" aria-label="Choose exported list" type="file" accept=".csv,.json,.geojson">'}
    <p class="hint">Only selected names, addresses, pins and map links are shared. Your file and private notes stay on this device.</p>
    ${m.problem?'<p role="status">'+esc(m.problem)+'</p>':''}
    ${rows.length?kicker(rows.length+' new places · choose up to 20')+visible:''}`,rows.length?footer('Share '+count+' selected',count===0):'',m.parent?'p-cancel-pin':'');
}
document.addEventListener('change',async e=>{
  const m=modal;if(m?.type!=='placeImport')return;
  if(e.target.id==='import-file'){
    const file=e.target.files[0];if(!file)return;
    m.fileName=file.name;m.choice=new Set();m.rows=[];m.problem='';
    try{
      if(file.size>3000000)throw Error();
      const raw=await file.text();
      if(modal!==m)return;
      m.rows=parsePlaces(raw);
      if(!m.rows.length)m.problem='No new map places in this file. Already saved entries are skipped.';
    }catch{m.problem='Choose a Saved CSV or GeoJSON file under 3 MB.'}
    if(modal===m)show();
  }else if(e.target.matches('[data-index]')){
    const index=Number(e.target.dataset.index);
    if(e.target.checked&&m.choice.size>=20){e.target.checked=false;return}
    if(e.target.checked)m.choice.add(index);else m.choice.delete(index);
    const submit=sheet.querySelector('.foot button');
    submit.disabled=m.choice.size===0;submit.textContent='Share '+m.choice.size+' selected';
  }
});
