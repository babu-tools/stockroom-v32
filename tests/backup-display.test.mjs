import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createServer} from "vite";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {DAY} from "../lib/domain.ts";
import {run,item,step} from "./helpers.mjs";

const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let Home,backupLabel;
try {
  ({Home}=await vite.ssrLoadModule("/app/home.tsx"));
  ({backupLabel}=await vite.ssrLoadModule("/app/data.tsx"));
} finally {await vite.close()}

test("ホームとデータ管理は保存状態だけを示し、日時が異なっても同じ表示になる",()=>{
  const now=Date.now(),data=run(item());
  const render=s=>renderToStaticMarkup(createElement(Home,{data:s,filter:"all",busy:false}));
  const saved=at=>step(data,{action:"backupConfirmed",at:new Date(at).toISOString()},at);
  const recent=saved(now),previous=saved(now-DAY);
  assert.equal(backupLabel(data),"バックアップ未保存");
  assert.match(render(data),/バックアップ未保存/);
  assert.equal(backupLabel(recent),"バックアップ保存済み");
  assert.equal(backupLabel(previous),backupLabel(recent));
  assert.match(render(recent),/バックアップ保存済み/);
  assert.equal(render(previous),render(recent));
  assert.doesNotMatch(render(recent),/今週の保存/);
  assert.match(render(saved(now-8*DAY)),/バックアップ保存済み　今週の保存/);
});

test("使い方・各画面・取り込み時の案内に保存期間やバックアップ時刻を表示しない",()=>{
  const files=readdirSync("app").filter(f=>f.endsWith(".tsx")).map(f=>"app/"+f);
  for(const path of [...files,"lib/backup.ts","README.md","VERIFICATION.md"]){
    const source=readFileSync(path,"utf8").normalize("NFKC");
    assert.doesNotMatch(source,/(?<![月\d])(?:30|三十)\s*日|最終バックアップ|バックアップ日時|自動整理|保存期間中/,path);
    if(path.startsWith("app/"))assert.doesNotMatch(source,/localTime\([^)]*(?:backup_at|savedAt)|\{file\.file\.name\}/,path);
  }
});
