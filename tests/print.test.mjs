import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {shoppingList,supplierGroups} from "../lib/orders.ts";
import {itemMatcher} from "../lib/item-search.ts";
import {shoppingPages} from "../app/shopping-pages.ts";
import {step,run,item,add,order,receive,NOW} from "./helpers.mjs";
import {createServer} from "vite";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let reports;
try {reports=await vite.ssrLoadModule("/app/print-report.tsx")} finally {await vite.close()}
const {ShoppingReport,PrintReport}=reports;
const render=(component,props)=>renderToStaticMarkup(createElement(component,props));
const printedAt=new Date(NOW).toISOString();
const markup=(data,filter="all")=>render(ShoppingReport,{data,list:shoppingList(data,filter),printedAt});
function sample(){
  const data=run({action:"supplier",name:"発注先A"},{action:"supplier",name:"発注先B"},
    item("商品甲",0,{supplier_id:1}),item("商品乙",0,{supplier_id:2,kind:"store"}),
    item("商品丙",0,{supplier_id:1,units_per_case:1}),item("未設定の商品"),item("対象外の商品"),
    add(3,4,5,6,7));
  const line=id=>data.lines.find(l=>l.item_id===id).id;
  const s=step(data,{action:"quantity",id:line(3),cases:2,loose:3});
  const loose=step(s,{action:"quantity",id:line(4),cases:0,loose:6});
  return step(loose,{action:"select",ids:[line(7)],selected:false});
}
const count=(html,pattern)=>(html.match(pattern)??[]).length;
test("買い物用紙はチェックした品目に限り、発注元ごとに1つの表と各行に手書き欄を出す",()=>{
  const data=sample(),before=structuredClone(data);
  const html=markup(data);
  assert.match(html,/<h1>今回の買い物<\/h1><p>4品目/);
  assert.equal(count(html,/<table /g),3);
  assert.equal(count(html,/class="shopping-box"/g),4);
  assert.equal(count(html,/発注先A<span>全2品目/g),1);
  assert.match(html,/発注先B<span>全1品目/);
  assert.match(html,/発注元未設定<span>全1品目/);
  assert.doesNotMatch(html,/対象外の商品|在庫・最終発注一覧|倉庫在庫/);
  assert.deepEqual(data,before);
});
test("注文数量をケースとバラで表示し、入数1・バラだけ・単位が異なる場合も正確",()=>{
  const html=markup(sample());
  assert.ok(html.includes("商品甲</td><td><b>2ケース＋3本</b><small>（計23本）</small>"));
  assert.ok(html.includes("商品乙</td><td><b>6本</b></td>"));
  assert.ok(html.includes("商品丙</td><td><b>1本</b></td>"));
  assert.match(markup(run(item("単位試験",0,{unit_name:"枚",units_per_case:12}),add(1))),/1ケース<\/b><small>（計12枚）/);
});
test("発注元の絞り込みを反映し、文字検索で隠れていても選択中なら同じ対象を注文・印刷",()=>{
  const data=sample();
  const list=shoppingList(data,"1");
  const match=itemMatcher("商品甲");
  assert.equal(list.visible.filter(l=>match(list.items.get(l.item_id).name,"")).length,1);
  const ids=list.selected.map(l=>l.item_id);
  assert.deepEqual(ids,[5,3]);
  const groups=supplierGroups(data,list.items,list.selected);
  assert.deepEqual(groups.map(g=>[g.id,g.rows.map(l=>l.item_id)]),[[1,[5,3]]]);
  const page=markup(data,"1");
  assert.ok(page.includes("商品甲")&&page.includes("商品丙"));
  assert.doesNotMatch(page,/発注先B|未設定|商品乙/);
  assert.equal(count(markup(data,"none"),/class="shopping-box"/g),1);
  assert.doesNotMatch(markup(data,"none"),/商品甲|商品乙|商品丙|対象外の商品/);
});
test("未選択・未登録・到着待ち・完了済みを印刷しない。全品目の在庫表には切り替えない",()=>{
  assert.match(markup(run()),/チェックを入れて/);
  const s=run(item("注文した商品"),add(1),order,item("チェックなし"),add(3));
  const empty=step(s,{action:"select",ids:[s.lines[0].id],selected:false});
  for(const data of [empty,step(empty,receive(2))]){
    assert.doesNotMatch(markup(data),/注文した商品|チェックなし|在庫・最終発注一覧|<table/);
    assert.match(markup(data),/チェックを入れて/);
  }
});
test("重複した名前を別の発注元に分け、記号やタグに見える商品名を文字として印刷",()=>{
  const data=run({action:"supplier",name:"A & B"},{action:"supplier",name:"C"},
    item("<試験>&",0,{supplier_id:1}),item("<試験>&",0,{supplier_id:2}),add(3,4));
  const html=markup(data);
  assert.equal(count(html,/&lt;試験&gt;&amp;/g),2);
  assert.match(html,/A &amp; B/);
  assert.equal(count(html,/<table /g),2);
});
test("入数が古いチェック済み下書きは誤印刷を防ぐ",()=>{
  const data=sample();
  data.lines.find(l=>l.item_id===3).units_per_case=15;
  assert.match(markup(data),/入数が変更/);
  assert.doesNotMatch(markup(data),/<table/);
  assert.match(markup(data,"2"),/商品乙/);
});
test("倉庫の在庫表では従来どおり全品目を出し、買い物の用紙と混ざらない",()=>{
  const s=sample();
  const html=render(PrintReport,{...s,printedAt});
  assert.match(html,/在庫・最終発注一覧/);
  assert.match(html,/対象外の商品/);
  assert.match(html,/現在の倉庫在庫/);
  assert.doesNotMatch(html,/今回の買い物|shopping-box/);
});
test("多数の品目や長い名称でも全件が重複なく並び、印刷用のA4・改ページ指定がある",()=>{
  const data=run(...Array.from({length:116},(_,n)=>item("長い商品名".repeat(16)+(n+1)+"号")),add(...Array.from({length:116},(_,n)=>n+1)));
  const html=markup(data);
  assert.equal(count(html,/class="shopping-box"/g),116);
  assert.equal(count(html,/116号/g),1);
  assert.equal(count(html,/長い商品名1号/g),1);
  const css=readFileSync(new URL("../app/styles.css",import.meta.url),"utf8");
  assert.match(css,/@page\s*\{[^}]*size:\s*A4 portrait/);
  assert.match(css,/\.print-supplier-table tr\{[^}]*break-inside:avoid/);
  assert.match(css,/\.print-supplier-table thead\{[^}]*table-header-group/);
  assert.match(css,/\.shopping-page\+\.shopping-page\{[^}]*break-before:page/);
});
test("改ページの境界に収まる行は同じ紙に残し、続きには発注元の見出しを再掲する",()=>{
  const groups=[{id:1,name:"食品",rows:[1,2,3,4],total:4},{id:2,name:"雑貨",rows:[5,6],total:2}];
  const before=structuredClone(groups);
  const pages=shoppingPages(groups,[{heading:10,rows:[20,30,40,10]},{heading:10,rows:[10,20]}],60);
  assert.deepEqual(pages.map(page=>page.map(g=>[g.name,g.total,g.rows])),[
    [["食品",4,[1,2]]],[["食品",4,[3,4]]],[["雑貨",2,[5,6]]],
  ]);
  assert.deepEqual(groups,before);
});
test("見出しだけを前の紙に残さず、短い発注元を1枚にまとめる",()=>{
  const groups=["甲","乙","丙"].map((name,id)=>({name,id,rows:[id],total:1}));
  const sizes=groups.map(()=>({heading:10,rows:[20]}));
  assert.deepEqual(shoppingPages(groups,sizes,70),[groups.slice(0,2),groups.slice(2)]);
  assert.deepEqual(shoppingPages(groups,sizes,90),[groups]);
});
test("長い商品名が混じる116行を複数ページに分けても行が抜けず、数量と順序が変わらない",()=>{
  const rows=Array.from({length:116},(_,i)=>({id:i,qty:i%3+1}));
  const heights=rows.map(({id})=>id%11?34:72);
  const pages=shoppingPages([{id:1,name:"仕入元",total:116,rows}],[{heading:75,rows:heights}],940);
  assert.ok(pages.length>1);
  assert.deepEqual(pages.flatMap(p=>p.flatMap(g=>g.rows)),rows);
  assert.ok(pages.every(([g])=>g.rows.length&&g.rows.reduce((n,r)=>n+heights[r.id],75)<=940));
});
