'use strict';
// A screenshot walk-through. Only local assets are used, with no account or API.
const pages=[
 ['change','Dinner','Dinner at seven?','Luca asks Mara to cook menemen. She can say yes, change the time or suggest a different dish.','See the plan','Mara sees that the proposed cook changed from Luca to her.'],
 ['agreed','Dinner','Mara says yes.','Both see dinner at 19:00. The recipe takes 18 minutes, so Mara knows to start at 18:42. A new suggestion leaves dinner in place until both agree.','Check the list','An accepted dinner with its start time, ingredients and cooking button.'],
 ['groceries','Groceries','Five eggs, two phones.','Agreeing on a built-in recipe adds the quantities to a shared list. If Luca picks up the eggs, Mara can see what’s left.','Start cooking','The remaining shopping list groups tomatoes, peppers and eggs by aisle.'],
 ['cooking','Cooking','Four minutes for the peppers.','Start the timer on the step itself. Check an amount or read a recipe note without stopping the clock.','See the iPad view','A four-minute timer below the current step, with the next step visible.'],
 ['countertop','Cooking','Room for the ingredients.','On a wider screen the checklist stays beside the instructions. Tick off the tomatoes without losing your place.','Add a recipe','A tablet shows the checklist, active step and timer at the same time.'],
 ['our-recipe','Recipes','Their lemon spaghetti.','Write down a favourite once. Both of you can cook it, leave notes and add the ingredients to Groceries.','See today’s tasks','A household recipe with three ingredients and a button to add them to the shared list.'],
 ['today-task','Tasks','Who’s walking Pip?','Luca’s walk is due today, so it appears beside dinner. Either person can add a task, take it on or mark it done.','Pick a place','Walk Pip is assigned to Luca and displayed above the agreed dinner.'],
 ['place-note','Places','A table in the courtyard.','Both want to visit Café Linden. Mara saves a note about the courtyard and suggests a day.','View the invitation','A saved café with a shared note and a button to suggest a day.'],
 ['outing','Places','How about 16:00?','Luca can accept, decline or suggest another time. He picks 16:30. Mara still has to agree.','See the week','An invitation for 16:00 with an option to suggest a change.'],
 ['desktop','Week','Half past four it is.','The week now shows tonight’s dinner and tomorrow’s café visit at 16:30. Each person can subscribe to agreed plans in Apple Calendar.','Back to dinner','Desktop view of dinner on the left and the week, including Café Linden, on the right.']
];
const get=id=>document.getElementById(id);
const links=[...get('chapters').querySelectorAll('a')];
let index=0;
function select(i){
  index=(i+pages.length)%pages.length;
  const [id,chapter,title,detail,next,alt]=pages[index];
  get('title').textContent=title;
  get('detail').textContent=detail;
  get('next').firstChild.textContent=next+' ';
  get('position').textContent=(index+1)+' / '+pages.length;
  document.querySelector('.finish').hidden=index!==pages.length-1;
  get('open').href=get('zoom').href=get('shot').src='screens/'+id+'.png';
  get('shot').alt=alt;
  get('tour').classList.toggle('landscape',['countertop','desktop'].includes(id));
  for(const a of links){
    if(a.textContent===chapter)a.setAttribute('aria-current','step');
    else a.removeAttribute('aria-current');
  }
}
function go(i){
  select(i);
  history.replaceState(null,'','#'+pages[index][0]);
}
for(const a of links){
  const i=pages.findIndex(p=>p[1]===a.textContent);
  a.href='#'+pages[i][0];
  a.addEventListener('click',e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey)return;
    e.preventDefault();go(i);
  });
}
get('prev').onclick=()=>go(index-1);
get('next').onclick=()=>go(index+1);
addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  if(e.key==='ArrowRight')go(index+1);
  if(e.key==='ArrowLeft')go(index-1);
});
function restore(){select(Math.max(0,pages.findIndex(p=>p[0]===location.hash.slice(1))))}
addEventListener('hashchange',restore);
restore();
document.querySelector('.move').hidden=false;
