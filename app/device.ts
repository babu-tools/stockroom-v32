import {useCallback, useEffect, useRef, useState} from "react";
import {toast} from "sonner";
import {store, storageError, type Snapshot} from "../lib/storage.ts";
import {type State} from "../lib/domain.ts";
import {type Save} from "./ui";
import {storageKey} from "../lib/namespace.ts";
import {createStorageProtection,type ProtectionState} from "../lib/storage-protection.ts";

// Prepare offline play and check for updates even before opening the inventory.
export function useOffline() {
  const [ready,offline]=useState(false);
  useEffect(()=>{
    const listeners=new AbortController();
    if("serviceWorker" in navigator && import.meta.env.PROD) {
      const signal=listeners.signal;
      const notify=()=>toast.info("更新があります。アプリをすべて閉じ、もう一度開くと反映されます。",
        {id:"app-update",className:"app-update",duration:7500,closeButton:true});
      // An existing offline shell can be ready even if the update check has no network.
      void navigator.serviceWorker.ready.then(()=>{if(!signal.aborted)offline(true)}).catch(()=>{});
      void navigator.serviceWorker.register("./sw.js",{scope:"./",updateViaCache:"none"})
        .then(reg=>{
          if(signal.aborted)return;
          if(reg.waiting&&reg.active)notify();
          const watch=()=>{
            const worker=reg.installing;
            if(!worker||!reg.active)return;
            worker.addEventListener("statechange",()=>{
              if(worker.state==="installed")notify();
            },{signal});
          };
          reg.addEventListener("updatefound",watch,{signal});
          watch();
        }).catch(()=>{/* Keep using an existing worker offline, if available. */});
    }
    return ()=>listeners.abort();
  },[]);
  return ready;
}

export function useDevice() {
  const [snapshot,set]=useState<Snapshot|null>(null);
  const [protectionState,setProtectionState]=useState<ProtectionState>("checking");
  const [protection]=useState(()=>createStorageProtection(setProtectionState));
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const generation=useRef(0);
  const channel=useRef<BroadcastChannel|null>(null);
  const [day,tick]=useState(Date.now());
  const missedRefresh=useRef(false);
  const refresh=useCallback(async()=>{
    if(saving.current){missedRefresh.current=true;return}
    missedRefresh.current=false;
    const token=++generation.current;
    try {
      const result=await store.load();
      if(token!==generation.current)return;
      set(result);setError("");tick(Date.now());
    }catch(e){if(token===generation.current)setError(storageError(e))}
  },[]);
  useEffect(()=>{
    void refresh();
    void protection.check();
    const updateWhenIdle=()=>{
      if(document.querySelector('#stock-dialogs [role="dialog"]'))missedRefresh.current=true;
      else void refresh();
    };
    try{
      if("BroadcastChannel" in window) {
        channel.current=new BroadcastChannel(storageKey("stockroom-refresh"));
        channel.current.onmessage=updateWhenIdle;
      }
    }catch{/* Some browsers disable cross-tab messages. Storage still checks every revision. */}
    const observer=new MutationObserver(()=>{
      if(missedRefresh.current&&!saving.current)updateWhenIdle();
    });
    observer.observe(document.getElementById("stock-dialogs")??document.body,{childList:true});
    const wake=()=>{
      if(document.visibilityState==="visible"){
        tick(Date.now());
        updateWhenIdle();
      }
    };
    const resume=()=>{
      if(document.visibilityState==="visible")void protection.check();
      wake();
    };
    window.addEventListener("pageshow",resume);
    document.addEventListener("visibilitychange",resume);
    const timer=setInterval(wake,5*60000);
    const update=setInterval(()=>tick(Date.now()),30000);
    return ()=>{
      window.removeEventListener("pageshow",resume);
      document.removeEventListener("visibilitychange",resume);
      clearInterval(timer);clearInterval(update);observer.disconnect();channel.current?.close();channel.current=null;
    };
  },[refresh,protection]);

  const write=useCallback(async(fn:()=>Promise<Snapshot>,message?:string)=>{
    if(saving.current)return null;
    saving.current=true;
    setBusy(true);generation.current++;
    protection.onSave();
    try{
      const result=await fn();
      set(result);setError("");
      try{channel.current?.postMessage("changed")}catch{/* A notification failure cannot undo a committed write. */}
      if(message)toast.success(message);
      return result.data;
    }catch(e){
      toast.error(storageError(e),{duration:6000,closeButton:true});
      saving.current=false;
      void refresh();
      return null;
    }finally{
      saving.current=false;setBusy(false);
      if(missedRefresh.current&&!document.querySelector('#stock-dialogs [role="dialog"]'))void refresh();
    }
  },[refresh,protection]);
  const revision=snapshot?.data.revision??-1;
  const save:Save=(action,message,expected=revision)=>write(()=>store.act(action,expected),message);
  const restore=async(data:State|null,rev:number)=>!!(await write(()=>data?store.restore(data,rev):store.undoRestore(rev),
    data?"この端末にデータを復元しました。":"復元前のデータに戻しました。"));
  return {snapshot,busy,save,restore,refresh,error,day,protection,protectionState};
}
