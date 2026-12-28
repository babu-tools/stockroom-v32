import test from "node:test";
import assert from "node:assert/strict";
import {itemMatcher,manualResults} from "../lib/item-search.ts";
import {transition} from "../lib/inventory.ts";
import {noSchedule} from "../lib/domain.ts";
import {parseWithdrawal} from "../lib/bulk-input.ts";
import {NOW,add,arrive,item,order,run,step} from "./helpers.mjs";

const sample=()=>run(
  {action:"supplier",name:"東の倉庫"},{action:"supplier",name:"西のショップ"},
  item("お徳用 ラップ ３０cm",0,{supplier_id:1}),
  item("お徳用 ラップ ３０cm",0,{supplier_id:2,kind:"store"}),
  item("食品用ラップ 22cm",0,{supplier_id:1,target_units:21}),
  item("ＡＢＣ・クリーナー 250ｍＬ",0,{kind:"store"}),
  item("試験品-B12",0,{supplier_id:2})
);
const ids=(s,q,filter="all")=>manualResults(s,filter,q).map(r=>r.item.id).sort((a,b)=>a-b);
test("先頭・途中・末尾の一部だけで該当品目をすべて探せる",()=>{
  const s=sample();
  for(const q of ["お徳","徳用","ラップ 30","30c","３０ＣＭ","お徳用 ラップ ３０cm"])assert.deepEqual(ids(s,q),[3,4],q);
  assert.deepEqual(ids(s,"ップ"),[3,4,5,7]); // 発注元「ショップ」も対象
  assert.deepEqual(ids(s,"見つからない"),[]);
});
test("かな・半角カナ・濁点と半濁点・全角英数字・英字の大小は区別しない",()=>{
  const s=sample();
  for(const q of ["ラップ","らっぷ","ﾗｯﾌﾟ","らっふ\u309a"])assert.deepEqual(ids(s,q),[3,4,5],q);
  for(const q of ["ａｂｃ","abc","ＡBc","ｸﾘｰﾅｰ","くりーなー","250ML","250ｍｌ"])assert.deepEqual(ids(s,q),[6],q);
  assert.ok(itemMatcher("ふくろ ﾌﾞﾙｰ")("ふくろ　ブルー",""));
});
test("スペース区切りは入力順を問わずすべての語を照合。品目名と発注元をまたげる",()=>{
  const s=sample();
  assert.deepEqual(ids(s,"　30　　らっぷ  東の  "),[3]);
  assert.deepEqual(ids(s,"ショップ ３０"),[4]);
  assert.deepEqual(ids(s,"くりーなー 125"),[]);
  assert.deepEqual(ids(s,"らっぷ 22 30"),[]);
  assert.deepEqual(ids(s,"らっぷ30"),[3,4]);
  assert.deepEqual(ids(s,"ABCくりーなー"),[6]);
  assert.deepEqual(ids(s,"品B12"),[7]);
});
test("検索記号を正規表現として扱わず、区切り記号だけでも全件一致しない",()=>{
  const s=sample();
  assert.deepEqual(ids(s,"-"),[7]);
  assert.deepEqual(ids(s,"・"),[6]);
  for(const q of ["[",".*","(a+)+$","_","*","<img>"])assert.deepEqual(ids(s,q),[],q);
  assert.ok(itemMatcher("a+b")("試験 A+B 2個入",""));
});
test("発注元の選択を尊重し、未設定・未入力・空白・登録解除を扱う",()=>{
  const s=sample();
  assert.deepEqual(ids(s,"らっぷ","1"),[3,5]);
  assert.deepEqual(ids(s,"らっぷ","2"),[4]);
  assert.deepEqual(ids(s,"　","none"),[6]);
  assert.deepEqual(ids(s,"未設定"),[6]);
  assert.deepEqual(ids(s,""),[3,4,5,6,7]);
  assert.deepEqual(ids(step(s,{action:"archive",id:4}),"ラップ"),[3,5]);
});
test("発注元の名前にも同じ文字があるとき、品目名に含まれる商品を先に表示",()=>{
  const s=run({action:"supplier",name:"食品販売"},item("A",0,{supplier_id:1}),item("冷凍食品"),item("B",0,{supplier_id:1}));
  assert.deepEqual(manualResults(s,"all","食品").map(row=>row.item.name),["冷凍食品","A","B"]);
});
test("同名でも選んだ発注元のIDだけを追加。結果は動かさず追加済みを表示",()=>{
  const s=sample(),copy=structuredClone(s);
  const results=manualResults(s,"all","ラップ");
  assert.deepEqual(s,copy);
  const chosen=results.find(r=>r.supplier==="西のショップ");
  assert.ok(chosen.canAdd);
  const next=step(s,add(chosen.item.id));
  const after=manualResults(next,"all","ラップ");
  assert.deepEqual(results.map(r=>r.item.id),after.map(r=>r.item.id));
  assert.deepEqual(next.lines.map(l=>l.item_id),[4]);
  assert.deepEqual(after.filter(r=>r.canAdd).map(r=>r.item.id).sort(),[3,5]);
  assert.deepEqual(after.filter(r=>r.inDraft).map(r=>r.item.id),[4]);
  assert.throws(()=>step(next,add(4)));
  assert.throws(()=>transition(next,add(4),s.revision,NOW));
  const unchecked=step(next,{action:"select",ids:[next.lines[0].id],selected:false});
  assert.equal(manualResults(unchecked,"2","ラップ")[0].canAdd,false);
  const removed=step(unchecked,{action:"remove",id:next.lines[0].id});
  assert.equal(manualResults(removed,"2","ラップ")[0].canAdd,true);
});
test("倉庫の到着待ちは追加不可、店舗のみは従来どおり別注文可能。完了済みは再追加可能",()=>{
  const s=step(sample(),add(3,4));
  const sent=step(s,order(s,"self",noSchedule()));
  const rows=manualResults(sent,"all","徳用");
  assert.ok(rows.every(r=>r.pending&&!r.inDraft));
  assert.deepEqual(rows.filter(r=>r.canAdd).map(r=>r.item.id),[4]);
  assert.throws(()=>step(sent,add(3)));
  const again=step(sent,add(4));
  assert.equal(manualResults(again,"2","徳用")[0].canAdd,false);
  const done=step(again,{action:"receive",entries:[{id:sent.lines.find(l=>l.item_id===3).id,units:10,cancelRest:false}]});
  assert.ok(manualResults(done,"1","徳用")[0].canAdd);
});
test("指定済みの配達日時、発注数、在庫、注文先に検索の副作用がない",()=>{
  const s=step(step(sample(),add(3)),{action:"schedule",schedule:arrive});
  const copy=structuredClone(s);
  for(const q of ["","ら","らっ","らっぷ","らっぷ ２２","らっぷ ２２ 西"])manualResults(s,"all",q);
  assert.deepEqual(s,copy);
  const next=step(s,add(manualResults(s,"all","らっぷ ２２")[0].item.id));
  assert.deepEqual(next.schedule,arrive);
  assert.deepEqual(next.items,s.items);
  assert.deepEqual(next.lines[1],s.lines[0]);
  assert.equal(next.lines[0].cases,3);
  assert.equal(next.lines[0].auto_cases,1);
  assert.equal(next.lines[0].status,"draft");
});
test("表示件数を超える登録でも全件から検索し、数字は自然な順に並べる",()=>{
  const s=run(...Array.from({length:125},(_,n)=>item("架空の備品"+(125-n)+"号")));
  assert.equal(manualResults(s,"all","備品").length,125);
  assert.deepEqual(manualResults(s,"all","品").slice(0,3).map(r=>r.item.name),["架空の備品1号","架空の備品2号","架空の備品3号"]);
  assert.deepEqual(ids(s,"125"),[1]);
  assert.deepEqual(ids(s,"備 １２５号"),[1]);
});
test("持ち出し入力は引き続き完全な名前を確認し、部分一致だけで在庫を動かさない",()=>{
  const matches=parseWithdrawal("ラップを1本",sample().items);
  assert.ok(matches[0].issue);
  assert.equal(matches[0].itemId,null);
});
