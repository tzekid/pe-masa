// The camera keeps its own origin, passkeys, and on-demand connection.
const cameraOrigin=site.camera;
function decoPage(){
  return `<section class="deco-page">
    <div class="line"><h1 class="display">${esc(site.pet)}</h1>${link(cameraOrigin+'/','Open separately','plain')}</div>
    <div class="deco-columns"><iframe id="deco-frame" src="${cameraOrigin}/embed" title="Camera and talk" allow="publickey-credentials-get ${cameraOrigin}; microphone ${cameraOrigin}" referrerpolicy="no-referrer"></iframe>
    <aside id="deco-care"></aside></div>
  </section>`;
}
function decoCare(){
  const tasks=home.tasks.filter(t=>!t.done&&t.text.toLowerCase().includes(site.pet.toLowerCase()));
  const links=tasks.map(t=>btn('update','<span>'+esc(t.text)+'<small>'+esc(taskName(t.who))+(t.due?' · '+esc(planDate(t.due)):'')+'</small></span>'+icon('right',17),'setting-link',t.id?'task:'+t.id:'tasks')).join('');
  return `<div class="line"><h2>${esc(site.pet)}’s tasks</h2>${btn('update','All tasks '+icon('right',15),'plain','tasks')}</div>
   ${links}<div class="care-actions">${btn('care-task',icon('plus',16)+'Walk '+site.pet,'secondary','Walk '+site.pet)}${btn('care-task',icon('plus',16)+'Feed '+site.pet,'secondary','Feed '+site.pet)}</div>`;
}
function pauseCamera(){
  const frame=$('#deco-frame');
  frame?.contentWindow?.postMessage('pause-deco',cameraOrigin);
  // Let the viewer stop tracks and send the lease cancellation before unloading.
  setTimeout(()=>{if(screenTab!=='Camera'&&frame===$('#deco-frame'))$('#deco-panel').replaceChildren()},300);
}
window.addEventListener('message',e=>{
  const frame=$('#deco-frame');
  if(!frame||e.origin!==cameraOrigin||e.source!==frame.contentWindow||!Number.isFinite(e.data?.decoHeight))return;
  frame.style.height=Math.min(1800,Math.max(260,Math.ceil(e.data.decoHeight)+4))+'px';
});
