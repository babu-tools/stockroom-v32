import { ArrowRight, ChevronRight, ClipboardList, DatabaseBackup, PackageMinus, Plus, Truck, Warehouse } from "lucide-react";
import { candidates, jstDate, type State } from "../lib/domain.ts";
import { deliveries, homeDeliveries } from "../lib/orders.ts";
import { type Props, names, Heading, shortDate, InstallTip, isInstalled } from "./ui";
import { CandidateList } from "./orders";
import { dueLabel,windowLabel } from "./deliveries";
import { backupLabel } from "./data";
import { HandoffBoard } from "./handoff";
import { backupDue } from "../lib/backup.ts";

function BackupStatus({data,manage}:{data:State;manage:()=>void}){
  return <button className={"backup-line"+(backupDue(data)?" overdue":"")} onClick={manage}>
    <DatabaseBackup size={17}/><span className="grow">{backupLabel(data)}{backupDue(data)?"　今週の保存をおすすめします。":""}</span>
    <strong>データ管理</strong><ChevronRight size={16}/>
  </button>;
}

export function Home({data,busy,go,save,create,manage,openDelivery}:Props & {create:()=>void;manage:()=>void;openDelivery:(key:string)=>void}){
  const items=data.items.filter(i=>i.active);
  const rows=candidates(data).sort(names);
  const drafts=data.lines.filter(l=>l.status==="draft");
  const incoming=deliveries(data.lines);
  const date=jstDate();
  const {today,overdue,featured}=homeDeliveries(incoming,date);
  const todayOnly=today.length>0&&!overdue.length;
  const board=<HandoffBoard data={data} save={save} busy={busy}/>;
  if(!items.length)return <>
    {board}
    <InstallTip/>
    <section className="welcome">
      <div><span className="section-kicker">STOCKROOM　/　はじめに</span><h2>最初の品目を登録しましょう</h2>
        <p>品目名、ケースの入数、今の在庫を登録すると、買い足すタイミングがここに表示されます。</p>
        <div className="inline wrap">
          <button className="primary" onClick={create}><Plus size={18}/>品目を追加</button>
          <button className="secondary" onClick={manage}><DatabaseBackup size={17}/>データを引き継ぐ</button>
        </div>
      </div>
      <img src="./shelf.svg" alt=""/>
    </section>
    <div className="note">在庫はこの端末だけに保存します。{isInstalled()?"次回もこのアイコンから開いてください。":"すでに別の場所で入力した場合は、そちらでバックアップを保存し、ここで復元してください。"}</div>
    {data.lines.length>0&&<button className="secondary" onClick={()=>go("到着待ち")}>発注履歴を確認</button>}
    <BackupStatus data={data} manage={manage}/>
  </>;

  return <>
    {board}
    <section className="summary-grid" aria-label="現在の状況">
      <button className="summary-card accent" onClick={()=>go("発注リスト")}>
        <span>発注候補<ClipboardList size={21}/></span>
        <b>{rows.length}<small>品目</small></b>
        <span>発注リスト {drafts.length}品目<ChevronRight size={15}/></span>
      </button>
      <button className="summary-card" onClick={()=>go("到着待ち")}>
        <span>到着待ち<Truck size={22}/></span>
        <b>{incoming.length}<small>件</small></b>
        <span>本日の配達 {today.length}件<ChevronRight size={15}/></span>
      </button>
      <button className="summary-card" onClick={()=>go("倉庫在庫")}>
        <span>倉庫在庫<Warehouse size={21}/></span>
        <b>{items.filter(i=>i.kind==="warehouse").length}<small>品目</small></b>
        <span>実数を確認<ChevronRight size={15}/></span>
      </button>
    </section>
    <div className="shortcuts">
      <button className="primary" onClick={()=>go("倉庫在庫")}><PackageMinus size={19}/>倉庫から持ち出す<ArrowRight size={17}/></button>
      <button className="secondary" onClick={()=>go("発注リスト")}><ClipboardList size={18}/>発注リストを見る<ArrowRight size={17}/></button>
    </div>
    {incoming.length>0&&<section className="panel">
      <Heading title={todayOnly?"本日のお届け":"お届け予定"} count={todayOnly?today.length:incoming.length}>
        {!!overdue.length&&<span className="tag red">到着目安を過ぎた注文 {overdue.length}件</span>}
      </Heading>
      {featured.map(g=>
        <div className="row upcoming" key={g.key}>
          <span className="row-icon"><Truck size={20}/></span>
          <div className="grow"><strong>{g.label}</strong>
            <div className="sub">{g.date<date&&shortDate(g.date)+" ・ "}{g.lines.length}品目{g.start&&" ・ "+windowLabel(g)}</div>
          </div>
          <span className={"tag "+(g.date<date?"red":"")}>{dueLabel(g.date)}</span>
          <button className="secondary" onClick={()=>openDelivery(g.key)}>納品確認</button>
        </div>)}
      {incoming.length>featured.length&&<div className="padded"><button className="link" onClick={()=>go("到着待ち")}>到着待ち全{incoming.length}件を見る<ChevronRight size={15}/></button></div>}
    </section>}
    <CandidateList data={data} rows={rows} busy={busy} add={async ids=>{
      if(await save({action:"add",ids,onlyCandidates:true},ids.length+"品目を追加しました。"))go("発注リスト");
    }}/>
    <BackupStatus data={data} manage={manage}/>
  </>;
}
