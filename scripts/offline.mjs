import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const files=readdirSync("dist",{recursive:true,withFileTypes:true})
  .filter(i=>i.isFile() && !["sw.js","_headers"].includes(i.name))
  .map(i=>(i.parentPath+"/"+i.name).replace(/^dist\//,"")).sort();
if(!files.includes("index.html")||!files.includes("manifest.webmanifest")||!files.some(i=>i.endsWith(".js")))throw Error("Missing PWA assets");
if(files.some(n=>!/^([a-zA-Z0-9_.-]+|assets\/[a-zA-Z0-9_.-]+)$/.test(n)||n.endsWith(".map")||n.endsWith(".json")))throw Error("Unexpected file in dist");
const body=readFileSync("scripts/worker.js","utf8");
const hash=createHash("sha256").update(body);
for(const path of files)hash.update(path).update(readFileSync("dist/"+path));
const version=hash.digest("hex").slice(0,16);
writeFileSync("dist/sw.js","const BUILD="+JSON.stringify(version)+", FILES="+JSON.stringify(files)+";\n"+body);
console.log("Stockroom v32 offline:",version,files.length,"files");
