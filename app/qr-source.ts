import {ensure, InventoryError} from "../lib/domain.ts";

const failed="QRの読み取りを開始できません。通信できる状態でアプリを開き直すか、JSONファイルで引き継いでください。";
const cameraHelp="カメラが使えません。カメラの許可を確認するか、QR画像を選んでください。";
const badImage="QRの画像を開けません。PNGやJPEGの画像を選んでください。";
const delay=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));

export function openDecoder(signal:AbortSignal) {
  const worker=new Worker(new URL("./qr-worker.ts",import.meta.url),{type:"module"});
  const canvas=document.createElement("canvas");
  let pending:((result:string|null|Error)=>void)|null=null;
  let stopped=false;
  function stop(){
    if(stopped)return;
    stopped=true;
    worker.terminate();
    pending?.(new InventoryError(failed));
    canvas.width=canvas.height=0;
  }
  signal.addEventListener("abort",stop,{once:true});
  worker.onerror=stop;
  worker.onmessageerror=stop;
  worker.onmessage=e=>pending?.(typeof e.data==="string"?e.data:null);

  return (source:ImageBitmap|HTMLVideoElement,w:number,h:number,limit:number,crop=false)=>{
    ensure(!stopped&&!pending,failed);
    const width=crop?Math.min(w,h):w,height=crop?Math.min(w,h):h;
    const scale=Math.min(1,limit/Math.max(width,height));
    const x=Math.round(width*scale),y=Math.round(height*scale);
    if(x<48||y<48)return Promise.resolve(null);
    if(canvas.width!==x)canvas.width=x;
    if(canvas.height!==y)canvas.height=y;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ensure(ctx,failed);
    ctx.fillStyle="#fff";
    ctx.fillRect(0,0,x,y);
    ctx.drawImage(source,(w-width)/2,(h-height)/2,width,height,0,0,x,y);
    const frame=ctx.getImageData(0,0,x,y);
    return new Promise<string|null>((resolve,reject)=>{
      const timeout=window.setTimeout(stop,12000);
      pending=result=>{
        window.clearTimeout(timeout);
        pending=null;
        if(result instanceof Error)reject(result);
        else resolve(result);
      };
      try{worker.postMessage(frame,[frame.data.buffer])}catch{stop()}
    });
  };
}

type Decoder=ReturnType<typeof openDecoder>;
// Accept only raster formats. No URL or HTML from a file or from a decoded QR is opened.
async function raster(file:File) {
  ensure(file.size>0&&file.size<=16*1024*1024,"16MB以内のQR画像を選んでください。");
  const b=new Uint8Array(await file.slice(0,32).arrayBuffer());
  const head=String.fromCharCode(...b);
  if(head.startsWith("\x89PNG\r\n\x1a\n")&&b.length>=24) {
    const v=new DataView(b.buffer);
    ensure(v.getUint32(16)*v.getUint32(20)<=25000000,"大きすぎる画像です。QR部分を切り取ってお試しください。");
    return;
  }
  ensure(head.startsWith("\xff\xd8\xff")||/^RIFF[\s\S]{4}WEBP/.test(head)||/^[\s\S]{4}ftyp(?:heic|heix|hevc|mif1|avif)/.test(head),badImage);
}
export async function readImage(file:File,decode:Decoder,signal:AbortSignal) {
  await raster(file);
  if(signal.aborted)return null;
  let image:ImageBitmap;
  try{image=await createImageBitmap(file)}catch{throw new InventoryError(badImage)}
  try{
    const {width,height}=image;
    ensure(width*height<=25000000,"大きすぎる画像です。QR部分を切り取ってお試しください。");
    for(const limit of [1440,768,512]){
      if(signal.aborted)return null;
      if(limit<1440&&Math.max(width,height)<=limit)continue;
      const raw=await decode(image,width,height,limit);
      if(raw)return raw;
    }
    return null;
  }finally{image.close()}
}

export async function scanCamera(video:HTMLVideoElement,decode:Decoder,signal:AbortSignal,
  accept:(text:string)=>Promise<boolean>,opened:()=>void){
  ensure(navigator.mediaDevices?.getUserMedia,cameraHelp);
  let stream:MediaStream;
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:960}
    }});
  }catch{throw new InventoryError(cameraHelp)}
  function stop(){
    for(const track of stream.getTracks())track.stop();
    if(video.srcObject===stream)video.srcObject=null;
  }
  if(signal.aborted){stop();return}
  signal.addEventListener("abort",stop,{once:true});
  try{
    video.srcObject=stream;
    video.muted=true;
    try{await video.play()}catch{throw new InventoryError(cameraHelp)}
    if(signal.aborted)return;
    opened();
    let frame=0,lastImage=Date.now();
    while(!signal.aborted){
      const track=stream.getVideoTracks()[0];
      ensure(track?.readyState==="live"&&Date.now()-lastImage<10000,cameraHelp);
      if(video.readyState>=2&&video.videoWidth&&video.videoHeight&&!video.paused){
        lastImage=Date.now();
        // Match the square in the viewfinder. Vary the sample size between attempts.
        const limit=[864,716,612][frame++%3];
        const raw=await decode(video,video.videoWidth,video.videoHeight,limit,true);
        if(!signal.aborted&&raw&&await accept(raw))return;
        lastImage=Date.now();
      }
      if(!signal.aborted)await delay(160);
    }
  }finally{
    signal.removeEventListener("abort",stop);
    if(!signal.aborted)stop();
  }
}
