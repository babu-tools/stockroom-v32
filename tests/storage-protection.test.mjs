import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {createServer} from "vite";
import {createStorageProtection} from "../lib/storage-protection.ts";

function setup(manager){
  const events=["checking"];
  const api=createStorageProtection(state=>events.push(state),()=>manager);
  return {...api,events,current:()=>events.at(-1)};
}
const finish=()=>new Promise(resolve=>setImmediate(resolve));

test("保護状態を確認するだけなら申請しない。保護済みの端末は保存しても再申請しない",async()=>{
  let reads=0,requests=0;
  const guard=setup({async persisted(){reads++;return true},async persist(){requests++;return true}});
  assert.equal(reads,0);
  await guard.check();
  guard.onSave();
  await guard.request();
  assert.equal(reads,1);
  assert.equal(requests,0);
  assert.deepEqual(guard.events,["checking","protected"]);
});

test("初めての保存でただちに申請し、回答待ちでも保存処理を止めない。連打でも1回",async()=>{
  const pending=Promise.withResolvers();
  let calls=0;
  const guard=setup({async persisted(){return false},persist(){calls++;return pending.promise}});
  await guard.check();
  assert.equal(calls,0);
  assert.equal(guard.current(),"unprotected");
  assert.equal(guard.onSave(),undefined);
  assert.equal(calls,1);
  guard.onSave();
  await guard.request();
  await guard.check();
  assert.equal(guard.current(),"requesting");
  assert.equal(calls,1);
  pending.resolve(true);
  await finish();
  assert.equal(guard.current(),"protected");
});

test("拒否後は自動で繰り返さず、手動の再申請が許可されたら保護済みになる",async()=>{
  let calls=0,granted=false;
  const guard=setup({async persisted(){return granted},async persist(){calls++;return granted}});
  await guard.check();
  guard.onSave();
  await finish();
  assert.equal(guard.current(),"declined");
  await guard.check();
  for(let i=0;i<20;i++)guard.onSave();
  assert.equal(calls,1);
  assert.equal(guard.current(),"declined");
  granted=true;
  await guard.request();
  await guard.check();
  guard.onSave();
  assert.equal(calls,2);
  assert.equal(guard.current(),"protected");
});

test("既存のデータを編集しなくても手動で申請でき、手動で拒否された直後は自動申請しない",async()=>{
  let calls=0;
  const guard=setup({async persisted(){return false},async persist(){calls++;return false}});
  await guard.check();
  await guard.request();
  guard.onSave();
  assert.equal(guard.current(),"declined");
  assert.equal(calls,1);
});

test("確認が遅れたときは、その後の申請結果を古い判定で上書きしない",async()=>{
  const pending=Promise.withResolvers();
  const guard=setup({persisted:()=>pending.promise,async persist(){return true}});
  const check=guard.check();
  guard.onSave();
  await finish();
  assert.equal(guard.current(),"protected");
  pending.resolve(false);
  await check;
  assert.equal(guard.current(),"protected");
});

test("端末の設定変更や別タブによる許可を再確認し、最後に開始した確認だけを採用する",async()=>{
  const previous=Promise.withResolvers();
  let calls=0;
  const guard=setup({persisted(){return calls++===0?previous.promise:Promise.resolve(calls===2)},async persist(){return true}});
  const slow=guard.check();
  await guard.check();
  assert.equal(guard.current(),"protected");
  previous.reject(new Error("old"));
  await slow;
  assert.equal(guard.current(),"protected");
  await guard.check();
  assert.equal(guard.current(),"unprotected");
});

test("非対応のブラウザで保存・再申請を呼んでも例外や誤った保護表示が出ない",async()=>{
  for(const manager of [undefined,null,{}, {persisted:async()=>false}]){
    const guard=setup(manager);
    await guard.check();
    guard.onSave();
    await guard.request();
    assert.equal(guard.current(),"unsupported");
  }
  const readOnly=setup({persisted:async()=>true});
  await readOnly.check();
  assert.equal(readOnly.current(),"protected");
});

test("権限の問い合わせ・申請で同期例外や拒否が起きても保存を止めず、再試行できる",async()=>{
  for(const fail of [()=>{throw new Error("detail")},()=>Promise.reject(new Error("detail"))]){
    const manager={persisted:fail,persist:fail};
    const guard=setup(manager);
    await guard.check();
    assert.equal(guard.current(),"unknown");
    assert.doesNotThrow(()=>guard.onSave());
    await finish();
    assert.equal(guard.current(),"failed");
    manager.persist=async()=>true;
    await guard.request();
    assert.equal(guard.current(),"protected");
  }
  const events=[];
  const blocked=createStorageProtection(v=>events.push(v),()=>{throw new Error("access")});
  await blocked.check();
  blocked.onSave();
  assert.deepEqual(events,["unknown","failed"]);
});

test("不明な戻り値や形式不正を許可と見なさない",async()=>{
  for(const value of [null,undefined,"true",1,{}]){
    const guard=setup({persisted:async()=>value,persist:async()=>value});
    await guard.check();
    assert.equal(guard.current(),"unknown");
    await guard.request();
    assert.equal(guard.current(),"failed");
  }
});

test("状態は端末ごとに取得し、ブラウザに在庫や宛先を渡さない",async()=>{
  const args=[];
  const manager={
    async persisted(...values){args.push(values);return false},
    async persist(...values){args.push(values);return true}
  };
  const first=setup(manager),other=setup(manager);
  await first.check();
  await first.request();
  await other.check();
  assert.equal(first.current(),"protected");
  assert.equal(other.current(),"unprotected");
  assert.deepEqual(args,[[],[],[]]);
});

const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let StorageProtection;
try{({StorageProtection}=await vite.ssrLoadModule("/app/data.tsx"))}finally{await vite.close()}
const render=protectionState=>renderToStaticMarkup(createElement(StorageProtection,{protectionState,requestProtection(){}}));

test("データ管理は8状態を区別し、対処できるときだけ申請ボタンを出す",()=>{
  for(const [state,label,action] of [
    ["protected","保護済み"],["checking","確認中"],["requesting","申請中"],["unsupported","非対応"],
    ["unprotected","未保護","保護を申請"],["declined","未保護","保護を再申請"],
    ["unknown","確認できません","保護を申請"],["failed","申請できません","保護を再申請"]
  ]){
    const html=render(state);
    assert.ok(html.includes("<strong>"+label+"</strong>"));
    assert.ok(html.includes('role="status"'));
    assert.equal(html.includes("保護済み"),state==="protected");
    assert.equal(html.includes("<button"),!!action);
    if(action)assert.ok(html.includes(">"+action+"</button>"));
  }
  assert.match(render("protected"),/手動で消すと在庫も消える/);
  assert.match(render("declined"),/許可しませんでした/);
});
