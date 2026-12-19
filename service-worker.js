/* MW4Camo v3.3.0: bounded offline shell; live publisher snapshots bypass cache. */
const CACHE = 'mw4camo-v3.3.0-offline-reliability2';
const ASSETS = ['./','./index.html','./universal-camo.html','./universal-camo.css','./universal-camo-model.js','./universal-progression.js','./universal-camo-catalog.js','./universal-classes.js','./universal-lab-model.js','./universal-builds.js','./universal-armory-data.js','./universal-armory.js','./universal-lab.js','./universal-camo.js','./universal-workspace.js','./universal-theme.js','./styles.css','./ui-v2.css','./ui-v3.css','./ui-v4.css','./ui-v5.css','./ui-v6.css','./ui-v7.css','./ui-v8.css','./ui-v9.css','./ui-v10.css','./ui-v11.css','./ui-v12.css','./share-codes.js','./data/content-intel.js','./app.js','./refresh-settings.js','./feed-guard.js','./ui-experience.js','./data/intel-v15.js','./data/weapons.js','./data/patches.js','./data/attachments.js','./data/attachment-expansion.js','./data/update-status.js','./manifest.webmanifest','./assets/favicon.svg','./assets/social-preview-v1.png'];
const STATIC_PATHS = new Set(ASSETS.map(path=>new URL(path,self.registration.scope).pathname));
const SCOPE_PATH = new URL('./',self.registration.scope).pathname;
async function cachedShell(request){try{const cache=await caches.open(CACHE);return await cache.match(request,{ignoreSearch:true});}catch{return undefined;}}
async function offlineShell(request,navigation,path){return await cachedShell(request)||(navigation&&path===SCOPE_PATH?await cachedShell(new URL("./index.html",self.registration.scope).href):null)||Response.error();}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('mw4camo-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const requestUrl = new URL(event.request.url);
  if(requestUrl.origin!==self.location.origin)return;
  if(requestUrl.searchParams.has('_fresh')){event.respondWith(fetch(event.request));return;}
  const navigation=event.request.mode==='navigate';
  const inShell=STATIC_PATHS.has(requestUrl.pathname);
  if(!inShell)return;
  if(requestUrl.search && !navigation)return;
  event.respondWith(fetch(event.request,{cache:'no-cache'}).then(response=>{
    if(response.status>=500)return cachedShell(event.request).then(async cached=>cached||(navigation&&requestUrl.pathname===SCOPE_PATH?await cachedShell(new URL('./index.html',self.registration.scope).href):null)||response);
    if(response.ok && response.type!=='opaque' && !requestUrl.search){
      const copy=response.clone();
      event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy)).catch(()=>{}));
    }
    return response;
  }).catch(()=>offlineShell(event.request,navigation,requestUrl.pathname)));
});
