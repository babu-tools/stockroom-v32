import {useState} from "react";
import {Check, History, MessageSquareText, Pin, Plus, Undo2} from "lucide-react";
import {NOTE_LIMIT, type HandoffNote} from "../lib/domain.ts";
import {Buttons, localTime, Modal, type Props} from "./ui";

type BoardProps=Pick<Props,"data"|"busy"|"save">;
const labels={normal:"通常",important:"重要",pinned:"固定"};
type Kind=HandoffNote["kind"];
const kinds:Kind[]=["normal","important","pinned"];

function MemoBody({body}:{body:string}){
  const [expanded,toggle]=useState(false);
  const lines=body.split(/\r?\n/);
  const preview=Array.from(lines.slice(0,3).join("\n")).slice(0,80).join("");
  if(lines.length<=3 && preview===body)return <p>{body}</p>;
  return <>
    <p>{expanded?body:preview+"…"}</p>
    <button className="link" aria-expanded={expanded} onClick={()=>toggle(!expanded)}>
      {expanded?"折りたたむ":"続きを読む"}
    </button>
  </>;
}

function Editor({note,busy,save,data,close}:BoardProps & {note?:HandoffNote;close:()=>void}){
  const [revision]=useState(data.revision);
  const [kind,setKind]=useState<Kind>(note?.kind??"normal");
  const [body,setBody]=useState(note?.body??"");
  return <Modal title={note?"引き継ぎメモを編集":"引き継ぎメモを追加"} onClose={close} locked={busy}>
    <form className="memo-form" onSubmit={async e=>{
      e.preventDefault();
      if(!busy && body.trim() && await save({action:"note",id:note?.id,kind,body},"メモを保存しました。",revision))close();
    }}>
      <div className="choices" role="group" aria-label="メモの種類">
        {kinds.map(k=><button key={k} className={"chip "+k} type="button" aria-pressed={k===kind}
          disabled={busy} onClick={()=>setKind(k)}>{labels[k]}</button>)}
      </div>
      <p className="fine">{kind==="pinned"?"固定メモに残ります。編集で「通常」か「重要」に変えると固定を解除できます。":kind==="important"?"通常のメモより上に表示します。":"連絡、お願い、申し送りを自由に書けます。"}</p>
      <label className="field">内容
        <textarea required maxLength={NOTE_LIMIT} disabled={busy} value={body} onChange={e=>setBody(e.target.value)}
          placeholder="例　明日の納品は15時ごろです。"/>
      </label>
      <div className="sub">{body.length} / {NOTE_LIMIT}</div>
      <Buttons busy={busy} cancel={close}><button type="submit" className="primary" disabled={busy||!body.trim()}>{note?"保存する":"登録する"}</button></Buttons>
    </form>
  </Modal>
}

export function HandoffBoard(props:BoardProps){
  const {data,busy,save}=props;
  const [edit,setEdit]=useState<HandoffNote|"new"|null>(null);
  const [all,setAll]=useState(false);
  const [pins,setPins]=useState(false);
  const [history,setHistory]=useState(false);
  const active=data.notes.filter(n=>!n.completed_at);
  const pinned=active.filter(n=>n.kind==="pinned").reverse();
  const pending=active.filter(n=>n.kind!=="pinned").sort((a,b)=>
    Number(b.kind==="important")-Number(a.kind==="important")||b.id-a.id);
  const done=data.notes.filter(n=>n.completed_at).sort((a,b)=>Date.parse(b.completed_at!)-Date.parse(a.completed_at!));
  function row(n:HandoffNote){
    return <article key={n.id} className={"memo-row "+n.kind}>
      <div className="memo-meta">
        <span>{labels[n.kind]}</span><time dateTime={n.created_at}>{localTime(n.created_at)}</time>
      </div>
      <MemoBody body={n.body}/>
      <div className="memo-actions">
        {n.completed_at?<><small>完了 {localTime(n.completed_at)}</small>
          <button className="link" disabled={busy} onClick={async()=>{
            if(await save({action:"restoreNote",id:n.id},"メモを戻しました。")){setHistory(false);setAll(true)}
          }}><Undo2 size={15}/>元に戻す</button></>:<>
          <button className="link" disabled={busy} onClick={()=>setEdit(n)}>編集</button>
          {n.kind==="pinned"?<button className="link" disabled={busy} onClick={async()=>{
            if(await save({action:"note",id:n.id,kind:"normal",body:n.body},"通常のメモに戻しました。"))setAll(true);
          }}>固定を解除</button>:<button className="link" disabled={busy}
            onClick={()=>save({action:"finishNote",id:n.id},"完了履歴に移しました。")}><Check size={16}/>完了</button>}
        </>}
      </div>
    </article>
  }
  return <section className="panel memo-board" aria-label="引き継ぎメモ">
    <div className="memo-head">
      <MessageSquareText size={19}/><h2>引き継ぎメモ</h2>
      {!!pending.length&&<b>{pending.length}件</b>}
      <button className="link" disabled={busy} onClick={()=>setEdit("new")}><Plus size={17}/>新規</button>
    </div>
    {(all?pending:pending.slice(0,3)).map(row)}
    {pending.length>3&&<button className="link stretch" aria-expanded={all} onClick={()=>setAll(!all)}>
      {all?"3件に戻す":"すべて見る（"+pending.length+"件）"}</button>}
    {(!!pinned.length||!!done.length)&&<div className="memo-foot">
      {!!pinned.length&&<button className="link" aria-expanded={pins} onClick={()=>setPins(!pins)}>
        <Pin size={15}/>{pins?"固定メモを閉じる":"固定メモ "+pinned.length+"件"}</button>}
      {!!done.length&&<button className="link" onClick={()=>setHistory(true)}><History size={15}/>完了履歴</button>}
    </div>}
    {pins&&pinned.map(row)}
    {history&&<Modal title="完了履歴" detail="完了したメモを引き継ぎ欄に戻せます。" locked={busy} onClose={()=>setHistory(false)}>
      {done.length?done.map(row):<p>完了したメモはありません。</p>}
    </Modal>}
    {edit&&<Editor {...props} note={edit==="new"?undefined:edit} close={()=>setEdit(null)}/>}
  </section>
}
