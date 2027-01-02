import {z} from "zod";
import {
  baseLine, checked, ensure, eventSchema, initial, InventoryError, itemSchema, movementSchema,
  prune, supplierName, supplierSchema, type State, jstDate, DAY
} from "./domain.ts";

export const MAX_FILE=32*1024*1024;
export function backupDue(s:State,now=Date.now()) {
  return !!(s.items.length||s.suppliers.length||s.notes.length||s.recipient) && now-Date.parse(s.backup_at??s.created_at)>=7*DAY;
}
const format="stockroom-device-v32";
const cannotRead="読み込めないファイルです。STOCKROOMのバックアップかv31の出力を選んでください。";
const envelope=z.object({
  format:z.literal(format),savedAt:z.string().datetime(),data:z.unknown(),checksum:z.string().regex(/^[0-9a-f]{64}$/)
}).strict();
async function checksum(payload:unknown) {
  const bytes=new TextEncoder().encode(JSON.stringify(payload));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function encodeBackup(data:State, now=Date.now()) {
  const payload={format,savedAt:new Date(now).toISOString(),data:prune(checked(data),now)};
  const text=JSON.stringify({...payload, checksum:await checksum(payload)});
  ensure(new Blob([text]).size<=MAX_FILE,"ファイルが大きすぎます。このままでは復元できません。");
  return {text,savedAt:payload.savedAt,filename:"stockroom-"+jstDate(now)+"-"+new Date(now+9*3600000).toISOString().slice(11,19).replaceAll(":","")+".json"};
}
export type Preview={data:State; source:"v31"|"v32"; savedAt:string|null; warnings:string[]};
function decode(text:string) {
  ensure(new Blob([text]).size<=MAX_FILE,"ファイルは32MB以内で選択してください。");
  try { return JSON.parse(text.replace(/^\uFEFF/,"")) as unknown; }
  catch { throw new InventoryError(cannotRead); }
}

// v31 GET /api returns a single, consistent snapshot. Its separate movement feed
// does not include item IDs or the entire history. Never infer stock from it.
const legacy=z.object({
  revision:z.number().int().nonnegative(),
  suppliers:z.array(supplierSchema),
  items:z.array(itemSchema.extend({store_base_units:z.number().int()})),
  lines:z.array(baseLine.extend({completed_at:z.string().datetime().nullable().optional()})),
  events:z.array(eventSchema),
  settings:z.object({recipient_email:z.string().optional()}),
}).strict();
const legacyLog=z.object({movements:z.array(movementSchema.strip())});
export function fromV31(input:unknown, movements?:unknown, now=Date.now()):Preview {
  const parsed=legacy.safeParse(input);
  ensure(parsed.success,cannotRead);
  const old=parsed.data;
  const s=initial(now);
  s.suppliers=old.suppliers;
  s.items=old.items.map(({store_base_units:_, ...i})=>i);
  s.events=old.events;
  s.recipient=old.settings.recipient_email||"";
  const warnings=["v31で削除済みの履歴は復元されません。現在庫はそのまま移します。"];
  if (movements!==undefined) {
    const log=legacyLog.safeParse(movements);
    ensure(log.success,"在庫変更履歴の形式を確認してください。");
    s.movements=log.data.movements;
    warnings.push("v31の在庫変更履歴は直近100件までです。残高には加算しません。");
  } else warnings.push("在庫変更履歴の別ファイルは未選択です。現在庫と発注・受取記録は移せます。");
  let estimated=0;
  const last=new Map<number,string>();
  for (const e of s.events) if(e.event_type==="receive"||e.event_type==="cancel_remaining") {
    if (Date.parse(e.created_at)>Date.parse(last.get(e.order_line_id)??"1970-01-01")) last.set(e.order_line_id,e.created_at);
  }
  const items=new Map(s.items.map(i=>[i.id,i]));
  s.lines=old.lines.map(l=>{
    const i=items.get(l.item_id);
    ensure(i,"旧版で注文に対応する品目が見つかりません。");
    const draft=l.status==="draft";
    let completed=l.completed_at??last.get(l.id);
    if(l.status==="closed" && !completed) { completed=new Date(now).toISOString(); estimated++; }
    return {
      ...l, loose:0,selected:true,start:null,end:null,channel:draft?null:"legacy",
      batch_id:draft?null:l.batch_id||"legacy-"+l.id,
      completed_at:l.status==="closed"?completed!:null,
      item_name:draft?null:l.item_name||i.name,
      unit_name_at_order:draft?null:l.unit_name_at_order||i.unit_name,
      supplier_id_at_order:draft?null:l.item_name?l.supplier_id_at_order:i.supplier_id,
      supplier_name:draft?null:l.supplier_name||supplierName(s,i.supplier_id)
    };
  });
  if(estimated) warnings.push("完了日が不明な"+estimated+"件には移行日を設定しました。");
  for (const rows of [s.suppliers,s.items,s.lines,s.events])
    for (const row of rows) s.nextId=Math.max(s.nextId,row.id+1);
  return preview(checked(s),"v31",null,warnings,now);
}
function preview(data:State,source:Preview["source"],savedAt:string|null,warnings:string[],now:number):Preview {
  const next=prune(data,now);
  const removed=(data.lines.length-next.lines.length)+(data.movements.length-next.movements.length)+(data.events.length-next.events.length);
  if(data.notes.length>next.notes.length) warnings.push("期限を過ぎた完了メモは復元されません。");
  if (removed) warnings.push("復元対象外の明細・履歴が"+removed+"件あります。");
  if(next.lines.some(l=>l.status==="draft" && next.items.find(i=>i.id===l.item_id)?.units_per_case!==l.units_per_case))
    warnings.push("入数が異なる下書きは品目設定で再保存してください。");
  return {data:next,source,savedAt,warnings};
}
export async function decodeBackup(text:string, logText?:string, now=Date.now()):Promise<Preview> {
  const raw=decode(text);
  const parsed=envelope.safeParse(raw);
  if(!parsed.success) return fromV31(raw,logText?decode(logText):undefined,now);
  ensure(!logText,"v32の復元にはバックアップ1ファイルだけを選んでください。");
  const {checksum:digest,...payload}=parsed.data;
  ensure(await checksum(payload)===digest,"ファイルの破損または変更を検出しました。別のバックアップを選んでください。");
  const s=checked(payload.data);
  ensure(Date.parse(payload.savedAt)<=now+300000,"バックアップが未来の日付です。端末の日付を確認してください。");
  s.backup_at=payload.savedAt;
  return preview(s,"v32",payload.savedAt,[],now);
}
