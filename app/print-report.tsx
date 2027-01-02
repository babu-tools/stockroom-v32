import {useLayoutEffect,useMemo,useRef,useState} from "react";
import { type Item, type Line, type Supplier, type State, quantity, ordered, remaining, targetUnits } from "../lib/domain.ts";
import type {ShoppingList} from "../lib/orders.ts";
import {amountText,missingText,totalLabel,type Amount} from "../lib/pricing.ts";
import {measureShoppingPages,measureWarehousePages,type PaperGroup} from "./print-pages.ts";
function shortDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }) : "—";
}
function printedDate(iso: string) {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function PrintAmount({amount,grand=false}:{amount:Amount;grand?:boolean}){
  const label=grand?totalLabel(amount):amount.missing?"設定分（税込）":"発注元合計（税込）";
  return <div className="print-amount">
    {amount.missing>0&&<small>{missingText(amount)}</small>}
    {label} <b>{amountText(amount)}</b>
  </div>;
}

export function ShoppingReport({list,printedAt}:{data:State;list:ShoppingList;printedAt:string|null}) {
  const {items,selected,stale,totals}=list;
  const groups=useMemo(()=>list.groups.map(g=>({...g,total:g.rows.length})),[list.groups]);
  const report=useRef<HTMLDivElement>(null);
  const [layout,setLayout]=useState<{groups:PaperGroup[];at:string;pages:PaperGroup[][]}>();
  const pages=layout?.groups===groups&&layout.at===printedAt?layout.pages:[groups];
  useLayoutEffect(()=>{
    if(!printedAt){setLayout(undefined);return}
    if(!selected.length||stale.length||!report.current)return;
    setLayout({groups,at:printedAt,pages:measureShoppingPages(report.current,groups)});
  },[printedAt,groups,selected.length,stale.length]);
  const date=printedDate(printedAt??new Date().toISOString());
  return <div ref={report} className="print-report shopping-report">
    {pages.map((page,index)=><div className="shopping-page" key={index}>
    <header className="print-report-header"><h1>今回の買い物</h1><p>{selected.length}品目 · 印刷 {date}{pages.length>1&&" · "+(index+1)+" / "+pages.length+"ページ"}</p>
      {totals&&<div className="print-grand">
        <span>チェックした品目の合計　共通税率 {totals.rate}%</span>
        <PrintAmount amount={totals.total} grand/>
      </div>}
    </header>
    {stale.length>0?<p>入数が変更された品目があります。品目設定で保存し直してから印刷してください。</p>:
      !selected.length?<p>印刷する品目にチェックを入れてください。</p>:
      page.map(({id,name,rows,total})=><table className="print-supplier-table" key={String(id)}>
        <colgroup><col className="shopping-check"/><col/><col className="shopping-qty"/></colgroup>
        <thead>
          <tr className="print-supplier-heading"><th colSpan={3}>
            <div className="print-cost-line">
              <div>{name}<span>全{total}品目</span></div>
              {totals&&<PrintAmount amount={totals.suppliers.get(id)!.amount}/>}
            </div>
          </th></tr>
          <tr><th scope="col">確認</th><th scope="col">品目名</th><th scope="col">注文数量</th></tr>
        </thead>
        <tbody>{rows.map(line=>{
          const item=items.get(line.item_id)!;
          const units=ordered(line);
          return <tr key={line.id}>
            <td><span className="shopping-box" aria-hidden="true"/></td>
            <td>{item.name}</td>
            <td><b>{quantity(units,line.units_per_case,item.unit_name)}</b>
              {line.units_per_case>1&&line.cases>0&&<small>（計{units}{item.unit_name}）</small>}</td>
          </tr>
        })}</tbody>
      </table>)}
    </div>)}
  </div>
}
function stockQuantity(item: Item) {
  const perCase = Math.max(1, item.units_per_case);
  if(perCase===1)return item.warehouse_units+item.unit_name;
  const cases = Math.floor(item.warehouse_units / perCase);
  const loose = item.warehouse_units % perCase;
  const detail = cases > 0
    ? `${cases}ケース${loose ? `＋${loose}${item.unit_name}` : ""}`
    : loose ? `バラ${loose}${item.unit_name}` : "0ケース";
  return `${item.warehouse_units}${item.unit_name}（${detail}）`;
}
function orderStatus(line: Line) {
  if (line.status === "draft") return line.selected?"発注リスト":"発注リスト（未選択）";
  if (line.status === "sent") return line.received_units > 0 ? "一部受取・残り待ち" : "到着待ち";
  if (line.cancelled_units > 0) return line.received_units > 0 ? "一部受取・残り取消" : "未着分取消";
  return line.received_units >= ordered(line) ? "全数受取済み" : "完了";
}
function orderTone(line: Line) {
  if (line.status === "draft") return "ordering";
  if (line.status === "sent") return "waiting";
  return line.cancelled_units > 0 ? "cancelled" : "received";
}

function warehouseData(items:Item[],lines:Line[],suppliers:Supplier[]) {
  const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  const latestByItem = new Map<number, Line>();
  const activeByItem = new Map<number, Line[]>();
  for (const line of lines) {
    if (line.hidden_at) continue;
    if (line.status !== "closed") {
      const active = activeByItem.get(line.item_id) ?? [];
      active.push(line);
      activeByItem.set(line.item_id, active);
    }
    if (line.status === "draft") continue;
    const previous = latestByItem.get(line.item_id);
    if (!previous || (line.sent_at ?? "").localeCompare(previous.sent_at ?? "") > 0 || (line.sent_at === previous.sent_at && line.id > previous.id)) {
      latestByItem.set(line.item_id, line);
    }
  }
  const activeItems=items.filter(item=>item.active);
  const groups = Array.from(activeItems.reduce((map, item) => {
    const key = String(item.supplier_id ?? "unassigned");
    if (!map.has(key)) map.set(key, { key, name: supplierNames.get(item.supplier_id ?? -1) ?? "発注元未設定", items: [] as Item[] });
    map.get(key)!.items.push(item);
    return map;
  }, new Map<string, { key: string; name: string; items: Item[] }>()).values()).sort((a, b) => a.key === "unassigned" ? 1 : b.key === "unassigned" ? -1 : a.name.localeCompare(b.name, "ja"));

  for(const group of groups)group.items.sort((a,b)=>a.name.localeCompare(b.name,"ja"));
  return {groups,total:activeItems.length,latestByItem,activeByItem};
}

function WarehouseRow({item,data}:{item:Item;data:ReturnType<typeof warehouseData>}) {
  const latest=data.latestByItem.get(item.id);
  const q=(l:Line)=>quantity(ordered(l),l.units_per_case,l.unit_name_at_order??item.unit_name);
  const statuses=data.activeByItem.get(item.id)??(latest?[latest]:[]);
  return <tr className="print-item-row">
    <td>{item.name}</td>
    <td>{item.kind==="warehouse"?targetUnits(item)+item.unit_name:"固定 "+quantity(item.fixed_order_cases*item.units_per_case,item.units_per_case,item.unit_name)}</td>
    <td>{item.kind==="warehouse"?stockQuantity(item):"対象外"}</td>
    <td>{latest?`${q(latest)} · ${shortDate(latest.sent_at)}`:"—"}</td>
    <td>{statuses.length?statuses.map(line=>
      <span className={`print-status ${orderTone(line)}`} key={line.id}>
        {orderStatus(line)}
        {line.status==="draft"&&<small>{q(line)}</small>}
        {line.status==="sent"&&<small>未着 {quantity(remaining(line),line.units_per_case,line.unit_name_at_order??item.unit_name)} · {shortDate(line.sent_at)}</small>}
      </span>):<span className="print-status cancelled">保存中の履歴なし</span>}</td>
  </tr>;
}

export function PrintReport({items,lines,suppliers,printedAt}:{
  items:Item[];lines:Line[];suppliers:Supplier[];printedAt:string|null;
}) {
  const data=useMemo(()=>warehouseData(items,lines,suppliers),[items,lines,suppliers]);
  const report=useRef<HTMLDivElement>(null);
  const [layout,setLayout]=useState<{data:typeof data;at:string;pages:ReturnType<typeof measureWarehousePages>}>();
  const pages=layout?.data===data&&layout.at===printedAt?layout.pages:undefined;
  useLayoutEffect(()=>{
    if(!printedAt){setLayout(undefined);return}
    if(!data.total||!report.current)return;
    setLayout({data,at:printedAt,pages:measureWarehousePages(report.current)});
  },[data,printedAt]);
  const date=printedDate(printedAt??new Date().toISOString());
  const header=<header className="print-report-header">
    <h1>在庫・最終発注一覧</h1><p>全体 {data.total}品目 · 印刷 {date}</p>
  </header>;
  return <div ref={report} className="print-report warehouse-report">
    {!data.total&&<>{header}<p>印刷する品目はありません。</p></>}
    {data.groups.map((group,i)=>{
      const {ends,compact}=pages?.[i]??{ends:[group.items.length],compact:false};
      return ends.map((end,part)=><div className={"warehouse-page"+(compact?" compact":"")} key={group.key+"-"+part}>
        {header}
        <table className="print-supplier-table">
          <colgroup><col className="print-col-item"/><col className="print-col-setting"/><col className="print-col-stock"/><col className="print-col-order"/><col className="print-col-status"/></colgroup>
          <thead>
            <tr className="print-supplier-heading"><th colSpan={5}>
              <div className="warehouse-supplier"><strong>{group.name}</strong>
                <span>全{group.items.length}品目{ends.length>1&&"　"+(part+1)+" / "+ends.length+"ページ"}</span>
              </div>
            </th></tr>
            <tr><th>品目</th><th>目標在庫数<small className="print-column-note">店舗は発注数</small></th><th>現在の倉庫在庫</th><th>直近の発注（数・日付）</th><th>発注の状態</th></tr>
          </thead>
          <tbody>{group.items.slice(ends[part-1]??0,end).map(item=>
            <WarehouseRow key={item.id} data={data} item={item}/>)}</tbody>
        </table>
      </div>);
    })}
  </div>;
}
