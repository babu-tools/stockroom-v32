import test from "node:test";
import assert from "node:assert/strict";
import {scanCamera,readImage,openDecoder} from "../app/qr-source.ts";

function device(t,get) {
  const track={readyState:"live",stops:0,stop(){this.stops++;this.readyState="ended"}};
  const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
  const video={readyState:2,videoWidth:1280,videoHeight:720,srcObject:null,play:async()=>{}};
  const signal=new AbortController();
  Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{getUserMedia:get??(async()=>stream)}});
  t.after(()=>{delete navigator.mediaDevices});
  return {track,stream,video,signal};
}
const unused=()=>assert.fail("Unexpected callback");
test("映像だけを要求し、QRを読み終わったら撮影を止める",async t=>{
  const {track,stream,video,signal}=device(t,async options=>{
    assert.equal(options.audio,false);
    assert.equal(options.video.facingMode.ideal,"environment");
    return stream;
  });
  let opened=0;
  const scan=async(v,w,h,limit,crop)=>{
    assert.equal(v,video);assert.equal(w,1280);assert.equal(h,720);assert.ok(limit<=960&&crop);
    assert.equal(video.srcObject,stream);assert.equal(video.muted,true);
    return "frame";
  };
  await scanCamera(video,scan,signal.signal,async raw=>raw==="frame",()=>opened++);
  assert.equal(opened,1);
  assert.equal(track.stops,1);
  assert.equal(video.srcObject,null);
});
test("画面を閉じた後にカメラが許可されても、映像を表示せず停止",async t=>{
  const {track,stream,video,signal}=device(t,async()=>{signal.abort();return stream});
  await scanCamera(video,unused,signal.signal,unused,unused);
  assert.equal(video.srcObject,null);
  assert.equal(track.stops,1);
});
test("画面を白くした時点でカメラを止め、解析中の結果も反映しない",async t=>{
  const {track,video,stream,signal}=device(t);
  let scanned=false;
  await scanCamera(video,async()=>{
    assert.equal(video.srcObject,stream);
    signal.abort();
    assert.equal(track.stops,1);
    assert.equal(video.srcObject,null);
    scanned=true;
    return "after-cover";
  },signal.signal,unused,()=>{});
  assert.equal(scanned,true);
  assert.equal(track.stops,1);
});
test("カメラを拒否しても画像の選択方法を案内し、内部エラーを表示しない",async t=>{
  const {video,signal}=device(t,async()=>{throw Error("internal failure")});
  await assert.rejects(scanCamera(video,unused,signal.signal,unused,unused),e=>e.message.includes("QR画像")&&!e.message.includes("internal"));
});
test("映像の再生が始まらなくてもストリームを解放",async t=>{
  const {track,video,signal}=device(t);
  video.play=async()=>{throw Error()};
  await assert.rejects(scanCamera(video,unused,signal.signal,unused,unused),/カメラ/);
  assert.equal(track.stops,1);
  assert.equal(video.srcObject,null);
});
test("読み取り処理の異常でもカメラを解放",async t=>{
  const {track,video,signal}=device(t);
  await assert.rejects(scanCamera(video,async()=>{throw Error("decode")},signal.signal,unused,()=>{}),/decode/);
  assert.equal(track.stops,1);
  assert.equal(video.srcObject,null);
});
test("画像の選択時は空ファイル、偽の拡張子、ベクター画像、過大なPNGを開かない",async()=>{
  const huge=new Uint8Array(24);
  huge.set([137,80,78,71,13,10,26,10]);
  const dv=new DataView(huge.buffer);
  dv.setUint32(16,10000);dv.setUint32(20,10000);
  for(const raw of ["","<svg/>","<html>",huge]){
    const file=new File([raw],"qr.png",{type:"image/png"});
    await assert.rejects(readImage(file,unused,new AbortController().signal),/16MB|開けません|大きすぎる/);
  }
});
test("画像を中断または読み取り失敗した場合も画素を解放",async t=>{
  const file=new File([Uint8Array.of(255,216,255,0)],"img.jpg");
  let closed=0;
  globalThis.createImageBitmap=async()=>({width:600,height:600,close:()=>closed++});
  t.after(()=>{delete globalThis.createImageBitmap});
  const controller=new AbortController();
  const raw=await readImage(file,async()=>{controller.abort();return null},controller.signal);
  assert.equal(raw,null);
  assert.equal(closed,1);
  await assert.rejects(readImage(file,async()=>{throw Error("invalid")},new AbortController().signal));
  assert.equal(closed,2);
});
test("処理中の画像は1枚だけ。閉じると作業を中止し、画像領域を解放",async t=>{
  const controller=new AbortController();
  let terminated=0,posted=0;
  const canvas={getContext:()=>({drawImage(){},fillRect(){},getImageData:()=>({data:new Uint8ClampedArray(100)})})};
  globalThis.Worker=class {terminate(){terminated++}postMessage(){posted++}};
  globalThis.document={createElement:()=>canvas};
  globalThis.window={setTimeout,clearTimeout};
  t.after(()=>{delete globalThis.Worker;delete globalThis.document;delete globalThis.window});
  const decode=openDecoder(controller.signal);
  const result=decode({},600,400,550,true);
  assert.equal(canvas.width,400);assert.equal(canvas.height,400);
  assert.throws(()=>decode({},600,400,550,true));
  controller.abort();
  await assert.rejects(result);
  assert.equal(posted,1);assert.equal(terminated,1);
  assert.equal(canvas.width,0);assert.equal(canvas.height,0);
});
