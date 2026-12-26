let home=JSON.parse(document.getElementById('initial').textContent);
const {site}=home, {people,timezone}=site;
const localZone=timezone.split('/').pop().replaceAll('_',' ');
const slots = ['Breakfast','Lunch','Dinner'];
const hours = ['08:30','13:00','19:00'];
const defaults = ['menemen-5','scramble-5','pork','chili-eggs-800','tantuni'];
const clock = () => new Date().toLocaleTimeString('en-GB',{timeZone:timezone,hour:'2-digit',minute:'2-digit'});
const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:timezone});
const shift = (date, offset) => new Date(Date.parse(date) + offset*86400000).toISOString().slice(0,10);
const stamp = date => new Date(date).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const dayOf = key => key.slice(0,10);
const slotOf = key => Number(key.slice(-1));
const dayName = date => date === first ? 'Today' : date === days[1] ? 'Tomorrow' : stamp(date);
const soon = date => date === first ? 'today' : date === days[1] ? 'tomorrow' : stamp(date);
let first = today();
let days = Array.from({length:7},(_,i) => shift(first,i));

function startTime(meal) {
  const [hours,minutes] = meal.time.split(':').map(Number);
  const t = hours*60 + minutes - recipes[meal.id].minutes;
  const time = new Date((t+1440)*60000).toISOString().slice(11,16);
  return t < 0 ? time + ' the night before' : time;
}

const storageKey='pe-masa.drafts.'+home.actor;
function readDrafts() {
  try {return JSON.parse(sessionStorage.getItem(storageKey)) || {};} catch {return {};}
}
let drafts=readDrafts();
function saveDrafts() {
  try {sessionStorage.setItem(storageKey,JSON.stringify(drafts));} catch {}
}
const partner = () => 1-home.actor;
const display = person => person===2?'Together':person === home.actor ? 'You' : people[person];
const cookText = cook => cook===2?'Cook together':cook === home.actor ? 'You cook' : people[cook]+' cooks';
const thread = key => home.meals[key] || {chat:[]};
const present = m => m.agreed || m.pending || m.ask || m.apart || m.chat.length;
const mealName=m=>m.id==='custom'?m.name:recipes[m.id].name;
const responsible=m=>m.id==='custom'?(m.cook===2?'Together':home.actor===m.cook?'You handle it':display(m.cook)+' handles it'):cookText(m.cook);
const proposedMeal=(id,time,cook,name)=>({id,time,cook,...(id==='custom'?{name:name.trim()}:personal(id)?{name:recipes[id].name,version:recipes[id].version}:{})});
const sameMeal = (a,b) => a && b && a.id === b.id && a.name === b.name && a.time === b.time && a.cook === b.cook;
const onDay = date => slots.map((_,i) => date+'/'+i).filter(key => present(thread(key)));
const selected = m => m.pending || m.agreed;
const draftKey = key => home.actor+'/'+key;
function priority(date) {
  const keys = onDay(date);
  const choices = keys.filter(key => thread(key).pending || thread(key).ask);
  return choices.find(key => (thread(key).pending || thread(key).ask).by === partner())
    || choices[0] || keys.filter(key=>thread(key).agreed && (date!==first||thread(key).agreed.time>=clock())).sort((a,b)=>thread(a).agreed.time.localeCompare(thread(b).agreed.time))[0]
    || keys.filter(key=>thread(key).agreed).sort((a,b)=>thread(b).agreed.time.localeCompare(thread(a).agreed.time))[0] || keys[0] || date+'/2';
}
function question(key) {
  return 'What do you fancy for '+slots[slotOf(key)].toLowerCase()+'?';
}
function portion(id) {
  if(personal(id))return recipes[id]?.servings?'Serves '+recipes[id].servings:'Our recipe';
  if(id==='custom')return 'Personal pick';
  const n = recipes[id].needs;
  if (n.chili || n.beans) return (n.chili || n.beans)+' g';
  if (n.lavash) return '4 wraps';
  if (n.pork) return '4 steaks';
  return n.eggs ? n.eggs+(n.eggs === 1 ? ' egg' : ' eggs') : '250 g rice';
}
function variant(id) {
  if(personal(id))return {group:'saved',id};
  if (id === 'custom'|| id === 'pork' || id==='tantuni') return {group:id};
  if (/^(beans|chili)-/.test(id)) {
    const [base,top,size] = id.split('-');
    return {group:'chili',base,top,size};
  }
  const combo = id.replace(/-\d+$/,'');
  return {group:combo === 'menemen' ? 'menemen' : 'rice',combo,eggs:recipes[id].needs.eggs || 5};
}
function route(v) {
  if(v.group==='saved')return v.id;
  if (v.group === 'chili') return [v.base,v.top,v.size].join('-');
  if (v.group === 'custom'||v.group === 'tantuni') return v.group;
  if (v.group === 'pork' || v.combo === 'rice-feta') return v.combo || 'pork';
  return v.combo+'-'+v.eggs;
}

// The list is derived from agreed recipes. Purchases, items already at home
// and manual additions are independent of any proposed replacement.
const foods = site.rewe ? {
  spaghetti:'Spaghetti', parmesan:'Parmesan', gouda:'Gouda', tomato_paste:'Tomatenmark',
  eggs:'Eier', tomatoes:'Tomaten', peppers:'Grüne Spitzpaprika', rice:'Expressreis',
  feta:'Feta', pork:'Schweinenackensteaks', chili:'Chili con Carne',
  beans:'Kidneybohnen, abgetropft', sausages:'Bratwurst', tuna:'Thunfisch-Salat Mexicana',
  beef:'Rinderhüftsteak', lavash:'Lavash', onion:'Zwiebeln', parsley:'Glatte Petersilie',
  sumac:'Sumach', paprika:'Paprika edelsüß', sunflower:'Sonnenblumenöl', lemon:'Zitrone',
  oil:'Olivenöl', fryingOil:'Bratöl', seasoning:'Salz und Pfeffer'
} : {
  spaghetti:'Dry spaghetti',parmesan:'Parmesan',gouda:'Gouda',tomato_paste:'Tomato paste',eggs:'Eggs',tomatoes:'Tomatoes',peppers:'Mild green peppers',rice:'Cooked rice',feta:'Feta',
  pork:'Pork neck steaks',chili:'Chili con carne',beans:'Kidney beans, drained',sausages:'Bratwurst',
  tuna:'Mexican tuna salad',beef:'Beef steak',lavash:'Lavash',onion:'Onions',parsley:'Parsley',
  sumac:'Sumac',paprika:'Sweet paprika',sunflower:'Sunflower oil',lemon:'Lemon',
  oil:'Olive oil',fryingOil:'Frying oil',seasoning:'Salt and pepper'
};
const staples = ['oil','fryingOil','sunflower','seasoning'];
const units = (id,n) => id === 'seasoning' ? '' : n+(id === 'eggs' || id==='lemon' ? '' : ' g');
const quantity = (id,n) => ((units(id,n)||'')+' '+foods[id]).trim();
function stockFor(id) {
  return home.stock[id] || {held:0,bought:0,assumed:staples.includes(id)};
}
function groceries() {
  const rows = {};
  for (const id of Object.keys(foods)) {
    const source = [];
    let need = 0;
    for (const key of days.flatMap(onDay)) {
      const meal = thread(key).agreed;
      const count = meal && !meal.cooked && recipes[meal.id]?.needs[id];
      if (!count) continue;
      need = id==='seasoning' ? 1 : need + count;
      source.push({key,count,meal});
    }
    for(const dish of Object.keys(home.shoppingFor||{})){
      const count=recipes[dish]?.needs?.[id];
      if(!count)continue;
      need=id==='seasoning'?1:need+count;
      source.push({key:'shop:'+dish,count,meal:{id:dish}});
    }
    const {held,bought,assumed} = stockFor(id);
    if (!need && !bought && !held) continue;
    const diff = need - held - bought;
    rows[id] = {id,source,need,held,bought,assumed,
      left:assumed ? 0 : Math.max(0,diff), extra:Math.max(0,-diff)};
  }
  return rows;
}
function listChange(before,after) {
  const added = [], removed = [], extra = [];
  for (const id of Object.keys(foods)) {
    const delta = (after[id]?.left || 0) - (before[id]?.left || 0);
    if (delta > 0) added.push(quantity(id,delta));
    if (delta < 0) removed.push(quantity(id,-delta));
    if ((after[id]?.extra || 0) > (before[id]?.extra || 0)) extra.push(quantity(id,after[id].extra));
  }
  const brief=items=>{
    const names=site.rewe?items:items.map(x=>x.toLowerCase());
    return names.length>3 ? names.slice(0,2).join(', ')+' and '+(names.length-2)+' more' : names.join(', ');
  };
  return [added.length && 'Added '+brief(added),removed.length && 'Removed '+brief(removed),
    extra.length && 'Extra now · '+brief(extra)].filter(Boolean).join(' · ');
}
function remaining(rows) {
  return [...Object.values(rows).filter(r=>r.left&&!inCart(r.id)).map(r=>quantity(r.id,r.left)),
    ...home.extras.filter((x,i)=>!x.done&&!inCart(extraKey(x,i))).map(x=>x.text)];
}
