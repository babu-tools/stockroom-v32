// Development only, run on the local Vite server. Never opens the application's own database.
import {type State, DAY, initial, jstDate, noSchedule} from "../lib/domain.ts";
import {type Action} from "../lib/inventory.ts";
import {decodeBackup, encodeBackup} from "../lib/backup.ts";
import {createStore} from "../lib/storage.ts";
const dbName="stockroom-qa-"+crypto.randomUUID();
let now=Date.now();
const db=createStore(dbName,()=>now);
const other=createStore(dbName,()=>now);
const result=document.querySelector("output")!;
const list=document.querySelector("ol")!;
function pass(name:string,ok:boolean) {
  const el=document.createElement("li");
  el.textContent=(ok?"合格　":"失敗　")+name;
  list.appendChild(el);
  if(!ok)throw new Error(name);
}
const load=async()=> (await db.load()).data;
async function attempt(a:Action){return (await db.act(a,(await load()).revision)).data}
function balance(s:State){return s.items[0].warehouse_units}
const add={action:"item",details:{name:"検証用の牛乳",kind:"warehouse",unit_name:"本",supplier_id:null,reorder_line_units:3,units_per_case:10,fixed_order_cases:1,lead_days:1},stock:2} satisfies Action;
const schedule={date:jstDate(now),start:"12:00",end:"14:00"};
async function run(){
  pass("空の端末で初期化",(await load()).revision===0);
  await attempt(add);
  const draft=await attempt({action:"add",ids:[1]});
  const id=draft.lines[0].id;
  await attempt({action:"quantity",id,cases:1,loose:3});
  await attempt({action:"select",ids:[id],selected:false});
  await attempt({action:"schedule",schedule});
  const restored=(await other.load()).data;
  pass("別接続で数量・選択状態・配達時間帯を再取得",restored.lines[0].loose===3 && !restored.lines[0].selected && restored.schedule.start==="12:00");
  await attempt({action:"select",ids:[id],selected:true});
  const sent=await attempt({action:"order",channel:"self",ids:[id],schedule});
  pass("注文時に未入庫",balance(sent)===2);
  const partial:Action={action:"receive",entries:[{id,units:4,cancelRest:false}]};
  const outcomes=await Promise.allSettled(Array.from({length:12},(_,i)=>(i%2?db:other).act(partial,sent.revision)));
  const first=await load();
  pass("12件同時受取は1件だけ成功",outcomes.filter(r=>r.status==="fulfilled").length===1 && balance(first)===6 && first.events.length===1);
  const invalid:Action={action:"withdrawMany",entries:[{itemId:1,cases:0,loose:3,perCase:10},{itemId:123,cases:1,loose:0,perCase:10}]};
  await db.act(invalid,first.revision).catch(()=>{});
  pass("失敗時は履歴と在庫をまとめてロールバック",JSON.stringify(await load())===JSON.stringify(first));
  const file=await encodeBackup(first,now);
  const data=(await decodeBackup(file.text,undefined,now)).data;
  const finish=await attempt({action:"receive",entries:[{id,units:9,cancelRest:false}]});
  const bad=structuredClone(data);bad.items[0].warehouse_units=-3;
  await db.restore(bad,finish.revision).catch(()=>{});
  pass("不整合データへの置換を拒否し復元前の在庫を保護",JSON.stringify(await load())===JSON.stringify(finish));
  const replaced=await db.restore(data,finish.revision);
  pass("復元前の一時退避と現在庫",!!replaced.undoUntil && balance(replaced.data)===6);
  await other.act(partial,first.revision).catch(()=>{});
  pass("旧画面から復元結果を上書きできない",(await load()).revision===replaced.data.revision);
  const undo=await db.undoRestore(replaced.data.revision);
  pass("復元の取消で在庫と履歴の両方を回復",!undo.undoUntil&&balance(undo.data)===15&&undo.data.events.length===2);
  const again=await db.restore(data,undo.data.revision);
  now+=DAY;
  await db.undoRestore(again.data.revision).catch(()=>{});
  const check=await db.load();
  pass("24時間後の復元取消は期限切れ",!check.undoUntil && balance(check.data)===6);
  now+=DAY*30;
  const expired=await load();
  pass("31日後も未着は保護、古い増減履歴だけ削除",expired.events.length===0 && expired.movements.length===0 && expired.lines[0].received_units===4 && balance(expired)===6);
  const done=await attempt({action:"receive",entries:[{id,units:9,cancelRest:false}]});
  pass("古い分納の続きも残りだけ入庫",balance(done)===15);
  now+=DAY*30;
  const clean=await load();
  pass("テスト用の時計を進めても受取後の残高を維持",!clean.lines.length&&balance(clean)===15);
  const empty=await db.restore(initial(now),clean.revision);
  pass("空ファイル復元後も直前状態を取り消せる",balance((await db.undoRestore(empty.data.revision)).data)===15);
  const stable=await load();
  pass("履歴の整理対象がない再読込は版を進めない",stable.revision===(await other.load()).data.revision);
  const withdraw:Action={action:"withdraw",itemId:1,units:2};
  const duplicate=await Promise.allSettled([db.act(withdraw,stable.revision),other.act(withdraw,stable.revision)]);
  const afterWithdrawal=await load();
  pass("二重持ち出し防止",duplicate.filter(r=>r.status==="fulfilled").length===1 && balance(afterWithdrawal)===13);
  await other.restore(initial(now),stable.revision).catch(()=>{});
  pass("古いプレビューから新しい在庫を置き換えない",balance(await load())===13);
  const backup=await encodeBackup(afterWithdrawal,now);
  const copy=await decodeBackup(backup.text,undefined,now);
  pass("日本語のバックアップが往復し、保存時刻を記録",copy.data.items[0].name==="検証用の牛乳" && copy.data.backup_at===backup.savedAt);
  const invalidFile=await decodeBackup(backup.text.replace("検証用","変更後"),undefined,now).catch(()=>null);
  pass("破損したバックアップで現在庫は変わらない",!invalidFile && balance(await load())===13);
  const stage=await db.restore(initial(now),afterWithdrawal.revision);
  now+=DAY-1;
  const nearExpiry=await db.undoRestore(stage.data.revision);
  pass("24時間の1ミリ秒前なら取り消せる",balance(nearExpiry.data)===13);
  await attempt({action:"add",ids:[1]});
  const later={date:jstDate(now+DAY),start:"16:00",end:"18:00"};
  await attempt({action:"schedule",schedule:later});
  await attempt({action:"schedule",schedule:noSchedule()});
  now+=DAY;
  const auto=(await other.load()).data;
  pass("自動に戻した日付と時間帯を再起動後も空のまま維持",!auto.schedule.date&&!auto.schedule.start&&!auto.schedule.end);
  const sentAuto=await attempt({action:"order",channel:"self",ids:[auto.lines[0].id],schedule:auto.schedule,reviewedDay:jstDate(now)});
  const afterAuto=(await other.load()).data;
  pass("注文を確定した日の翌日が到着目安、受取前は在庫不変",afterAuto.lines[0].due_date===jstDate(now+DAY)&&
    afterAuto.lines[0].start===null&&sentAuto.revision===afterAuto.revision&&balance(afterAuto)===13);
  const originalLine=afterAuto.lines[0];
  const second=await attempt({action:"item",details:{...add.details,name:"検証用の箱",units_per_case:3,target_units:10},stock:2});
  const itemId=second.items[1].id;
  const added=await attempt({action:"add",ids:[itemId],onlyCandidates:true});
  const line=added.lines[0];
  pass("不足8本で3本入り3ケースを自動保存",line.auto_cases===1&&line.cases===3);
  await other.act({action:"setStock",itemId,units:7},added.revision);
  const updated=await load();
  pass("実数変更と下書きの再計算を一緒に保存",updated.items[1].warehouse_units===7&&updated.lines[0].cases===1&&updated.lines[0].auto_cases===1);
  const manual=await attempt({action:"quantity",id:line.id,cases:3,loose:1});
  await other.act({action:"orderMode",id:line.id,automatic:true},updated.revision).catch(()=>{});
  const held=await attempt({action:"setStock",itemId,units:11});
  pass("古い画面からの切り替えを拒否し、目標を超えても手動数量を維持",manual.revision+1===held.revision&&
    held.lines[0].cases===3&&held.lines[0].loose===1&&held.lines[0].auto_cases===0);
  await attempt({action:"orderMode",id:line.id,automatic:true});
  const final=(await other.load()).data;
  pass("目標達成時は自動の下書きだけ外し、在庫と別の未着注文を維持",final.items[1].warehouse_units===11&&
    final.items[1].target_units===10&&balance(final)===13&&final.lines.length===1&&JSON.stringify(final.lines[0])===JSON.stringify(originalLine));
  result.textContent=list.childElementCount+"件 合格";
}
run().catch(e=>{result.textContent="失敗 "+(e instanceof Error?e.name:"unknown")})
  .finally(()=>indexedDB.deleteDatabase(dbName));
