import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {Dialog} from "radix-ui";
import {toast} from "sonner";
import {Janken} from "./janken";
import {Parcel} from "./hands";
import {zeroScore} from "../lib/janken.ts";
import "./janken.css";

type Scene="play"|"white"|"opening"|"stock"|"covered";
const Cover=createContext<null|(()=>void)>(null);

// Reserve this area in both the main toolbar and any open dialog. It never
// intercepts a tap on a product, quantity control, or close button.
export function CoverCorner(){
  const showWhite=useContext(Cover);
  return showWhite?<button type="button" className="jk-corner" aria-label="白い画面に戻る" onClick={showWhite}/>:null;
}

function White({resume,play}:{resume:()=>void;play:()=>void}) {
  const back=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{back.current?.focus({preventScroll:true})},[]);
  return <div className="jk-white">
    <button type="button" className="jk-back" ref={back} aria-label="じゃんけんに戻る" onClick={play}/>
    <button type="button" className="jk-corner" aria-label="右上を開く" onClick={resume}/>
  </div>;
}

export function Entrance({children}:{children:ReactNode}){
  const [scene,show]=useState<Scene>("play");
  const [entered,remember]=useState(false);
  const [score,setScore]=useState(zeroScore);
  const scroll=useRef(0);
  const cover=()=>{
    scroll.current=window.scrollY;
    window.dispatchEvent(new Event("stockroom:cover"));
    toast.dismiss();
    show("covered");
  };
  const open=()=>{
    if(scene==="covered"||window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      remember(true);
      show("stock");
    }else show("opening");
  };
  useEffect(()=>{
    if(scene!=="opening")return;
    const timer=window.setTimeout(()=>{remember(true);show("stock")},460);
    return ()=>window.clearTimeout(timer);
  },[scene]);
  useLayoutEffect(()=>{
    window.scrollTo({top:scene==="stock"?scroll.current:0,behavior:"instant"});
    const meta=document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute("content",scene==="play"||scene==="opening"?"#71d5ff":scene==="stock"?"#11283e":"#ffffff");
  },[scene]);

  const front=<>
    {scene==="play"&&<Janken score={score} setScore={setScore} onWhite={()=>{toast.dismiss();show("white")}}/>}
    {(scene==="white"||scene==="covered")&&<White play={()=>show("play")} resume={open}/>}
    {scene==="opening"&&<div className="jk-opening" role="status" aria-label="開いています"><Parcel/></div>}
  </>;
  // Leave the stack of inventory dialogs mounted in its original order. The
  // cover takes focus above them, then hands it back without closing a draft.
  return <div className="jk-entry" data-scene={scene}>
    {!entered?front:scene!=="stock"&&<Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Content className="jk-front" aria-describedby={undefined} onEscapeKeyDown={e=>e.preventDefault()}
          onOpenAutoFocus={e=>{e.preventDefault();(e.currentTarget as HTMLElement|null)?.focus({preventScroll:true})}}>
          <Dialog.Title hidden>じゃんけん</Dialog.Title>
          {front}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>}
    {entered&&<Cover.Provider value={cover}>
      <div className="jk-stock" hidden={scene!=="stock"}>
        <div id="stock-dialogs"/>
        {children}
      </div>
    </Cover.Provider>}
  </div>;
}
