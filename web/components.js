const $ = selector => document.querySelector(selector);
const main = $('#main');
const sheet = $('#sheet');
const esc = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const art = name => `<span class="illustration ${name}" aria-hidden="true"></span>`;
const paths = {
  house:'M3 10 12 3 21 10M5 9v11h5v-6h4v6h5V9',
  archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  calendar:'M5 6h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM7 3v5M17 3v5M3 11h18',
  places:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  locate:'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 1v5M1 12h5m12 0h5M12 18v5M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  heart:'M12 21 3.8 13C-2 6 6 0 12 6.5 18 0 26 6 20.2 13Z',
  search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 6 5 5',
  filter:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  coffee:'M3 8h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6ZM17 10h2a3 3 0 1 1-2 5M6 3l1 2m4-2 1 2M2 21h16',
  eat:'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3v18m0-18c-4 1-5 5-5 11h5',
  glass:'M3 5h18l-9 10ZM12 15v6M7 21h10M8 10h8',
  leaf:'M4 17C1 7 11 8 20 3c0 10-1 19-14 16M3 22 15 10',
  museum:'m2 8 10-5 10 5H2Zm3 4v5m5-5v5m4-5v5m5-5v5M2 21h20',
  trip:'M21 6v14H3V6Zm-13 0V3h8v3M7 6v14M17 6v14',
  spark:'m10 3 2 7 6 2-6 2-2 7-2-7-6-2 6-2ZM19 2v6m-3-3h6',
  bell:'M5 10a7 7 0 0 1 14 0c0 3 0 4 2 7H3c2-3 2-4 2-7ZM10 20a2 2 0 0 0 4 0M12 2v1',
  today:'M8 16a5 5 0 0 1 8 0M2 16h20M6 20h12M12 3v4M3 7l3 3m15-3-3 3',
  week:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4M17 3v4M3 10h18M8 14h2m4 0h2m-8 3h2',
  lists:'M10 6h11M10 12h11M10 18h11M2 6l1.5 1.5L6 4m-4 8 1.5 1.5L6 10m-4 8 1.5 1.5L6 16',
  recipes:'M12 6C9 3 4 4 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-2 0-7-1-10 2Zm0 0v14M6 9h2m8 0h2M6 13h2',
  check:'m4 12 5 5L20 6', close:'M6 6l12 12M6 18 18 6', down:'m6 9 6 6 6-6',
  external:'M6 18 18 6M6 6h12v12', right:'m9 6 6 6-6 6', back:'m15 6-6 6 6 6',
  plus:'M5 12h14M12 5v14', minus:'M5 12h14', send:'M12 20V4m-7 7 7-7 7 7',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  copy:'M8 9q0-1 1-1h10q1 0 1 1v11q0 1-1 1H9q-1 0-1-1ZM4 16V4q0-1 1-1h10',
  more:'M5 12h.2M12 12h.2M19 12h.2',
  share:'M12 16V2m-4 4 4-4 4 4M7 10H4v12h16V10h-3',
  paw:'M6 14c2-2 3-5 6-5s4 3 6 5c4 4 1 8-3 6l-3-1-3 1c-4 2-7-2-3-6Z',
  bag:'M4 8h16l1 13H3ZM8 10V6a4 4 0 0 1 8 0v4',
  chat:'M20 11a8 8 0 0 1-8 8 11 11 0 0 1-4-1l-5 2 1-5a9 9 0 0 1-1-4 8.5 8.5 0 0 1 17 0Z',
  swap:'M4 8h16l-4-4M20 16H4l4 4',
  edit:'M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Zm10-10 4 4'
};
function icon(name,size=20) {
  const pads = name === 'paw' ? '<g fill="currentColor" stroke="none"><ellipse cx="8.5" cy="4.3" rx="2.1" ry="3"/><ellipse cx="15.5" cy="4.3" rx="2.1" ry="3"/><ellipse cx="3" cy="9.5" rx="2" ry="2.8"/><ellipse cx="21" cy="9.5" rx="2" ry="2.8"/></g>' : '';
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?4:1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/>${pads}</svg>`;
}
function btn(action,label,cls='',value='',attrs='') {
  return `<button type="button" class="${cls}" data-do="${action}" data-value="${esc(value)}" ${attrs}>${label}</button>`;
}
function link(url,label,cls='',attrs='') {
  return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" ${attrs}>${label} ${icon('external',16)}</a>`;
}
function img(id,cls='thumb',lazy=false){
  const r=recipes[id];
  if(personal(id)&&!['photo','generated'].includes(r?.cover))return art('notebook');
  const url=personal(id)?'/api/cover?id='+encodeURIComponent(id)+'&tag='+encodeURIComponent(r.tag):
    ['thumb','tile-photo'].includes(cls)?'/small/'+r.image+'.webp':photos[r.image];
  return `<img ${lazy?'loading="lazy"':''} decoding="async" class="${cls}" src="${esc(url)}" alt="">`;
}
const cookbook = (id,label='Recipe',cls='',method=false) =>
  `<a href="/#open=dish:${id}" class="${cls}" data-recipe="${id}" data-step="${method}">${label}</a>`;
function group(action,title,options,chosen,cls='') {
  return `<div class="field"><div class="label">${title}</div><div class="choices ${cls}" role="group" aria-label="${title}">${
    options.map(([key,label])=>btn(action,label,'chip',key,'aria-pressed="'+(String(key)===String(chosen))+'"')).join('')
  }</div></div>`;
}
const avatar = who => `<span aria-hidden="true" class="avatar p${who}">${people[who][0]}</span>`;
const kicker = text => `<p class="kicker">${text}</p>`;
const empty = text => `<p class="hint">${text}</p>`;
const panelHead = (title,action='') => `<div class="line"><h2>${title}</h2>${action}</div>`;
function header() {
  updateBell();
  const name = people[home.actor];
  $('#profile').innerHTML = `<span>${name}</span>${icon('down',15)}`;
  $('#profile').setAttribute('aria-description','Account and sign out');
  const tabs=['Today','Lists',...(site.camera?['Camera']:[]),'Places','Recipes'];
  const current=screenTab==='Week' ? 'Today' : screenTab;
  $('nav').innerHTML=tabs.map(tab=>{
    const label=tab==='Today'?'Plans':tab==='Camera'?esc(site.pet):tab;
    return btn('tab',icon(tab==='Camera'?'paw':tab.toLowerCase(),23)+label,'tab',tab,current===tab?'aria-current="page"':'');
  }).join('');
}
