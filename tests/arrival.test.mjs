import test from "node:test";
import assert from "node:assert/strict";
import {arrivalDate,DAY,jstDate,noSchedule} from "../lib/domain.ts";
import {arrivalGroups,deliveries,homeDeliveries} from "../lib/orders.ts";
import {fromV31,encodeBackup,decodeBackup} from "../lib/backup.ts";
import {NOW,add,arrive,item,legacy,order,receive,run,step} from "./helpers.mjs";

const list=()=>run(item("試験 当日",0,{lead_days:0}),item("試験 通常"),
  item("試験 店舗",0,{kind:"store",lead_days:4}),item("試験 通常2"),add(1,2,3,4));
const send=s=>order(s,"self",s.schedule);
const set=schedule=>({action:"schedule",schedule});
const row=(s,id)=>s.lines.find(l=>l.item_id===id);
const preview=(s,time)=>arrivalGroups(s.lines.filter(l=>l.status==="draft"&&l.selected),
  new Map(s.items.map(i=>[i.id,i])),time);
const byDate=groups=>groups.map(([date,lines])=>[date,lines.map(l=>l.item_id)]);

test("指定なしは注文日を起点に品目別で計算し、注文前の目安と実際の到着待ちが一致",()=>{
  const s=list(),time=NOW+DAY;
  assert.deepEqual(s.schedule,noSchedule());
  const expected=[["2026-12-26",[1]],["2026-12-28",[4,2]],["2026-12-30",[3]]];
  assert.deepEqual(byDate(preview(s,time)),expected);
  const sent=step(s,send,time);
  assert.deepEqual(byDate(deliveries(sent.lines).map(g=>[g.date,g.lines])),expected);
  assert.ok(sent.lines.every(l=>l.start===null&&l.end===null&&l.batch_id===sent.lines[0].batch_id));
  assert.deepEqual(sent.items,s.items);
  const done=step(sent,receive(row(sent,3).id),time);
  assert.equal(row(done,3).status,"closed");
  assert.deepEqual(done.items,s.items);
});

test("注文対象から外した品目はプレビューと確定の両方から除外し次の注文日に再計算",()=>{
  const s=list();
  const selected=step(s,{action:"select",ids:[row(s,1).id],selected:false});
  assert.deepEqual(byDate(preview(selected,NOW)),[["2026-12-27",[4,2]],["2026-12-29",[3]]]);
  const sent=step(selected,send);
  assert.equal(row(sent,1).due_date,null);
  const again=step(sent,{action:"select",ids:[row(s,1).id],selected:true},NOW+DAY);
  assert.equal(row(step(again,send,NOW+DAY),1).due_date,"2026-12-26");
});

test("日付だけ、または時間帯も指定すると全選択品目に適用。注文後は自動へ",()=>{
  for(const schedule of [arrive,{...noSchedule(),date:"2027-01-02"}]){
    const s=step(list(),set(schedule));
    const sent=step(s,send);
    assert.equal(deliveries(sent.lines).length,1);
    assert.deepEqual(sent.schedule,noSchedule());
    for(const l of sent.lines)assert.deepEqual([l.due_date,l.start,l.end],[schedule.date,schedule.start,schedule.end]);
  }
});

test("既存の指定を追加時に保持し、自動へ戻すと日付・時間帯とも解除",()=>{
  const s=run(item(),item("試験 店舗",0,{kind:"store",lead_days:0}),add(1),set(arrive),add(2));
  assert.deepEqual(s.schedule,arrive);
  const reset=step(s,set(noSchedule()),NOW+DAY);
  const sent=step(reset,send,NOW+DAY);
  assert.deepEqual(deliveries(sent.lines).map(g=>[g.date,g.start,g.end]),[["2026-12-26",null,null],["2026-12-28",null,null]]);
});

test("過去の手動日付、日付のない時刻、逆転した時刻、空の日時変更を拒否",()=>{
  const s=list();
  for(const invalid of [{...arrive,date:null},{...noSchedule(),start:"10:00"},{...arrive,end:"14:00"},
    {...noSchedule(),date:"2026-12-24"},{...noSchedule(),date:"2027-02-29"},null,{}]){
    assert.throws(()=>step(s,set(invalid)));
    assert.throws(()=>step(s,order(s,"self",invalid)));
  }
  const sent=step(s,send);
  assert.throws(()=>step(sent,{action:"reschedule",ids:[row(sent,1).id],schedule:noSchedule()}));
});

test("年越し・うるう年・365日の計算は日本時間の日付を使用。確認中の深夜0時またぎは再確認",()=>{
  const midnight=Date.parse("2026-12-31T15:00:00.000Z");
  assert.equal(arrivalDate(midnight-1,0),"2026-12-31");
  assert.equal(arrivalDate(midnight,0),"2027-01-01");
  assert.equal(arrivalDate(midnight-1,2),"2027-01-02");
  assert.equal(arrivalDate(midnight,365),"2028-01-01");
  assert.equal(arrivalDate(Date.parse("2028-02-27T15:00Z"),1),"2028-02-29");
  const s=list();
  assert.throws(()=>step(s,{...send(s),reviewedDay:jstDate(midnight-1)},midnight),/日付が変わり/);
  assert.equal(row(step(s,{...send(s),reviewedDay:jstDate(midnight)},midnight),1).due_date,"2027-01-01");
});

test("品目の日数を変更すると下書きの目安だけ更新され、確定済みの日付は固定",()=>{
  const s=list();
  const edit=days=>({...item("試験 通常",0,{lead_days:days}),id:2});
  const revised=step(s,edit(3));
  assert.equal(preview(revised,NOW).find(([,rows])=>rows.some(l=>l.item_id===2))[0],"2026-12-28");
  const sent=step(revised,send);
  assert.equal(row(step(sent,edit(0)),2).due_date,"2026-12-28");
  const changed=step(sent,{action:"reschedule",ids:[row(sent,2).id],schedule:arrive});
  assert.equal(row(changed,2).due_date,arrive.date);
  assert.equal(row(changed,2).start,arrive.start);
  assert.equal(row(changed,4).due_date,"2026-12-27");
  assert.deepEqual(changed.items,sent.items);
});

test("メール発注は自分用の指定を使わず従来どおり品目ごとに計算",()=>{
  const s=step(step(list(),set(arrive)),{action:"recipient",email:"test@example.org"});
  const sent=step(s,order(s,"mail",s.schedule));
  assert.ok(sent.lines.every(l=>l.channel==="mail"&&!l.start&&!l.end));
  assert.deepEqual(deliveries(sent.lines).map(g=>g.date),["2026-12-25","2026-12-27","2026-12-29"]);
});

test("v31のリスト移行直後とv32バックアップ復元後も日数、既存の指定と到着待ちを維持",async()=>{
  const migrated=fromV31(legacy(list()),undefined,NOW).data;
  assert.deepEqual(migrated.schedule,noSchedule());
  assert.deepEqual(migrated.items.map(i=>i.lead_days),[0,2,4,2]);
  const oldDraft=step(migrated,set({...noSchedule(),date:"2026-12-26"}));
  const roundTrip=async s=>(await decodeBackup((await encodeBackup(s,NOW)).text,undefined,NOW)).data;
  const restored=await roundTrip(oldDraft);
  assert.deepEqual(restored.schedule,oldDraft.schedule);
  const sent=step(step(restored,set(noSchedule())),send);
  assert.deepEqual(deliveries(sent.lines).map(g=>g.date),["2026-12-25","2026-12-27","2026-12-29"]);
  assert.deepEqual((await roundTrip(sent)).lines,sent.lines);
});

test("本日便と目安超過が同居しても両方ホームに表示。受取済み分は超過から外す",()=>{
  const sent=step(list(),send);
  const day="2026-12-27";
  const home=homeDeliveries(deliveries(sent.lines),day);
  assert.equal(home.today.length,1);
  assert.equal(home.overdue.length,1);
  assert.deepEqual(home.featured.map(g=>g.date),["2026-12-25","2026-12-27"]);
  const partial=step(sent,receive(row(sent,1).id,3),NOW+DAY*2);
  assert.equal(homeDeliveries(deliveries(partial.lines),day).overdue.length,1);
  const done=step(partial,receive(row(sent,1).id,7),NOW+DAY*2);
  assert.equal(homeDeliveries(deliveries(done.lines),day).overdue.length,0);
  assert.deepEqual(homeDeliveries(deliveries(done.lines),"2026-12-26").featured.map(g=>g.date),["2026-12-27","2026-12-29"]);
});

test("実数変更は倉庫管理品だけ。店舗のみは受取後も倉庫在庫ゼロ",()=>{
  const s=run(item("試験 倉庫"),item("試験 店舗",0,{kind:"store"}));
  const stock=itemId=>({action:"setStock",itemId,units:3});
  assert.throws(()=>step(s,stock(2)),/倉庫管理/);
  const edited=step(s,stock(1));
  assert.deepEqual(edited.items.map(i=>i.warehouse_units),[3,0]);
  const sent=step(step(edited,add(2)),send);
  assert.deepEqual(step(sent,receive(row(sent,2).id)).items,edited.items);
});
