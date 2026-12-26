import test from "node:test";
import assert from "node:assert/strict";
import {checked,DAY,remaining} from "../lib/domain.ts";
import {backupDue,encodeBackup,decodeBackup,fromV31} from "../lib/backup.ts";
import {legacy,item,order,add,pending,run,step,qty,receive,NOW} from "./helpers.mjs";
const record=()=>run(item(),item("茶"),item("油"),add(1,2),order,receive(4),receive(5,3),add(3),{action:"select",ids:[10],selected:false});
test("空の端末では催促せず、7日後に通知。ダウンロード準備だけでは消さない",async()=>{
  assert.equal(backupDue(run(),NOW+100*DAY),false);
  const s=record();
  assert.equal(backupDue(s,NOW+7*DAY-1),false);
  const file=await encodeBackup(s,NOW+7*DAY);
  assert.equal(backupDue(s,NOW+7*DAY),true);
  const saved=step(s,{action:"backupConfirmed",at:file.savedAt},NOW+7*DAY);
  assert.equal(backupDue(saved,NOW+14*DAY-1),false);
  assert.equal(backupDue(saved,NOW+14*DAY),true);
  const restored=(await decodeBackup(file.text,undefined,NOW+15*DAY)).data;
  assert.equal(backupDue(restored,NOW+15*DAY),true);
});
test("バックアップで全データが往復する",async()=>{
  const data=record();
  const file=await encodeBackup(data,NOW);
  const restore=await decodeBackup(file.text,undefined,NOW);
  assert.deepEqual(restore.data,{...data,backup_at:file.savedAt});
  assert.equal(restore.source,"v32");
  assert.ok(file.filename.endsWith(".json"));
});
test("復元時も古い履歴を再登録しない",async()=>{
  const file=await encodeBackup(record(),NOW);
  const {data:s,warnings}=await decodeBackup(file.text,undefined,NOW+30*DAY);
  assert.equal(qty(s),10);assert.equal(s.lines.length,2);
  assert.equal(s.movements.length,0);assert.ok(warnings.length);
});
test("ファイル破損・編集・欠損・別バージョンを拒否",async()=>{
  const {text}=await encodeBackup(record(),NOW);
  for(const raw of ["", "{}", "null","[]",text.slice(0,-8),text.replace("牛乳","別商品"),text.replace("v32","v33"),text.replace('"version":32','"version":12')])
    await assert.rejects(()=>decodeBackup(raw,undefined,NOW));
});
test("保存済みの連番・取引残高・発注数量の異常を拒否",()=>{
 for (const edit of [s=>s.nextId=1,s=>s.items.push(s.items[0]),s=>s.items[0].warehouse_units=-1,
  s=>s.lines[1].item_id=999,s=>s.lines[1].received_units=999,s=>s.movements[0].stock_after++,
  s=>s.lines[0].loose=21,s=>s.events[0].order_line_id=222,s=>s.lines[1].start="18:31",s=>s.version=33]) {
   const s=record();edit(s);assert.throws(()=>checked(s));
 }
});
test("v31の在庫・明細・設定・受取履歴・下書きと100件の任意ファイルを移行",async()=>{
 const s=record();
 const file=legacy(s);
 const log={movements:s.movements.map((m,i)=>({...m,id:"event-"+i,units:Math.abs(m.delta),batch_id:"old"}))};
 const {data:t,source}=await decodeBackup(JSON.stringify(file),JSON.stringify(log),NOW);
 assert.equal(source,"v31");assert.equal(t.recipient,file.settings.recipient_email);
 assert.deepEqual(t.items,s.items);assert.deepEqual(t.events,s.events);
 assert.equal(t.lines.find(l=>l.id===4).completed_at,s.events.at(-1).created_at);
 assert.equal(t.movements.length,s.movements.length);
 assert.equal(t.lines[0].status,"draft");assert.equal(remaining(t.lines.find(l=>l.id===5)),7);
 assert.equal(step(t,receive(5,7)).items[1].warehouse_units,10);
});
test("v31で完了日が不明なら移行日に保護、推測による在庫の再計算なし",()=>{
 const file=legacy(step(pending(),receive(2)));
 file.events=[];file.lines[0].item_name=null;
 const {data:t,warnings}=fromV31(file,undefined,NOW+100*DAY);
 assert.equal(qty(t),10);assert.equal(t.lines[0].item_name,"牛乳");assert.ok(warnings.some(x=>x.includes("完了日")));
});
test("旧版の不整合・別の履歴ファイルを拒否",()=>{
 const file=legacy(pending());
 assert.throws(()=>fromV31(file,{},NOW));
 file.items[0].active=0;
 assert.throws(()=>fromV31(file,undefined,NOW));
});
