import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {gzipSync} from "node:zlib";
import {BarcodeFormat, EncodeHintType, QRCodeWriter} from "@zxing/library";
import {FrameCollector,makeFrames,MAX_TRANSFER,MAX_FRAMES} from "../lib/transfer.ts";
import {decodePixels} from "../lib/qr-decoder.ts";
import {decodeBackup,encodeBackup} from "../lib/backup.ts";
import {DAY,InventoryError} from "../lib/domain.ts";
import {NOW,run,item,add,order,receive,legacy} from "./helpers.mjs";

const record=()=>run(item("紅茶"),item("緑茶"),item("カップ"),add(1,2),order,receive(4),receive(5,3),add(3));
const backup=async(data=record(),now=NOW)=>(await encodeBackup(data,now)).text;
const read=async frames=>{
  const group=new FrameCollector();
  for(const frame of frames)await group.accept(frame);
  return group;
};
const digest=(s,n)=>createHash("sha256").update(s).digest("hex").slice(0,n);
const refinish=body=>body+"."+digest(body,16);
const custom=bytes=>{
  const encoded=bytes.toString("base64url"),id=digest(encoded,32);
  const chunks=encoded.match(/.{1,528}/g);
  return chunks.map((chunk,i)=>refinish(["STOCKROOM32",1,id,i+1,chunks.length,chunk].join(".")));
};
test("分割QRを逆順に読み、二重に映しても在庫・分納・下書きを一度だけ復元",async()=>{
  const text=await backup();
  const parts=await makeFrames(text);
  assert.ok(parts.length>=2);
  const bag=new FrameCollector();
  for(const [i,frame] of parts.toReversed().entries()){
    assert.ok(frame.length<=618&&!frame.includes("://"));
    const state=await bag.accept(frame);
    assert.equal(state,i===parts.length-1?"complete":"added");
    assert.equal(await bag.accept(frame),"duplicate");
    assert.deepEqual(bag.progress(),{count:i+1,total:parts.length,missing:Array.from({length:parts.length-i-1},(_,j)=>j+1)});
  }
  assert.deepEqual(await bag.preview(NOW),await decodeBackup(text,undefined,NOW));
});
test("QRが未読、一部不足の場合は確認へ進めない。別セットも混ぜない",async()=>{
  const a=await makeFrames(await backup());
  const b=await makeFrames(await backup(run(item())));
  const bag=new FrameCollector();
  await assert.rejects(bag.preview(),/まだ/);
  await bag.accept(a[1]);
  const before=bag.progress();
  await assert.rejects(bag.preview(),/まだ/);
  await assert.rejects(bag.accept(b[0]),/別のデータ/);
  assert.deepEqual(bag.progress(),before);
  for(const frame of a)await bag.accept(frame);
  assert.equal((await bag.preview(NOW)).data.items.length,3);
});
test("空の在庫も移行形式の単一QRで処理できる",async()=>{
  const parts=await makeFrames(await backup(run()));
  assert.equal(parts.length,1);
  const bag=await read(parts);
  assert.equal((await bag.preview(NOW)).data.items.length,0);
});
test("関係のないQR、URL、番号の範囲外、途中欠損、本文の破損を拒否",async()=>{
  const bag=new FrameCollector();
  const [good]=await makeFrames(await backup());
  const fields=good.split(".").slice(0,-1);
  const change=(index,value)=>refinish(fields.with(index,value).join("."));
  for(const bad of ["","https://example.org/",null,good+" ",good.slice(0,-1),good+"x".repeat(1000),good.replace(".1.",".2."),
    change(3,"00"),change(3,"0"),change(3,"99"),change(4,MAX_FRAMES+1),change(5,fields[5].slice(1)),
    change(5,"*".repeat(528)),good.slice(0,-1)+(good.endsWith("f")?"0":"f")]){
    await assert.rejects(bag.accept(bad),InventoryError);
    assert.equal(bag.progress().count,0);
  }
  await bag.accept(good);
  await assert.rejects(bag.accept(change(5,"x".repeat(528))),/確認できません/);
  assert.equal(bag.progress().count,1);
});
test("部分の検査を通っても、組み合わせの破損、圧縮形式の違いを拒否",async()=>{
  const parts=await makeFrames(await backup());
  const fields=parts[0].split(".").slice(0,-1);
  const changed=refinish(fields.with(5,"a".repeat(528)).join("."));
  const bag=await read(parts.with(0,changed));
  await assert.rejects(bag.preview(NOW),/組み合わせ/);
  const invalid=await read(custom(Buffer.from("not gzip")));
  await assert.rejects(invalid.preview(NOW),InventoryError);
  const binary=await read(custom(gzipSync(Buffer.from([0xff,0xfe]))));
  await assert.rejects(binary.preview(NOW),InventoryError);
});
test("中止した読取が遅れて完了しても次の画像選択に混入しない",async()=>{
  const bag=new FrameCollector();
  const [frame]=await makeFrames(await backup());
  const controller=new AbortController();
  const late=bag.accept(frame,controller.signal);
  controller.abort();
  await assert.rejects(late,{name:"AbortError"});
  assert.equal(bag.progress().count,0);
  assert.equal(await bag.accept(frame),"added");
});
test("QRであってもバックアップ本文の変更、旧版の直接入力、未来の日付、形式不正を拒否",async()=>{
  for(const src of [(await backup()).replace("紅茶","緑茶"),JSON.stringify(legacy(record())),await backup(record(),NOW+300001),"{}"]){
    const bag=await read(await makeFrames(src));
    await assert.rejects(bag.preview(NOW),InventoryError);
  }
});
test("日が経ったQRでも復元結果がファイルと一致し、在庫・未着・下書きを保持",async()=>{
  const src=await backup();
  const group=await read(await makeFrames(src));
  const now=NOW+30*DAY;
  const p=await group.preview(now);
  assert.deepEqual(p,await decodeBackup(src,undefined,now));
  assert.equal(p.data.movements.length,0);
  assert.equal(p.data.lines.length,2);
  assert.ok(p.warnings.length);
});
test("QR変換と展開の上限。よく圧縮できても展開後の上限を超えたら拒否",async()=>{
  const large="z".repeat(MAX_TRANSFER+1);
  await assert.rejects(makeFrames(large),/容量/);
  await assert.rejects(makeFrames(randomBytes(50000).toString("hex")),/容量/);
  const bag=await read(custom(gzipSync(large)));
  await assert.rejects(bag.preview(NOW),/容量/);
});
test("実際のQR画素を読み取って日本語のバックアップを復元する",async()=>{
  const size=600;
  const writer=new QRCodeWriter();
  const text=await backup();
  const bag=new FrameCollector();
  for(const raw of await makeFrames(text)){
    const matrix=writer.encode(raw,BarcodeFormat.QR_CODE,size,size,new Map([[EncodeHintType.ERROR_CORRECTION,"M"]]));
    const data=new Uint8ClampedArray(size*size*4).fill(255);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(matrix.get(x,y)){
      const i=(y*size+x)*4;
      data[i]=data[i+1]=data[i+2]=0;
    }
    const value=decodePixels({width:size,height:size,data});
    assert.ok(value===raw);
    await bag.accept(value);
  }
  assert.deepEqual(await bag.preview(NOW),await decodeBackup(text,undefined,NOW));
});
test("無地・寸法異常・不完全な画素は無視",()=>{
  const data=new Uint8ClampedArray(200*200*4);
  for(const [width,height] of [[200,200],[400,100],[199,200],[4000,4000],[0,0]])
    assert.equal(decodePixels({data,width,height}),null);
});
