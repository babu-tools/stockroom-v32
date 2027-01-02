import {useState} from "react";
import { Check, Clock3, History, PackageCheck, Trash2, Undo2 } from "lucide-react";
import { type Line, type State, type Schedule, type OrderEvent, lineQty, remaining, jstDate, split, DAY, quantity } from "../lib/domain.ts";
import { undoProblem, type Receipt } from "../lib/inventory.ts";
import { deliveries, type Delivery } from "../lib/orders.ts";
import { Buttons, CheckField, Confirm, Empty, Heading, localTime, matches, Modal, type Props, QuantityFields, shortDate } from "./ui";
import {DatePicker, Forecast} from "./orders";

export function dueLabel(d:string) {
  const day=jstDate();
  if(d<day) return "目安を過ぎました";
  if(d===day) return "本日";
  if(d===jstDate(Date.now()+DAY)) return "明日";
  return shortDate(d);
}
export function windowLabel(g:Delivery) {
  return g.start ? g.start+"〜"+g.end:"時間指定なし";
}
type Change={hold:boolean; adjust:boolean; cases:number;loose:number;cancel:boolean};
function ReceiptReview({group,revision,close,busy,save}:Props&{group:Delivery;revision:number;close:()=>void}) {
  const [changes,set]=useState<Record<number,Change>>(()=>Object.fromEntries(group.lines.map(l=>[
    l.id,{hold:false,adjust:false,cancel:false,...split(remaining(l),l.units_per_case)}
  ])));
  function put(id:number,patch:Partial<Change>){
    set(current=>({...current,[id]:{...current[id],...patch}}));
  }
  const entries:Receipt[]=[];
  let valid=true;
  let cancellations=0,held=0;
  for(const l of group.lines) {
    const v=changes[l.id],left=remaining(l);
    if(v.hold){held++;continue}
    const n=v.cases*l.units_per_case+v.loose;
    if(!Number.isInteger(v.cases)||!Number.isInteger(v.loose)||v.cases<0||v.loose<0||v.loose>=l.units_per_case||n>left||(!n&&!v.cancel)) valid=false;
    if(n<left) { if(v.cancel)cancellations++;else held++ }
    entries.push({id:l.id,units:n,cancelRest:v.cancel && n<left});
  }
  const received=entries.filter(e=>e.units>0).length;
  const [reviewCancel,ask]=useState(false);
  async function submit(){
    if(!valid||!entries.length)return;
    if(cancellations && !reviewCancel){ask(true);return}
    if(await save({action:"receive",entries},"納品の結果を記録しました。",revision))close();
    else ask(false);
  }
  return <Modal title={group.lines.length>1?"まとめて受取確認":"受取確認"} detail={group.label+"　"+shortDate(group.date)+" "+windowLabel(group)} onClose={close} locked={busy} wide>
    <p className="note">届いた分だけを登録します。チェックを外した品目は到着待ちに残ります。</p>
    {group.lines.map(l=>{
      const v=changes[l.id],left=remaining(l),units=v.cases*l.units_per_case+v.loose;
      const unit=l.unit_name_at_order!;
      return <div key={l.id} className="receive-line">
        <div className="inline">
          <CheckField label={l.item_name+"を今回処理する"} value={!v.hold} disabled={busy} change={yes=>put(l.id,{hold:!yes})}/>
          <div className="grow"><strong>{l.item_name}</strong>
            {group.label!==l.supplier_name&&<div className="sub">{l.supplier_name}</div>}
            <div className="sub">未着 {lineQty(l,left)}　{l.received_units>0&&"受取済み "+lineQty(l,l.received_units)}</div></div>
          {v.hold?<span className="tag">保留</span>:<button className="link" onClick={()=>put(l.id,{adjust:!v.adjust,cancel:!v.adjust,...split(left,l.units_per_case)})}>{v.adjust?"残りを全数受取":"欠品・数量変更"}</button>}
        </div>
        {v.adjust&&!v.hold&&<>
          <div className="pair"><span className="sub">届いた数量 ・ 1ケース {l.units_per_case}{unit}</span><button className="link danger-text" onClick={()=>put(l.id,{cases:0,loose:0,cancel:true})}>全数欠品</button></div>
          <QuantityFields per={l.units_per_case} unit={unit} value={v} max={left} label={l.item_name!} change={q=>put(l.id,q)}/>
          {units>=0&&units<left?<div className="options">
            <label><input type="radio" name={"rest"+l.id} checked={!v.cancel} onChange={()=>put(l.id,{cancel:false})}/>残り{lineQty(l,left-units)}は後日受取</label>
            <label><input type="radio" name={"rest"+l.id} checked={v.cancel} onChange={()=>put(l.id,{cancel:true})}/>残り{lineQty(l,left-units)}を取り消す</label>
            {!units&&!v.cancel&&<p className="warning">全部を保留する場合は品目のチェックを外してください。</p>}
          </div>:units!==left&&<p className="warning">未着分の範囲で入力してください。注文より多く届いた場合は発注元に確認し、必要に応じて倉庫在庫で実数を修正してください。</p>}
        </>}
      </div>
    })}
    <div className="sheet-end">
      <div className="sub">受取 {received}品目 ・ 残数保留 {held}品目 ・ 残数取消 {cancellations}品目</div>
      {!valid&&<p className="warning">入力した数量を確認してください。</p>}
      <Buttons busy={busy} cancel={close}>
        <button className="primary" disabled={busy||!valid||!entries.length} onClick={submit}><Check size={17}/>{cancellations?"取消内容を確認":received+"品目を受け取る"}</button>
      </Buttons>
    </div>
    {reviewCancel&&<Confirm busy={busy} danger title="未着分を取り消しますか？" yes="取消を含めて確定" cancel={()=>ask(false)} onConfirm={submit}>
      {entries.filter(e=>e.cancelRest).map(e=>{
        const l=group.lines.find(l=>l.id===e.id)!;
        return <p key={l.id}>{l.item_name}（{l.supplier_name}）　{lineQty(l,remaining(l)-e.units)}を取消</p>;
      })}
      <p className="fine">{received ? "受取 "+received+"品目も同時に登録します。" : "在庫は変わりません。"}イオン側の注文には影響しません。</p>
    </Confirm>}
  </Modal>;
}
function ScheduleEditor({group,save,busy,close,revision}:Props & {group:Delivery;close:()=>void;revision:number}){
  const [date,set]=useState<Schedule>({date:group.date,start:group.start,end:group.end});
  return <Modal title="配達日時を変更" detail={group.label+"　表示中の"+group.lines.length+"品目の予定を変更します。"} onClose={close} locked={busy}>
    <DatePicker value={date} change={set}/>
    <Buttons cancel={close} busy={busy}><button className="primary" disabled={busy||!date.date||date.date<jstDate()} onClick={async()=>{
      if(await save({action:"reschedule",ids:group.lines.map(l=>l.id),schedule:date},"配達予定を変更しました。",revision))close()
    }}>変更を保存</button></Buttons>
  </Modal>
}
function movement(l:Line,e:OrderEvent) {
  if(e.event_type==="receive") return lineQty(l,e.received_delta)+"を受取";
  if(e.event_type==="cancel_remaining") return lineQty(l,e.cancelled_delta)+"を取消";
  const changes=[];
  if(e.received_delta) changes.push("受取 "+lineQty(l,-e.received_delta));
  if(e.cancelled_delta)changes.push("残数取消 "+lineQty(l,-e.cancelled_delta));
  return changes.join("・")+"を戻しました";
}
function LineDetails({l,state,close,busy,save,done}:Props & {l:Line;state:State;close:()=>void;done:()=>void}){
  const events=state.events.filter(e=>e.order_line_id===l.id);
  const why=undoProblem(state,l),closed=l.status==="closed";
  const [ask,set]=useState(false);
  const item=state.items.find(i=>i.id===l.item_id)!;
  return <Modal title={l.item_name!} detail={l.supplier_name+" ・ "+localTime(l.sent_at!)+" 発注"} onClose={close} locked={busy}>
    <p className="note">注文 {lineQty(l)} ・ 受取 {lineQty(l,l.received_units)} ・ {closed?"取消 "+lineQty(l,l.cancelled_units):"未着 "+lineQty(l,remaining(l))}</p>
    <h3>受取・修正履歴</h3>
    {events.length?events.map(e=><div key={e.id} className="row compact">
      <div className="grow"><strong>{movement(l,e)}</strong><div className="sub">{localTime(e.created_at)}</div></div>
      {e.warehouse_delta!==0&&<span className="tag">{e.warehouse_delta>0?"+":"−"}{quantity(Math.abs(e.warehouse_delta),l.units_per_case,l.unit_name_at_order!)}</span>}
    </div>):<p className="fine">記録はありません。</p>}
    {(closed||!!l.received_units)&&!l.hidden_at&&<>
      {why&&<p className="warning">{why}</p>}
      <button className="secondary stretch" disabled={busy||!!why} onClick={()=>set(true)}><Undo2 size={16}/>{closed?"到着待ちに戻す":"受取を取り消す"}</button>
    </>}
    {ask&&<Confirm title="全数を到着待ちに戻しますか？" yes="到着待ちに戻す" cancel={()=>set(false)} busy={busy} onConfirm={async()=>{
      if(await save({action:"undo",id:l.id,from:closed?"closed":"sent"},"到着待ちに戻しました。",state.revision))done();
    }}>
      <p>{l.item_name}の受取と残数取消をすべて戻します。{item.kind==="warehouse"&&!!l.received_units&&"倉庫在庫から"+lineQty(l,l.received_units)+"を差し引きます。"}</p>
    </Confirm>}
  </Modal>;
}

export function Deliveries(props:Props & {target?:string}){
  const {data,busy,filter,save}=props;
  const [tab,tabTo]=useState<"waiting"|"closed"|"hidden">("waiting");
  const [detail,setDetail]=useState<{l:Line;state:State}|null>(null);
  const [request,setRequest]=useState<{group:Delivery;rev:number;edit?:boolean}|null>(()=>{
    const group=deliveries(data.lines).find(g=>g.key===props.target);
    return group?{group,rev:data.revision}:null;
  });
  const [remove,setRemove]=useState<{ids:number[];name:string;rev:number}|null>(null);
  const visible=data.lines.filter(l=>matches(filter,l.supplier_id_at_order));
  const groups=deliveries(visible);
  const items=new Map(data.items.map(i=>[i.id,i]));
  const completed=visible.filter(l=>l.status==="closed");
  const history=completed.filter(l=>!!l.hidden_at===(tab==="hidden")).sort((a,b)=>Date.parse(b.completed_at!)-Date.parse(a.completed_at!));
  function inspect(l:Line){setDetail({l,state:data})}
  function hide(lines:Line[]){setRemove({ids:lines.map(l=>l.id),name:lines.length===1?lines[0].item_name!:lines.length+"品目",rev:data.revision})}
  function close(){setRequest(null)}
  return <>
    <div className="switch" role="group" aria-label="配達状況">
      <button aria-pressed={tab==="waiting"} onClick={()=>tabTo("waiting")}>到着待ち　{groups.length}件</button>
      <button aria-pressed={tab!=="waiting"} onClick={()=>tabTo("closed")}>完了履歴　{completed.filter(l=>!l.hidden_at).length}品目</button>
    </div>
    {tab==="waiting"?<>
      {!groups.length&&<section className="panel"><Empty>到着待ちの注文はありません。</Empty></section>}
      {groups.map(g=><section key={g.key} className={"panel delivery"+(props.target===g.key?" focus":"")}>
        <div className="panel-heading">
          <div className="grow"><div className="inline"><span className={"tag "+(g.date<jstDate()?"red":"")}>{dueLabel(g.date)}</span><span className="sub">{g.lines[0].channel==="self"?"自分で注文":g.lines[0].channel==="mail"?"メール依頼":"旧版から移行"}</span></div>
            <h2>{g.label}</h2><div className="sub inline wrap"><span>{g.start?"配達予定":"到着目安"}　{shortDate(g.date)}</span>{g.start&&<span>{windowLabel(g)}</span>}</div>
          </div>
          <button className="link" onClick={()=>setRequest({group:g,rev:data.revision,edit:true})}><Clock3 size={15}/>日時変更</button>
        </div>
        {g.lines.map(l=><div className="row receive-row" key={l.id}>
          <div className="grow"><strong>{l.item_name}</strong>
            {g.label!==l.supplier_name&&<div className="sub">{l.supplier_name}</div>}
            <div className="sub">発注 {lineQty(l)} ・ 受取済み {lineQty(l,l.received_units)}</div>
            <Forecast item={items.get(l.item_id)!} line={l}/></div>
          <span className="tag">未着 {lineQty(l,remaining(l))}</span>
          <button className="link" onClick={()=>inspect(l)}>履歴・修正</button>
          {g.lines.length>1&&<button className="secondary" onClick={()=>setRequest({group:{...g,lines:[l]},rev:data.revision})}>個別受取</button>}
        </div>)}
        <div className="pair padded delivery-bottom"><span className="sub">{localTime(g.lines[0].sent_at!)} 注文 ・ {g.lines.length}品目</span>
          <button className="primary" onClick={()=>setRequest({group:g,rev:data.revision})}><PackageCheck size={17}/>{g.lines.length>1?"一括で受け取る":"受け取る"}・欠品対応</button>
        </div>
      </section>)}
    </>:<section className="panel">
      <Heading title={tab==="hidden"?"削除済み":"完了した発注"} count={history.length}>
        <button className="link" onClick={()=>tabTo(tab==="hidden"?"closed":"hidden")}>{tab==="hidden"?"完了一覧に戻る":"削除済みを表示"}</button>
      </Heading>
      {tab==="closed"&&!!history.length&&<div className="flex-end panel-foot">
        <button className="link" onClick={()=>hide(history)}>表示中の履歴を削除</button>
      </div>}
      {history.length===0&&<Empty>履歴はありません。</Empty>}
      {history.map(l=><div className="row history-row" key={l.id}>
        <div className="grow"><strong>{l.item_name}</strong><div className="sub">{l.supplier_name} ・ {localTime(l.completed_at!)} 完了</div>
        <div className="sub">発注 {lineQty(l)} ・ 受取 {lineQty(l,l.received_units)}{l.cancelled_units?" ・ 取消 "+lineQty(l,l.cancelled_units):""}</div></div>
        <div className="row-actions">
          <button className="secondary" onClick={()=>inspect(l)}><History size={15}/>履歴・修正</button>
          {tab==="hidden"?<button className="link" disabled={busy} onClick={()=>save({action:"show",ids:[l.id]},"履歴を戻しました。")}>履歴を戻す</button>:
            <button className="icon" aria-label={l.item_name+"の履歴を削除"} onClick={()=>hide([l])}><Trash2 size={17}/></button>}
        </div>
      </div>)}
    </section>}
    {request&&(request.edit?<ScheduleEditor {...props} revision={request.rev} close={close} group={request.group}/>:<ReceiptReview {...props} revision={request.rev} close={close} group={request.group}/>)}
    {detail&&<LineDetails {...props} {...detail} close={()=>setDetail(null)} done={()=>{setDetail(null);tabTo("waiting")}}/>}
    {remove&&<Confirm title="完了履歴を削除しますか？" busy={busy} danger yes="削除する" cancel={()=>setRemove(null)} onConfirm={async()=>{
      if(await save({action:"hide",ids:remove.ids},"削除済みに移しました。",remove.rev))setRemove(null)
    }}>
      <p>{remove.name}の履歴を「削除済み」に移します。在庫数は変わりません。</p>
    </Confirm>}
  </>
}
