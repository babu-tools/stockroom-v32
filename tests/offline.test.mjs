import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {storageError} from "../lib/storage.ts";
import {InventoryError} from "../lib/domain.ts";
import {storageKey} from "../lib/namespace.ts";

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const scope="https://app.example.org/test/";
const code=source("scripts/worker.js");
const paths=["index.html","assets/main.js","assets/style.css","manifest.webmanifest","janken-192.png"];
function worker() {
  const events={}, cachesByName=new Map(), removed=[], urls=[];
  let claimed=false, online=true;
  const fetch=async req=>{
    if(!online) throw new Error("offline");
    assert.ok(req.url.startsWith(scope));
    return "network:"+req.url;
  };
  const caches={
    async open(name){
      if(!cachesByName.has(name)) {
        const entries=new Map();
        cachesByName.set(name,{
          async addAll(reqs){
            for (const req of reqs){
              urls.push(req.url);
              assert.equal(req.cache,"reload");
              assert.equal(req.credentials,"same-origin");
              entries.set(req.url,await fetch(req));
            }
          },
          match:key=>entries.get(key)
        });
      }
      return cachesByName.get(name);
    },
    keys:()=>[...cachesByName.keys()],
    delete:key=>{removed.push(key);return cachesByName.delete(key)}
  };
  runInNewContext(code,{URL,Request,FILES:paths,BUILD:"test32",caches,fetch,self:{
    registration:{scope},clients:{claim:()=>{claimed=true}},
    addEventListener:(name,fn)=>events[name]=fn
  }});
  function trigger(name,request) {
    let promise;
    events[name]({request,respondWith:p=>{promise=p},waitUntil:p=>{promise=p}});
    return promise;
  }
  return {caches,removed,urls,install:()=>trigger("install"),activate:()=>trigger("activate"),
    claimed:()=>claimed,offline:()=>{online=false},
    request:(path,mode="navigate",method="GET")=>trigger("fetch",{url:new URL(path,scope).href,mode,method})};
}
test("インストール時に配信先の正規URLとアプリの静的ファイルだけを取得",async()=>{
  const w=worker();
  await w.install();
  assert.deepEqual(w.urls.map(u=>u.slice(scope.length)),["",...paths.slice(1)]);
});
test("接続を切った後もルート・index.html・更新用クエリ・JSが利用可能",async()=>{
  const w=worker();await w.install();w.offline();
  for(const path of ["./","index.html","index.html?from=home","?start=1#orders"])
    assert.equal(await w.request(path),"network:"+scope);
  assert.equal(await w.request("assets/main.js","cors"),"network:"+scope+"assets/main.js");
});
test("POSTや未登録のパス、別サイト、JSONの取得に介入しない",async()=>{
 const w=worker();await w.install();w.offline();
 for(const p of ["https://example.org","../","inventory.json","api","assets/other.js"])
  assert.equal(w.request(p),undefined);
 assert.equal(w.request("./","cors","POST"),undefined);
});
test("更新時はこのアプリの古いキャッシュだけを解除",async()=>{
 const w=worker();
 const old="stockroom-shell:"+scope+":v31";
 for(const name of ["other","stockroom-shell:https://app.example.org/test2/:v1",old])await w.caches.open(name);
 await w.install();await w.activate();
 assert.deepEqual(w.removed,[old]);assert.equal(w.claimed(),true);
});
test("失敗した初期インストールを利用準備完了としない",async()=>{
 const w=worker();w.offline();await assert.rejects(w.install());
 assert.equal(w.claimed(),false);assert.deepEqual(w.removed,[]);
});
test("端末内保存エラーの案内に内部データを含めない",()=>{
 assert.match(storageError(new DOMException("test","QuotaExceededError")),/容量不足/);
 assert.match(storageError(new InventoryError("入力を確認")),/入力を確認/);
 assert.ok(!storageError(new Error("private test data")).includes("private"));
});
test("アプリの起動先・アイコン・権限と同一配信元の制限を確認",()=>{
 const m=JSON.parse(source('public/manifest.webmanifest'));
 assert.equal(m.display,"standalone");
 assert.equal(m.name,"じゃんけん");assert.equal(m.short_name,m.name);
 const html=source("index.html");
 assert.match(html,/<title>じゃんけん<\/title>/);
 assert.match(html,/name="apple-mobile-web-app-title" content="じゃんけん"/);
 assert.match(html,/rel="apple-touch-icon" href="\.\/janken-180\.png"/);
 assert.match(html,/rel="icon" href="\.\/janken\.svg"/);
 assert.ok(m.icons.some(icon=>icon.purpose==="maskable"&&icon.sizes==="512x512"));
 assert.equal(readFileSync(new URL("../public/janken-180.png",import.meta.url)).readUInt32BE(16),180);
 assert.equal(m.start_url,"./");assert.equal(m.scope,"./");
 for(const {src,sizes} of m.icons){
   const png=readFileSync(new URL("../public/"+src,import.meta.url));
   assert.equal(png.readUInt32BE(16)+"x"+png.readUInt32BE(20),sizes);
 }
 const headers=source('public/_headers');
 for(const policy of ["connect-src 'self'","script-src 'self'","frame-ancestors 'none'","microphone=()","no-referrer"])assert.ok(headers.includes(policy));
 assert.doesNotMatch(source('index.html'),/https?:\/\//);
});
test("GitHub Pages のホーム画面版はリポジトリ専用のIDと起動先を使う",()=>{
  const base="https://babu-tools.github.io/stockroom-v32/";
  const manifest=new URL("manifest.webmanifest",base);
  const m=JSON.parse(source("public/manifest.webmanifest"));
  assert.equal(new URL(m.id,manifest.origin).href,base);
  for(const key of ["scope","start_url"])assert.equal(new URL(m[key],manifest).href,base);
  for(const {src} of m.icons)assert.ok(new URL(src,manifest).href.startsWith(base));
  assert.match(source("index.html"),/name="referrer" content="no-referrer"/);
});
test("保存先は同じアプリの別URLで変わらず、隣のプロジェクトとは区別される",()=>{
  const host="https://babu-tools.github.io/";
  const app=host+"stockroom-v32/";
  for(const key of ["stockroom-device","stockroom-unconfirmed","stockroom-page","stockroom-supplier","stockroom-refresh"]){
    assert.equal(storageKey(key,host),key);
    assert.equal(storageKey(key,app+"index.html?launch=1#test"),storageKey(key,app));
    assert.equal(storageKey(key,app+"?v=2"),storageKey(key,app));
    assert.notEqual(storageKey(key,app),storageKey(key,host+"hello/"));
    assert.notEqual(storageKey(key,app),storageKey(key,host));
  }
});
