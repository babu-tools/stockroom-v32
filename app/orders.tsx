import {useState} from "react";
import {ArrowRight, Check, Copy, Mail, Minus, Plus, Printer, ShoppingCart, Trash2} from "lucide-react";
import {toast} from "sonner";
import {type Line,type State,type Item,type Schedule, candidates, ordered, supplierName, quantity, jstDate,DAY,split,validWindow,noSchedule,stockPlan,MAX_ORDER_CASES} from "../lib/domain.ts";
import {arrivalGroups,orderMessage,supplierGroups,type ShoppingList} from "../lib/orders.ts";
import {forgetInput, readInput, rememberInput} from "../lib/pending-input.ts";
import {CheckField, type Props, Modal, Heading, Buttons, Confirm, Empty, matches, amount, names, QuantityDialog, itemMatcher, shortDate} from "./ui";
import {ManualAdd} from "./manual-add";
import {amountText,missingText,totalLabel} from "../lib/pricing.ts";

export function DatePicker({value,change,disabled=false,revision}:{value:Schedule;change:(s:Schedule)=>void;disabled?:boolean;revision?:number}) {
  const [cached]=useState(()=>{
    const v=readInput(revision);
    return v?.type==="time"&&v.date===value.date?v:null;
  });
  const [clock,setClock]=useState(!!cached);
  const [start,setStart]=useState(cached?.start??value.start??"");
  const [end,setEnd]=useState(cached?.end??value.end??"");
  function editTime(a:string,b:string){
    setStart(a);setEnd(b);
    if(revision!==undefined&&value.date)rememberInput(revision,{type:"time",date:value.date,start:a,end:b});
  }
  function closeTime(){
    if(revision!==undefined)forgetInput();
    setClock(false);
  }
  const today=jstDate(),tomorrow=jstDate(Date.now()+DAY);
  return <div className="when">
    <div className="pair"><strong>お届け予定日</strong><button type="button" className="link" disabled={disabled||!value.date||value.date<today} onClick={()=>{setStart(value.start||"");setEnd(value.end||"");setClock(true)}}>{value.start?value.start+"〜"+value.end:"時間帯を指定"}</button></div>
    <div className="calendar">
      {[today,tomorrow].map((d,i)=><button type="button" className="chip" key={d} disabled={disabled} aria-pressed={value.date===d} onClick={()=>change({...value,date:d})}>{i?"明日":"今日"}</button>)}
      <input type="date" aria-label="お届け予定日" min={today} value={value.date||""} disabled={disabled} onChange={e=>{if(e.target.value>=today)change({...value,date:e.target.value})}}/>
    </div>
    {value.date&&value.date<today&&<p className="warning">日付が過ぎています。新しい予定日を指定してください。</p>}
    {clock&&<Modal title="お届けの時間帯" onClose={closeTime}>
      <div className="grid2">
        <label className="field">開始<input type="time" value={start} onChange={e=>editTime(e.target.value,end)}/></label>
        <label className="field">終了<input type="time" value={end} onChange={e=>editTime(start,e.target.value)}/></label>
      </div>
      <div className="choices">{["09:00","10:00","12:00","14:00","16:00","18:00","20:00"].map(t=>{
        const finish=String(Number(t.slice(0,2))+2).padStart(2,"0")+":00";
        return <button className="chip" key={t} type="button" aria-pressed={t===start&&finish===end} onClick={()=>editTime(t,finish)}>{t}〜{finish}</button>
      })}</div>
      <div className="buttons"><button type="button" className="secondary" onClick={()=>{change({...value,start:null,end:null});closeTime()}}>指定なし</button>
        <button type="button" className="primary" disabled={!start||!end||end<=start} onClick={()=>{change({...value,start,end});closeTime()}}>設定する</button></div>
    </Modal>}
  </div>
}

export function CandidateList({rows,add,busy,data}: {rows:Item[];add:(ids:number[])=>void;busy:boolean;data:State}) {
  return <section className="panel">
    <Heading title="発注候補" count={rows.length}>
      {rows.length>1&&<button className="secondary" disabled={busy} onClick={()=>add(rows.map(i=>i.id))}><Plus size={15}/>まとめて追加</button>}
    </Heading>
    {rows.length===0&&<Empty>発注基準を下回っている未発注の品目はありません。</Empty>}
    {rows.map(i=>{
      const plan=stockPlan(i);
      return <div key={i.id} className="row candidate">
      <div className="grow"><strong>{i.name}</strong><div className="sub">{supplierName(data,i.supplier_id)}</div>
        <div className="sub">在庫 {plan.stock}{i.unit_name} · 基準 {i.reorder_line_units}{i.unit_name}未満</div>
        <div className="sub stock-goal">目標 {plan.target}{i.unit_name} · 入荷後 {plan.after}{i.unit_name}</div></div>
      <span className="tag">{amount(i,plan.units)}</span>
      <button className="secondary" disabled={busy} aria-label={i.name+"を発注リストに追加"} onClick={()=>add([i.id])}><Plus size={16}/>追加</button>
    </div>})}
  </section>;
}
export function Forecast({item:i,line:l,suggestion=false}:{item:Item;line:Line;suggestion?:boolean}) {
  if(i.kind!=="warehouse")return null;
  const plan=stockPlan(i,l);
  return <>
    <div className="sub stock-goal">在庫 {plan.stock}{i.unit_name} · 目標 {plan.target}{i.unit_name} · <b>{l.status==="draft"&&!l.selected&&"選択時の"}入荷後 {plan.after}{i.unit_name}</b></div>
    {suggestion&&!l.auto_cases&&<div className="sub">{plan.cases?"自動なら "+amount(i,plan.suggested):"目標に達しています"}</div>}
  </>;
}

function OrderMode({item:i,line:l,save,busy,revision}:{item:Item;line:Line;revision:number}&Pick<Props,"save"|"busy">) {
  const [confirmAt,setConfirmAt]=useState<number|null>(null);
  const automatic=!!l.auto_cases;
  function change(next:boolean) {
    if(next===automatic)return;
    if(next&&!stockPlan(i).cases){setConfirmAt(revision);return}
    void save({action:"orderMode",id:l.id,automatic:next},next?"目標在庫数から自動計算しました。":"現在の注文数を手動で固定しました。",revision);
  }
  return <>
    <div className="order-mode" role="group" aria-label={i.name+"の数量設定"}>
      <button type="button" aria-pressed={automatic} disabled={busy} onClick={()=>change(true)}>自動</button>
      <button type="button" aria-pressed={!automatic} disabled={busy} onClick={()=>change(false)}>手動</button>
    </div>
    {confirmAt!==null&&<Confirm title="自動に切り替えますか？" yes="自動にして外す" busy={busy} cancel={()=>setConfirmAt(null)}
      onConfirm={async()=>{
        if(await save({action:"orderMode",id:l.id,automatic:true},"発注リストから外しました。",confirmAt))setConfirmAt(null);
      }}>
      <p>{i.name}はすでに目標在庫数に達しています。自動にすると、この下書きはリストから外れます。在庫数は変わりません。</p>
    </Confirm>}
  </>;
}
function Address({data,save,busy,close}:Props & {close:()=>void}){
  const [email,set]=useState(data.recipient);
  const [rev]=useState(data.revision);
  return <Modal title="メールの送信先" detail="自分で注文する場合は登録不要です。" onClose={close} locked={busy}>
    <form onSubmit={async e=>{e.preventDefault();if(await save({action:"recipient",email},"送信先を保存しました。",rev))close()}}>
      <label className="field">発注担当者のメールアドレス<input type="email" required maxLength={200} value={email} onChange={e=>set(e.target.value)}/></label>
      <Buttons cancel={close} busy={busy}><button className="primary" disabled={busy}>保存する</button></Buttons>
    </form>
  </Modal>
}

function OrderAmounts({totals}:{totals:ShoppingList["totals"]}){
  if(!totals)return null;
  const {suppliers,total,rate}=totals;
  return <section className="order-amounts" aria-label="発注金額" aria-live="polite">
    <div className="cost-heading"><strong>発注元別の合計（税込）</strong><span>共通税率 {rate}%</span></div>
    {Array.from(suppliers,([id,{name,amount}])=>
      <div className="cost-row" key={String(id)}>
        <span>{name}{amount.missing>0&&<small>{missingText(amount)}</small>}</span>
        <b>{amountText(amount)}</b>
      </div>)}
    <div className="cost-row cost-total">
      <span>{totalLabel(total)}{total.missing>0&&<small>{missingText(total)}</small>}</span>
      <b>{amountText(total)}</b>
    </div>
    {total.missing>0&&<p>未設定の品目は金額に含みません。単価は「品目設定」で登録できます。</p>}
  </section>;
}

type Review={state:State; lines:Line[]; totals:ShoppingList["totals"]; channel:"mail"|"self"; schedule:Schedule};
function ReviewOrder({review,save,busy,close,done}: Props & {review:Review;close:()=>void;done:()=>void}){
  const {state,lines,channel,schedule}=review;
  const [opened,setOpened]=useState(false);
  const {subject,body,url}=orderMessage(state,lines);
  const self=channel==="self";
  const [now,updateReviewTime]=useState(Date.now);
  const items=new Map(state.items.map(i=>[i.id,i]));
  const groups:[string,Line[]][]=!self?[]:schedule.date?[[schedule.date,lines]]:arrivalGroups(lines,items,now);
  const submit=async()=>{
    const ok=await save({action:"order",channel,ids:lines.map(l=>l.id),schedule,reviewedDay:jstDate(now)},"到着待ちに移しました。",state.revision);
    if(ok)done();
    else updateReviewTime(Date.now());
  };
  return <Modal title={self?"注文した内容を確認":"発注依頼を確認"} onClose={close} locked={busy} wide
    detail={self?"イオンなどで実際に注文した品目を記録します。この操作で購入や決済は行いません。":"送信先　"+state.recipient}>
    <OrderAmounts totals={review.totals}/>
    {self?<>{groups.map(([date,rows])=><div key={date}>
        <div className="group-title">
          <div className="inline wrap"><span>{schedule.date?"配達予定":"到着目安"}　{shortDate(date)}</span>
            {schedule.start&&<span>{schedule.start}〜{schedule.end}</span>}
          </div>
          <small>{rows.length}品目</small>
        </div>
        {rows.map(l=>{
          const i=items.get(l.item_id)!;
          return <div key={l.id} className="row compact"><div className="grow"><strong>{i.name}</strong><div className="sub">{supplierName(state,i.supplier_id)} ・ 1ケース {i.units_per_case}{i.unit_name}</div>
            <Forecast item={i} line={l}/></div><b>{amount(i,ordered(l))}</b></div>
        })}
      </div>)}<p className="fine">在庫は受取時に反映します。</p></>:
      <>
        <div className="note"><strong>{subject}</strong><pre>{body}</pre></div>
        <div className="inline wrap">
          <button className="secondary" onClick={async()=>{
            try{await navigator.clipboard.writeText(subject+"\n\n"+body);setOpened(true);toast.success("内容をコピーしました。")}
            catch {toast.error("コピーできません。本文を選択してコピーしてください。")}
          }}><Copy size={16}/>コピー</button>
          <a className="secondary" href={url} onClick={()=>setOpened(true)}><Mail size={16}/>メールアプリを開く</a>
        </div>
        <p className="fine">メールを実際に送った後で送信済みにしてください。送信だけでは在庫は変わりません。</p>
        {schedule.date&&<p className="fine">メール依頼の到着目安は、自分で注文するときの日時指定にかかわらず、品目ごとの日数で計算します。</p>}
      </>}
    <Buttons cancel={close} busy={busy}><button className="primary" disabled={busy||(!self&&!opened)} onClick={submit}><Check size={17}/>{lines.length}品目を{self?"注文済み":"送信済み"}にする</button></Buttons>
  </Modal>;
}
export function Orders(props:Props & {list:ShoppingList;print:()=>void}){
  const {data,save,busy,filter,go}=props;
  const {items,visible,selected,stale}=props.list;
  const [q,setQ]=useState("");
  const [address,setAddress]=useState(false);
  const [review,setReview]=useState<Review|null>(null);
  const [edit,setEdit]=useState<{l:Line;rev:number;remove?:boolean;restored?:{cases:number;loose:number}}|null>(()=>{
    const pending=readInput(data.revision);
    if(pending?.type!=="quantity")return null;
    const l=visible.find(row=>row.id===pending.id);
    return l?{l,rev:data.revision,restored:{cases:pending.cases??NaN,loose:pending.loose??NaN}}:null;
  });
  const rows=candidates(data).filter(i=>matches(filter,i.supplier_id)).sort(names);
  const match=itemMatcher(q);
  const matching=visible.filter(l=>{
    const i=items.get(l.item_id)!;
    return match(i.name,supplierName(data,i.supplier_id));
  });
  const schedule=data.schedule;
  const editing=edit&&items.get(edit.l.item_id);
  const [choosingAt,chooseDateAt]=useState<number|null>(null);
  const specified=choosingAt===data.revision||schedule.date!==null;
  const now=Date.now();
  const estimates=specified?[]:arrivalGroups(selected,items,now);
  async function resetDate(){
    if(!schedule.date||await save({action:"schedule",schedule:noSchedule()}))chooseDateAt(null);
  }
  const groups=supplierGroups(data,items,matching);
  const blocked=busy || !selected.length || stale.length>0;
  function confirm(channel:Review["channel"]){
    if (channel==="mail" && !data.recipient) {setAddress(true);return}
    setReview({state:data,lines:selected,totals:props.list.totals,channel,schedule});
  }
  async function add(ids:number[],onlyCandidates:boolean) {
    if(await save({action:"add",ids,onlyCandidates},onlyCandidates?ids.length+"品目を発注リストに追加しました。":undefined)){
      setQ("");
      if(onlyCandidates)window.scrollTo({top:0,behavior:"instant"});
    }
  }
  const all=matching.every(l=>l.selected);
  const hidden=selected.length-matching.filter(l=>l.selected).length;
  return <>
    <ManualAdd {...props} add={id=>add([id],false)}/>
    <section className="panel">
      <Heading title="今回の買い物" count={visible.length}>
        <button type="button" className="secondary shopping-print" disabled={blocked} onClick={props.print}
          title="チェックした品目を発注元ごとにA4で印刷"><Printer size={16}/>{selected.length}品目を印刷</button>
      </Heading>
      {visible.length===0?<Empty>発注候補や手動追加から、買う品目を選んでください。</Empty>:
       <>
        <OrderAmounts totals={props.list.totals}/>
        <div className="panel-search inline">
          <input type="search" aria-label="発注リストを検索" placeholder="追加済みを絞り込む" value={q} onChange={e=>setQ(e.target.value)}/>
          {!!matching.length&&<button className="link" disabled={busy}
            onClick={()=>save({action:"select",ids:matching.map(l=>l.id),selected:!all})}>{q?"表示中を":"すべて"}{all?"解除":"選択"}</button>}
        </div>
        {hidden>0&&<p className="warning padded">金額・印刷・注文には、検索で隠れたチェック済みの{hidden}品目も含みます。<button className="link" onClick={()=>setQ("")}>全件表示</button></p>}
        {!matching.length&&<Empty>検索に一致する品目がありません。</Empty>}
        {groups.map(({id,name,rows:lines})=>
          <div key={String(id)}>
            <div className="group-title">{name}<small>{lines.filter(l=>l.selected).length} / {lines.length} 品目</small></div>
            {lines.map(l=>{
              const i=items.get(l.item_id)!;
              const change=(delta:number)=>save({action:"quantity",id:l.id,cases:l.cases+delta,loose:l.loose});
              return <div className={"row draft"+(l.selected?"":" unchecked")} key={l.id}>
                <CheckField label={i.name+"を注文対象にする"} value={l.selected} disabled={busy} change={v=>save({action:"select",ids:[l.id],selected:v})}/>
                <div className="grow"><strong>{i.name}</strong><div className="sub">1ケース {l.units_per_case}{i.unit_name}{i.kind==="store"&&" · 店舗のみ"}</div>
                  <Forecast item={i} line={l} suggestion/></div>
                <div className="draft-controls">
                  {i.kind==="warehouse"&&<OrderMode item={i} line={l} save={save} busy={busy} revision={data.revision}/>}
                  <div className="stepper">
                    <button aria-label={i.name+"を1ケース減らす"} disabled={busy||l.cases===(l.loose?0:1)} onClick={()=>change(-1)}><Minus size={16}/></button>
                    <button className="edit-qty" aria-label={i.name+"の数量を編集"} disabled={busy} onClick={()=>setEdit({l,rev:data.revision})}>{quantity(ordered(l),l.units_per_case,i.unit_name)}</button>
                    <button aria-label={i.name+"を1ケース増やす"} disabled={busy||l.cases>=MAX_ORDER_CASES} onClick={()=>change(1)}><Plus size={16}/></button>
                  </div>
                </div>
                <button className="icon" aria-label={i.name+"をリストから外す"} disabled={busy} onClick={()=>setEdit({l,rev:data.revision,remove:true})}><Trash2 size={16}/></button>
              </div>
            })}
          </div>)}
        <div className="padded order-options">
          <p className="fine">数量をタップするとバラでも指定できます。数量を変えると手動になり、「自動」で目標までの不足分を再計算します。チェックを外した品目は注文対象から外れます。</p>
          {stale.length>0&&<p className="warning">入数が変わりました。品目設定で保存し直してください。{stale.map(l=>items.get(l.item_id)?.name).join("、")}</p>}
          {specified?<div className="when">
            <div className="pair"><strong>選択した全品目に指定</strong>
              <button className="link" disabled={busy} onClick={resetDate}>自動に戻す</button>
            </div>
            <DatePicker disabled={busy} revision={data.revision} value={schedule} change={s=>save({action:"schedule",schedule:s})}/>
          </div>:<div className="when">
            <div className="pair"><strong>到着目安（自動）</strong>
              <button className="link" disabled={busy} onClick={()=>chooseDateAt(data.revision)}>日時を指定</button>
            </div>
            {estimates.length>0&&<div className="choices" aria-live="polite">{estimates.map(([date,rows])=>
              <span className="tag" key={date}>{shortDate(date)}　{rows.length}品目</span>)}</div>}
            <p className="fine">品目ごとの「到着までの日数」から計算します。</p>
          </div>}
          <button className="primary stretch" disabled={blocked||(specified&&(!schedule.date||schedule.date<jstDate(now)||!validWindow(schedule)))} onClick={()=>confirm("self")}>
            <ShoppingCart size={18}/>{selected.length}品目を注文済みにする<ArrowRight size={17}/>
          </button>
          <button className="secondary stretch" disabled={blocked} onClick={()=>confirm("mail")}><Mail size={17}/>メールで発注依頼する</button>
        </div>
       </>}
      <div className="pair panel-foot"><span className="sub">メール送信先　{data.recipient||"未設定"}</span><button className="link" onClick={()=>setAddress(true)}>送信先を設定</button></div>
    </section>
    <CandidateList data={data} rows={rows} busy={busy} add={ids=>add(ids,true)}/>
    {address&&<Address {...props} close={()=>setAddress(false)}/>}
    {review&&<ReviewOrder {...props} review={review} close={()=>setReview(null)} done={()=>{setReview(null);go("到着待ち")}}/>}
    {edit&&(edit.remove?
      <Confirm title="発注リストから外しますか？" busy={busy} danger cancel={()=>setEdit(null)} yes="リストから外す" onConfirm={async()=>{
        if(await save({action:"remove",id:edit.l.id},"リストから外しました。",edit.rev))setEdit(null)
      }}><p>{items.get(edit.l.item_id)?.name}を外します。基準を下回る倉庫品は発注候補に戻ります。</p></Confirm>:
      <QuantityDialog title="注文数を変更" submit="変更を保存" name={items.get(edit.l.item_id)?.name||""} per={edit.l.units_per_case}
        unit={editing?.unit_name||"個"} max={(MAX_ORDER_CASES+1)*edit.l.units_per_case-1} initial={ordered(edit.l)}
        stockBefore={editing?.kind==="warehouse"?editing.warehouse_units:undefined} selected={edit.l.selected}
        notice={edit.l.auto_cases?"保存すると手動になり、指定した数量を維持します。":undefined}
        save={units=>save({action:"quantity",id:edit.l.id,...split(units,edit.l.units_per_case)},"注文数を変更しました。",edit.rev)}
        restored={edit.restored} remember={q=>rememberInput(edit.rev,{type:"quantity",id:edit.l.id,...q})}
        close={()=>{forgetInput();setEdit(null)}} busy={busy}/>)}
  </>;
}
