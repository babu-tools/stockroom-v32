import {useState, type ChangeEvent} from "react";
import {ArchiveRestore, Download, FileCheck2, ScanQrCode, Share2, Shield, ShieldCheck} from "lucide-react";
import type {ProtectionState} from "../lib/storage-protection.ts";
import {InventoryError, supplierName, type State} from "../lib/domain.ts";
import {backupDue,decodeBackup,encodeBackup,MAX_FILE,type Preview} from "../lib/backup.ts";
import {Buttons, Confirm, Modal, localTime, type Props, isInstalled, InstallTip} from "./ui";
import {QrImport} from "./qr-import";

export const backupLabel=(s:State)=>s.backup_at?"バックアップ保存済み":"バックアップ未保存";
function Counts({data:s}:{data:State}) {
  return <div className="counts">
    <div><b>{s.items.filter(i=>i.active).length}</b>登録品目</div>
    <div><b>{s.lines.filter(l=>l.status==="draft").length}</b>下書き</div>
    <div><b>{s.lines.filter(l=>l.status==="sent").length}</b>到着待ち品目</div>
  </div>
}

const protectionCopy:Record<ProtectionState,[string,string,string?]>={
  checking:["確認中","このブラウザの保護状態を確認しています。"],
  protected:["保護済み","容量不足による自動削除を防ぎます。サイトデータを手動で消すと在庫も消えるため、バックアップも残してください。"],
  unprotected:["未保護","空き容量が少ないときにブラウザが在庫を消さないよう、保護を申請できます。","保護を申請"],
  requesting:["申請中","ブラウザの回答を待っています。このまま在庫を保存できます。"],
  declined:["未保護","今回はブラウザが許可しませんでした。在庫の保存は続けられます。時間をおいて再申請してください。","保護を再申請"],
  unsupported:["非対応","このブラウザでは保護を申請できません。端末の外にもバックアップを保存してください。"],
  unknown:["確認できません","このブラウザの保護状態を確認できませんでした。バックアップも残してください。","保護を申請"],
  failed:["申請できません","保護の申請に失敗しました。在庫の保存には影響しません。時間をおいて再申請してください。","保護を再申請"]
};
type ProtectionProps={protectionState:ProtectionState;requestProtection:()=>void};
export function StorageProtection({protectionState,requestProtection}:ProtectionProps){
  const [label,detail,action]=protectionCopy[protectionState];
  const Icon=protectionState==="protected"?ShieldCheck:Shield;
  return <section className="storage-guard" data-state={protectionState} aria-label="自動削除対策">
    <div role="status" aria-atomic="true">
      <div className="guard-heading"><Icon size={19} aria-hidden="true"/><h3>自動削除対策</h3><strong>{label}</strong></div>
      <p className="fine">{detail}</p>
    </div>
    {action&&<button type="button" className="secondary stretch" onClick={requestProtection}>{action}</button>}
  </section>
}

type FileInfo={file:File;at:string;rev:number};
export function DataTools({data,save,busy,until,restore,close,ready,protectionState,requestProtection}:Props & ProtectionProps & {
  until:number|null;restore:(s:State|null,rev:number)=>Promise<boolean>;close:()=>void;ready:boolean
}){
  const [file,setFile]=useState<FileInfo|null>(null);
  const [sent,mark]=useState(false);
  const [load,loading]=useState(false);
  const [error,fail]=useState("");
  const [input,setInput]=useState("");
  const [log,setLog]=useState("");
  const [preview,setPreview]=useState<(Preview&{rev:number})|null>(null);
  const [qrRevision,scan]=useState<number|null>(null);
  const [confirm,ask]=useState<"restore"|number|null>(null);
  const locked=load||busy;
  function report(e:unknown){
    fail(e instanceof InventoryError ? e.message:"ファイルを扱えませんでした。ファイルの種類・空き容量・ブラウザの設定を確認してください。");
  }
  async function prepare(){
    fail("");loading(true);
    try{
      const result=await encodeBackup(data);
      setFile({file:new File([result.text],result.filename,{type:"application/json"}),at:result.savedAt,rev:data.revision});
      mark(false);
    }catch(e){report(e)}finally{loading(false)}
  }
  function download(){
    if(!file)return;
    try{
      const a=document.createElement("a");
      a.href=URL.createObjectURL(file.file);a.download=file.file.name;
      document.body.appendChild(a);a.click();a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      mark(true);
    }catch(e){report(e)}
  }
  async function share(){
    if(!file)return;
    try{await navigator.share({files:[file.file]});mark(true)}
    catch(e){if(!(e instanceof DOMException&&e.name==="AbortError"))report(e)}
  }
  async function read(e:ChangeEvent<HTMLInputElement>,legacy=false){
    const file=e.currentTarget.files?.[0];
    if(!file)return;
    e.currentTarget.value="";
    fail("");loading(true);setPreview(null);
    if(legacy)setLog("");
    else{
      if(input)setLog("");
      setInput("");
    }
    try{
      if (file.size>MAX_FILE)throw new InventoryError("32MB以内のJSONファイルを選んでください。");
      const text=await file.text();
      if(!text.trim())throw new InventoryError("空のファイルです。");
      if (legacy)setLog(text);else setInput(text);
    }catch(e){report(e)}finally{loading(false)}
  }
  async function check(){
    loading(true);fail("");
    try {setPreview({...await decodeBackup(input,log),rev:data.revision})}
    catch(e){report(e)}finally{loading(false)}
  }
  const alert=<p className="warning" role="alert">{error}</p>;
  return <Modal title="データ管理" onClose={close} locked={locked} wide>
    <p className="detail">保存先はこの端末の{isInstalled()?"ホーム画面版":"ブラウザ版"}です。別のスマホやブラウザとは同期しません。</p>
    {!data.items.length&&<InstallTip/>}
    <Counts data={data}/>
    <p className={backupDue(data)?"warning":"fine"}>{backupLabel(data)}　・　{ready?"オフライン利用可能":"オフライン準備中"}</p>
    <StorageProtection protectionState={protectionState} requestProtection={requestProtection}/>
    <div className="block">
      <h3>QRで引き継ぐ</h3>
      <p className="fine">別の画面に表示した引き継ぎ用QRをカメラで読み取ります。復元を確定するまで在庫は変わりません。</p>
      <button className={(data.items.length?"secondary":"primary")+" stretch"} disabled={locked}
        onClick={()=>{fail("");scan(data.revision)}}><ScanQrCode size={19}/>QRコードを読み取る</button>
    </div>
    <div className="block">
      <h3>バックアップを保存</h3>
      <p className="fine">端末の故障やサイトデータの消去に備え、週に1度、端末外にも保存してください。ファイルには在庫、単価、引き継ぎメモ、送信先が含まれます。共有先にご注意ください。</p>
      <button className="primary stretch" disabled={locked} onClick={prepare}><Download size={17}/>バックアップを作成</button>
    </div>
    <div className="block">
      <h3>バックアップの復元・旧版からの移行</h3>
      {!isInstalled()&&data.items.length>0&&<div className="install-tip">ホーム画面版へ移す場合は、ここでバックアップを保存し、追加したアイコンから開いた画面で復元してください。</div>}
      <p className="fine">ファイルを読み込んで内容を確認してから復元します。確認前にデータは変わりません。</p>
      <label className="field">バックアップまたはv31の在庫ファイル<input type="file" accept=".json,.txt,application/json,text/plain" disabled={locked} onChange={e=>read(e)}/></label>
      {input&&<p className="fine">ファイルまたはテキストを読み込みました。<button type="button" className="link" onClick={()=>{setInput("");setLog("");fail("")}}>選び直す</button></p>}
      <details className="guide">
        <summary>v31からの移行手順・貼り付け</summary>
        <p>旧版のURL末尾に /api を付けて開き、表示されるJSONをファイルに保存するか、全文を下の欄に貼り付けます。旧版のアプリは変更されません。</p>
        <label className="field">旧版のJSON<textarea rows={3} value={input} spellCheck={false} autoCorrect="off" onChange={e=>{setInput(e.target.value);fail("")}}/></label>
        <p>任意で旧版の /api/withdrawals にある在庫変更履歴も一緒に移せます。旧版が返す最新100件までです。</p>
        <label className="field">旧版の在庫変更履歴（任意）<input type="file" disabled={locked} accept=".json,.txt,application/json,text/plain" onChange={e=>read(e,true)}/></label>
        <textarea aria-label="在庫変更履歴のJSON" placeholder="履歴のJSONを貼り付け" rows={2} value={log} spellCheck={false} autoCorrect="off" onChange={e=>setLog(e.target.value)}/>
      </details>
      {log&&<p className="fine">旧版の変更履歴も選択中です。<button className="link" onClick={()=>setLog("")}>外す</button></p>}
      {error&&alert}
      <button className="secondary stretch" onClick={check} disabled={!input.trim()||locked}><FileCheck2 size={17}/>復元する内容を確認</button>
    </div>
    {until&&<div className="block"><h3>直前の復元を取り消す</h3>
      <p className="fine">{localTime(new Date(until).toISOString())}まで復元直前の状態に戻せます。</p>
      <button className="link" disabled={locked} onClick={()=>ask(data.revision)}><ArchiveRestore size={15}/>復元前に戻す</button>
    </div>}
    {file&&<Modal title="ファイルを保存" onClose={()=>setFile(null)} locked={locked}>
      <button className="primary stretch" disabled={locked} onClick={download}><Download size={17}/>端末にダウンロード</button>
      {navigator.canShare?.({files:[file.file]})&&<button className="secondary stretch" disabled={locked} onClick={share}><Share2 size={17}/>共有・ドライブに保存</button>}
      {error&&alert}
      {sent&&<><p className="note">保存先にファイルがあることを確認してください。キャンセルした場合は「戻る」を押してください。</p>
        <Buttons busy={locked} cancel={()=>setFile(null)}><button className="primary" disabled={locked} onClick={async()=>{
          if(await save({action:"backupConfirmed",at:file.at},"バックアップの保存を確認しました。",file.rev))setFile(null)
        }}>保存を確認した</button></Buttons></>}
    </Modal>}
    {qrRevision!==null&&<QrImport close={()=>scan(null)} review={result=>{
      setInput("");setLog("");setPreview({...result,rev:qrRevision});scan(null);
    }}/>}
    {preview&&<Modal title={preview.source+" の復元内容"} onClose={()=>setPreview(null)} locked={locked}>
      <Counts data={preview.data}/>
      <p className="fine">発注元 {preview.data.suppliers.length}件　完了 {preview.data.lines.filter(l=>l.status==="closed").length}品目　変更履歴 {preview.data.movements.length}件　引き継ぎメモ {preview.data.notes.length}件（完了分を含む）</p>
      <p className="fine">共通税率 {preview.data.tax_rate}%　単価登録済み {preview.data.items.filter(i=>i.active&&i.price).length}品目</p>
      <details className="guide"><summary>品目と在庫を確認</summary>
        {preview.data.items.filter(i=>i.active).map(i=><p key={i.id}>{i.name}（{supplierName(preview.data,i.supplier_id)}）　{i.kind==="store"?"店舗のみ":i.warehouse_units+i.unit_name}</p>)}
      </details>
      {preview.warnings.map(w=><p key={w} className="warning">{w}</p>)}
      {!!(data.items.length||data.suppliers.length||data.notes.length||data.recipient)&&<p className="warning">復元するとこの端末の在庫、引き継ぎメモ、設定がすべて置き換わります。今の内容も残す場合は、先にバックアップを保存してください。</p>}
      <Buttons cancel={()=>setPreview(null)} busy={locked}><button className="primary" disabled={locked} onClick={()=>ask("restore")}>復元に進む</button></Buttons>
    </Modal>}
    {confirm!==null&&<Confirm title={confirm==="restore"?"この端末のデータを置き換えますか？":"復元前に戻しますか？"} danger busy={locked} cancel={()=>ask(null)}
      yes={confirm==="restore"?"置き換えて復元":"復元前に戻す"} onConfirm={async()=>{
        const ok=confirm==="restore"?await restore(preview!.data,preview!.rev):await restore(null,confirm);
        ask(null);
        if(ok)close();
      }}>
      <p>{confirm==="restore"?"現在の内容すべてを読み込んだデータに置き換えます。復元直前の状態は24時間、1回分だけ残ります。以前の復元用データは置き換わります。":"復元後に行った変更はすべて失われます。元に戻す前に、必要なデータをバックアップしてください。"}</p>
    </Confirm>}
  </Modal>
}
