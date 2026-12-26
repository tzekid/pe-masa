const shopRoot='https://www.rewe.de/shop/';
function packLink(id) {
  const p=products[id];if(!p||!site.rewe)return null;
  return [p.amount?p.amount+' '+p.unit:'By weight',p.url];
}
function manualMatch(text){
  const clean=text.toLocaleLowerCase('de').trim();
  const amount=clean.match(/(?:^|\s)(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|eggs?|eier|packs?|packungen)?(?:\s|$)/);
  const label=clean.replace(/\b\d+(?:[,.]\d+)?\s*(kg|g|ml|l|packs?|packungen)?\b/g,'').replace(/[,·]/g,'').trim();
  let qty=amount?Number(amount[1].replace(',','.')):0,unit=amount?.[2]||'';
  if(unit==='kg'||unit==='l'){qty*=1000;unit=unit==='kg'?'g':'ml'}
  if(/egg|eier/.test(unit))unit='eggs';
  const choices=Object.keys(products).filter(k=>products[k].aliases.includes(label));
  if(label==='cheese'||label==='käse')choices.push('feta','gouda');
  if(label==='peppers'||label==='paprika')choices.push('peppers','mixed_peppers');
  return {qty,unit,choices};
}
function matchesForList(){
  const groups=new Map(),rest=[];
  function line(label,choices,quantity,unit,index,search){
    const picked=modal.picks[index]??(choices.length===1?choices[0]:null);
    if(!picked||!Object.hasOwn(products,picked)){rest.push({label,choices,index,search});return}
    const p=products[picked];
    const g=groups.get(picked)||{id:picked,p,amount:0,extraPacks:0,inputs:[]};
    if(quantity && unit===p.unit)g.amount+=quantity;
    // The sunflower oil label gives 92 grams per 100 ml.
    if(picked==='sunflower' && unit==='g')g.amount+=Math.ceil(quantity/0.92);
    if(quantity&&unit.startsWith('pack'))g.extraPacks+=Math.ceil(quantity);
    if(quantity&&!unit&&p.unit!=='eggs')g.checkCount=true;
    if(quantity&&!unit&&p.unit==='eggs')g.amount+=quantity;
    g.inputs.push({index,label,choices,search});
    groups.set(picked,g);
  }
  for(const row of Object.values(groceries()))if(row.left&&!purchases.some(p=>p.key===row.id)){
    line(quantity(row.id,row.left),Object.hasOwn(products,row.id)?[row.id]:[],row.left,row.id==='eggs'?'eggs':row.id==='lemon'?'piece':'g','r-'+row.id,foods[row.id]);
  }
  const manual=home.extras.filter((x,i)=>!x.done&&!purchases.some(p=>p.key===extraKey(x,i)));
  manual.forEach((item,index)=>{
    const dm=manualMatch(item.text);
    const match=modal.model?.items?.find(i=>i.input===index);
    const choices=[...new Set([...dm.choices,...(match?.choices||[])])].filter(k=>Object.hasOwn(products,k));
    line(item.text,choices,dm.qty,dm.unit,index,match?.search||item.text);
  });
  const result=[...groups.values()];
  for(const g of result)g.packs=Math.max(1,g.extraPacks+(g.p.amount&&g.amount?Math.ceil(g.amount/g.p.amount):0));
  return {result,rest};
}
function choiceButtons(item){
  return item.choices.length>1 ? `<div class="picks">${item.choices.map(id=>btn('pick-product',
    esc(products[id].name),'chip',item.index+'/'+id,'aria-pressed="'+(modal.picks[item.index]===id)+'"')).join('')}</div>` : '';
}
function basketSheet(){
  const {result,rest}=matchesForList();
  const status=modal.model?.status;
  const message=modal.summary||({
    working:'Looking up other items…',
    unavailable:'Matching is unavailable. You can still choose products below.',
    busy:'Try matching again in a minute.',
    ready:''
  })[status]||'';
  const choices=rest.map(i=>`<div class="option"><b>${esc(i.label)}</b>${choiceButtons(i)}
    ${link(shopRoot+'productList?search='+encodeURIComponent(i.search),'Search REWE','plain')}</div>`).join('');
  const ready=result.map(g=>`<div class="option pack" data-pack="${esc(g.id)}">
    <span class="opened" ${modal.opened.has(g.id)?'':'hidden'}>${icon('check',14)} Opened</span>
    <small>${g.inputs.map(i=>esc(i.label)).join(' + ')}</small>
    ${link(shopRoot+'p/'+g.p.url,esc(g.p.name),'product')}
    <small>${g.checkCount?'Confirm number of packs':g.p.amount?g.packs+' × '+g.p.amount+' '+g.p.unit:'Check weight in store'}
      ${g.amount&&g.p.amount*g.packs>g.amount?' · '+(g.p.amount*g.packs-g.amount)+' '+g.p.unit+' extra':''}</small>
    ${g.inputs.map(choiceButtons).join('')}</div>`).join('');
  const summary=message?`<p role="status" class="hint">${esc(message)}</p>`:'';
  const remoteHint=empty('Use your Mac’s REWE launcher to review the product pages.');
  const action=site.shoppingBrowser && result.length && result.length<=20 && !modal.summary ?
    btn('basket-send',icon('bag')+'Open in the shopping browser','secondary wide','',modal.sending?'disabled':'')+remoteHint:'';
  const match=status==='idle'&&site.matching?
    btn('match-products','Suggest matches','secondary wide')+empty('Share unchecked list items with the external matcher to find REWE products.'):'';
  const possible=mayNeed(groceries());
  const waiting=purchases.length?empty('Only confirmed items still to buy are shown. Check waiting purchases in Groceries.'):'';
  const check=possible.length?empty('Check at home first. You may also need '+esc(possible.join(', '))+'.'):'';
  return dialogBody('Shop at REWE',waiting+check+empty('Check pack sizes and add products at REWE.')+summary+match+
    (choices?panelHead('Choose a product')+choices:'')+
    (ready?panelHead('Suggested products','<small id="packCount">'+openedLabel(result)+'</small>')+ready:'')+
    empty('Links don’t check items off.')+(action?'<details class="remote-shop" '+(modal.summary?'open':'')+'><summary>Shopping on your Mac</summary>'+action+'</details>':''),
    '<div class="foot">'+link(shopRoot+'checkout/basket','Open basket at REWE','primary wide')+'</div>');
}
function openedLabel(result){
  return result.filter(g=>modal.opened.has(g.id)).length+' of '+result.length+' opened';
}
document.addEventListener('click',e=>{
  const product=e.target.closest('.pack .product');
  if(!product||modal?.type!=='basket')return;
  const row=product.closest('.pack');
  modal.opened.add(row.dataset.pack);
  row.querySelector('.opened').hidden=false;
  $('#packCount').textContent=openedLabel(matchesForList().result);
});
function openBasket(){
  if(!site.rewe)return;
  $('#nudge').replaceChildren();
  show({type:'basket',picks:{},model:null,opened:new Set()});
  if(site.matching&&!purchases.length)loadBasket(false);
}
function loadBasket(start){
  const current=modal;
  if(!home.extras.some(x=>!x.done && manualMatch(x.text).choices.length!==1))return;
  if(start&&(!current.model?.key||deferred))return openBasket();
  async function load(submit){
    try{
      const r=await (submit?postJSON('/api/basket',{key:current.model.key}):fetch('/api/basket'));
      if(current!==modal)return;
      if(!r.ok)throw Error();
      const model=await r.json();
      if(current!==modal||model.revision!==home.revision||deferred)return;
      current.model=model;show();
      if(model.status==='working')setTimeout(()=>{if(current===modal)load(false)},2200);
    }catch{if(modal===current){current.model={status:'unavailable',items:[]};show()}}
  }
  load(start);
}
function selectProduct(value){
  const [index,id]=value.split('/');
  modal.picks[index]=id;modal.summary='';show();
}
async function handoffBasket(){
  if(modal.sending)return;
  if(deferred){closeSheet();flush();openBasket();return}
  const current=modal;
  const lines=matchesForList().result.map(g=>({id:g.id,packs:g.packs}));
  current.sending=true;show();
  try{
    const r=await postJSON('/api/handoff',{revision:home.revision,lines});
    if(!r.ok)throw Error();
    current.summary='Product pages opened. Use your Mac’s REWE launcher to add them.';
  }catch{current.summary='Couldn’t open the remote browser. The product links are still available.'}
  if(modal===current)show();
}
