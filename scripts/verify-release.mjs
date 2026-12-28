// Read-only release check. Never prints app data or the contents of unexpected files.
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const files=readdirSync("dist",{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
  .map(e=>(e.parentPath+"/"+e.name).replace(/^dist\//,"")).sort();
const read=path=>readFileSync("dist/"+path);
const script=read("sw.js").toString("utf8");
const build=/^const BUILD="([0-9a-f]{16})", FILES=(\[.*?\]);\n/.exec(script);
assert.ok(build,"Precache declaration missing");
const precached=JSON.parse(build[2]);
assert.deepEqual(precached,files.filter(p=>p!=="sw.js"&&p!=="_headers"));
const hash=createHash("sha256").update(script.slice(build[0].length));
for(const path of precached)hash.update(path).update(read(path));
assert.equal(hash.digest("hex").slice(0,16),build[1]);
const knownFiles=new Set(["index.html","sw.js","_headers","manifest.webmanifest","janken-180.png","janken-192.png","janken-512.png","shelf.svg","janken.svg","qr-licenses.txt"]);
let requests=0,workers=0;
for(const path of files){
  const worker=/^assets\/qr-worker-[\w-]+\.js$/.test(path);
  assert.ok(knownFiles.has(path)||worker||/^assets\/index-[\w-]+\.(?:css|js)$/.test(path),"Unexpected file in release");
  knownFiles.delete(path);
  if(path.endsWith(".png"))continue;
  const text=read(path).toString("utf8");
  assert.ok(!/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer [a-zA-Z0-9_.-]{25,}|github_pat_\w{30,}|ghp_\w{20,}|\/Users\/[^/]+\/|@example\.(org|com)|\/tests\/device|SpeechRecognition|MediaRecorder|STOCKROOM32\.1\.[0-9a-f]{32}\.)/.test(text),"Unexpected content in release");
  if(worker){
    workers++;
    assert.ok(!/getUserMedia|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|importScripts|indexedDB|localStorage/.test(text),"QR worker must only process local pixels");
  }
  for(const use of text.matchAll(/getUserMedia\s*\(/g)){
    requests++;
    assert.ok(path.startsWith("assets/index-")&&/^getUserMedia\(\{audio:(?:false|!1),video:\{facingMode:/.test(text.slice(use.index)),"Only a silent camera stream may be requested");
  }
}
assert.equal(workers,1);
assert.equal(requests,1);
assert.ok(read("_headers").toString().includes("microphone=(), camera=(self), geolocation=()"));
assert.equal(knownFiles.size,0);
const html=read("index.html").toString();
const policy=html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
assert.ok(policy && policy.index<html.indexOf("<script"),"Missing early Pages security policy");
for(const directive of ["default-src 'self'","script-src 'self'","connect-src 'self'","base-uri 'none'","object-src 'none'","form-action 'none'","worker-src 'self'"])assert.ok(policy[1].includes(directive));
assert.doesNotMatch(policy[1],/frame-ancestors/);
for(const match of read('index.html').toString().matchAll(/(?:src|href)="([^"]+)"/g)){
  assert.ok(match[1].startsWith("./") && precached.includes(match[1].slice(2)),"HTML links to an external or missing file");
}
assert.ok(precached.some(p=>p.endsWith(".css"))&&precached.some(p=>p.endsWith(".js")));
console.log("Release verified",build[1],files.length,"files");
