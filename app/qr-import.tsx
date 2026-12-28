import {useEffect, useEffectEvent, useRef, useState, type ChangeEvent} from "react";
import {Camera, CameraOff, Images, ScanLine} from "lucide-react";
import type {Preview} from "../lib/backup.ts";
import {InventoryError} from "../lib/domain.ts";
import {FrameCollector, MAX_FRAMES} from "../lib/transfer.ts";
import {openDecoder, readImage, scanCamera} from "./qr-source.ts";
import {Modal} from "./ui";

type Source="camera"|File[]|null;
const message=(e:unknown)=>e instanceof InventoryError?e.message:"読み取れませんでした。アプリを開き直すか、ファイルで引き継いでください。";

export function QrImport({close,review}:{close:()=>void;review:(preview:Preview)=>void}){
  // Mount the camera effect inside the dialog portal. Its video element must
  // already exist when the first user-requested scan starts.
  return <Modal title="QRで引き継ぐ" onClose={close}><Scanner review={review}/></Modal>
}

function Scanner({review}:{review:(preview:Preview)=>void}){
  const video=useRef<HTMLVideoElement>(null);
  const files=useRef<HTMLInputElement>(null);
  const [source,select]=useState<Source>("camera");
  const [collector,replace]=useState(()=>new FrameCollector());
  const [progress,update]=useState(()=>collector.progress());
  const [error,fail]=useState("");
  const [live,streaming]=useState(false);
  const [checking,validate]=useState(false);
  const finish=useEffectEvent(review);
  const camera=source==="camera",reading=Array.isArray(source);
  const {count,total,missing}=progress;

  function clear(){
    const fresh=new FrameCollector();
    replace(fresh);update(fresh.progress());fail("");
  }
  function choose(e:ChangeEvent<HTMLInputElement>){
    const list=Array.from(e.currentTarget.files??[]);
    e.currentTarget.value="";
    if(list.length>MAX_FRAMES){fail("一度に選べる画像は"+MAX_FRAMES+"枚までです。");return}
    if(list.length)select(list);
  }

  useEffect(()=>{
    if(!source)return;
    const controller=new AbortController();
    const {signal}=controller;
    const pause=()=>{
      controller.abort();select(null);streaming(false);validate(false);
    };
    // Don't finish a scan or open a restore dialog behind the white screen.
    window.addEventListener("stockroom:cover",pause,{signal});
    if(source==="camera"){
      if(document.hidden){pause();return}
      document.addEventListener("visibilitychange",()=>{if(document.hidden)pause()},{signal});
      window.addEventListener("pagehide",pause,{signal});
    }
    async function accept(raw:string) {
      if(signal.aborted)return false;
      try{
        const state=await collector.accept(raw,signal);
        if(signal.aborted)return false;
        if(state!=="duplicate")update(collector.progress());
        fail("");
        return state==="complete";
      }catch(e){if(!signal.aborted)fail(message(e));return false}
    }
    async function scan(input:NonNullable<Source>){
      fail("");streaming(false);
      let full=false;
      try{
        const decode=openDecoder(signal);
        if(input==="camera"&&video.current){
          await scanCamera(video.current,decode,signal,accept,()=>streaming(true));
        }else if(Array.isArray(input)){
          let skipped=0;
          for(const file of input){
            if(signal.aborted)return;
            const raw=await readImage(file,decode,signal).catch(e=>{
              if(input.length===1)throw e;
              return null;
            });
            if(signal.aborted)return;
            if(!raw){skipped++;continue}
            if(await accept(raw))break;
          }
          if(skipped&&!signal.aborted)fail(skipped+"枚は読み取れませんでした。QR全体が写った画像を選んでください。");
        }
        if(signal.aborted)return;
        const current=collector.progress();
        full=current.count>0&&current.count===current.total;
        if(full){
          streaming(false);validate(true);fail("");
          const preview=await collector.preview();
          if(!signal.aborted)finish(preview);
        }
      }catch(e){
        if(!signal.aborted){
          if(full)clear();
          fail(message(e));
        }
      }finally{
        if(!signal.aborted)pause();
      }
    }
    void scan(source);
    return ()=>controller.abort();
  },[source,collector]);

  return <>
    <p className="detail">{camera?"白い余白ごと枠に入れ、全枚数がそろうまでかざしてください。":"カメラで続けるか、保存したQR画像を選んでください。"}順番は自由です。</p>
    {camera&&!checking&&<div className="qr-lens">
      <video ref={video} autoPlay muted playsInline aria-label="QR読み取り用カメラ"/>
      {!live&&<span><ScanLine size={32}/>カメラを準備中…</span>}
    </div>}
    <div className="qr-progress" role="status">
      <div className="pair"><strong>{checking?"内容を確認中…":reading?"画像を確認中…":total?"読み取り済み":camera?"最初のQRを待っています":"カメラは停止中です"}</strong>
        {total>0&&<b>{count} / {total} 枚</b>}</div>
      {total>0&&<progress value={count} max={total} aria-label="読み取り済みの枚数"/>}
      {missing.length>0&&<p className="fine">残りの番号　{missing.join("、")}</p>}
    </div>
    {error&&<p className="warning" role="alert">{error}</p>}
    {!checking&&<div className="qr-actions">
      {camera?<button className="secondary" onClick={()=>select(null)}><CameraOff size={17}/>カメラ停止</button>:
        <button className="primary" disabled={reading} onClick={()=>select("camera")}><Camera size={17}/>カメラを使う</button>}
      <button className="secondary" disabled={reading} onClick={()=>{select(null);files.current?.click()}}><Images size={17}/>画像を選ぶ</button>
      <input ref={files} type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,image/avif" multiple hidden onChange={choose}/>
    </div>}
    <p className="fine">QR画像は複数選べます。映像や画像は端末内で処理し、保存・送信しません。閉じると読み取り途中の内容は消えます。</p>
    {count>0&&!checking&&!reading&&<button className="link" onClick={clear}>読み取りを最初からやり直す</button>}
  </>
}
