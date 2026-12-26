import {initial, jstDate, noSchedule} from "../lib/domain.ts";
import {transition} from "../lib/inventory.ts";
export const NOW=Date.parse("2026-12-25T02:00:00Z");
export const arrive={...noSchedule(),date:jstDate(NOW), start:"16:00",end:"18:00"};
export const item=(name="牛乳",stock=0,patch={})=>({action:"item",stock,
  details:{name,supplier_id:null,kind:"warehouse",unit_name:"本",units_per_case:10,reorder_line_units:10,lead_days:2,fixed_order_cases:1,...patch}});
export const add=(...ids)=>({action:"add",ids});
export const draftIds=s=>s.lines.filter(l=>l.status==="draft"&&l.selected).map(l=>l.id);
export const order=(s,channel="self",schedule=arrive)=>({action:"order",ids:draftIds(s),channel,schedule});
export const receive=(id,units=10,cancelRest=false)=>({action:"receive",entries:[{id,units,cancelRest}]});
export const undo=(id,from="closed")=>({action:"undo",id,from});
export const withdraw=(units=1,itemId=1)=>({action:"withdraw",itemId,units});
export const run=(...actions)=>actions.reduce((s,a)=>transition(s,typeof a==="function"?a(s):a,s.revision,NOW),initial(NOW));
export const step=(s,a,time=NOW)=>transition(s,typeof a==="function"?a(s):a,s.revision,time);
export const pending=(stock=0)=>run(item("牛乳",stock),add(1),order);
export const main=s=>s.lines[0].id;
export const qty=s=>s.items[0].warehouse_units;
export const legacy=s=>({
  revision:s.revision,suppliers:s.suppliers,items:s.items.map(i=>({...i,store_base_units:0})),
  lines:s.lines.map(({completed_at,loose,selected,start,end,channel,...l})=>({...l,last_closed_action:null,last_closed_units:0,last_closed_stock_credited:0})),
  events:s.events,settings:{recipient_email:"orders@example.com"}
});
