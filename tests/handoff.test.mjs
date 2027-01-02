import test from "node:test";
import assert from "node:assert/strict";
import {DAY,checked,prune} from "../lib/domain.ts";
import {encodeBackup,decodeBackup,backupDue} from "../lib/backup.ts";
import {NOW,item,run,step} from "./helpers.mjs";

const memo=(body,kind="normal",id)=>({action:"note",body,kind,id});
const finish=id=>({action:"finishNote",id});
const restore=id=>({action:"restoreNote",id});

test("従来の在庫を保ち、名前なしで改行を含むメモを追加・編集",()=>{
  const old=run(item("牛乳",7));
  delete old.notes;
  const s=checked(old);
  assert.deepEqual(s.notes,[]);
  const created=step(s,memo(" 連絡\n明日は早めに 📦 "));
  assert.equal(created.notes[0].body,"連絡\n明日は早めに 📦");
  const edited=step(created,memo("変更","important",created.notes[0].id),NOW+100);
  assert.equal(edited.notes[0].created_at,created.notes[0].created_at);
  assert.equal(edited.notes[0].kind,"important");
  assert.deepEqual(edited.items,s.items);
  assert.deepEqual(edited.movements,s.movements);
});

test("固定は手動で解除してから完了。完了を戻すと期限がなくなる",()=>{
  const s=run(memo("締切","pinned"));
  assert.throws(()=>step(s,finish(1)),/固定/);
  const done=step(step(s,memo("締切","normal",1)),finish(1));
  assert.throws(()=>step(done,finish(1)));
  assert.throws(()=>step(done,memo("変更","normal",1)));
  assert.equal(step(done,restore(1)).notes[0].completed_at,null);
  assert.equal(prune(step(done,restore(1)),NOW+31*DAY).notes.length,1);
});

test("完了時点から30日間のみ保持し、未完了・固定・重要は残す",async()=>{
  const s=run(memo("済"),memo("連絡"),memo("ルール","pinned"),memo("至急","important"));
  const done=step(s,finish(1),NOW+DAY);
  assert.equal(prune(done,NOW+31*DAY-1).notes.length,4);
  assert.deepEqual(prune(done,NOW+31*DAY).notes.map(n=>n.id),[2,3,4]);
  assert.ok(backupDue(done,NOW+7*DAY));
  const {text}=await encodeBackup(done,NOW+DAY);
  assert.deepEqual((await decodeBackup(text,undefined,NOW+DAY)).data.notes,done.notes);
  assert.equal((await decodeBackup(text,undefined,NOW+31*DAY)).data.notes.length,3);
});

test("空欄・長すぎるメモ・不正な種類・重複IDは保存しない",()=>{
  for(const bad of [memo(" \n "),memo("a".repeat(1001)),memo("a","unknown")])assert.throws(()=>run(bad));
  const s=run(memo("一件"));
  assert.throws(()=>checked({...s,notes:[...s.notes,...s.notes]}));
});
