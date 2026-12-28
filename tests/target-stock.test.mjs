import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {candidates, checked, noSchedule, ordered, remaining, requiredCases, stockPlan, targetUnits} from "../lib/domain.ts";
import {transition} from "../lib/inventory.ts";
import {decodeBackup,encodeBackup,fromV31} from "../lib/backup.ts";
import {FrameCollector,makeFrames} from "../lib/transfer.ts";
import {orderMessage,shoppingList} from "../lib/orders.ts";
import {NOW, run, step, item, add, order, withdraw, receive, undo, legacy, arrive} from "./helpers.mjs";

const box=(stock=2,patch={})=>item("補充品",stock,{units_per_case:3,reorder_line_units:5,target_units:10,fixed_order_cases:8,...patch});
const setStock=units=>({action:"setStock",itemId:1,units});
const edit=patch=>s=>{
  const {active,id,inventory_revision,warehouse_units,...details}=s.items[0];
  return {action:"item",id,details:{...details,...patch}};
};
const mode=(automatic,id)=>s=>({action:"orderMode",id:id??s.lines[0].id,automatic});
const adjust=(cases,loose=0)=>s=>({action:"quantity",id:s.lines[0].id,cases,loose});
const plan=s=>stockPlan(s.items[0],s.lines.find(l=>l.item_id===1&&l.status!=="closed"));
const draft=s=>s.lines.filter(l=>l.status==="draft").map(l=>[l.cases,l.loose,l.auto_cases,l.selected]);
const only=(...ids)=>({...add(...ids),onlyCandidates:true});

test("不足を満たす最小の整数ケース数。単品・端数・上限と目標以上を照合",()=>{
  for(const per of [1,2,3,4,5,6,7,8,10,12,24,100000]){
    for(let target=1;target<=100;target++)for(let stock=0;stock<=100;stock++){
      let expected=0;
      while(stock+per*expected<target)expected++;
      assert.equal(requiredCases(target,stock,per),expected);
    }
  }
  assert.equal(requiredCases(1000000,1,100000),10);
  assert.equal(requiredCases(1000000,1000000,1),0);
  assert.equal(requiredCases(1000000,0,1),1000000);
});

test("基準未満だけ候補に出し、追加量は目標まで。基準ちょうどでも検索から追加可能",()=>{
  const low=run(box());
  assert.equal(candidates(low).length,1);
  assert.deepEqual(plan(low),{stock:2,target:10,cases:3,suggested:9,units:9,after:11});
  const exact=step(low,setStock(5));
  assert.equal(candidates(exact).length,0);
  assert.equal(plan(exact).units,0);
  assert.throws(()=>step(exact,only(1)),/発注候補/);
  assert.deepEqual(draft(step(exact,add(1))),[[2,0,1,true]]);
  const full=step(exact,setStock(10));
  const extra=step(full,add(1));
  assert.deepEqual(draft(extra),[[1,0,0,true]]);
  assert.equal(plan(extra).after,13);
  assert.deepEqual(draft(step(extra,mode(true))),[]);
  assert.equal(extra.items[0].warehouse_units,10);
});

test("一括追加・まとめて持ち出し・単品持ち出しが対象ごとに不足を更新する",()=>{
  const s=run(box(4),item("単品",2,{reorder_line_units:3,target_units:6,units_per_case:1}),only(1,3));
  assert.deepEqual(draft(s),[[4,0,1,true],[2,0,1,true]]);
  assert.equal(candidates(s).length,0);
  const bulk=step(s,{action:"withdrawMany",entries:[
    {itemId:1,cases:0,loose:1,perCase:3},{itemId:3,cases:1,loose:0,perCase:1}
  ]});
  assert.deepEqual(draft(bulk),[[5,0,1,true],[3,0,1,true]]);
  assert.deepEqual(draft(step(bulk,withdraw(3))),[[5,0,1,true],[4,0,1,true]]);
  assert.deepEqual(bulk.items.map(i=>i.warehouse_units),[3,1]);
  assert.deepEqual(s.items.map(i=>i.warehouse_units),[4,2]);
});

test("実数・目標・入数の変更で自動再計算し、基準以上でも目標まで保持する",()=>{
  const s=run(box(),only(1),{action:"schedule",schedule:arrive});
  const mid=step(s,setStock(7));
  assert.deepEqual(draft(mid),[[1,0,1,true]]);
  const higher=step(mid,edit({target_units:18}));
  assert.equal(higher.lines[0].cases,4);
  const packed=step(higher,edit({units_per_case:5}));
  assert.equal(packed.lines[0].cases,3);
  assert.equal(plan(packed).after,22);
  assert.deepEqual(packed.movements,mid.movements);
  assert.deepEqual(packed.schedule,arrive);
  const full=step(packed,setStock(18));
  assert.deepEqual(draft(full),[]);
  assert.deepEqual(full.schedule,noSchedule());
  assert.deepEqual(draft(step(packed,edit({target_units:6}))),[]);
  assert.equal(step(packed,edit({name:"名称変更",target_units:undefined})).items[0].target_units,18);
});

test("在庫7本で手動3ケースなら入荷後16本。バラを含めた指定と再計算を区別",()=>{
  const s=run(box(7),add(1),adjust(3));
  assert.deepEqual(draft(s),[[3,0,0,true]]);
  assert.deepEqual(plan(s),{stock:7,target:10,cases:1,suggested:3,units:9,after:16});
  const mixed=step(s,adjust(1,2));
  assert.equal(plan(mixed).after,12);
  const moved=step(step(mixed,setStock(1)),edit({target_units:20,units_per_case:4}));
  assert.deepEqual(draft(moved),[[1,2,0,true]]);
  assert.equal(plan(moved).after,7);
  assert.throws(()=>step(moved,edit({units_per_case:2})),/バラ/);
  assert.throws(()=>step(moved,add(1)),/追加済み/);
  const auto=step(moved,mode(true));
  assert.deepEqual(draft(auto),[[5,0,1,true]]);
  assert.equal(plan(auto).after,21);
  const frozen=step(step(auto,mode(false)),setStock(21));
  assert.deepEqual(draft(frozen),[[5,0,0,true]]);
  assert.equal(plan(frozen).after,41);
  assert.deepEqual(draft(step(frozen,mode(true))),[]);
});

test("未選択の数量とチェックを維持し、選択するまで印刷・発注対象に含めない",()=>{
  const s=run(box(),add(1),adjust(0,2),{action:"select",ids:[3],selected:false});
  const changed=step(step(s,mode(true)),setStock(1));
  assert.deepEqual(draft(changed),[[3,0,1,false]]);
  assert.equal(shoppingList(changed,"all").selected.length,0);
  assert.throws(()=>step(changed,{...order(changed),ids:[3]}),/対象から/);
  assert.deepEqual(draft(step(changed,mode(false))),[[3,0,0,false]]);
  assert.deepEqual(draft(step(changed,setStock(10))),[]);
});

test("一部受取後は未着だけを足し、注文済みの数量と入数を固定。欠品時は再び候補へ",()=>{
  const sent=run(box(),only(1),order);
  const id=sent.lines[0].id;
  assert.equal(sent.lines[0].auto_cases,0);
  const changed=step(sent,edit({units_per_case:4,target_units:20}));
  assert.deepEqual(changed.lines,sent.lines);
  assert.throws(()=>step(changed,mode(true)),/該当する注文/);
  const partial=step(changed,receive(id,2));
  assert.equal(partial.items[0].warehouse_units,4);
  assert.equal(remaining(partial.lines[0]),7);
  assert.equal(plan(partial).after,11);
  assert.deepEqual(candidates(partial),[]);
  assert.throws(()=>step(partial,add(1)),/到着待ち/);
  assert.equal(plan(step(partial,withdraw(1))).after,10);
  const cancelled=step(partial,receive(id,0,true));
  assert.equal(candidates(cancelled).length,1);
  assert.equal(step(cancelled,only(1)).lines[0].cases,4);
  const restored=step(cancelled,undo(id));
  assert.equal(restored.items[0].warehouse_units,2);
  assert.equal(plan(restored).after,11);
  const done=step(restored,receive(id,9));
  assert.equal(done.items[0].warehouse_units,11);
  assert.equal(ordered(done.lines[0]),9);
});

test("店舗のみは固定ケース数と目視発注のまま、倉庫へ加算しない",()=>{
  const s=run(item("店舗品",0,{kind:"store",fixed_order_cases:4,target_units:50}),add(1));
  assert.equal(targetUnits(s.items[0]),0);
  assert.deepEqual(draft(s),[[4,0,0,true]]);
  assert.throws(()=>step(s,mode(true)),/倉庫管理品/);
  const done=step(step(s,order),receive(2,40));
  assert.equal(done.items[0].warehouse_units,0);
  assert.deepEqual(draft(step(done,add(1))),[[4,0,0,true]]);
});

test("10,000を超えても目標の上限まで1回で発注・受取できる",()=>{
  for(const goal of [10001,1000000]){
    const s=run(box(0,{units_per_case:1,target_units:goal}),only(1));
    assert.equal(s.lines[0].cases,goal);
    assert.equal(step(s,adjust(goal)).lines[0].cases,goal);
    assert.throws(()=>step(s,adjust(1000001)));
    assert.equal(step(step(s,order),receive(2,goal)).items[0].warehouse_units,goal);
  }
});

test("不正な設定・壊れた自動下書き・別画面からの古い操作でデータを変更しない",()=>{
  const s=run(box(),only(1));
  const before=structuredClone(s);
  for(const target_units of [-2,0,4,1.1,1000001,NaN,Infinity,null]){
    assert.throws(()=>step(s,edit({target_units})));
  }
  for(const invalid of [{auto_cases:2},{cases:9},{loose:1},{units_per_case:2}]){
    const broken=structuredClone(s);
    Object.assign(broken.lines[0],invalid);
    assert.throws(()=>checked(broken));
  }
  assert.throws(()=>step(s,mode("true")));
  assert.throws(()=>transition(s,mode(false)(s),s.revision-1,NOW),/別の画面/);
  assert.deepEqual(s,before);
});

test("メールには手動のバラ数を含む実際の注文量だけを記載し、送信確定後も保持",()=>{
  const s=run(box(7),add(1),adjust(3,2),{action:"recipient",email:"orders@example.org"});
  assert.equal(plan(s).after,18);
  const {body}=orderMessage(s,s.lines);
  assert.match(body,/補充品　3ケース＋2本/);
  assert.doesNotMatch(body,/目標|自動なら|入荷後/);
  const sent=step(s,order(s,"mail"));
  const after=step(sent,edit({target_units:30,units_per_case:8}));
  assert.equal(ordered(after.lines[0]),11);
  assert.equal(plan(after).after,18);
  assert.equal(after.items[0].warehouse_units,7);
});

// Construct a real pre-target payload, including the old checksum, without
// normalizing it with the new encoder before the decoder sees it.
function beforeTargets(){
  const s=run(item("分納"),item("完了"),item("旧下書き",0,{units_per_case:3}),
    item("単品",0,{units_per_case:1}),item("店舗",0,{kind:"store"}),
    add(1,2),order,receive(6,3),receive(7),add(3,4),adjust(1),
    s=>({action:"quantity",id:s.lines[1].id,cases:1,loose:2}),
    s=>({action:"select",ids:[s.lines[1].id],selected:false}),
    {action:"schedule",schedule:arrive});
  for(const i of s.items)delete i.target_units;
  for(const l of s.lines)delete l.auto_cases;
  return s;
}
const viaQR=async text=>{
  const group=new FrameCollector();
  for(const f of (await makeFrames(text)).toReversed())await group.accept(f);
  return (await group.preview(NOW)).data;
};

test("旧v32の読込で残高・在庫履歴・発注・分納・完了・下書き・指定日時を維持する",()=>{
  const old=beforeTargets(), before=structuredClone(old);
  const next=checked(old);
  assert.deepEqual(old,before);
  assert.deepEqual(next,{...old,items:old.items.map(i=>({...i,target_units:i.reorder_line_units})),
    lines:old.lines.map(l=>({...l,auto_cases:0}))});
  assert.deepEqual(checked(next),next);
  assert.deepEqual(draft(next),[[1,0,0,true],[1,2,0,false]]);
  const moved=step(next,{action:"setStock",itemId:4,units:2});
  assert.deepEqual(moved.lines,next.lines);
  const one=step(moved,mode(true));
  assert.deepEqual(draft(one),[[8,0,1,true],[1,2,0,false]]);
  assert.deepEqual(one.items,moved.items);
  assert.deepEqual(one.schedule,arrive);
  assert.deepEqual(one.movements,moved.movements);
  assert.deepEqual(one.events,moved.events);
});

test("変更前のv32ファイル・分割QRをそのまま読み、新しい目標と自動／手動も往復する",async()=>{
  const data=beforeTargets();
  const savedAt=new Date(NOW).toISOString();
  const payload={format:"stockroom-device-v32",savedAt,data};
  const checksum=createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const text=JSON.stringify({...payload,checksum});
  const expected={...checked(data),backup_at:savedAt};
  assert.deepEqual((await decodeBackup(text,undefined,NOW)).data,expected);
  assert.deepEqual(await viaQR(text),expected);
  const auto=step(expected,mode(true));
  const updated=step(auto,edit({target_units:35}));
  const backup=await encodeBackup(updated,NOW);
  assert.deepEqual((await decodeBackup(backup.text,undefined,NOW)).data,updated);
  assert.deepEqual(await viaQR(backup.text),updated);
  await assert.rejects(decodeBackup(backup.text.replace('"target_units":35','"target_units":36'),undefined,NOW),/破損/);
});

test("v31の旧形式の単品と店舗品は残高と下書き数量を変えずに移行",()=>{
  const s=run(item("単品",2,{units_per_case:1,reorder_line_units:8}),item("店舗",0,{kind:"store"}),add(1,3));
  const old=legacy(s);
  for(const i of old.items)delete i.target_units;
  for(const l of old.lines){delete l.auto_cases;l.cases=1}
  const next=fromV31(old,undefined,NOW).data;
  assert.equal(next.items[0].warehouse_units,2);
  assert.deepEqual(next.items.map(targetUnits),[8,0]);
  assert.deepEqual(draft(next),[[1,0,0,true],[1,0,0,true]]);
  const last=next.lines.find(l=>l.item_id===1);
  assert.equal(step(next,mode(true,last.id)).lines.find(l=>l.id===last.id).cases,6);
});
