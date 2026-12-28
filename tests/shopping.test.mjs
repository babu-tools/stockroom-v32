import test from "node:test";
import assert from "node:assert/strict";
import {parseWithdrawal as parse} from "../lib/bulk-input.ts";
import {orderMessage, deliveries} from "../lib/orders.ts";
import {jstDate, DAY, checked, remaining, candidates, ordered} from "../lib/domain.ts";
import {decodeBackup, encodeBackup} from "../lib/backup.ts";
import {add, arrive, item, main, NOW, order, run, step, receive, withdraw, qty, undo} from "./helpers.mjs";

const foods=["とび魚","魚","とまと","牛乳","きのこ","きのこの","天然水2本パック","烏龍茶","味噌","醤油","ラップ"]
  .map((name,i)=>({name,id:i+1,unit_name:"本",units_per_case:10}));
const brief=(text,items=foods)=>parse(text,items).map(r=>[r.itemId,r.cases,r.loose,r.issue]);

test("と・の・を・及びを含む品目名を途中で切らない",()=>{
  assert.deepEqual(brief("とび魚を2本ととまとを3本、きのこの2本及び魚を4本"),[[1,0,2,""],[3,0,3,""],[6,0,2,""],[2,0,4,""]]);
});
test("数字と単位が含まれる品名を優先する",()=>{
  assert.deepEqual(brief("天然水2本パックを2ケースと3本"),[[7,2,3,""]]);
});
test("かな・半角カナ・全角数字・漢数字・分かち書き・句点に対応",()=>{
  assert.deepEqual(brief(" ｳｰﾛﾝ茶 を　１ケース と 二本、みそを十二本、しょうゆを二十一 本ください。"),[[8,1,2,""],[9,1,2,""],[10,2,1,""]]);
  assert.deepEqual(brief("牛乳を二千三百四十五本。"),[[4,234,5,""]]);
});
test("負数・分数・曖昧な漢数字・間違った単位の数量は暗黙に捨てない",()=>{
  for(const suffix of ["十十本","-1本","−3本","一二本","二十百本","3.5本","0十本","三3本","1,200本","1缶","1000001本"]) {
    const [row]=parse("牛乳を1ケースと"+suffix,foods);
    assert.ok(row.issue,suffix);
    assert.equal(Number.isNaN(row.loose),true,suffix);
  }
});
test("同名商品・該当なし・単位なしでは持ち出し確定不可",()=>{
  const same=[...foods,{...foods[3],id:21,supplier_id:7}];
  for(const text of ["牛乳を1本","バターを3個","とまとを3","10本"]) {
    const [row]=parse(text,same);
    assert.ok(row.issue);
    assert.equal(row.itemId,null);
  }
  assert.deepEqual(brief("   "),[]);
});
test("単位に記号・全角英字があっても正しく照合",()=>{
  const special=[{...foods[3],unit_name:"(組)"},{...foods[1],unit_name:"ＭＬ"}];
  assert.deepEqual(brief("牛乳を7(組)、魚を15ＭＬ",special),[[4,0,7,""],[2,1,5,""]]);
});
test("手動指定した明日を日付が変わっても維持、最後の明細削除時には解除",()=>{
  const first=run(item(),add(1),{action:"schedule",schedule:{date:jstDate(NOW+DAY),start:null,end:null}});
  const edited=step(first,{action:"quantity",id:main(first),cases:2,loose:0},NOW+DAY);
  assert.equal(edited.schedule.date,jstDate(NOW+DAY));
  assert.equal(step(edited,{action:"remove",id:main(edited)},NOW+DAY).schedule.date,null);
  assert.throws(()=>step(edited,order(edited,"self",edited.schedule),NOW+DAY*2));
});
const list=()=>run({action:"supplier",name:"A & B"},{action:"supplier",name:"C"},
  item("牛乳 #1",0,{supplier_id:1}),item("酢 & みりん",0,{supplier_id:2,units_per_case:1}),
  add(3,4),{action:"quantity",id:5,cases:0,loose:7},{action:"recipient",email:"order+branch@example.org"});
test("メール本文の宛先・件名・記号・バラ数に欠落がない",()=>{
  const s=list();
  const {subject,body,url}=orderMessage(s,s.lines,jstDate(NOW));
  const mail=new URL(url);
  assert.equal(mail.protocol,"mailto:");
  assert.equal(decodeURIComponent(mail.pathname),s.recipient);
  assert.deepEqual([...mail.searchParams.keys()],["subject","body"]);
  assert.equal(mail.searchParams.get("subject"),subject);
  assert.equal(mail.searchParams.get("body"),body);
  assert.match(subject,/複数の発注元/);
  assert.match(body,/【A & B】牛乳 #1　7本/);
  assert.match(body,/【C】酢 & みりん　10本（1ケース 1本）/);
  const one=orderMessage(s,s.lines.filter(l=>l.item_id===4));
  assert.ok(!one.body.includes("牛乳"));
});
test("自己注文は発注元が混在しても同じ配達枠で一括、メールは発注元ごと",()=>{
  const s=list();
  assert.equal(deliveries(s.lines).length,0);
  const self=step(s,order);
  assert.equal(deliveries(self.lines).length,1);
  const mail=step(s,order(s,"mail"));
  assert.equal(deliveries(mail.lines).length,2);
  const later=step(self,{action:"reschedule",ids:[main(self)],schedule:{...arrive,start:"18:00",end:"20:00"}});
  assert.deepEqual(deliveries(later.lines).map(g=>g.start),["16:00","18:00"]);
});
test("数量・配達日・受取の混合操作を100回繰り返し、毎回在庫、履歴、未着の残数を照合",async()=>{
  let s=run(item()), expected=0;
  for(let n=0;n<100;n++){
    const now=NOW+n*60000;
    const next=a=>{s=step(s,a,now)};
    next(add(1));
    const id=main(s);
    const loose=n%10, total=10+loose, first=(n%8)+1;
    next({action:"quantity",id,cases:1,loose});
    next(order);
    assert.equal(ordered(s.lines[0]),total);
    assert.equal(qty(s),expected);
    next(receive(id,first));
    assert.equal(remaining(s.lines[0]),total-first);
    assert.deepEqual(candidates(s),[]);
    if(n%3===0){next(undo(id,"sent"));assert.equal(qty(s),expected);next(receive(id,first))}
    const missing=n%4===0?1:0;
    next(receive(id,total-first-missing,!!missing));
    expected+=total-missing;
    assert.equal(qty(s),expected);
    assert.equal(remaining(s.lines[0]),0);
    if(n%5===0){next(undo(id));next(receive(id,total-missing,!!missing))}
    next(withdraw(9));
    expected-=9;
    assert.throws(()=>step(s,undo(id),now));
    if(n%10===0)s=(await decodeBackup((await encodeBackup(s,now)).text,undefined,now)).data;
    assert.equal(qty(s),expected);
    assert.equal(s.movements.reduce((sum,m)=>sum+m.delta,0),expected);
    assert.equal(s.events.reduce((sum,e)=>sum+e.warehouse_delta,0),expected+(n+1)*9);
  }
  assert.equal(checked(s).lines.length,100);
  assert.equal(qty(s),525);
});

test("同じ発注元と管理方法に同一名を重複登録しない。別発注元は区別",()=>{
  const s=run(item("ミルク A"),{action:"supplier",name:"別発注元"});
  assert.throws(()=>step(s,item("ミルク ａ")));
  const other=step(s,item("ミルク A",0,{supplier_id:2}));
  assert.equal(other.items.length,2);
  assert.throws(()=>step(other,{...item("ミルク A"),id:3}));
  const archived=step(s,{action:"archive",id:1});
  const again=step(archived,item("ミルク A"));
  assert.equal(again.items.filter(i=>i.active).length,1);
});
test("メール本文を生成できない壊れた文字列と制御文字を保存しない",()=>{
 for (const name of ["牛乳\ud800","a\u0000b","改\n行"])assert.throws(()=>run(item(name)));
 const s=run(item("牛乳🥛"),add(1));
 assert.ok(orderMessage(s,s.lines).body.includes("🥛"));
});

test("未確定の注文数と時間帯を同じ端末・同じ版だけで再開、24時間で失効",async()=>{
  const {rememberInput,readInput,forgetInput}=await import("../lib/pending-input.ts");
  const storage=new Map();
  const old=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  try {
    Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
      getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
    }});
    const form={type:"quantity",id:4,cases:2,loose:3};
    rememberInput(5,form,NOW);
    assert.deepEqual(readInput(5,NOW),form);
    assert.equal(readInput(6,NOW),null);
    assert.equal(readInput(5,NOW),null);
    rememberInput(5,{...form,cases:NaN},NOW);
    assert.equal(readInput(5,NOW).cases,null);
    assert.equal(readInput(5,NOW+DAY),null);
    const slot={type:"time",date:jstDate(NOW),start:"12:00",end:""};
    rememberInput(6,slot,NOW);
    assert.deepEqual(readInput(6,NOW),slot);
    forgetInput();assert.equal(readInput(6,NOW),null);
    rememberInput(6,{...slot,start:"27:00"},NOW);
    assert.equal(readInput(6,NOW),null);
    assert.equal(storage.size,0);
  } finally {
    if(old)Object.defineProperty(globalThis,"sessionStorage",old);
    else delete globalThis.sessionStorage;
  }
});
