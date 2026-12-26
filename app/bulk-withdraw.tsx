import { useRef, useState } from "react";
import { ListPlus, Plus, Trash2 } from "lucide-react";
import { Modal, Buttons, type Props } from "./ui";
import { parseWithdrawal, type BulkItem, type WithdrawalDraft } from "../lib/bulk-input.ts";
import { quantity as format } from "../lib/domain.ts";
export function BulkWithdraw({ items, data, busy, save }: Pick<Props,"data"|"busy"|"save"> & {items:BulkItem[]}) {
  const {movements,suppliers}=data;
  const [revision,setRevision]=useState(data.revision);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<WithdrawalDraft[]>([]);
  const [notice, setNotice] = useState("");
  const [historyLimit, setHistoryLimit] = useState(50);
  const saving=useRef(false);
  function changeOpen(value:boolean) {
    if(saving.current)return;
    if (value && !rows.length) setRevision(data.revision);
    setNotice("");
    setOpen(value);
  }
  function update(key:string, patch:Partial<WithdrawalDraft>) {  setRows(all=>all.map(r=>r.key===key?{...r,...patch,issue:""}:r)); }
  function addText() {
    const parsed=parseWithdrawal(text,items); if(!parsed.length){setNotice("品目名と数量を入力してください。");return;}
     setRows(r=>[...r,...parsed]); setText(""); setNotice("");
  }
  const totals=new Map<number,number>();
  rows.forEach(r=>{const item=items.find(i=>i.id===r.itemId);if(item)totals.set(item.id,(totals.get(item.id)||0)+r.cases*item.units_per_case+r.loose);});
  function error(row:WithdrawalDraft) {
    const item=items.find(i=>i.id===row.itemId);
    if(row.issue)return row.issue;
    if(!item)return "品目を選んでください。";
    if(!Number.isInteger(row.cases)||row.cases<0||row.cases>10000)return "ケース数は0〜10000の整数で入力してください。";
    if(!Number.isInteger(row.loose)||row.loose<0||row.loose>=item.units_per_case)return `バラは0〜${item.units_per_case-1}${item.unit_name}で入力してください。`;
    if(row.cases*item.units_per_case+row.loose<=0)return "数量を入力してください。";
    const total=totals.get(item.id)||0;
    if(total>1000000||Math.floor(total/item.units_per_case)>10000)return "同じ品目の合計数量が大きすぎます。";
    if(total>item.warehouse_units)return "在庫不足です。同じ品目の合計も確認してください。";
    return "";
  }
  const blocked=!rows.length||rows.some(r=>!!error(r))||totals.size>100||!!text.trim();
  async function submit() {
    if(blocked||busy||saving.current)return;
    saving.current=true;

    const entries=[...totals].map(([itemId,units])=>{const item=items.find(i=>i.id===itemId)!;return {itemId,cases:Math.floor(units/item.units_per_case),loose:units%item.units_per_case,perCase:item.units_per_case};});
    try { const ok=await save({action:"withdrawMany",entries},`${entries.length}品目をまとめて持ち出しました。`,revision);if(ok){setRows([]);setOpen(false);} }
    finally { saving.current=false; }
  }
  const example=items.slice(0,2).map((i,n)=>`${i.name}を${n+1}ケース`).join("、");
  return <>
    <button className="row-button strong" onClick={()=>changeOpen(true)}><ListPlus size={16}/>まとめて持ち出す</button>
    {open&&<Modal title="まとめて持ち出す" detail="品目と数量を入力し、一覧を確認してから確定します。" onClose={()=>changeOpen(false)} wide locked={busy}>
      {revision!==data.revision&&<div className="notice">在庫が変更されました。最新の入数と数量を確認してください。<button className="link" onClick={()=>setRevision(data.revision)}>最新の設定で続ける</button></div>}
      <div className="bulk-input">
        <label className="field">品目と数量<textarea rows={3} maxLength={4000} value={text} disabled={busy} onChange={e=>setText(e.target.value)} placeholder={example||"品目名を2ケース、別の品目を3個"}/></label>
        <p className="field-note">例：{example||"品目名を2ケース"}。何回かに分けて一覧へ追加できます。</p>
        {notice&&<p className="field-note" role="status">{notice}</p>}
        <button className="row-button" onClick={addText} disabled={busy||!text.trim()}><Plus size={16}/>確認一覧に追加</button>
      </div>
      <div className="bulk-review"><div className="bulk-review-heading"><strong>確認一覧（{rows.length}行）</strong><button className="subtle-button" disabled={busy} onClick={()=>{setRows(r=>[...r,{key:crypto.randomUUID(),inputName:"手入力",itemId:null,cases:0,loose:0,issue:""}]);}}>手入力で追加</button></div>
        {!rows.length&&<p className="field-note">まだ在庫は減りません。ここで品目・数量を確認してください。</p>}
        {rows.map(row=>{const item=items.find(i=>i.id===row.itemId);const problem=error(row);return <div className="bulk-review-row" key={row.key}>
          <label className="field bulk-item">品目<select disabled={busy} value={row.itemId??""} onChange={e=>update(row.key,{itemId:Number(e.target.value)||null})}><option value="">「{row.inputName}」の品目を選択</option>{items.map(i=><option value={i.id} key={i.id}>{i.name} · {suppliers.find(s=>s.id===i.supplier_id)?.name||"発注元未設定"}</option>)}</select></label>
          <label className="field">ケース<input disabled={busy} type="number" min={0} max={10000} value={Number.isFinite(row.cases)?row.cases:""} onChange={e=>update(row.key,{cases:e.target.valueAsNumber})}/></label>
          <label className="field">バラ（{item?.unit_name||"単位"}）<input disabled={busy} type="number" min={0} max={item?item.units_per_case-1:undefined} value={Number.isFinite(row.loose)?row.loose:""} onChange={e=>update(row.key,{loose:e.target.valueAsNumber})}/></label>
          <button className="subtle-button bulk-remove" disabled={busy} aria-label={`${row.inputName}の行を削除`} onClick={()=>{setRows(all=>all.filter(r=>r.key!==row.key));}}><Trash2 size={17}/></button>
          {item&&<p className="field-note bulk-row-detail">1ケース＝{item.units_per_case}{item.unit_name} · 現在 {format(item.warehouse_units,item.units_per_case,item.unit_name)}
            {!problem&&Number.isSafeInteger(totals.get(item.id))&&" · 持ち出し後 "+format(item.warehouse_units-totals.get(item.id)!,item.units_per_case,item.unit_name)}</p>}
          {problem&&<p className="bulk-row-error" role="alert">{problem}</p>}
        </div>;})}
      </div>
      {text.trim()&&rows.length>0&&<p className="field-note">未追加の入力があります。一覧へ追加するか、入力欄を空にしてください。</p>}
      {totals.size>100&&<p className="warning">1回につき100品目までです。2回に分けてください。</p>}
      <Buttons cancel={()=>changeOpen(false)} busy={busy}><button className="primary-button" disabled={busy||blocked||revision!==data.revision} onClick={()=>void submit()}>{busy?"記録中…":`${totals.size}品目をまとめて持ち出す`}</button></Buttons>
      <details className="bulk-history">
        <summary>最近の在庫変更履歴</summary>
        {movements.length?movements.slice(0,historyLimit).map(m=><div className="bulk-history-row" key={m.id}>
          <time>{new Date(m.created_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}</time>
          <strong>{m.item_name}</strong>
          <span>{({receive:"受取",withdraw:"持ち出し",withdrawMany:"持ち出し",setStock:"実数修正",restoreCompletion:"受取取消",undoReceipts:"受取取消",saveItem:"初期在庫"})[m.action]} {m.delta > 0 ? "＋" : "−"}{format(Math.abs(m.delta),m.units_per_case,m.unit_name)}
            {m.stock_after !== null && <small>変更後 {format(m.stock_after,m.units_per_case,m.unit_name)}</small>}
          </span>
        </div>):<p className="field-note">今後の受取・持ち出し・実数修正がここに表示されます。</p>}
        {movements.length>historyLimit&&<button className="link" onClick={()=>setHistoryLimit(n=>n+50)}>さらに表示</button>}
      </details>
    </Modal>}
  </>;
}
