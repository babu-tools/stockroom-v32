import test from "node:test";
import assert from "node:assert/strict";
import {checked,MAX_ORDER_CASES} from "../lib/domain.ts";
import {shoppingList,orderMessage} from "../lib/orders.ts";
import {amountText,missingText,parsePrice,totalLabel} from "../lib/pricing.ts";
import {encodeBackup,decodeBackup} from "../lib/backup.ts";
import {run,step,item,add,order,NOW} from "./helpers.mjs";

const price=(yen,basis="case",tax="included")=>({yen,basis,tax});
const rate=rate=>({action:"taxRate",rate});
const qty=(item_id,cases,loose=0)=>s=>({
  action:"quantity",id:s.lines.find(l=>l.item_id===item_id).id,cases,loose
});
const totals=(s,filter="all")=>shoppingList(s,filter).totals;
const supplier=name=>({action:"supplier",name});
const example=()=>run(supplier("イオン"),supplier("業務スーパー"),
  item("炭火焼鳥",0,{supplier_id:1,units_per_case:20,price:price(1000,"case","excluded")}),
  item("唐揚げ",0,{supplier_id:1,price:price(2200)}),
  item("ポテト",0,{supplier_id:1,price:price(80,"unit","excluded")}),
  item("牛乳",0,{supplier_id:2,kind:"store",price:price(264,"unit")}),
  add(3,4,5,6),qty(3,3),qty(4,2),qty(5,2),qty(6,2));

test("ケース・バラと税区分を混在させ、税込の発注元合計と総額を算出",()=>{
  const s=example(),before=structuredClone(s);
  const {suppliers,total}=totals(s);
  assert.equal(s.tax_rate,10);
  assert.equal(suppliers.get(1).amount.yen,9460n);
  assert.equal(suppliers.get(2).amount.yen,5280n);
  assert.equal(amountText(total),"14,740円");
  assert.equal(totalLabel(total),"発注総額（税込）");
  assert.equal(missingText(total),"");
  assert.deepEqual(s,before);
  assert.equal(totals(s,"1").total.yen,9460n);
  assert.equal(totals(s,"none"),null);
  assert.equal(totals(step(s,order)),null);
  assert.doesNotMatch(orderMessage(s,s.lines).body,/円|税込|税抜/);
});

test("共通税率は税抜だけに適用し、選択と数量と発注元を反映",()=>{
  const s=step(example(),rate(8));
  assert.equal(totals(s,"1").total.yen,9368n);
  assert.equal(totals(s,"2").total.yen,5280n);
  const partial=step(s,qty(3,1,10));
  assert.equal(totals(partial,"1").total.yen,7748n);
  const loose=step(partial,qty(5,0,5));
  assert.equal(totals(loose,"1").total.yen,6452n);
  const excluded=step(loose,{action:"select",selected:false,ids:loose.lines.filter(l=>l.item_id!==3).map(l=>l.id)});
  assert.equal(totals(excluded).total.yen,1620n);
  assert.equal(totals(excluded,"2"),null);
  assert.equal(totals(step(excluded,rate(0))).total.yen,1500n);
  const stale=structuredClone(s);
  stale.lines[0].units_per_case++;
  assert.equal(totals(stale),null);
});

test("ケース単価を入数で按分し、品目別には丸めず発注元ごとに四捨五入",()=>{
  const s=run(supplier("A"),supplier("B"),
    item("A1",0,{supplier_id:1,units_per_case:3,price:price(100)}),
    item("A2",0,{supplier_id:1,units_per_case:6,price:price(1)}),
    item("B1",0,{supplier_id:2,units_per_case:10,price:price(5)}),
    add(3,4,5),qty(3,0,1),qty(4,0,1),qty(5,0,1));
  const {suppliers,total}=totals(s);
  assert.equal(suppliers.get(1).amount.yen,34n);
  assert.equal(suppliers.get(2).amount.yen,1n);
  assert.equal(total.yen,35n);
  const taxable=run(item("a",0,{price:price(5,"case","excluded")}),
    item("b",0,{price:price(5,"case","excluded")}),add(1,2));
  assert.equal(totals(taxable).total.yen,11n);
});

test("未設定の件数を区別し、価格がなくても発注できる。0円は未設定扱いにしない",()=>{
  const s=run(item("A"),item("B",0,{price:price(0)}),item("C",0,{price:price(25)}),add(1,2,3));
  const {total}=totals(s);
  assert.equal(total.yen,25n);
  assert.equal(missingText(total),"金額未設定 1品目");
  assert.equal(totalLabel(total),"設定分の合計（税込）");
  assert.equal(step(s,order).lines.filter(l=>l.status==="sent").length,3);
  const allMissing=run(item(),add(1));
  assert.equal(amountText(totals(allMissing).total),"—");
  assert.equal(amountText(totals(run(item("X",0,{price:price(0)}),add(1))).total),"0円");
});

test("既存の在庫・手動下書きを維持したまま価格を変更・解除できる",()=>{
  const s=run(item("牛乳",7),add(1),qty(1,2,3));
  const edit=patch=>({...item("牛乳",0,patch),id:1});
  const priced=step(s,edit({price:price(10,"unit")}));
  assert.equal(totals(priced).total.yen,230n);
  assert.deepEqual(priced.lines,s.lines);
  assert.deepEqual(priced.movements,s.movements);
  assert.equal(priced.items[0].warehouse_units,7);
  assert.equal(totals(step(priced,edit({lead_days:4}))).total.yen,230n);
  const cleared=step(priced,edit({price:null}));
  assert.equal(totals(cleared).total.missing,1);
  assert.equal(cleared.items[0].warehouse_units,7);
});

test("単価入力で全角と正しい桁区切りを受け付け、不正な入力と過大値を拒否",()=>{
  assert.equal(parsePrice(""),null);
  assert.equal(parsePrice(" ０ "),0);
  assert.equal(parsePrice("１，２００"),1200);
  assert.equal(parsePrice("1,234,567"),1234567);
  for(const v of ["-1","100円","1.5","12,34","1e2","9007199254740992"])assert.ok(Number.isNaN(parsePrice(v)));
  for(const value of [price(-1),price(1.5),price(NaN),price(1,"other"),price(1,"unit","invalid"),price("10"),price(Number.MAX_SAFE_INTEGER+1)])
    assert.throws(()=>run(item("試験",0,{price:value})));
  for(const n of [-1,1.5,101,"8",NaN])assert.throws(()=>run(rate(n)));
});

test("大きな数量と単価の掛け算で1円の誤差を生じない",()=>{
  const s=run(item("試験",0,{units_per_case:100000,price:price(9999999,"unit")}),add(1),qty(1,MAX_ORDER_CASES,99999));
  assert.equal(totals(s).total.yen,100000099999n*9999999n);
});

test("以前のv32は単価なしで読み込み、設定後のバックアップは税率と金額を保持",async()=>{
  const old=run(item("既存",15),add(1));
  delete old.tax_rate;
  const upgraded=checked(old);
  assert.equal(upgraded.tax_rate,10);
  assert.equal(upgraded.items[0].warehouse_units,15);
  assert.equal(totals(upgraded).total.missing,1);
  const s=step(example(),rate(8));
  const {text}=await encodeBackup(s,NOW);
  const {data}=await decodeBackup(text,undefined,NOW);
  assert.equal(data.tax_rate,8);
  assert.deepEqual(data.items,s.items);
  assert.deepEqual(totals(data),totals(s));
  assert.throws(()=>checked({...s,tax_rate:-1}));
});
