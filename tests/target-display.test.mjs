import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {shoppingList} from "../lib/orders.ts";
import {run,step,item,add,order,receive} from "./helpers.mjs";

const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let Products,Orders,Deliveries;
try {
  ({Products}=await vite.ssrLoadModule("/app/products.tsx"));
  ({Orders}=await vite.ssrLoadModule("/app/orders.tsx"));
  ({Deliveries}=await vite.ssrLoadModule("/app/deliveries.tsx"));
} finally {await vite.close()}

const render=(component,data,props={})=>renderToStaticMarkup(createElement(component,{data,filter:"all",busy:false,...props}));
const orders=data=>render(Orders,data,{list:shoppingList(data,"all")});
const sample=stock=>run(item("箱入り",stock,{reorder_line_units:5,target_units:10,units_per_case:3,fixed_order_cases:7}));
const text=html=>html.replace(/<[^>]*>/g,"");

test("品目設定と倉庫一覧に目標と基準を並べ、店舗品だけ毎回の発注数を表示",()=>{
  const data=step(sample(2),item("店舗用",0,{kind:"store",fixed_order_cases:5}));
  for(const setup of [false,true]){
    const rows=text(render(Products,data,{setup}));
    assert.match(rows,/箱入り.+目標 10本 · 基準 5本未満/);
    assert.doesNotMatch(rows,/毎回 7ケース/);
    if(setup)assert.match(rows,/店舗用.+店舗のみ.+毎回 5ケース/);
    else assert.doesNotMatch(rows,/店舗用/);
  }
});

test("発注候補、手動下書き、未選択、自動へ戻す操作で数量と入荷見込みが同期する",()=>{
  const low=sample(2);
  assert.match(text(orders(low)),/目標 10本 · 入荷後 11本3ケース/);
  const s=step(sample(7),add(1)),id=s.lines[0].id;
  const manual=step(s,{action:"quantity",id,cases:3,loose:0});
  assert.match(orders(manual),/aria-pressed="true">手動/);
  assert.match(text(orders(manual)),/目標 10本 · 入荷後 16本自動なら 1ケース/);
  const held=step(manual,{action:"select",ids:[id],selected:false});
  assert.match(text(orders(held)),/選択時の入荷後 16本/);
  const auto=step(held,{action:"orderMode",id,automatic:true});
  assert.match(orders(auto),/aria-pressed="true">自動/);
  assert.match(text(orders(auto)),/選択時の入荷後 10本/);
  const store=orders(run(item("店舗用",0,{kind:"store"}),add(1)));
  assert.doesNotMatch(store,/の数量設定|入荷後/);
});

test("分納中は入庫済みを含む残高に残りだけを加算して表示",()=>{
  const s=step(step(sample(2),add(1)),order);
  const partial=step(s,receive(s.lines[0].id,4));
  const html=text(render(Deliveries,partial));
  assert.match(html,/発注 3ケース ・ 受取済み 1ケース＋1本/);
  assert.match(html,/在庫 6本 · 目標 10本 · 入荷後 11本未着 1ケース＋2本/);
});

test("共通税率と単価は品目設定で確認し、注文では発注元ごとの合計と総額のみを表示",()=>{
  const s=run({action:"supplier",name:"イオン"},
    item("牛乳",0,{supplier_id:1,price:{yen:123,basis:"unit",tax:"excluded"}}),
    item("パン",0,{supplier_id:1,price:{yen:1000,basis:"case",tax:"included"}}),
    add(2,3));
  const settings=text(render(Products,s,{setup:true}));
  assert.match(settings,/共通税率　10%/);
  assert.match(settings,/バラ単価 123円（税抜）/);
  assert.match(settings,/ケース単価 1,000円（税込）/);
  assert.doesNotMatch(text(render(Products,s,{setup:false})),/単価|円/);
  const list=text(orders(s));
  assert.match(list,/イオン2,353円発注総額（税込）2,353円/);
  assert.doesNotMatch(list,/1,000円|123円|1,353円/);
  const empty=step(s,{action:"select",ids:s.lines.map(l=>l.id),selected:false});
  assert.doesNotMatch(orders(empty),/発注総額|2,353円/);
});
