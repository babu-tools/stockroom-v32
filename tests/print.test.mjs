import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {shoppingList,supplierGroups} from "../lib/orders.ts";
import {itemMatcher} from "../lib/item-search.ts";
import {shoppingPages,warehousePages} from "../app/print-pages.ts";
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
  assert.ok(html.includes("商品丙</td><td><b>10本</b></td>"));
  assert.match(markup(run(item("一点",0,{units_per_case:1,reorder_line_units:1}),add(1))),/一点<\/td><td><b>1本<\/b>/);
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
  assert.doesNotMatch(page,/発注先B|発注元未設定|未設定の商品|商品乙/);
  assert.match(page,/金額未設定 2品目/);
  assert.equal(count(page,/<table /g),1);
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
test("倉庫印刷は目標のバラ数を表示し、手動数量・未着数・店舗の固定発注数を分ける",()=>{
  const data=run(item("倉庫品",3,{reorder_line_units:4,target_units:10,units_per_case:3,fixed_order_cases:6}),
    item("店頭品",0,{kind:"store",fixed_order_cases:2}),add(1));
  const paper=s=>render(PrintReport,{...s,printedAt});
  const html=paper(data);
  assert.match(html,/目標在庫数/);
  assert.doesNotMatch(html,/設定数|毎回の発注数|6ケース/);
  assert.match(html,/倉庫品<\/td><td>10本<\/td><td>3本.+発注リスト<small>3ケース/);
  assert.match(html,/店頭品<\/td><td>固定 2ケース<\/td><td>対象外/);
  const adjusted=step(data,{action:"quantity",id:data.lines[0].id,cases:2,loose:1});
  assert.match(paper(adjusted),/10本<\/td>.+発注リスト<small>2ケース＋1本/);
  assert.match(markup(adjusted),/2ケース＋1本<\/b><small>（計7本）/);
  const partial=step(step(adjusted,order),receive(data.lines[0].id,4));
  assert.match(paper(partial),/7本（2ケース＋1本）.+2ケース＋1本.+一部受取・残り待ち<small>未着 1ケース/);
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

const printStock=data=>render(PrintReport,{...data,printedAt});
const paper=(...groups)=>({capacity:100,sizes:groups.map(rows=>({heading:10,rows}))});
test("倉庫の印刷は短い表も発注元ごとに改ページし、未設定を最後にまとめる",()=>{
  const s=run({action:"supplier",name:"B商事"},{action:"supplier",name:"A商事"},
    {action:"supplier",name:"空の発注元"},item("品目B",0,{supplier_id:1}),item("品目A",0,{supplier_id:2}),
    item("品目C",0,{supplier_id:2,kind:"store"}),item("品目D"));
  const before=structuredClone(s);
  const html=printStock(s);
  const sheets=html.split('<div class="warehouse-page">').slice(1);
  assert.equal(sheets.length,3);
  assert.match(sheets[0],/A商事.+全2品目.+品目A.+品目C.+対象外/);
  assert.match(sheets[1],/B商事.+全1品目.+品目B/);
  assert.match(sheets[2],/発注元未設定.+全1品目.+品目D/);
  for(const page of sheets){
    assert.equal(count(page,/class="warehouse-supplier"/g),1);
    assert.match(page,/在庫・最終発注一覧.+現在の倉庫在庫.+直近の発注.+発注の状態/);
  }
  assert.doesNotMatch(html,/空の発注元|今回の買い物|shopping-box/);
  assert.deepEqual(s,before);
  const css=readFileSync(new URL("../app/styles.css",import.meta.url),"utf8");
  assert.match(css,/\.warehouse-page\+\.warehouse-page\{[^}]*page-break-before:always;break-before:page/);
});
test("解除した品目だけの発注元や空の在庫で余計なページを出さない",()=>{
  const empty=run({action:"supplier",name:"旧発注元"},item("旧品目",0,{supplier_id:1}),{action:"archive",id:2});
  assert.doesNotMatch(printStock(empty),/旧発注元|旧品目|warehouse-page|<table/);
  assert.match(printStock(empty),/印刷する品目はありません/);
  const html=printStock(step(empty,item("現行品目",7)));
  assert.equal(count(html,/class="warehouse-page"/g),1);
  assert.match(html,/全体 1品目.+現行品目.+7本/);
});
test("在庫数、到着待ち、受取済みと下書きの情報を業者別の用紙に残す",()=>{
  const s=run({action:"supplier",name:"A販売"},item("試験商品1",2,{supplier_id:1}),
    item("試験商品2"),item("試験商品3"),data=>add(data.items[0].id,data.items[1].id),order);
  const received=step(s,receive(s.lines.find(l=>l.item_id===s.items[0].id).id));
  const html=printStock(step(received,add(s.items[2].id)));
  assert.match(html,/試験商品1.+12本（1ケース＋2本）.+全数受取済み/);
  assert.match(html,/試験商品2.+到着待ち.+試験商品3.+発注リスト/);
});
test("業者が変わると用紙の残りを引き継がず、ちょうど収まる行を次ページに送らない",()=>{
  const sizes=paper([10],[40,50],[45,45,30],[90]);
  assert.deepEqual(warehousePages(sizes).map(p=>p.ends),[[1],[2],[2,3],[1]]);
  assert.deepEqual(warehousePages(paper()),[]);
});
test("行間を詰めてページ数が減る業者だけに調整を適用する",()=>{
  const normal=paper([20],[42,40,10],[70,50,40],[50,50,50]);
  const compact=paper([15],[38,35,9],[66,47,38],[44,44,44]);
  assert.deepEqual(warehousePages(normal,compact),[
    {ends:[1],compact:false},{ends:[3],compact:true},
    {ends:[1,3],compact:false},{ends:[2,3],compact:true},
  ]);
});
test("1行が極端に高くても空白ページや重複を挟まない",()=>{
  assert.deepEqual(warehousePages(paper([110,22,80,140],[200],[5,100,5])).map(p=>p.ends),[[1,2,3,4],[1],[1,2,3]]);
});
test("多数の発注元で改ページを繰り返しても品目の抜け・混入・重複がない",()=>{
  const groups=Array.from({length:38},(_,i)=>Array.from({length:1+i*3},(_,j)=>14+(i*5+j*6)%55));
  const normal=paper(...groups);
  const tight=paper(...groups.map(rows=>rows.map(h=>h-4)));
  const pages=warehousePages(normal,tight);
  assert.equal(pages.length,groups.length);
  for(const [i,{ends,compact}] of pages.entries()){
    const {rows,heading}=(compact?tight:normal).sizes[i];
    let from=0;
    for(const end of ends){
      assert.ok(end>from&&end<=rows.length);
      assert.ok(rows.slice(from,end).reduce((sum,h)=>sum+h,heading)<=normal.capacity);
      from=end;
    }
    assert.equal(from,groups[i].length);
  }
});

test("買い物の印刷に発注元別の税込合計と総額を載せ、品目行と倉庫表には金額を載せない",()=>{
  const s=run({action:"supplier",name:"イオン"},{action:"supplier",name:"別店舗"},
    item("商品一",0,{supplier_id:1,price:{yen:1200,basis:"case",tax:"excluded"}}),
    item("商品二",0,{supplier_id:1,price:{yen:150,basis:"unit",tax:"included"}}),
    item("商品三",0,{supplier_id:2,price:{yen:400,basis:"unit",tax:"included"}}),
    add(3,4,5),{action:"taxRate",rate:8});
  const html=markup(s);
  assert.match(html,/共通税率 8%/);
  assert.match(html,/発注総額（税込） <b>6,796円/);
  assert.match(html,/イオン<span>全2品目[^]*?発注元合計（税込） <b>2,796円/);
  assert.match(html,/別店舗<span>全1品目[^]*?発注元合計（税込） <b>4,000円/);
  assert.equal(count(html,/円/g),3);
  for(const [body] of html.matchAll(/<tbody>.*?<\/tbody>/g))assert.doesNotMatch(body,/円|単価|税抜/);
  assert.doesNotMatch(printStock(s),/円|共通税率|発注総額/);
  assert.doesNotMatch(markup(s,"1"),/6,796円|4,000円|別店舗/);
  const partial=step(s,{...item("商品一",0,{supplier_id:1,price:null}),id:3});
  assert.match(markup(partial),/金額未設定 1品目[^]*?設定分の合計（税込） <b>5,500円/);
  assert.doesNotMatch(markup(partial),/発注総額/);
  assert.doesNotMatch(markup(run(item(),add(1))),/0円/);
});
