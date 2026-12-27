// Loopback-only preview of the production build, with the production security policy.
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {readFileSync,existsSync,statSync} from "node:fs";
import {extname,resolve,sep} from "node:path";
const dist=resolve("dist");
const headers={};
for(const rule of readFileSync(dist+"/_headers","utf8").split("\n").slice(1)){
  if(!rule.startsWith("  "))break;
  const at=rule.indexOf(":");headers[rule.slice(2,at)]=rule.slice(at+1).trim();
}
const types={".html":"text/html; charset=utf-8",".txt":"text/plain; charset=utf-8",".js":"text/javascript; charset=utf-8",".webmanifest":"application/manifest+json",".css":"text/css; charset=utf-8",".png":"image/png",".svg":"image/svg+xml"};
const port=Number(process.argv[2]||8732);
const server=createServer((req,res)=>{
  let path;
  try{path=new URL(req.url,"http://127.0.0.1").pathname}
  catch{res.writeHead(400);res.end();return}
  const file=resolve(dist,"."+(path==="/"?"/index.html":path));
  const type=types[extname(file)];
  if(!file.startsWith(dist+sep)||!type||!existsSync(file)||!statSync(file).isFile()){ res.writeHead(404); res.end();return }
  res.writeHead(200,{...headers,"Content-Type":type,"Cache-Control":"no-store"});
  res.end(readFileSync(file));
});
server.on("error",e=>{
  console.error(e.code==="EADDRINUSE"?"同じポートを使用中です。すでに開いているプレビューを確認してください。":"ローカルのプレビューを開始できませんでした。");
  process.exitCode=1;
});
server.listen(port,"127.0.0.1",()=>{
  const url="http://127.0.0.1:"+port+"/";
  console.log("STOCKROOM v32   "+url+"\nこのMacだけのプレビューです。終了するときは Control + C を押してください。");
  if(process.platform==="darwin" && process.argv[3]==="--open"){
    spawn("/usr/bin/open",[url],{stdio:"ignore"}).on("error",()=>{
      console.log("上のアドレスをブラウザで開いてください。");
    });
  }
});
