import { useState } from "react";
import { ArrowUpRight, Boxes, ClipboardPlus, PackageMinus, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { type Item, type ItemInput, type Price, type Line, supplierName, type Supplier, type State, targetUnits, stockPlan, quantity, UNIT_NAMES } from "../lib/domain.ts";
import { type Props, Heading, Empty, Modal, Buttons, NumberBox, matches, names, Confirm, amount, QuantityDialog, itemMatcher } from "./ui";
import { BulkWithdraw } from "./bulk-withdraw";
import { parsePrice, yen } from "../lib/pricing.ts";

function SupplierEditor({busy,data,save,cancel,supplier,done}:Props & {
  cancel:()=>void; supplier?:Supplier; done?:(s:State,id:number)=>void;
}){
  const [name,set]=useState(supplier?.name||"");
  const [old]=useState(data);
  return <Modal title={supplier?"発注元の名前を変更":"発注元を登録"} detail={supplier?"送信済みの注文には当時の名前が残ります。":"同じ発注元の品目をまとめて表示できます。"} onClose={cancel} locked={busy}>
    <form onSubmit={async e=>{
      e.preventDefault();
      const next=await save({action:"supplier",id:supplier?.id,name},"発注元を保存しました。",old.revision);
      if(next){done?.(next,supplier?.id??old.nextId);cancel()}
    }}>
      <label className="field">発注元の名前<input required maxLength={80} value={name} onChange={e=>set(e.target.value)} placeholder="例　イオンネットスーパー"/></label>
      <Buttons cancel={cancel} busy={busy}><button className="primary" disabled={busy||!name.trim()}>{supplier?"変更を保存":"登録する"}</button></Buttons>
    </form>
  </Modal>
}

export function Suppliers(props:Props & {onFilter:(s:string)=>void;setup?:boolean}) {
  const {data,filter,onFilter,setup}=props;
  const [editing,setEditing]=useState<Supplier|null|"add">(null);
  if(!setup && !data.suppliers.length)return null;
  const active=data.suppliers.find(s=>String(s.id)===filter);
  return <div className="suppliers">
    <div className="pair"><strong>発注元</strong>
      {setup&&<div className="inline">
        {active&&<button className="link" onClick={()=>setEditing(active)}><Pencil size={14}/>名前を変更</button>}
        <button className="link" onClick={()=>setEditing("add")}><Plus size={15}/>発注元を登録</button>
      </div>}
    </div>
    <div className="choices" role="group" aria-label="発注元で絞り込む">
      {[{id:"all",name:"すべて"},...[...data.suppliers].sort(names),{id:"none",name:"未設定"}].map(s=>
        <button key={s.id} className="chip" aria-pressed={String(s.id)===filter} onClick={()=>onFilter(String(s.id))}>{s.name}</button>)}
    </div>
    {editing&&<SupplierEditor {...props} supplier={editing==="add"?undefined:editing} cancel={()=>setEditing(null)} done={(_,id)=>onFilter(String(id))}/>}
  </div>;
}

function TaxSetting({data,save,busy}:Pick<Props,"data"|"save"|"busy">) {
  const [edit,setEdit]=useState<{rate:number;rev:number}|null>(null);
  return <section className="panel tax-setting">
    <div><strong>共通税率　{data.tax_rate}%</strong><div className="sub">全発注元の税抜単価に適用</div></div>
    <button className="secondary" aria-label="共通税率を変更" onClick={()=>setEdit({rate:data.tax_rate,rev:data.revision})} disabled={busy}>
      <Pencil size={15}/>変更
    </button>
    {edit&&<Modal title="共通税率を変更" locked={busy} onClose={()=>setEdit(null)}>
      <form onSubmit={async e=>{
        e.preventDefault();
        if(await save({action:"taxRate",rate:edit.rate},"共通税率を変更しました。",edit.rev))setEdit(null);
      }}>
        <label className="field">消費税率（%）
          <NumberBox label="消費税率" min={0} max={100} value={edit.rate} onChange={rate=>setEdit({...edit,rate})}/>
        </label>
        <p className="fine tax-detail">全品目に共通です。税抜の単価にだけ税を加え、税込の単価はそのまま使います。発注リストの金額も変わります。</p>
        <Buttons cancel={()=>setEdit(null)} busy={busy}><button className="primary" disabled={busy}>保存する</button></Buttons>
      </form>
    </Modal>}
  </section>;
}

function StockPreview({value:v,current,line}:{value:ItemInput;current:number;line?:Line}){
  const {unit_name:unit,units_per_case:per,reorder_line_units:threshold}=v;
  const target=targetUnits(v);
  if(![current,per,target,threshold].every(Number.isSafeInteger) || current<0 || per<1 || per>100000 ||
      threshold<1 || threshold>1000000 || target>1000000) return <p className="full warning">入数、発注基準、目標在庫数、在庫を整数で入力してください。</p>;
  if(target<threshold)return <p className="full warning">目標在庫数は発注基準の{threshold}{unit}以上にしてください。</p>;
  const draft=line?.status==="draft";
  if(draft&&line.loose>=per)return <p className="full warning">新しい入数より少なくなるよう、先に発注リストのバラ数を調整してください。</p>;
  const plan=stockPlan({...v,warehouse_units:current},draft?{...line,units_per_case:per}:line);
  const pending=line?.status==="sent";
  const label=pending?"到着待ちの残り":draft?(line.auto_cases?"発注リスト（自動）":"発注リスト（手動）"):"発注候補";
  return <div className="full note" aria-live="polite">
    {plan.units>0?<strong>{label}　{quantity(plan.units,pending?line.units_per_case:per,unit)}
      <br/>{draft&&!line.selected?"注文対象外です。選択した場合の":""}入荷後 {plan.after}{unit}</strong>:
      <strong>{draft?"目標に達したため、保存すると自動の下書きが外れます。":"現在は発注候補の対象外です"}</strong>}
    {draft&&!line.auto_cases&&<div>自動なら{plan.cases?quantity(plan.suggested,per,unit):"目標に達したため追加なし"}</div>}
    <div>在庫が{threshold}{unit}未満で候補に表示し、目標の{target}{unit}までの不足分をケース単位で切り上げます。自動で注文はしません。</div>
  </div>;
}

function ItemEditor({item,close,onDone,...props}:Props & {item?:Item;close:()=>void;onDone:(id:number|null)=>void}) {
  const {data,save,busy,filter}=props;
  const [rev,setRev]=useState(data.revision);
  const [adding,setAdding]=useState(false);
  const [initial,setInitial]=useState(0);
  const [rawPrice,setRawPrice]=useState(item?.price?.yen.toString()??"");
  const [basis,setBasis]=useState<Price["basis"]>(item?.price?.basis??"case");
  const [tax,setTax]=useState<Price["tax"]>(item?.price?.tax??"included");
  const price=parsePrice(rawPrice);
  const invalidPrice=Number.isNaN(price);
  const [v,set]=useState<ItemInput>(()=>({
    name:item?.name??"",kind:item?.kind??"warehouse",unit_name:item?.unit_name??"個",units_per_case:item?.units_per_case??1,
    fixed_order_cases:item?.fixed_order_cases??1,reorder_line_units:item?.reorder_line_units||1,lead_days:item?.lead_days??2,
    target_units:item?.kind==="warehouse"?targetUnits(item)||undefined:undefined,
    supplier_id:item?item.supplier_id:(Number(filter)||null)
  }));
  const active=item?data.lines.filter(l=>l.item_id===item.id):[];
  const line=active.find(l=>l.status!=="closed");
  const warehouse=v.kind==="warehouse";
  const current=item?.warehouse_units??initial;
  const locked=!!(active.length||item?.warehouse_units);
  const put=(patch:Partial<ItemInput>)=>set(prev=>({...prev,...patch}));
  return <Modal title={item?"品目を編集":"品目を追加"} onClose={close} locked={busy} wide>
    <form onSubmit={async e=>{
      e.preventDefault();
      if(adding||invalidPrice)return;
      const details=warehouse?{...v,target_units:targetUnits(v),fixed_order_cases:item?.fixed_order_cases??1}:
        {...v,reorder_line_units:0,target_units:0};
      details.price=price===null?null:{yen:price,basis,tax};
      const next=await save({action:"item",id:item?.id,details,stock:warehouse&&!item?initial:undefined},item?"品目を変更しました。":"品目を追加しました。",rev);
      if(next){onDone(v.supplier_id);close()}
    }}>
      <div className="grid2">
        <label className="field full">品目名<input maxLength={100} required value={v.name} onChange={e=>put({name:e.target.value})} placeholder="例　オリーブオイル"/></label>
        <div className="field full">発注元<div className="inline">
          <select aria-label="発注元" value={v.supplier_id??""} onChange={e=>put({supplier_id:Number(e.target.value)||null})}>
            <option value="">未設定</option>{[...data.suppliers].sort(names).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button className="secondary" type="button" onClick={()=>setAdding(true)} disabled={busy||rev!==data.revision}><Plus size={15}/>新規</button>
        </div></div>
        <label className="field full">管理方法
          <select value={v.kind} disabled={locked} onChange={e=>put({kind:e.target.value as ItemInput["kind"]})}>
            <option value="warehouse">倉庫管理</option><option value="store">店舗のみ（目視で発注）</option>
          </select>
        </label>
        {locked&&<p className="fine full">在庫や発注記録がある間は管理方法と単位を固定します。</p>}
        <label className="field">1ケースの入数<NumberBox label="1ケースの入数" value={v.units_per_case} min={1} max={100000} onChange={n=>put({units_per_case:n})}/></label>
        <label className="field">バラの単位
          <select value={v.unit_name} required disabled={locked} onChange={e=>put({unit_name:e.target.value})}>
            {item && !UNIT_NAMES.includes(item.unit_name) &&
              <option value={item.unit_name} disabled>{item.unit_name}（登録済み）</option>}
            {UNIT_NAMES.map(unit=><option key={unit} value={unit}>{unit}</option>)}
          </select>
        </label>
        {line?.status==="draft"&&<p className="fine full">発注リストの入数も変更されます。注文済みの入数は変わりません。</p>}
        {warehouse?<>
          <label className="field">発注基準（バラ）<NumberBox label="発注基準" value={v.reorder_line_units} min={1} max={1000000} onChange={n=>put({reorder_line_units:n})}/></label>
          <label className="field">目標在庫数（バラ）<NumberBox label="目標在庫数" value={targetUnits(v)} min={v.reorder_line_units||1} max={1000000} onChange={n=>put({target_units:n})}/></label>
          {item?<div className="field">現在庫（バラ）<strong className="static-val">{current}{v.unit_name}</strong></div>:
            <label className="field">初期在庫（バラ）<NumberBox label="初期在庫" value={initial} onChange={setInitial}/></label>}
        </>:<label className="field">毎回の発注ケース数<NumberBox label="毎回の発注ケース数" value={v.fixed_order_cases} min={1} max={10000} onChange={n=>put({fixed_order_cases:n})}/></label>}
        <label className="field">到着までの日数<NumberBox label="到着までの日数" value={v.lead_days} max={365} onChange={n=>put({lead_days:n})}/></label>
        <section className="price-fields full grid2" aria-label="仕入れ価格">
          <label className="field full">単価（円・任意）
            <input type="text" inputMode="numeric" aria-label="単価（円）" autoComplete="off" placeholder="未設定"
              value={rawPrice} aria-invalid={invalidPrice} aria-describedby="price-hint" onChange={e=>setRawPrice(e.target.value)}/>
          </label>
          <label className="field">価格単位
            <select value={basis} onChange={e=>setBasis(e.target.value as Price["basis"])}>
              <option value="case">ケース単価</option><option value="unit">バラ単価</option>
            </select>
          </label>
          <label className="field">税区分
            <select value={tax} onChange={e=>setTax(e.target.value as Price["tax"])}>
              <option value="included">税込</option><option value="excluded">税抜</option>
            </select>
          </label>
          <p id="price-hint" className={"full fine"+(invalidPrice?" danger-text":"")} aria-live="polite">
            {invalidPrice?"単価は0以上の整数で入力してください。":price===null?
              "空欄でも発注できます。金額の合計には含まれません。":
              (basis==="case"?"1ケース":"バラ1"+v.unit_name)+"あたり "+yen(price)+(tax==="included"?"（税込）":"（税抜・共通税率"+data.tax_rate+"%）")}
          </p>
        </section>
        {warehouse&&<StockPreview value={v} current={current} line={line}/>}
        <p className="fine full">自分で注文するときもメールで依頼するときも、0日なら当日、2日なら注文の2日後が到着目安です。</p>
      </div>
      <Buttons cancel={close} busy={busy}><button className="primary" disabled={busy||adding||invalidPrice||!v.name.trim()||(warehouse&&targetUnits(v)<v.reorder_line_units)}>保存する</button></Buttons>
    </form>
    {adding&&<SupplierEditor {...props} cancel={()=>setAdding(false)} done={(s,id)=>{if(s.revision===rev+1){setRev(s.revision);put({supplier_id:id})}}}/>}
  </Modal>
}

export function Products(props:Props & {setup:boolean;openNew:boolean;onDismiss:()=>void;onFilter:(s:string)=>void;print:()=>void;manage:()=>void}) {
  const {data,filter,busy,save,setup,go,onFilter,openNew,onDismiss}=props;
  const [query,setQuery]=useState("");
  const [edit,setEdit]=useState<Item|"new"|null>(null);
  const [focus,setFocus]=useState<{i:Item; action:"archive"|"withdraw"|"setStock";rev:number}|null>(null);
  const items=data.items.filter(i=>i.active && (setup||i.kind==="warehouse")).sort(names);
  const match=itemMatcher(query);
  const list=items.filter(i=>matches(filter,i.supplier_id)&&match(i.name,supplierName(data,i.supplier_id)));
  const close=()=>setFocus(null);
  const isWithdraw=focus?.action==="withdraw";
  return <>
    {setup&&<TaxSetting data={data} save={save} busy={busy}/>}
    <section className="panel">
      <Heading title={setup?"登録品目":"倉庫在庫"} count={list.length}>
        {setup?<button className="primary" onClick={()=>setEdit("new")}><Plus size={17}/>品目を追加</button>:
        <div className="inline"><BulkWithdraw items={items.filter(i=>matches(filter,i.supplier_id))} data={data} save={save} busy={busy}/><button className="icon" title="在庫・最終発注一覧を印刷" aria-label="印刷" onClick={props.print}><Printer size={18}/></button></div>}
      </Heading>
      {items.length>0&&<div className="panel-search"><input type="search" placeholder="品目名・発注元で検索" aria-label="品目を検索" value={query} onChange={e=>setQuery(e.target.value)}/></div>}
      {!list.length&&<Empty>{items.length?"該当する品目はありません。":setup?"「品目を追加」から商品を登録しましょう。":<button className="link" onClick={()=>go("品目設定")}>品目設定で倉庫管理品を登録する<ArrowUpRight size={16}/></button>}</Empty>}
      {list.map(i=>{
        const low=i.warehouse_units<i.reorder_line_units;
        const tracked=data.lines.find(l=>l.item_id===i.id && l.status!=="closed");
        const select=(action:"archive"|"withdraw"|"setStock")=>setFocus({i,action,rev:data.revision});
        return <div key={i.id} className="row product">
          <span className="row-icon"><Boxes size={19}/></span>
          <div className="grow"><strong>{i.name}</strong><div className="sub">{supplierName(data,i.supplier_id)}{setup&&(i.kind==="store"?" ・ 店舗のみ":" ・ 倉庫管理")}</div>
            {i.kind==="warehouse"&&<div className="sub stock-goal"><b>目標 {targetUnits(i)}{i.unit_name}</b> · 基準 {i.reorder_line_units}{i.unit_name}未満</div>}
            {setup&&<div className="sub price-info">{i.price?
              (i.price.basis==="case"?"ケース単価":"バラ単価")+" "+yen(i.price.yen)+(i.price.tax==="included"?"（税込）":"（税抜）"):"単価未設定"}</div>}
            {setup&&<div className="sub">1ケース {i.units_per_case}{i.unit_name}{i.kind==="store"&&" · 毎回 "+i.fixed_order_cases+"ケース"} · 到着目安 {i.lead_days?i.lead_days+"日後":"当日"}</div>}
          </div>
          {!setup&&<div className="balance"><strong>{amount(i)}</strong><div className="sub">{i.warehouse_units}{i.unit_name} {tracked?<span className="tag">{tracked.status==="sent"?"到着待ち":"リスト追加済"}</span>:low?<span className="tag amber">候補</span>:null}</div></div>}
          <div className="row-actions">{setup?<><button className="secondary" onClick={()=>setEdit(i)}><Pencil size={15}/>編集</button>
            {i.kind==="warehouse"&&<button className="link" onClick={()=>select("setStock")}>実数変更</button>}
            <button className="icon" aria-label={i.name+"を登録から外す"} onClick={()=>select("archive")}><Trash2 size={17}/></button></>:
            <><button className="secondary" onClick={()=>select("setStock")}>実数を修正</button><button className="primary" disabled={!i.warehouse_units} onClick={()=>select("withdraw")}><PackageMinus size={17}/>持ち出す</button></>}</div>
        </div>
      })}
    </section>
    {setup&&<div className="flex-end"><button className="secondary" onClick={props.manage}><ClipboardPlus size={17}/>データ管理・復元</button></div>}
    {(edit||openNew)&&<ItemEditor {...props} item={edit==="new"||!edit?undefined:edit} close={()=>{setEdit(null);onDismiss()}} onDone={id=>{setQuery("");if(!matches(filter,id))onFilter("all")}}/>}
    {focus&&(focus.action==="archive"?
      <Confirm title="品目を登録から外しますか？" busy={busy} danger yes="登録から外す" cancel={close}
        onConfirm={async()=>{if(await save({action:"archive",id:focus.i.id},"登録から外しました。",focus.rev))close()}}>
        <p>{focus.i.name}を一覧から外し、発注リストの下書きも取り除きます。</p>
      </Confirm>:
      <QuantityDialog name={focus.i.name} title={isWithdraw?"倉庫から持ち出す":"倉庫の実数に合わせる"} per={focus.i.units_per_case} unit={focus.i.unit_name}
        allowZero={!isWithdraw} initial={isWithdraw?0:focus.i.warehouse_units} max={isWithdraw?focus.i.warehouse_units:Number.MAX_SAFE_INTEGER}
        notice={"現在 "+amount(focus.i)+(isWithdraw?"":"。入力した数量が新しい在庫になります。")}
        submit={isWithdraw?"持ち出す":"実数を保存"} busy={busy} close={close}
        save={units=>save({action:isWithdraw?"withdraw":"setStock",itemId:focus.i.id,units},"倉庫在庫を更新しました。",focus.rev)}/>)}
  </>
}
