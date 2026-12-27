import {useLayoutEffect,useMemo,useRef,useState} from "react";
import { type Item, type Line, type Supplier, type State, quantity, ordered } from "../lib/domain.ts";
import {supplierGroups,type ShoppingList} from "../lib/orders.ts";
import {measureShoppingPages,type PaperGroup} from "./shopping-pages.ts";
function shortDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric" }) : "—";
}
function printedDate(iso: string) {
  return new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function ShoppingReport({data,list,printedAt}:{data:State;list:ShoppingList;printedAt:string|null}) {
  const {items,selected,stale}=list;
  const groups=useMemo(()=>supplierGroups(data,items,selected).map(g=>({...g,total:g.rows.length})),[data,items,selected]);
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
    <header className="print-report-header"><h1>今回の買い物</h1><p>{selected.length}品目 · 印刷 {date}{pages.length>1&&" · "+(index+1)+" / "+pages.length+"ページ"}</p></header>
    {stale.length>0?<p>入数が変更された品目があります。品目設定で保存し直してから印刷してください。</p>:
      !selected.length?<p>印刷する品目にチェックを入れてください。</p>:
      page.map(({id,name,rows,total})=><table className="print-supplier-table" key={String(id)}>
        <colgroup><col className="shopping-check"/><col/><col className="shopping-qty"/></colgroup>
        <thead>
          <tr className="print-supplier-heading"><th colSpan={3}>{name}<span>全{total}品目</span></th></tr>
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
  if (line.status === "draft") return "発注リスト";
  if (line.status === "sent") return line.received_units > 0 ? "一部受取・残り待ち" : "到着待ち";
  if (line.cancelled_units > 0) return line.received_units > 0 ? "一部受取・残り取消" : "未着分取消";
  return line.received_units >= ordered(line) ? "全数受取済み" : "完了";
}
function orderTone(line: Line) {
  if (line.status === "draft") return "ordering";
  if (line.status === "sent") return "waiting";
  return line.cancelled_units > 0 ? "cancelled" : "received";
}

export function PrintReport({ items, lines, suppliers, printedAt }: { items: Item[]; lines: Line[]; suppliers: Supplier[]; printedAt: string }) {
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
  const groups = Array.from(items.reduce((map, item) => {
    const key = String(item.supplier_id ?? "unassigned");
    if (!map.has(key)) map.set(key, { key, name: supplierNames.get(item.supplier_id ?? -1) ?? "発注元未設定", items: [] as Item[] });
    map.get(key)!.items.push(item);
    return map;
  }, new Map<string, { key: string; name: string; items: Item[] }>()).values()).sort((a, b) => a.key === "unassigned" ? 1 : b.key === "unassigned" ? -1 : a.name.localeCompare(b.name, "ja"));

  return <div className="print-report">
    <header className="print-report-header"><h1>在庫・最終発注一覧</h1><p>{items.length}品目 · 印刷 {printedDate(printedAt)}</p></header>
    {groups.map((group) => <table className="print-supplier-table" key={group.key}>
      <colgroup><col className="print-col-item"/><col className="print-col-setting"/><col className="print-col-stock"/><col className="print-col-order"/><col className="print-col-status"/></colgroup>
      <thead><tr className="print-supplier-heading"><th colSpan={5}>{group.name} <span>{group.items.length}品目</span></th></tr><tr><th>品目</th><th>設定数<small className="print-column-note">毎回の発注数</small></th><th>現在の倉庫在庫</th><th>直近の発注（数・日付）</th><th>発注の状態</th></tr></thead>
      <tbody>{group.items.sort((a, b) => a.name.localeCompare(b.name, "ja")).map((item) => {
        const latest = latestByItem.get(item.id);
        const q = (l:Line) => quantity(ordered(l),l.units_per_case,l.unit_name_at_order??item.unit_name);
        const statuses = activeByItem.get(item.id) ?? (latest ? [latest] : []);
        return <tr className="print-item-row" key={item.id}><td>{item.name}</td><td>{quantity(item.fixed_order_cases*item.units_per_case,item.units_per_case,item.unit_name)}</td><td>{item.kind === "warehouse" ? stockQuantity(item) : "対象外"}</td><td>{latest ? `${q(latest)} · ${shortDate(latest.sent_at)}` : "—"}</td><td>{statuses.length ? statuses.map((line) => <span className={`print-status ${orderTone(line)}`} key={line.id}>{orderStatus(line)}{line.status !== "closed" && <small>{q(line)}{line.status === "sent" ? ` · ${shortDate(line.sent_at)}` : ""}</small>}</span>) : <span className="print-status cancelled">保存中の履歴なし</span>}</td></tr>;
      })}</tbody>
    </table>)}
    {!groups.length && <p>印刷する品目はありません。</p>}
  </div>;
}
