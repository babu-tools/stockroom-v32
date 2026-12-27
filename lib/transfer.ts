import {InventoryError,ensure} from "./domain.ts";
import {decodeBackup,type Preview} from "./backup.ts";

// QR text is deliberately not a URL. Nothing is put in browser history or sent to a server.
// Checksums detect errors and mixed sets, not the sender's identity. Treat the full set as a backup.
const CHARS=528; // divisible by four, keeping each symbol camera-friendly
export const MAX_FRAMES=80;
export const MAX_TRANSFER=2*1024*1024;
const PREFIX="STOCKROOM32.1";
const tooLarge="QRで送れる容量を超えています。JSONファイルで引き継いでください。";
const broken="QRのデータを確認できません。正しい組み合わせでもう一度お試しください。";
const unsupported="このブラウザでは圧縮したQRを扱えません。最新版に更新するかファイルで引き継いでください。";

async function fingerprint(text:string,length:number) {
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash,0,length),byte=>byte.toString(16).padStart(2,"0")).join("");
}
function toText(bytes:Uint8Array) {
  let latin="";
  for(const n of bytes)latin+=String.fromCharCode(n);
  return btoa(latin).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
function fromText(text:string) {
  const latin=atob(text.replaceAll("-","+").replaceAll("_","/"));
  const bytes=Uint8Array.from(latin,c=>c.charCodeAt(0));
  ensure(toText(bytes)===text,broken);
  return bytes;
}
async function bounded(stream:ReadableStream<Uint8Array>,limit:number) {
  const reader=stream.getReader();
  const chunks:Uint8Array[]=[];
  let length=0;
  try{
    while(true) {
      const {value,done}=await reader.read();
      if(done)break;
      length+=value.length;
      if(length>limit) {
        await reader.cancel().catch(()=>{});
        throw new InventoryError(tooLarge);
      }
      chunks.push(value);
    }
  }finally{reader.releaseLock()}
  const joined=new Uint8Array(length);
  let at=0;
  for(const chunk of chunks){joined.set(chunk,at);at+=chunk.length}
  return joined;
}

export async function makeFrames(backup:string):Promise<string[]> {
  ensure(typeof CompressionStream!=="undefined",unsupported);
  const blob=new Blob([backup]);
  ensure(blob.size<=MAX_TRANSFER,tooLarge);
  const packed=await bounded(blob.stream().pipeThrough(new CompressionStream("gzip")),CHARS*MAX_FRAMES*3/4);
  const text=toText(packed);
  const total=Math.ceil(text.length/CHARS);
  const set=await fingerprint(text,16);
  return Promise.all(Array.from({length:total},async(_,i)=>{
    const body=[PREFIX,set,i+1,total,text.slice(i*CHARS,(i+1)*CHARS)].join(".");
    return body+"."+await fingerprint(body,8);
  }));
}
const invalid="STOCKROOMの引き継ぎ用QRを映してください。";
async function parseFrame(value:string) {
  ensure(typeof value==="string" && value.length<=CHARS+90 && value.startsWith(PREFIX+"."),invalid);
  const match=/^STOCKROOM32\.1\.([0-9a-f]{32})\.([1-9]\d?)\.([1-9]\d?)\.([A-Za-z0-9_-]+)\.([0-9a-f]{16})$/.exec(value);
  ensure(match,broken);
  const [,set,index,count,chunk,hash]=match;
  const number=Number(index),total=Number(count);
  ensure(total<=MAX_FRAMES && number<=total && chunk.length<=CHARS && (number===total||chunk.length===CHARS),broken);
  ensure(await fingerprint(value.slice(0,-17),8)===hash,broken);
  return {set,number,total,chunk};
}

export type Progress={total:number;count:number;missing:number[]};
export class FrameCollector {
  private id="";
  private total=0;
  private parts=new Map<number,string>();
  progress():Progress {
    const missing=Array.from({length:this.total},(_,i)=>i+1).filter(n=>!this.parts.has(n));
    return {total:this.total,count:this.parts.size,missing};
  }
  async accept(raw:string,signal?:AbortSignal):Promise<"added"|"duplicate"|"complete"> {
    const {set,number,total,chunk}=await parseFrame(raw);
    signal?.throwIfAborted();
    ensure(!this.id||this.id===set&&total===this.total,"別のデータのQRです。最初に読み取ったセットの続きを映してください。");
    this.id=set;
    this.total=total;
    const prior=this.parts.get(number);
    if(prior!==undefined) {
      ensure(prior===chunk,broken);
      return "duplicate";
    }
    this.parts.set(number,chunk);
    return this.parts.size===total?"complete":"added";
  }
  async preview(now=Date.now()):Promise<Preview> {
    ensure(this.total>0&&this.parts.size===this.total,"まだ読み取っていないQRがあります。");
    ensure(typeof DecompressionStream!=="undefined",unsupported);
    const text=Array.from({length:this.total},(_,i)=>this.parts.get(i+1)).join("");
    ensure(await fingerprint(text,16)===this.id,broken);
    try{
      const stream=new Blob([fromText(text)]).stream().pipeThrough(new DecompressionStream("gzip"));
      const bytes=await bounded(stream,MAX_TRANSFER);
      const payload=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      const preview=await decodeBackup(payload,undefined,now);
      ensure(preview.source==="v32",broken);
      return preview;
    }catch(e){
      if(e instanceof InventoryError)throw e;
      throw new InventoryError(broken);
    }
  }
}
