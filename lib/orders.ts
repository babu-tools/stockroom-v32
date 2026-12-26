import {type State,type Line, ordered, quantity,supplierName, jstDate} from "./domain.ts";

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
