/* Cache only static RadioLog code, never QSO, account or API responses. */
const CACHE_PREFIX='rl-tablet-static:'+self.registration.scope+':';
const CACHE=CACHE_PREFIX+'8.0c-protetta-spot-v3';
const ASSETS=['index.html','menu.html','station.html','contest-award.html','contest-cloud.js','local-runtime.js','remote-cluster.js','cty.dat','manifest.webmanifest','favicon.ico','radiolog-icon-192.png','radiolog-icon-512.png'];
const base=new URL('./',self.location.href);
const assetUrls=ASSETS.map(x=>new URL(x,base).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(assetUrls.map(url=>new Request(url,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(CACHE_PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const u=new URL(event.request.url);u.search='';u.hash='';
  const href=u.href===base.href?new URL('index.html',base).href:u.href;
  if(!assetUrls.includes(href))return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const cached=await cache.match(href);
    if(cached)return cached;
    return fetch(event.request);
  }));
});
