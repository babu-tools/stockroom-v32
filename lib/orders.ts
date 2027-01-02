import {type State,type Line,type Item, ordered, quantity,supplierName, jstDate, arrivalDate} from "./domain.ts";
import {matches} from "./item-search.ts";
import {orderTotals} from "./pricing.ts";

// Search hides rows on screen. Supplier scope and checkboxes determine both printing and ordering.
export function shoppingList(data:State,filter:string) {
  const items=new Map(data.items.map(i=>[i.id,i]));
  const visible=data.lines.filter(l=>l.status==="draft"&&matches(filter,items.get(l.item_id)!.supplier_id));
  const selected=visible.filter(l=>l.selected);
  const stale=selected.filter(l=>l.units_per_case!==items.get(l.item_id)!.units_per_case);
  const groups=supplierGroups(data,items,selected);
  const totals=selected.length&&!stale.length ? orderTotals(groups,items,data.tax_rate) : null;
  return {items,visible,selected,stale,groups,totals};
}
export type ShoppingList=ReturnType<typeof shoppingList>;

export function supplierGroups(data:State,items:Map<number,Item>,lines:Line[]) {
  const groups=new Map<number|null,Line[]>();
  for(const line of lines) {
    const id=items.get(line.item_id)!.supplier_id;
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(line);
  }
  return [...groups].map(([id,rows])=>({id,rows,name:supplierName(data,id)}))
    .sort((a,b)=>a.name.localeCompare(b.name,"ja"));
}

// Preview only the checked items. The saved dates are fixed when the order is confirmed.
export function arrivalGroups(lines:Line[],items:Map<number,Item>,now:number) {
  const byDay=new Map<string,Line[]>();
  for(const line of lines){
    const date=arrivalDate(now,items.get(line.item_id)!.lead_days);
    if(!byDay.has(date))byDay.set(date,[]);
    byDay.get(date)!.push(line);
  }
  return [...byDay.entries()].sort(([a],[b])=>a.localeCompare(b));
}

export function orderMessage(state:State, drafts:Line[], day=jstDate()) {
  const items=new Map(state.items.map(i=>[i.id,i]));
  const labels=new Set(drafts.map(l=>supplierName(state,items.get(l.item_id)!.supplier_id)));
  const subject="【発注依頼】"+day+" "+(labels.size===1?[...labels][0]:"複数の発注元");
  const rows=drafts.map(l=>{
    const i=items.get(l.item_id)!;
    return "・【"+supplierName(state,i.supplier_id)+"】"+i.name+"　"+quantity(ordered(l),l.units_per_case,i.unit_name)+
      "（1ケース "+l.units_per_case+i.unit_name+"）";
  });
  const body=["発注担当者様\n\n以下の商品の発注をお願いします。\n",...rows,"\nよろしくお願いします。"].join("\n");
  const url="mailto:"+encodeURIComponent(state.recipient).replace(/%40/g,"@")+"?subject="+encodeURIComponent(subject)+"&body="+encodeURIComponent(body);
  return {subject,body,url};
}
export type Delivery={key:string;label:string;date:string;start:string|null;end:string|null;lines:Line[]};
export function homeDeliveries(incoming:Delivery[],day:string) {
  const today=incoming.filter(g=>g.date===day);
  const overdue=incoming.filter(g=>g.date<day);
  const featured=today.length?[...overdue.slice(0,2),...today]:incoming.slice(0,4);
  return {today,overdue,featured};
}
export function deliveries(lines:Line[]):Delivery[] {
  const groups=new Map<string,Delivery>();
  for(const l of lines) {
    if(l.status!=="sent") continue;
    const key=JSON.stringify([l.batch_id,l.due_date,l.start,l.end,l.channel==="self"?null:l.supplier_id_at_order]);
    if(!groups.has(key)) groups.set(key,{key,label:"",date:l.due_date!,start:l.start,end:l.end,lines:[]});
    groups.get(key)!.lines.push(l);
  }
  for (const g of groups.values()) g.label=Array.from(new Set(g.lines.map(l=>l.supplier_name))).join("・");
  return [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)||(a.start||"24").localeCompare(b.start||"24"));
}
