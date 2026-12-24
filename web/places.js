// Places are fetched only on first use and after a place revision.
const categories={eat:'Food',coffee:'Cafés',drinks:'Drinks',outdoors:'Outdoors',see:'Sights',trip:'Trips',other:'Uncategorized',address:'Addresses'};
const placeIcons={eat:'eat',coffee:'coffee',drinks:'glass',outdoors:'leaf',see:'museum',trip:'trip',other:'places',address:'house'};
const initialFilters=()=>({query:'',category:'',status:'to-go',tag:'',both:false,near:null});
let filters=initialFilters();
const book={rev:-1,items:[],focus:'',map:false,loading:false,error:false,permission:false};
const byID=id=>book.items.find(p=>p.id===id);
// Older saves have no purpose. A category or an explicit choice always wins.
const isAddress=p=>p.purpose?p.purpose==='address':p.category==='other'&&!!(p.pin||p.address||p.link)&&['home','work'].includes(fold(p.name));
const kindOf=p=>isAddress(p)?'address':p.category;
const categoryName=p=>isAddress(p)?'Saved address':p.category==='other'?'':categories[p.category];
const both=p=>!isAddress(p)&&p.hearts.every(Boolean);
const heartLabel=p=>isAddress(p)?'':both(p)?'Both want to go':p.hearts[home.actor]?'You want to go':p.hearts[partner()]?people[partner()]+' wants to go':'';
const fold=v=>String(v).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replaceAll('ß','ss').trim();
const shortDay=t=>new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:timezone});
function meters(a,b){
  const rad=Math.PI/180;
  const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lng-b.lng)*rad/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
function rangeText(pt){
  if(!filters.near||!pt)return '';
  const n=meters(filters.near,pt);
  return n<1000?Math.max(1,Math.round(n))+' m':(n/1000).toFixed(n<10000?1:0)+' km';
}
function matchesPlace(p,f=filters){
  if((f.status==='archived')!==p.archived)return false;
  const visited=p.visited&&!isAddress(p);
  if(f.status==='to-go'&&visited||f.status==='been'&&!visited||f.both&&!both(p))return false;
  if(f.category&&kindOf(p)!==f.category||f.tag&&!p.tags.some(x=>fold(x)===fold(f.tag)))return false;
  const text=fold([p.name,p.address,p.note,categories[kindOf(p)],...p.tags].join(' '));
  return fold(f.query).split(/\s+/).every(v=>text.includes(v));
}
function filtered(){
  const rows=book.items.filter(p=>matchesPlace(p));
  return filters.near ? rows.sort((a,b)=>(a.pin?meters(a.pin,filters.near):Infinity)-(b.pin?meters(b.pin,filters.near):Infinity)) : rows;
}
function acceptPlaces(data){
  if(!data || data.rev<book.rev || data.rev<home.placeRevision)return false;
  book.rev=data.rev;book.items=data.items;book.error=false;book.dirty=true;
  return true;
}
async function loadPlaces(){
  if(book.loading||book.rev>=home.placeRevision)return;
  book.loading=true;
  try{
    const r=await fetch('/api/places',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(r.status===401){location.replace('/');return}
    if(!r.ok)throw Error();
    const data=await r.json();
    if(!acceptPlaces(data)){
      if(book.rev<home.placeRevision)queueMicrotask(loadPlaces);
      return;
    }
  }catch{book.error=true;book.dirty=true}
  finally{book.loading=false}
  if(modal?.type==='tripPick')show();
  else if(screenTab==='Places'&&!tripKey&&!sheet.open)draw();
}
function tagSet(){
  const set=new Map();
  for(const p of book.items)if(!p.archived)for(const tag of p.tags)set.set(fold(tag),tag);
  return [...set.values()].sort((a,b)=>a.localeCompare(b));
}
function badgeFor(category){
  return `<span class="place-symbol ${category}">${icon(placeIcons[category],23)}</span>`;
}
function placeTags(p){
  return p.tags.map(t=>btn('p-tag','#'+esc(t),'tag',t)).join('');
}
function heartButton(p,label=false){
  if(isAddress(p))return '';
  const mine=p.hearts[home.actor];
  const text=label?heartLabel(p)||'Want to go':'';
  return btn('p-like',icon('heart',label?18:21)+esc(text),label?'interest':'heart-control',p.id,
    `aria-label="${mine?'Remove my heart from':'Want to visit'} ${esc(p.name)}" aria-pressed="${mine}"`);
}
function rowForPlace(p){
  const address=isAddress(p),kind=kindOf(p);
  const plan=canVisit(p)&&outingsForPlace(p.id)[0];
  const state=p.archived?'Archived':plan?statusOf(plan):p.visited&&!address?'Visited':both(p)?'♥ Both':p.hearts[partner()]&&!address?people[partner()]+' wants to go':'';
  const info=[rangeText(p.pin),categoryName(p),state].filter(Boolean).join(' · ');
  const caption=p.note||(p.address!==p.name?p.address:'')||p.tags.map(t=>'#'+t).join(' ');
  const inner=art(placeScene(kind))+`<span class="place-summary">
    <b>${esc(p.name)}</b>${unread('place:'+p.id)?'<i class="unseen" aria-label="New update"></i>':''}
    ${info?'<small>'+esc(info)+'</small>':''}
    ${caption?'<span class="why">'+esc(caption)+'</span>':''}
   </span>`;
  return `<li class="place-row" data-spot="${p.id}">
    ${btn('p-view',inner,'place-open',p.id)}
    <div class="row-tools">${p.archived||address?btn('p-view',icon('right',19),'row-open',p.id,'aria-label="Open '+esc(p.name)+'"'):heartButton(p)+planButton(p,true)}</div>
  </li>`;
}
function quickFilters(){
  const options=[];
  if(outings(book.items).length)options.push(btn('p-shared',icon('heart',15)+'Both','quick-chip','','aria-pressed="'+filters.both+'"'));
  if(filters.near||book.items.some(p=>!p.archived&&p.pin))options.push(btn('p-near',icon(filters.near?'close':'locate',16)+'Near me','quick-chip','','aria-pressed="'+!!filters.near+'"'));
  if(outings(filtered()).length>1)options.push(btn('p-random',icon('spark',16)+'Pick one for us','quick-chip pick-one'));
  return options.length?'<div class="quick-cats">'+options.join('')+'</div>':'';
}
function placeIntro(){
  return `<section class="postcard">
   ${art('map-art')}
   <h2 class="display">Where shall we go?</h2>
   <p>Save a café, a walk or a weekend trip. ${people[partner()]} can add places too.</p>
   ${btn('p-add',icon('plus')+'Save a place','primary wide')}
   ${btn('p-here',icon('locate')+'Use my location','secondary wide')}
   ${btn('p-import','Import from Google Maps','plain wide')}
   </section>`;
}
function filterCount(){
  return [filters.category,filters.tag,filters.both,filters.status!=='to-go'].filter(Boolean).length;
}
function placeFilters(){
  const f=modal.filters;
  const opts=(prop,choices)=>choices.map(([v,label])=>btn('p-filter',esc(label),'chip',prop+':'+v,`aria-pressed="${f[prop]===v}"`)).join('');
  const tags=tagSet();
  const match=book.items.filter(p=>matchesPlace(p,f)).length;
  return dialogBody('Filter places',`
  <div class="field"><b class="label">Show</b><div class="place-chips">${opts('status',[['to-go','Saved'],['been','Visited'],['all','All'],['archived','Archived']])}</div></div>
  ${btn('p-both',icon('heart',17)+'Both want to go','chip joint','',`aria-pressed="${f.both}"`)}
  <div class="field"><b class="label">Category</b><div class="place-chips">${opts('category',[['','Any'],...Object.entries(categories)])}</div></div>
  ${tags.length?'<div class="field"><b class="label">Tag</b><div class="place-chips">'+opts('tag',[['','Any'],...tags.map(t=>[t,t])])+'</div></div>':''}
  ${btn('p-clear','Clear filters','plain wide')}`,footer('Show '+match+(match===1?' place':' places')));
}
const outings=rows=>rows.filter(p=>!isAddress(p)&&!p.archived&&!p.visited);
function resultsHTML(){
  const rows=filtered();
  const f=filters;
  const scope={all:'All places','to-go':'Saved',been:'Visited',archived:'Archived'}[f.status];
  const desc=[scope,categories[f.category],f.tag?'#'+f.tag:'',f.near?'Nearest first':''].filter(Boolean).join(' · ');
  const reset=filterCount()||f.near||f.query;
  return `${reset?'<div class="matches-caption"><span>'+esc(desc)+' · '+rows.length+'</span>'+btn('p-reset','Reset','plain')+'</div>':''}
    ${book.map&&!wide.matches?'':quickFilters()}
    ${rows.length?`<ul class="place-list">${rows.map(rowForPlace).join('')}</ul>`:
      `<div class="no-results"><h2>${f.status==='to-go'&&!reset?'All caught up':'No matching places'}</h2>
        ${f.query.trim()?btn('p-create-search',icon('plus',17)+'Save this place','primary wide'):''}
        ${book.items.every(p=>p.archived)?btn('p-archived','View archive','secondary'):btn('p-show-all','See all places','secondary')}</div>`}

   `;
}
function placesView(){
  book.dirty=false;
  if(book.rev>=home.placeRevision && book.focus && !byID(book.focus)){
    book.focus='';notify('That place was removed.');
  }
  if(book.error)return `<section class="place-page"><h1 class="display">Places</h1><p>We couldn’t load your places.</p>${btn('p-retry','Try again','primary')}</section>`;
  if(book.rev<home.placeRevision)queueMicrotask(loadPlaces);
  if(book.rev<0)return '<section class="place-page"><h1 class="display">Places</h1><p role="status">Loading places…</p></section>';
  const p=byID(book.focus);
  if(p)return placeDetail(p);
  const has=book.items.length>0;
  if(!has)return '<section class="place-page first-place"><h1 class="display">Places</h1>'+nextInvites()+placeIntro()+'</section>';
  return `<section class="place-page">
   <div class="line places-title">
     <h1 class="display">Places</h1>
     <div class="place-switch">${book.map?btn('p-list',icon('lists',17)+'List','plain'):btn('p-map',icon('places',17)+'Map','plain')}</div>
     ${btn('p-add',icon('plus',18)+'Add','primary','','aria-label="Add place"')}
   </div>
   ${nextInvites()}
   <div class="place-tools">
     <label class="find-place">${icon('search',18)}<input type="search" placeholder="Search places" aria-label="Search places or tags" value="${esc(filters.query)}" id="placeSearch" autocomplete="off"></label>
     ${btn('p-filters',icon('filter',18)+'<span>Filters</span>'+(filterCount()?' '+filterCount():''),'secondary','','aria-label="Filters'+(filterCount()?', '+filterCount()+' active':'')+'"')}
   </div>
   ${book.map&&!wide.matches&&filterCount()?btn('p-reset','Clear filters','plain'):''}
   <div class="atlas ${book.map?'mapping':''}"><div id="placeResults">${resultsHTML()}</div>
    ${book.map||wide.matches?'<aside id="atlasPane">'+atlasPane()+'</aside>':''}</div>
  </section>`;
}
function placeDiscussion(p){
  if(p.archived&&!p.replies.length)return '';
  const draft=drafts[draftKey('place:'+p.id)]||'';
  const conversation=p.replies.map(r=>`<div class="message ${r.by===home.actor?'mine':''}"><small>${display(r.by)} · ${esc(r.at)}</small><p>${esc(r.text)}</p></div>`).join('');
  return `<section class="chat place-chat" aria-label="Conversation">
    ${conversation?'<div class="thread">'+conversation+'</div>':''}
    ${p.archived?'':`<form id="placeReply" class="compose"><input aria-label="Reply about this place" name="placeText" maxlength="500" autocomplete="off" enterkeyhint="send" placeholder="Message ${people[partner()]}…" value="${esc(draft)}"><button aria-label="Send reply" ${draft.trim()?'':'disabled'}>${icon('send')}</button></form>`}
   </section>`;
}
function quickNote(p){
  const key=draftKey('place-note:'+p.id);
  if(p.archived||p.note&&!drafts[key])return '';
  return `<details class="quick-note" ${drafts[key]?'open':''}><summary>${icon('plus',15)}${p.note?'Review your draft':'Add a note'}</summary>
    <form id="placeNote"><textarea name="shortNote" maxlength="500" required rows="2" placeholder="What should we remember?" aria-label="Note for both of us">${esc(drafts[key]||'')}</textarea>
    <div class="line">${btn('p-drop-note','Cancel','plain')}<button class="primary">${p.note?'Replace note':'Save note'}</button></div></form></details>`;
}
function saveQuickNote(form){
  const p=byID(book.focus),note=form.elements.shortNote.value.trim();
  if(!p||!note)return;
  const key=draftKey('place-note:'+p.id);
  placeChange('edit',p,{allowDuplicate:true,place:{name:p.name,category:p.category,purpose:p.purpose,address:p.address,
    tags:p.tags,pin:p.pin,link:p.link,note}},()=>{
    if((drafts[key]||'').trim()===note){delete drafts[key];saveDrafts()}
  });
}
function placeDetail(p){
  const gone=p.archived,address=isAddress(p),hasPin=p.pin&&!gone;
  const hasMap=hasPin&&book.permission;
  const kind=kindOf(p), label=categoryName(p);
  const scene=placeScene(kind);
  const where=p.address||(p.pin?formatPoint(p.pin):'');
  const copy=where?btn('p-copy',icon('copy',18),'copy-address','','aria-label="Copy '+(p.address?'address':'coordinates')+'" title="Copy '+(p.address?'address':'coordinates')+'"'):'';
  const visit=btn('p-visit',icon('check',17)+(p.visited?'Mark as unvisited':'Mark as visited'),'plain');
  const restore=btn('p-archive',icon('archive',17)+'Restore place','primary wide')+btn('p-delete','Delete permanently','plain wide');
  const mapToggle=hasPin&&!hasMap?btn('p-detail-map',icon('places',17)+'Map','plain view-pin','','aria-label="Show on map"'):'';
  const actions=gone?restore:mapLinks(p);
  return `<section class="place-page details-page ${hasMap?'mapped':''}">
    ${btn('p-back',icon('back',17)+'Places','plain return-places')}
    <div class="place-columns">
     <article class="place-detail">
      <div class="line place-top">
       <span class="place-meta">${icon(gone?'archive':placeIcons[kind],18)}${gone?'Archived':label||'Saved place'}</span>
       ${gone?'':`<div class="line">${navigator.share?btn('p-share',icon('share',19),'square','','aria-label="Share place"'):''}${btn('p-edit',icon('edit',16)+'Edit','plain')}</div>`}
      </div>
      <div class="place-heading${p.name.length>34?' long-place':p.name.split(/\s/).some(word=>word.length>10)?' wide-word':''}">
        <h1 class="display">${esc(p.name)}</h1>${art(scene)}
      </div>
      ${where&&where!==p.name?`<div class="address-line"><p class="address">${esc(where)}</p>${copy}${mapToggle}</div>`:where?'<div class="address-line">'+btn('p-copy',icon('copy',16)+'Copy address','plain')+mapToggle+'</div>':''}
      ${p.tags.length?'<div class="tagline">'+placeTags(p)+'</div>':''}
      ${p.note?'<p class="place-note">'+esc(p.note)+'</p>':''}
      ${!gone&&!address?planButton(p):''}
      ${actions}
      ${!gone&&!address?`<div class="place-actions">${heartButton(p,true)}${visit}</div>`:''}
      ${p.visited&&!address?'<span class="visited">'+icon('check',16)+'Visited '+shortDay(p.visited)+'</span>':''}
      <div class="credit"><small>Saved by ${p.creator===home.actor?'you':esc(people[p.creator])} · ${shortDay(p.added)}</small>
      </div>${quickNote(p)}
     </article>
     ${placeDiscussion(p)}
     ${hasMap?'<aside id="atlasPane">'+atlasPane(p)+'</aside>':''}
    </div>
  </section>`;
}
function showPlace(id){
  if(id&&!book.focus)book.listY=screenTab==='Places'?window.scrollY:0;
  book.focus=id;go('Places');
}
function placeChange(action,p,more={},after){
  return commit({action:'place.'+action,id:p.id,placeVersion:p.version||0,...more},()=>{
    if(after)after();
    book.error=false;render(action!=='heart' && action!=='reply');
    if(action==='reply')$('#placeReply')?.scrollIntoView({block:'nearest'});
  });
}
function renderFilters(){
  const x=$('.quick-cats')?.scrollLeft||0;
  render();
  if($('.quick-cats'))$('.quick-cats').scrollLeft=x;
}
function placeAction(action,value){
  const p=byID(book.focus);
  if(['p-edit','p-visit','p-archive','p-delete'].includes(action)&&!p)return;
  switch(action){
    case 'p-add':editPlace();break;
    case 'p-create-search':{
      const text=filters.query.trim();
      editPlace();
      if(coords(text)||asMapURL(text))applyMapText(modal,text);
      else{modal.name=text.slice(0,100);show()}
      break;
    }
    case 'p-here':editPlace();getLocation('editor');break;
    case 'p-edit':editPlace(p);break;
    case 'p-share':
      if(p){
        const text=[p.name,p.address!==p.name&&p.address].filter(Boolean).join('\n');
        const url=p.pin?'https://maps.apple.com/?ll='+formatPoint(p.pin).replace(' ','')+'&q='+encodeURIComponent(p.name):'';
        shareText(text,url||asMapURL(p.link)?.href);
      }
      break;
    case 'p-copy':if(p)copyText(p.address||formatPoint(p.pin),p.address?'Address':'Coordinates');break;
    case 'p-drop-note':
      if(p){delete drafts[draftKey('place-note:'+p.id)];saveDrafts();draw()}
      break;
    case 'p-view':showPlace(value);break;
    case 'p-back':{
      const previous=book.focus;
      showPlace('');window.scrollTo(0,book.listY||0);
      document.querySelector('.place-open[data-value="'+CSS.escape(previous)+'"]')?.focus({preventScroll:true});
      break;
    }
    case 'p-retry':book.error=false;book.rev=-1;render();break;
    case 'p-tag':filters={...initialFilters(),status:'all',tag:value};showPlace('');break;
    case 'p-preview-close':selectPin('');$('#pinPreview')?.replaceChildren();break;
    case 'p-like':{const item=byID(value);if(!item)return;placeChange('heart',item,{value:!item.hearts[home.actor]});break}
    case 'p-visit':placeChange('visit',p);break;
    case 'p-archive':{
      const restoring=p.archived;
      commit({action:'place.archive',id:p.id,placeVersion:modal?.version||p.version},()=>{
        book.focus='';filters={...initialFilters(),status:restoring?'all':'to-go'};book.map=false;render(true);
        const archived=byID(p.id);
        notify(restoring?'Place restored':'Place archived',restoring?null:()=>placeChange('archive',archived,{},()=>{book.focus=p.id}));
      });break;
    }
    case 'p-delete':show({type:'deletePlace',id:p.id,version:p.version});break;
    case 'p-filters':show({type:'placeFilters',filters:{...filters}});break;
    case 'p-filter':{
      const k=value.indexOf(':'),prop=value.slice(0,k);
      modal.filters[prop]=value.slice(k+1);show();break;
    }
    case 'p-clear':modal.filters=initialFilters();show();break;
    case 'p-shared':filters.both=!filters.both;if(filters.category==='address')filters.category='';renderFilters();break;
    case 'p-both':modal.filters.both=!modal.filters.both;show();break;
    case 'p-reset':filters=initialFilters();render();break;
    case 'p-archived':case 'p-show-all':filters={...initialFilters(),status:action==='p-archived'?'archived':'all'};book.map=false;render();break;
    case 'p-random':{const rows=outings(filtered());if(rows.length)showPlace(rows[Math.floor(Math.random()*rows.length)].id);break}
    case 'p-list':book.map=false;render();break;
    case 'p-map':book.map=true;render();break;
    case 'p-near':if(!filters.near&&!filtered().some(p=>p.pin)){notify('Add a map pin to sort by distance.');return}if(filters.near){filters.near=null;render()}else getLocation('near');break;
    default:captureAction(action,value);
  }
}
