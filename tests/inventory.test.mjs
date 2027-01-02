import test from "node:test";
import assert from "node:assert/strict";
import {candidates,ordered,remaining,jstDate,initial,checked,prune,DAY,quantity,CONFLICT} from "../lib/domain.ts";
import {transition} from "../lib/inventory.ts";
import {item,arrive,order,add,withdraw,undo,run,step,main,qty,receive,pending,NOW} from "./helpers.mjs";
const edit=(patch={},name="牛乳")=>({...item(name,0,patch),id:1});
const archive={action:"archive",id:1};
const actual=units=>({action:"setStock",itemId:1,units});
const line=(s,id)=>s.lines.find(l=>l.id===id);
test("候補は倉庫の基準未満のみ",()=>{
 const s=run(item("牛乳",10),item("茶",0,{kind:"store"}));
 assert.equal(candidates(s).length,0);
 assert.deepEqual(candidates(step(s,withdraw())).map(i=>i.id),[1]);
});
test("候補の再検証と到着待ちの除外",()=>{
 const s=run(item(),add(1));
 assert.throws(()=>step(s,add(1))); assert.deepEqual(candidates(s),[]);
 assert.deepEqual(candidates(step(s,order)),[]);
 assert.throws(()=>run(item("牛乳",30),{...add(1),onlyCandidates:true}));
});
test("複数の候補追加は一件でも無効なら全体を中止",()=>{
 const s=run(item(),item("茶",12));
 assert.throws(()=>step(s,{...add(1,s.items[1].id),onlyCandidates:true}));assert.equal(s.lines.length,0);
});
test("店舗のみは手動発注・複数回の注文が可能、在庫は不変",()=>{
 let s=run(item("弁当",0,{kind:"store"}),add(1),order,add(1),order);
 assert.equal(s.lines.length,2);
 for(const l of s.lines) s=step(s,receive(l.id));
 assert.equal(qty(s),0);assert.equal(s.movements.length,0);assert.equal(s.events.length,2);
});
test("店舗のみを持ち出せない",()=>assert.throws(()=>run(item("茶",0,{kind:"store"}),actual(3))));
test("端数だけの発注・配達枠・受取時だけ入庫",()=>{
 let s=run(item(),add(1),{action:"quantity",id:2,cases:0,loose:7},order);
 assert.equal(qty(s),0); assert.equal(ordered(s.lines[0]),7);
 assert.equal(s.lines[0].start,"16:00");assert.equal(s.lines[0].channel,"self");
 assert.equal(qty(step(s,receive(2,7))),7);
});
test("チェックを外した下書きは購入後も残す",()=>{
 const s=run(item(),item("茶"),add(1,2),{action:"select",ids:[3],selected:false},order);
 assert.equal(line(s,3).status,"draft");assert.equal(line(s,4).status,"sent");
 assert.throws(()=>step(s,{...order(s),ids:[3]}));
});
test("日付と時間帯を下書きに保存し、注文後に解除",()=>{
 const s=run(item(),add(1),{action:"schedule",schedule:arrive});
 assert.deepEqual(s.schedule,arrive);assert.equal(step(s,order).schedule.date,null);
});
test("過去の日付・逆転・片方のみの時刻を拒否",()=>{
 for(const v of [{date:"2025-02-02"},{date:"2027-02-29"},{start:"18:00"},{end:"09:00"},{start:null},{end:"24:00"}])
 assert.throws(()=>run(item(),add(1),s=>order(s,"self",{...arrive,...v})));
});
test("日本時間の日付境界で日付がずれない",()=>{
 assert.equal(jstDate(Date.parse("2026-12-25T14:59:59Z")),"2026-12-25");
 assert.equal(jstDate(Date.parse("2026-12-25T15:00:00Z")),"2026-12-26");
});
test("メール経由は送信先必須、品目ごとのリードタイムを維持",()=>{
 const s=run(item(),add(1));
 assert.throws(()=>step(s,order(s,"mail")));
 const m=step(step(s,{action:"recipient",email:"example@example.com"}),order(s,"mail"));
 assert.equal(m.lines[0].channel,"mail");assert.equal(m.lines[0].due_date,"2026-12-27");
 assert.equal(m.lines[0].start,null);
});
test("不正なメールアドレスを拒否",()=>{
 for(const email of ["","a","a@test","a@x.com?b=c","a@q.com\nb@test.com"])
 assert.throws(()=>run({action:"recipient",email}));
});
test("別の発注は到着予定日が同じでも一括処理しない",()=>{
 const s=run(item(),item("茶"),add(1),order,add(2),order);
 assert.notEqual(line(s,3).batch_id,line(s,4).batch_id);
 assert.throws(()=>step(s,{action:"receive",entries:s.lines.map(l=>receive(l.id).entries[0])}));
});
test("配達予定日変更は在庫不変",()=>{
 const s=step(pending(),{action:"reschedule",ids:[2],schedule:{...arrive,date:"2026-12-28"}});
 assert.equal(s.lines[0].due_date,"2026-12-28");assert.equal(qty(s),0);
});
test("発注元の名称、商品名、ケース入数を送信時に固定",()=>{
 const s=run(item(),{action:"supplier",name:"発注先A"},edit({supplier_id:2}),add(1),order,
 {action:"supplier",id:2,name:"発注先B"},edit({units_per_case:12},"牛乳B"));
 assert.equal(s.lines[0].supplier_name,"発注先A"); assert.equal(s.lines[0].item_name,"牛乳");
 const t=step(s,receive(main(s))); assert.equal(qty(t),10);assert.equal(t.items[0].units_per_case,12);
});
test("品目編集中の発注元作成後に新しい版で保存できる",()=>{
 const s=run(item(),{action:"supplier",name:"A"});
 assert.equal(step(s,edit({supplier_id:2})).items[0].supplier_id,2);
 assert.throws(()=>transition(s,edit(),1,NOW));
});
test("大文字小文字を変えた発注元名の重複を拒否",()=>assert.throws(()=>run({action:"supplier",name:"Abc"},{action:"supplier",name:"abc"})));
test("下書きの入数変更に追随し、収まらない端数は保留",()=>{
 const s=run(item(),add(1),{action:"quantity",id:2,cases:1,loose:5},edit({units_per_case:12}));
 assert.equal(ordered(s.lines[0]),17);assert.throws(()=>step(s,edit({units_per_case:5})));
});
test("入数の食い違う旧下書きを確定しない",()=>{
 const s=run(item(),add(1));s.lines[0].units_per_case=2;
 assert.throws(()=>step(s,order)); assert.equal(step(step(s,edit()),order).lines[0].units_per_case,10);
});
test("100万以上の在庫でも品目名を編集可能",()=>{
 const s=run(item(),actual(1000200),edit({units_per_case:200},"新しい名前"));
 assert.equal(qty(s),1000200);assert.equal(s.items[0].name,"新しい名前");
});
test("在庫か履歴があれば単位と種別を変えない",()=>{
 for(const s of [pending(),run(item("茶",4))]){
   assert.throws(()=>step(s,edit({kind:"store"})));assert.throws(()=>step(s,edit({unit_name:"枚"})));
 }
 assert.equal(run(item(),edit({kind:"store"})).items[0].kind,"store");
});
test("在庫または到着待ちのある品目を登録解除しない",()=>{
 assert.throws(()=>step(pending(),archive));assert.throws(()=>run(item("茶",1),archive));
});
test("A1 登録解除後の復元・受取を拒否",()=>{
 const s=run(item(),add(1),order,receive(2,0,true),archive);
 assert.throws(()=>step(s,undo(2)));
 const old=pending();old.items[0].active=0;assert.throws(()=>step(old,receive(2)));
});
test("A2 下書きと到着待ちのどちらでも旧注文復元を拒否",()=>{
 const s=run(item(),add(1),order,receive(2,0,true),add(1));
 assert.throws(()=>step(s,undo(2)));assert.throws(()=>step(step(s,order),undo(2)));
});
test("受取時に発注明細・在庫・在庫変更記録を同時更新",()=>{
 const s=step(pending(),receive(2));assert.equal(qty(s),10);
 assert.equal(s.lines[0].status,"closed");assert.equal(s.movements[0].delta,10);
 assert.equal(s.events[0].warehouse_delta,10);
});
test("分納後の一括受取は残りだけ。残数を取り消せる",()=>{
 const a=run(item(),item("茶"),item("油"),add(1,2,3),order,receive(4,3));
 const b=step(a,{action:"receive",entries:[receive(4,7),receive(5,6,true),receive(6,0,true)].flatMap(e=>e.entries)});
 assert.deepEqual(b.items.map(i=>i.warehouse_units),[10,6,0]);
 assert.ok(b.lines.every(l=>l.status==="closed"));assert.equal(line(b,5).cancelled_units,4);
 assert.equal(qty(step(b,undo(4))),0);
});
test("後日配送にした品目は残数が変わらない",()=>{
 const s=run(item(),item("茶"),add(1,2),order,receive(3,9));
 assert.equal(remaining(line(s,3)),1);assert.equal(remaining(line(s,4)),10);
});
test("一括入庫の最後に過剰受取があっても部分保存しない",()=>{
 const s=run(item(),item("茶"),add(1,2),order);
 assert.throws(()=>step(s,{action:"receive",entries:[...receive(3).entries,...receive(4,11).entries]}));
 assert.equal(qty(s),0);assert.equal(s.events.length,0);
});
test("同一品目を重複受取・処理済みを再受取できない",()=>{
 const s=pending();const e=receive(2);
 assert.throws(()=>step(s,{action:"receive",entries:[...e.entries,...e.entries]}));
 assert.throws(()=>step(step(s,e),e));
});
test("同一版からの再送で分納や持ち出しを二重記録しない",()=>{
 for(const [s,a] of [[pending(),receive(2,3)],[run(item("茶",10)),withdraw(3)]]) {
   const t=step(s,a);assert.throws(()=>transition(t,a,s.revision,NOW),{message:CONFLICT});
 }
});
test("発注の受取後に持ち出したら残数が十分でも復元不可",()=>{
 const s=pending(100),id=main(s);
 assert.throws(()=>step(step(step(s,receive(id)),withdraw()),undo(id)));
});
test("連続分納はまとめて取消、途中で実数修正があれば拒否",()=>{
 let s=step(pending(),receive(2,2));
 assert.equal(qty(step(step(s,receive(2,5)),undo(2,"sent"))),0);
 s=step(step(s,actual(20)),receive(2,8));assert.throws(()=>step(s,undo(2)));
});
test("分納と残数取消を戻したとき初期の在庫と注文数に戻る",()=>{
 const s=run(item(),add(1),order,receive(2,4),receive(2,0,true),undo(2));
 assert.equal(qty(s),0);assert.equal(remaining(s.lines[0]),10);
});
test("持ち出しと注文の数量検査",()=>{
 for(const n of [-1,0,NaN,Infinity,1.5,"2",true,null,Number.MAX_SAFE_INTEGER+1]){
   assert.throws(()=>run(item("茶",4),withdraw(n)));
   assert.throws(()=>step(pending(),receive(2,n)));
   assert.throws(()=>run(item(),add(1),{action:"quantity",id:2,cases:n,loose:0}));
 }
});
test("まとめて持ち出しは残高・入数・重複を検査",()=>{
 const s=run(item("茶",12)), first={itemId:1,cases:1,loose:2,perCase:10};
 const all=entries=>step(s,{action:"withdrawMany",entries});
 assert.equal(qty(all([first])),0);
 for(const entries of [[first,first],[{...first,loose:3}],[{...first,perCase:5}],[first,{...first,itemId:999}]])
   assert.throws(()=>all(entries));
 assert.equal(qty(s),12);
});
test("完了履歴の非表示・復帰で在庫数が変わらない",()=>{
 let s=run(item(),add(1),order,receive(2),{action:"hide",ids:[2]});
 assert.ok(s.lines[0].hidden_at);assert.throws(()=>step(s,undo(2)));
 s=step(s,{action:"show",ids:[2]});assert.equal(s.lines[0].hidden_at,null);assert.equal(qty(s),10);
});
test("保存期間の境界で完了明細と変更履歴を検査し、下書き・分納を維持",()=>{
 const s=run(item(),item("茶"),item("油"),add(1,2),order,receive(4),receive(5,3),add(3),{action:"hide",ids:[4]});
 assert.equal(prune(s,NOW+30*DAY-1),s);
 const t=checked(prune(s,NOW+30*DAY));
 assert.equal(t.events.length+t.movements.length,0);assert.equal(t.lines.length,2);
 assert.deepEqual(t.items.map(i=>i.warehouse_units),[10,3,0]);
 assert.equal(remaining(line(t,5)),7);assert.ok(t.lines.some(l=>l.status==="draft"));
 assert.equal(step(t,receive(5,7),NOW+31*DAY).items[1].warehouse_units,10);
});
test("遅配のときも完了履歴の基準日は完了日",()=>{
 const s=step(pending(),receive(2),NOW+45*DAY);
 assert.equal(prune(s,NOW+74*DAY).lines.length,1);assert.equal(prune(s,NOW+75*DAY).lines.length,0);
});
test("数量の表記と空データを確認",()=>{
 assert.deepEqual(checked(initial(NOW)),initial(NOW));
 assert.equal(quantity(3,1,"本"),"3本");assert.equal(quantity(21,10,"本"),"2ケース＋1本");
});

test("バラの単位は選択肢からのみ登録でき、数字は半角・全角とも不可",()=>{
  const s=run(item());
  for(const unit_name of ["1","１２","3本"]){
    assert.throws(()=>run(item("牛乳",0,{unit_name})),/バラの単位/);
    assert.throws(()=>step(s,edit({unit_name})),/バラの単位/);
  }
  assert.equal(step(s,edit({unit_name:"袋"})).items[0].unit_name,"袋");
});

test("旧版の単位は既存の在庫を変えずに維持できる",()=>{
  const s=run(item("牛乳",72));
  s.items[0].unit_name="1";
  const next=step(s,edit({unit_name:"1"},"牛乳（冷蔵）"));
  assert.equal(next.items[0].unit_name,"1");
  assert.equal(qty(next),72);
  assert.throws(()=>step(next,edit({unit_name:"個"})),/在庫や発注/);
});
