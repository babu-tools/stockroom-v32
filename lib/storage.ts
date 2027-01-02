import { checked, CONFLICT, DAY, ensure, initial, InventoryError, prune, type State } from "./domain.ts";
import { transition, type Action } from "./inventory.ts";
import {storageKey} from "./namespace.ts";

export type Snapshot={data:State; undoUntil:number|null};
type Recovery={until:number;data:State};
type Operation={type:"read"} | {type:"change"; expected:number; action:Action} |
  {type:"replace";expected:number;data:State} | {type:"undoReplace";expected:number};
export const STORE="snapshots";

function open(name:string) {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(new InventoryError("別の画面を閉じ、もう一度開いてください。"));
    req.onsuccess=()=>resolve(req.result);
  });
}
export function storageError(e:unknown) {
  if(e instanceof InventoryError) return e.message;
  if(e instanceof DOMException && e.name==="QuotaExceededError") return "容量不足のため保存できません。端末の空き容量を増やしてください。";
  return "端末の保存領域にアクセスできません。通常のブラウザで開き、空き容量・サイトの保存設定を確認してください。";
}

// Each tab reads the latest snapshot *inside* the serialized read/write transaction.
// Promise resolution is tied to transaction completion, never a single put().
export function createStore(name=storageKey("stockroom-device"), clock=Date.now) {
  async function transaction(op:Operation):Promise<Snapshot> {
    const db=await open(name);
    try {
      return await new Promise<Snapshot>((resolve,reject)=>{
        const tx=db.transaction(STORE,"readwrite");
        const table=tx.objectStore(STORE);
        const current=table.get("current");
        const recovery=table.get("before-restore");
        let output:Snapshot;
        let failure:unknown;
        tx.onabort=()=>reject(failure??tx.error);
        tx.oncomplete=()=>resolve(output);
        // Both gets were queued at once; their callbacks run in request order.
        recovery.onsuccess=()=>{
          try {
            const now=clock();
            const old=current.result===undefined?initial(now):checked(current.result);
            let data=prune(old,now);
            let previous=recovery.result as Recovery|undefined;
            if(previous && previous.until<=now) {
              table.delete("before-restore"); previous=undefined;
            }
            if(op.type!=="read") ensure(old.revision===op.expected,CONFLICT);
            if(op.type==="change") {
              data=transition(data,op.action,op.expected,now);
            } else if(op.type==="replace") {
              previous={until:now+DAY,data};
              table.put(previous,"before-restore");
              data={...prune(checked(op.data),now),revision:old.revision+1};
            } else if(op.type==="undoReplace") {
              ensure(previous,"復元を戻せる期間を過ぎています。");
              data={...prune(checked(previous.data),now),revision:old.revision+1};
              table.delete("before-restore"); previous=undefined;
            } else if(data!==old) {
              data.revision++;
            }
            if (previous && op.type!=="replace") {
              const clean=prune(checked(previous.data),now);
              if(clean!==previous.data) table.put({...previous,data:clean},"before-restore");
            }
            if (data!==old || current.result===undefined) table.put(data,"current");
            output={data,undoUntil:previous?.until??null};
          } catch(e) { failure=e; tx.abort(); }
        };
      });
    } finally { db.close(); }
  }
  return {
    load:()=>transaction({type:"read"}),
    act:(action:Action,expected:number)=>transaction({type:"change",action,expected}),
    restore:(data:State,expected:number)=>transaction({type:"replace",expected,data}),
    undoRestore:(expected:number)=>transaction({type:"undoReplace",expected})
  };
}
export const store=createStore();
