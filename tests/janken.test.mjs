import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "vite";
import {hands,judge,nextGesture,record,zeroScore} from "../lib/janken.ts";

const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("じゃんけんの全9通りを自分から見た勝敗で判定する",()=>{
  assert.deepEqual(hands,["グー","チョキ","パー"]);
  const results=hands.map(player=>hands.map(opponent=>judge(player,opponent)));
  assert.deepEqual(results,[
    ["draw","win","loss"],["loss","draw","win"],["win","loss","draw"]
  ]);
});

test("あいこは連勝を保ち、負けたら現在の連勝だけを戻す",()=>{
  const start=Object.freeze(zeroScore());
  const score=["win","draw","win","loss","win"].reduce(record,start);
  assert.deepEqual(score,{win:3,loss:1,draw:1,streak:1,best:2});
  assert.deepEqual(record(record(score,"win"),"win"),{win:5,loss:1,draw:1,streak:3,best:3});
  assert.deepEqual(zeroScore(),{win:0,loss:0,draw:0,streak:0,best:0});
});

test("6手までの全1092通りで、直前がグー・グー・パーのときだけ白くなる",()=>{
  let count=0;
  function visit(sequence,rocks){
    if(sequence.length===6)return;
    for(const hand of hands){
      const next=[...sequence,hand];
      const step=nextGesture(rocks,hand);
      assert.equal(step.white,next.slice(-3).join("/")==="グー/グー/パー");
      assert.ok(step.rocks>=0&&step.rocks<=2);
      count++;
      visit(next,step.rocks);
    }
  }
  visit([],0);
  assert.equal(count,1092);
});

const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let Entrance,Janken,Glove;
try {
  ({Entrance}=await vite.ssrLoadModule("/app/entrance.tsx"));
  ({Janken}=await vite.ssrLoadModule("/app/janken.tsx"));
  ({Glove}=await vite.ssrLoadModule("/app/hands.tsx"));
} finally {await vite.close()}

test("起動直後はゲームだけを表示し、在庫本体やダイアログを起動しない",()=>{
  function Inventory(){assert.fail("在庫本体を早く起動しています")}
  const html=renderToStaticMarkup(createElement(Entrance,null,createElement(Inventory)));
  for(const name of ["じゃんけん","戦績をリセット",...hands])assert.ok(html.includes('aria-label="'+name+'"'));
  assert.doesNotMatch(html,/STOCKROOM|在庫|データ管理|右上を開く|白い画面|stock-dialogs|print-report/);
});

test("3つの手で別々のイラストを使用し、アイコンはゲームのグーと一致する",()=>{
  const svg=hand=>renderToStaticMarkup(createElement(Glove,{hand,face:true}));
  assert.equal(new Set(hands.map(svg)).size,3);
  assert.ok(source("public/janken.svg").includes(svg("グー")));
  const html=renderToStaticMarkup(createElement(Janken,{score:zeroScore(),onWhite:()=>{},setScore:()=>{}}));
  assert.equal((html.match(/<button /g)||[]).length,4);
  assert.ok(html.includes("どの手でいく？"));
});

test("ゲームと白い画面で保存や通信を増やさず、在庫を隠したままの印刷を防ぐ",()=>{
  for(const path of ["app/entrance.tsx","app/janken.tsx","app/hands.tsx","lib/janken.ts"]){
    assert.doesNotMatch(source(path),/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|sendBeacon|postMessage|getUserMedia/);
  }
  const css=source("app/janken.css");
  assert.match(css,/@media print\{[^@]*\.jk-entry:not\(\[data-scene=stock\]\) \.print-report\{display:none!important\}/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});
