// Network-only. Never put personal pages in a service worker cache.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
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
    const client=tabs.find(t=>new URL(t.url).pathname==='/' && t.focus);
    if(client){await client.focus();client.postMessage({open:target});return;}
    await self.clients.openWindow('/#open='+encodeURIComponent(target));
  })());
});
