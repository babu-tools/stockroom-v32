import { useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import {CoverCorner} from "./entrance";
import { Check, ChevronRight, Minus, Plus, X } from "lucide-react";
import { quantity, split, type Item, type State } from "../lib/domain.ts";
import type {Action} from "../lib/inventory.ts";

export type Page = "ホーム"|"発注リスト"|"到着待ち"|"倉庫在庫"|"品目設定";
export type Save = (action:Action, message?:string, revision?:number)=>Promise<State|null>;
export type Props = {data:State; save:Save; busy:boolean; filter:string; go:(page:Page,filter?:string)=>void};
export {matches,names,itemMatcher} from "../lib/item-search.ts";
export const localTime=(iso:string)=>new Date(iso).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
export const amount=(i:Item,units=i.warehouse_units)=>quantity(units,i.units_per_case,i.unit_name);
export const shortDate=(d:string)=>new Date(d+"T00:00:00+09:00").toLocaleDateString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",weekday:"short"});
export function isInstalled(){
  return window.matchMedia("(display-mode: standalone)").matches ||
    !!(navigator as Navigator & {standalone?:boolean}).standalone;
}
export function InstallTip(){
  if(isInstalled())return null;
  return <div className="install-tip">
    <strong>先にホーム画面に追加してください</strong>
    <span>iPhoneはSafariの共有、AndroidはChromeのメニューから追加します。ブラウザとは保存先が分かれることがあります。追加したアイコンを開いてから登録・移行してください。</span>
  </div>;
}
export function Modal({title,detail,onClose,children,wide=false,locked=false}:{title:string;detail?:string;onClose:()=>void;children:ReactNode;wide?:boolean;locked?:boolean}){
  const host=typeof document!=="undefined"?document.getElementById("stock-dialogs"):null;
  return <Dialog.Root open onOpenChange={v=>{if(!v&&!locked)onClose()}}><Dialog.Portal container={host}>
    <Dialog.Overlay className="shade"/>
    <Dialog.Content className="sheet-frame" {...(!detail?{"aria-describedby":undefined}:{})} onOpenAutoFocus={e=>{
      e.preventDefault();
      (e.currentTarget as HTMLElement | null)?.focus();
    }} onPointerDownOutside={e=>e.preventDefault()}>
      <CoverCorner/>
      <div className={"sheet"+(wide?" wide":"")}>
      <div className="sheet-title"><Dialog.Title>{title}</Dialog.Title><Dialog.Close className="icon" disabled={locked} aria-label="閉じる"><X/></Dialog.Close></div>
      {detail&&<Dialog.Description className="detail">{detail}</Dialog.Description>}
      {children}
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>
}
export function Buttons({cancel,children,busy=false}:{cancel:()=>void;children:ReactNode;busy?:boolean}){
  return <div className="buttons"><button className="secondary" type="button" disabled={busy} onClick={cancel}>戻る</button>{children}</div>;
}
export function Confirm({title,children,yes,busy,danger=false,onConfirm,cancel}:{title:string;children:ReactNode;yes:string;busy:boolean;danger?:boolean;onConfirm:()=>void;cancel:()=>void}){
  return <Modal title={title} onClose={cancel} locked={busy}>
    {children}
    <Buttons cancel={cancel} busy={busy}><button disabled={busy} className={danger?"destructive":"primary"} onClick={onConfirm}>{yes}</button></Buttons>
  </Modal>;
}
export function Heading({title,count,children}:{title:string;count?:number;children?:ReactNode}) {
  return <div className="panel-heading"><h2>{title}{count!==undefined&&<span className="count">{count}</span>}</h2>{children}</div>;
}
export function Empty({children}:{children:ReactNode}) {return <p className="empty">{children}</p>}
export function CheckField({value,label,change,disabled=false}:{value:boolean;label:string;change:(v:boolean)=>void;disabled?:boolean}){
  return <label className="toggle"><input type="checkbox" aria-label={label} checked={value} onChange={e=>change(e.target.checked)} disabled={disabled}/><Check size={16}/></label>
}
export function NumberBox({value,onChange,label,min=0,max=Number.MAX_SAFE_INTEGER,disabled=false}:{value:number;onChange:(n:number)=>void;label:string;min?:number;max?:number;disabled?:boolean}){
  return <input type="number" inputMode="numeric" min={min} max={max} step={1} required aria-label={label} value={Number.isFinite(value)?value:""} disabled={disabled}
    onChange={e=>onChange(e.target.value===""?NaN:e.target.valueAsNumber)} />;
}
export function Counter({value,change,label,max,min=0,disabled=false}:{value:number;change:(x:number)=>void;label:string;max:number;min?:number;disabled?:boolean}) {
  return <div className="stepper">
    <button type="button" disabled={disabled||value<=min} aria-label={label+"を減らす"} onClick={()=>change(Math.max(min,(value||0)-1))}><Minus size={16}/></button>
    <NumberBox label={label} min={min} max={max} value={value} onChange={change} disabled={disabled}/>
    <button type="button" disabled={disabled||value>=max} aria-label={label+"を増やす"} onClick={()=>change((value||0)+1)}><Plus size={16}/></button>
  </div>;
}
export function QuantityFields({per,unit,value,change,label="",max=Number.MAX_SAFE_INTEGER,disabled=false}:{
  per:number;unit:string;value:{cases:number;loose:number};change:(q:{cases:number;loose:number})=>void;label?:string;max?:number;disabled?:boolean
}){
  return <div className="quantities">
    <div className="field">{per>1?"ケース":unit}
      <Counter value={value.cases} label={label+(per>1?"ケース":unit)} change={cases=>change({...value,cases})} max={Math.max(0,Math.floor((max-(value.loose||0))/per))} disabled={disabled}/>
    </div>
    {per>1&&<div className="field">バラ（{unit}）
      <Counter value={value.loose} label={label+"バラ"} change={loose=>change({...value,loose})} max={Math.max(0,Math.min(per-1,max-(value.cases||0)*per))} disabled={disabled}/>
    </div>}
  </div>;
}
export function QuantityDialog({title,name,initial,per,unit,max,allowZero,notice,submit,busy,save,close,restored,remember,stockBefore,selected=true}:{
  title:string;name:string;initial:number;per:number;unit:string;max:number;allowZero?:boolean;notice?:string;submit:string;busy:boolean;
  save:(q:number)=>Promise<unknown>;close:()=>void;
  restored?:{cases:number;loose:number};remember?:(q:{cases:number;loose:number})=>void;
  stockBefore?:number;selected?:boolean;
}){
  const [value,set]=useState(()=>restored??split(initial,per));
  const units=value.cases*per+value.loose;
  const valid=Number.isInteger(value.cases)&&Number.isInteger(value.loose)&&value.cases>=0&&value.loose>=0&&value.loose<per&&Number.isSafeInteger(units)&&units<=max&&(allowZero||units>0);
  return <Modal title={title} detail={name+"　1ケース＝"+per+unit} onClose={close} locked={busy}>
    <form onSubmit={async e=>{e.preventDefault();if(valid && await save(units))close()}}>
      {notice&&<p className="note">{notice}</p>}
      {restored&&<p className="note">入力途中の数量です。内容を確認してから保存してください。</p>}
      <QuantityFields per={per} unit={unit} value={value} change={q=>{set(q);remember?.(q)}} max={max} disabled={busy}/>
      <p className={valid?"fine":"warning"} aria-live="polite">{valid?"合計 "+units+unit:"数量を確認してください。"}
        {valid&&stockBefore!==undefined&&<b>　{!selected&&"選択時の"}入荷後 {stockBefore+units}{unit}</b>}</p>
      <Buttons cancel={close} busy={busy}><button className="primary" disabled={!valid||busy}>{submit}</button></Buttons>
    </form>
  </Modal>;
}
export function More({children,onClick}:{children:ReactNode;onClick:()=>void}){
  return <button className="link" onClick={onClick}>{children}<ChevronRight size={15}/></button>;
}
