// The worker contains the entire recovery page. It never saves an authenticated
// response, intercepts a write, or disguises a real HTTP error as offline.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  // Older registrations enabled preloading. An empty preload leaves Safari with a blank page.
  await self.registration.navigationPreload?.disable().catch(()=>{});
  await self.clients.claim();
})()));
// WebKit can still reuse a speculative request at cold start. Check the first
// chunk without buffering the rest of the document or consuming the original.
async function hasBody(response){
  const reader=response.clone().body?.getReader();
  if(!reader)return false;
  try{return !(await reader.read()).done}
  finally{reader.cancel().catch(()=>{})}
}
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||request.mode!=='navigate')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.pathname!=='/')return;
  event.respondWith((async()=>{
    try{
      const response=await fetch(request);
      if(response.status!==200&&response.status<500)return response;
      if(await hasBody(response))return response;
      if(!response.ok)return recovery(response.status);

      // Retry an empty 200 once, independently of WebKit's original navigation.
      const retry=await fetch(request,{cache:'no-store'});
      return await hasBody(retry)?retry:recovery(retry.ok?502:retry.status);
    }catch{return recovery()}
  })());
});
function recovery(status=0){
  const message=status?'The page didn’t load. Try again in a moment.':'We’ll try again when you’re back online.';
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#fff6d8"><title>pe masă</title>
<style>
body{margin:0;display:grid;min-height:100svh;place-items:center;background:repeating-linear-gradient(90deg,#fff8df 0 26px,#fff3ce 26px 52px);color:#42232a;text-align:center;font:17px/1.45 system-ui}
main{margin:24px;padding:32px 22px;max-width:18rem;background:#fffdf8;border:1px solid #ecdccf;border-radius:26px}
h1{font-size:1.45rem;color:#913453;margin:14px 0 6px}
p{margin:0 0 24px}button{font:inherit;font-weight:650;color:inherit;background:#f4bbc5;border:0;border-radius:16px;min-height:50px;width:100%}
</style><main><span aria-hidden="true" style="font-size:44px">🌻</span>
<h1>Can’t reach pe masă</h1><p>${message}</p><button>Try again</button></main>
<script>const retry=()=>location.reload();document.querySelector('button').onclick=retry;addEventListener('online',retry);
navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.open){location.hash='open='+encodeURIComponent(e.data.open);retry()}})</script></html>`,
    {status:status||200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
}
self.addEventListener('push',event=>{
  let msg={};
  try {msg=event.data.json()} catch {}
  const target=String(msg.target||'alerts');
  const show=self.registration.showNotification(msg.title||'pe masă',{
    body:msg.body||'Your household has an update.',icon:'/icon-192.png',badge:'/icon-192.png',
    tag:'pe-'+target,data:{target,rev:msg.rev}
  });
  const badge=typeof msg.count==='number' && self.navigator.setAppBadge ? self.navigator.setAppBadge(msg.count).catch(()=>{}) : undefined;
  const refresh=self.clients.matchAll({type:'window'}).then(tabs=>tabs.forEach(t=>t.postMessage({refresh:true})));
  event.waitUntil(Promise.all([show,badge,refresh]));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=event.notification.data?.target||'alerts';
  event.waitUntil((async()=>{
    const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const rev=event.notification.data?.rev||0;
    for(const client of tabs){
      if(new URL(client.url).pathname!=='/'||!client.focus)continue;
      try{await client.focus();client.postMessage({open:target,rev});return}catch{}
    }
    await self.clients.openWindow('/#open='+encodeURIComponent(target)+'&rev='+rev);
  })());
});
