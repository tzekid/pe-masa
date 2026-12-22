let leaflet,atlas,selectorMap,savedView;
const formatPoint=p=>p.lat.toFixed(5)+', '+p.lng.toFixed(5);
const validPoint=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=85.05112878&&Math.abs(p.lng)<=180;
const toPin=(lat,lng)=>({lat:Number(lat.toFixed(6)),lng:Number(lng.toFixed(6))});
const attribution='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>';
const mapNotice='OpenStreetMap sees your IP address and the area you view. Your notes and tags stay private.';
function coords(text){
  const pair=String(text||'').trim().match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*,\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
  if(!pair)return null;
  const pin=toPin(Number(pair[1]),Number(pair[2]));
  return validPoint(pin)?pin:null;
}
function asMapURL(value){
  try{
    if(!/^https:\/\//i.test(value)||value.length>4096||/[\\\s]/.test(value))return;
    const u=new URL(value);
    if(u.username||u.password||u.port)return;
    const h=u.hostname;
    if(h==='maps.apple.com')return u;
    if(['maps.google.com','maps.google.de'].includes(h)&&/^\/(?:maps(?:\/|$)|$)/.test(u.pathname))return u;
    if(['www.openstreetmap.org','openstreetmap.org'].includes(h)&&/^\/(?:node|way|relation|go|search|directions|map)?(?:\/|$)/.test(u.pathname))return u;
    if(['www.google.com','google.com','www.google.de','google.de'].includes(h)&&/^\/maps(?:\/|$)/.test(u.pathname))return u;
    if(/^https:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|maps\.apple\/p\/)[\w-]{4,128}\/?$/.test(u.origin+u.pathname))return u;
  }catch{}
}
function readMapURL(raw){
  const url=asMapURL(raw);if(!url)return null;
  const q=url.searchParams;
  const google=url.hostname.includes('google.');
  const apple=url.hostname.startsWith('maps.apple');
  const short=['maps.app.goo.gl','goo.gl','maps.apple'].includes(url.hostname)||apple&&url.pathname.startsWith('/p/');
  let title='',address='',pin=null;
  if(apple){
    pin=coords(q.get('coordinate'))||coords(q.get('ll'))||coords(q.get('q'));
    title=q.get('name')||q.get('q')||'';
    address=q.get('address')||q.get('daddr')||q.get('destination')||'';
    if(coords(address)){pin=pin||coords(address);address=''}
  }else if(google){
    // @lat,lng is the camera centre. Only an explicit destination identifies the pin.
    let path=url.pathname;
    try{path=decodeURIComponent(path)}catch{}
    const exact=path.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const query=q.get('query')||q.get('q')||q.get('destination')||'';
    pin=exact?coords(exact[1]+','+exact[2]):coords(query);
    const place=url.pathname.match(/\/maps\/place\/([^/]+)/);
    if(place){try{title=decodeURIComponent(place[1].replaceAll('+',' '))}catch{}}
    if(!title)title=query;
  }else if(url.hostname.includes('openstreetmap.org')){
    pin=coords(q.get('mlat')+','+q.get('mlon'));
  }
  if(coords(title)||/^place_id:/.test(title))title='';
  return {pin,title:title.slice(0,100),address:address.slice(0,220),short};
}
function mapLinks(p){
  const where=p.pin?formatPoint(p.pin):p.address&&isAddress(p)?p.address:p.address&&p.address!==p.name?[p.name,p.address].join(', '):p.name;
  const original=asMapURL(p.link);
  const target=encodeURIComponent(where);
  const directions=p.pin||isAddress(p)&&p.address;
  const apple='https://maps.apple.com/'+(directions?'?daddr=':'?q=')+target;
  const google='https://www.google.com/maps/'+(directions?'dir/?api=1&destination=':'search/?api=1&query=')+target;
  const listing=original&&(original.hostname.includes('goo.gl')||original.searchParams.has('place-id')||original.pathname.includes('/place/'));
  const exact=original&&(!p.pin||listing)?link(original.href,'Open saved link','plain wide'):'';
  if(original&&!p.pin&&!p.address&&!readMapURL(p.link)?.title)return '<div class="directions">'+exact+'</div>';
  return `<div class="directions" aria-label="${directions?'Directions':'Find on map'}"><div class="line">${link(apple,'Apple Maps','plain')}${link(google,'Google Maps','plain')}</div>${exact}</div>`;
}
function mapAssets(){
  if(leaflet)return leaflet;
  function add(tag,attrs){return new Promise((ok,fail)=>{
    const el=Object.assign(document.createElement(tag),attrs);
    el.onload=ok;el.onerror=()=>{el.remove();fail(Error())};document.head.appendChild(el);
  })}
  leaflet=Promise.all([add('link',{rel:'stylesheet',href:'/map/leaflet.css'}),add('script',{src:'/map/leaflet.js'})])
    .catch(e=>{leaflet=null;throw e});
  return leaflet;
}
function resetMap(){
  if(!atlas)return;
  if(atlas.listKey){
    const c=atlas.getCenter().wrap();
    savedView={key:atlas.listKey,coords:[c.lat,c.lng],zoom:atlas.getZoom()};
  }
  atlas.remove();atlas=null;
}
function endSelector(){if(selectorMap){selectorMap.remove();selectorMap=null}}
function baseMap(el){
  const map=L.map(el,{zoomControl:false,attributionControl:false,maxZoom:19,minZoom:2,worldCopyJump:true});
  L.control.zoom({position:'topright'}).addTo(map);
  L.control.attribution({prefix:false}).addTo(map);
  let live=false;
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution,referrerPolicy:'origin',maxZoom:19,
    updateWhenIdle:true,keepBuffer:1}).on('tileload',()=>{live=true;el.parentElement?.querySelector('.map-warning')?.remove()})
    .on('tileerror',()=>{
      if(!live&&el.parentElement&&!el.parentElement.querySelector('.map-warning'))
        el.insertAdjacentHTML('afterend','<p class="map-warning" role="status">Map unavailable. You can still use the list or coordinates.</p>');
    }).addTo(map);
  return map;
}
function atlasPane(one){
  const rows=one?[one]:filtered();
  const pins=rows.filter(x=>x.pin);
  const unpinned=rows.length-pins.length;
  const label=one?'View on map':'Show map';
  const notice=!book.permission?`<div class="load-map">${art('map-art')}<p>${mapNotice}</p>${btn('p-load-map',icon('places')+label,'primary')}</div>`:'';
  if(!pins.length&&!one)return `<div class="load-map">${art('map-art')}<h2>No pins in this view</h2>${empty('Add a pin when you save or edit a place.')}${wide.matches?'':btn('p-list','View list','secondary')}</div>`;
  return `<div class="place-map">${notice||'<div id="atlas" aria-label="Map of saved places"></div>'}</div>
    ${!one?`<div id="pinPreview"></div><div class="map-legend"><span>${pins.length} pinned${unpinned?' · '+unpinned+' without pins':''}</span>${book.permission?btn('p-fit','Show all','plain'):''}</div>`:''}`;
}
async function mountAtlas(fit=false){
  const el=$('#atlas');if(!el)return;
  try{
    await mapAssets();if(!el.isConnected||atlas)return;
    const focus=byID(book.focus),list=(focus?[focus]:filtered()).filter(x=>x.pin);
    if(!list.length)return;
    const map=atlas=baseMap(el);
    const groups=new Map();
    for(const p of list){
      const key=formatPoint(p.pin);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(p);
    }
    const bounds=[];
    for(const members of groups.values()){
      const p=members[0],latlng=[p.pin.lat,p.pin.lng];bounds.push(latlng);
      const html=`<span class="pin-marker ${kindOf(p)}">${members.length>1?'<b>'+members.length+'</b>':icon(placeIcons[kindOf(p)],19)}</span>`;
      const marker=L.marker(latlng,{icon:L.divIcon({className:'pin-wrap',html,iconSize:[40,46],iconAnchor:[20,43]}),title:p.name,alt:p.name});
      marker.addTo(map);
      const dom=marker.getElement();dom?.setAttribute('aria-label',members.map(x=>x.name).join(', '));
      marker.on('click',()=>{
        if(focus)return;
        if(members.length===1){
          selectPin(p.id);
          const preview=$('#pinPreview');if(!preview)return;
          preview.innerHTML=btn('p-view',badgeFor(kindOf(p))+'<span><b>'+esc(p.name)+'</b><small>'+esc([categoryName(p),rangeText(p.pin),heartLabel(p)].filter(Boolean).join(' · '))+'</small></span>'+icon('right',18),'preview-link',p.id)+planButton(p,true)+btn('p-preview-close',icon('close',17),'dismiss','','aria-label="Close preview"');
          preview.scrollIntoView({block:'nearest'});return;
        }
        show({type:'samePin',ids:members.map(x=>x.id)});
      });
    }
    if(!focus)map.listKey=Array.from(groups.keys()).sort().join(';');
    if(!fit&&map.listKey&&savedView?.key===map.listKey)map.setView(savedView.coords,savedView.zoom,{animate:false});
    else if(bounds.length===1)map.setView(bounds[0],16);
    else map.fitBounds(bounds,{padding:[38,48],maxZoom:17,animate:false});
  }catch{if(el.isConnected)el.textContent='Map unavailable. Your list is still here.'}
}
function selectPin(id){
  for(const row of document.querySelectorAll('[data-spot]'))row.classList.toggle('on-map',row.dataset.spot===id);
}
function refreshResults(){
  if(!$('#placeResults'))return;
  resetMap();
  $('#placeResults').innerHTML=resultsHTML();
  if($('#atlasPane')){$('#atlasPane').innerHTML=atlasPane();mountAtlas()}
}
async function chooseOnMap(){
  const m=modal;
  if(!m||m.type!=='pinSelect')return;
  const el=$('#pinSelect');
  try{
    await mapAssets();if(!el.isConnected)return;
    const pt=m.point||filters.near||book.items.find(p=>p.pin)?.pin;
    const map=selectorMap=baseMap(el);
    const update=()=>{
      const c=map.getCenter().wrap();
      m.point=toPin(c.lat,c.lng);
      $('#pinReadout').textContent=formatPoint(m.point);
      $('#dialogForm .foot button').disabled=!validPoint(m.point)||map.getZoom()<12;
      if(map.getZoom()<12)$('#pinReadout').textContent='Zoom in to position the pin';
    };
    map.on('moveend',update).on('click',e=>{map.setView(e.latlng,Math.max(map.getZoom(),15),{animate:false})});
    const center=pt||book.items.find(p=>p.pin&&!p.archived)?.pin;
    map.setView(center?[center.lat,center.lng]:[25,0],pt?16:center?11:2);
    update();
  }catch{if(el.isConnected)el.textContent='Couldn’t load the map. You can still save the address.'}
}
function getLocation(mode){
  const m=modal;
  const failed=()=>{
    if(mode==='near')return notify('Location unavailable. Check location access or use filters.');
    if(modal===m){m.locating=false;if(mode==='picker'){$('#pinReadout').textContent='Location unavailable. Move the map to place the pin.';return}
      m.problem='Location unavailable. Enter an address or choose a pin on the map.';show()}
  };
  if(!navigator.geolocation){failed();return}
  if(mode==='near')notify('Finding nearby places…');
  else if(mode==='picker'){$('#pinReadout').textContent='Finding your location…'}
  else {m.locating=true;m.problem='';show()}
  navigator.geolocation.getCurrentPosition(pos=>{
    const point=toPin(pos.coords.latitude,pos.coords.longitude);
    if(!validPoint(point)){failed();return}
    if(mode==='near'){
      if(screenTab!=='Places'||book.focus||sheet.open)return;
      filters.near=point;notify();book.map=false;render();return;
    }
    if(modal!==m)return;
    if(m.type==='placeEdit')locatePlace(m,point);
    m.accuracy=Math.round(pos.coords.accuracy);m.locating=false;
    if(m.type==='pinSelect'){selectorMap?.setView([point.lat,point.lng],17);m.point=point;return}
    show();if(!m.name)sheet.querySelector('[name=name]')?.focus({preventScroll:true});
  },()=>{if(m)m.locating=false;failed()},{enableHighAccuracy:true,maximumAge:0,timeout:12000});
}
