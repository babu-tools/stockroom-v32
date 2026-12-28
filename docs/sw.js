const BUILD="1db078bc789342ca", FILES=["assets/index-Wf4vafCK.css","assets/index-juShda9E.js","assets/qr-worker-GCpS0Wyh.js","index.html","janken-180.png","janken-192.png","janken-512.png","janken.svg","manifest.webmanifest","qr-licenses.txt","shelf.svg"];
// All URLs are relative to this installation. Nothing from IndexedDB enters the Cache API.
const SCOPE = self.registration.scope;
const PREFIX = "stockroom-shell:" + SCOPE + ":";
const CURRENT = PREFIX + BUILD;
// Use the canonical directory URL. Static hosts may redirect /index.html to /.
// A redirected cached response cannot be used for a navigation on every browser.
const URLS = FILES.map(path=>new URL(path==="index.html"?"./":path,SCOPE).href);
const INDEX = new URL("index.html",SCOPE).href;
self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CURRENT);
    await cache.addAll(URLS.map(url=>new Request(url,{cache:"reload",credentials:"same-origin"})));
  })());
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      if(key.startsWith(PREFIX)&&key!==CURRENT)await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  url.hash="";
  if(req.mode==="navigate") url.search="";
  const key=url.href===INDEX?SCOPE:url.href;
  if(!URLS.includes(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CURRENT);
    const cached=await cache.match(key);
    if(cached)return cached;
    // Restore an evicted file from the expected URL only. Never store a private request query.
    const response=await fetch(new Request(key,{cache:"reload",credentials:"same-origin"}));
    if(response.ok&&!response.redirected&&response.type==="basic") {
      try{await cache.put(key,response.clone())}catch{/* Quota can be full. Keep the online response. */}
    }
    return response;
  })());
});
