import { z } from "zod";

export const DAY = 86_400_000;
export const RETAIN = 30 * DAY;
export const jstDate = (t = Date.now()) => new Date(t + 9 * 3_600_000).toISOString().slice(0, 10);
export const arrivalDate = (orderedAt:number, leadDays:number) => jstDate(orderedAt + leadDays * DAY);
export function isDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}
export function validWindow(s: Schedule) {
  return (!s.start && !s.end) || (!!s.start && !!s.end && s.start < s.end);
}
export class InventoryError extends Error {}
export function ensure(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new InventoryError(msg);
}
export const CONFLICT = "別の画面でデータが変更されました。入力を閉じて最新の内容を確認してください。";
export const INVALID = "データの形式が正しくありません。内容を確認してください。";
const num = z.number().int().safe().nonnegative();
const id = num.positive();
const flag = z.union([z.literal(0), z.literal(1)]);
const validText = (x:string) => !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(x);
const name = (len: number) => z.string().trim().min(1).max(len).refine(validText);
export const emailSchema = z.string().trim().max(200).regex(/^[^\s@?&,;#<>]+@[^\s@?&,;#<>]+\.[^\s@?&,;#<>]+$/).refine(validText);
const iso = z.string().datetime().refine(s => Number.isFinite(Date.parse(s)));
const date = z.string().refine(isDay);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const times = { start: clock, end: clock };
export const scheduleSchema = z.object({date: date.nullable(), ...times}).strict();
export type Schedule = z.infer<typeof scheduleSchema>;
export const noSchedule = (): Schedule => ({date:null, start:null, end:null});
export const supplierSchema = z.object({id, name:name(80)}).strict();
export const itemInput = z.object({
  name: name(100), supplier_id: id.nullable(), kind: z.enum(["warehouse","store"]),
  unit_name:name(12), units_per_case:id.max(100000), fixed_order_cases:id.max(10000),
  reorder_line_units:num.max(1000000), lead_days:num.max(365)
}).strict();
export const itemSchema = itemInput.extend({
  id, active:flag, warehouse_units:num, inventory_revision:num
});
export const baseLine = z.object({
  id, item_id:id, batch_id:name(160).nullable(),
  cases:num.max(10000), units_per_case:id.max(100000), received_units:num, cancelled_units:num,
  status:z.enum(["draft","sent","closed"]), sent_at:iso.nullable(), due_date:date.nullable(),
  hidden_at:iso.nullable(), item_name:name(100).nullable(), unit_name_at_order:name(12).nullable(),
  supplier_id_at_order:id.nullable(), supplier_name:name(100).nullable(),
  inventory_revision_at_receipt:num.nullable()
});
const lineSchema = baseLine.extend({
  loose:num, selected:z.boolean(), completed_at:iso.nullable(), ...times,
  channel:z.enum(["self","mail","legacy"]).nullable()
}).strict();
export const eventSchema = z.object({
  id, order_line_id:id, event_type:z.enum(["receive","cancel_remaining","undo_receipts","restore_completion"]),
  received_delta:z.number().int().safe(), cancelled_delta:z.number().int().safe(), warehouse_delta:z.number().int().safe(), created_at:iso
}).strict();
export const movementSchema = z.object({
  id:name(160), item_name:name(100), units_per_case:id.max(100000), unit_name:name(12),
  action:z.enum(["receive","withdraw","withdrawMany","setStock","restoreCompletion","undoReceipts","saveItem"]),
  delta:z.number().int().safe(), stock_before:num.nullable(), stock_after:num.nullable(), created_at:iso
}).strict();
export const stateSchema = z.object({
  version:z.literal(32), revision:num, nextId:id,
  suppliers:z.array(supplierSchema), items:z.array(itemSchema), lines:z.array(lineSchema),
  events:z.array(eventSchema), movements:z.array(movementSchema),
  recipient:z.union([z.literal(""),emailSchema]), schedule:scheduleSchema,
  created_at:iso, backup_at:iso.nullable()
}).strict();
export type State = z.infer<typeof stateSchema>;
export type Item = z.infer<typeof itemSchema>;
export type Line = z.infer<typeof lineSchema>;
export type ItemInput = z.infer<typeof itemInput>;
export type Movement = z.infer<typeof movementSchema>;
export type Supplier = z.infer<typeof supplierSchema>;
export type OrderEvent = z.infer<typeof eventSchema>;

export function initial(now = Date.now()): State {
  return {version:32,revision:0,nextId:1,items:[],suppliers:[],lines:[],movements:[],events:[],
    recipient:"",schedule:noSchedule(),created_at:new Date(now).toISOString(),backup_at:null};
}
export const ordered = (l: Line) => l.cases*l.units_per_case + l.loose;
export const remaining = (l: Line) => ordered(l)-l.received_units-l.cancelled_units;
export const split = (units:number, per:number) => ({cases:Math.floor(units/per),loose:units%per});
export function quantity(units:number, per:number, unit:string) {
  if (per === 1 || units < per) return units + unit;
  const q = split(units, per);
  return q.cases + "ケース" + (q.loose ? "＋" + q.loose + unit : "");
}
export const lineQty = (l:Line, units=ordered(l)) => quantity(units,l.units_per_case,l.unit_name_at_order ?? "個");
export const supplierName = (s:State, id:number|null) => s.suppliers.find(v=>v.id===id)?.name ?? "発注元未設定";
export function candidates(s:State) {
  const used = new Set(s.lines.filter(l=>l.status!=="closed").map(l=>l.item_id));
  return s.items.filter(i=>i.active && i.kind==="warehouse" && i.warehouse_units<i.reorder_line_units && !used.has(i.id));
}

function index<T extends {id:number}>(rows:T[],next:number) {
  const m = new Map(rows.map(r=>[r.id,r]));
  ensure(m.size===rows.length && rows.every(r=>r.id<next), "番号が重複または不正です。");
  return m;
}
// Backups and browser storage cross the same validation boundary.
export function checked(raw:unknown):State {
  const parsed=stateSchema.safeParse(raw);
  ensure(parsed.success, INVALID);
  const s=parsed.data;
  const suppliers=index(s.suppliers,s.nextId);
  const items=index(s.items,s.nextId);
  const lines=index(s.lines,s.nextId);
  index(s.events,s.nextId);
  ensure(new Set(s.suppliers.map(t=>t.name)).size===s.suppliers.length, "同名の発注元があります。");
  ensure(validWindow(s.schedule) && (!s.schedule.start||s.schedule.date), "配達日時を確認してください。");
  for (const i of items.values()) {
    ensure(i.supplier_id===null || suppliers.has(i.supplier_id),"品目の発注元が見つかりません。");
    ensure((i.active && i.kind==="warehouse") || !i.warehouse_units,"倉庫管理の対象外に在庫があります。旧版で確認してください。");
  }
  const drafts=new Set<number>(), pending=new Set<number>();
  for (const l of lines.values()) {
    const i=items.get(l.item_id);
    ensure(i && (i.active || l.status==="closed"),"有効な品目のない注文があります。");
    ensure(ordered(l)>0 && l.loose<l.units_per_case && remaining(l)>=0,"発注数と受取数が一致しません。");
    ensure(validWindow({...l,date:l.due_date}) && (!l.start || l.due_date), "配達時間が不正です。");
    if (l.status==="draft") {
      ensure(!drafts.has(i.id) && !l.received_units && !l.cancelled_units && !l.sent_at && !l.batch_id && !l.channel &&
        !l.due_date && !l.item_name && l.inventory_revision_at_receipt===null,"発注リストに重複または不正なデータがあります。");
      drafts.add(i.id);
    } else {
      ensure(l.sent_at && l.due_date && l.batch_id && l.channel && l.item_name && l.unit_name_at_order && l.supplier_name,"発注時の情報が不足しています。");
      if (l.status==="sent" && i.kind==="warehouse") {
        ensure(!pending.has(i.id),"同じ倉庫品の到着待ちが重複しています。");
        pending.add(i.id);
      }
      ensure(l.inventory_revision_at_receipt===null || (i.kind==="warehouse" && l.received_units>0 &&
        l.inventory_revision_at_receipt<=i.inventory_revision), "受取と在庫の記録を確認してください。");
    }
    ensure(l.status==="closed" ? remaining(l)===0 && l.completed_at : remaining(l)>0 && !l.completed_at && !l.hidden_at, "完了状態が不正です。");
  }
  for (const key of pending) ensure(!drafts.has(key),"到着待ちの倉庫品が発注リストにもあります。");
  for (const e of s.events) ensure(lines.has(e.order_line_id), "発注のない受取履歴があります。");
  ensure(new Set(s.movements.map(m=>m.id)).size===s.movements.length,"在庫変更履歴が重複しています。");
  for (const m of s.movements) ensure((m.stock_before===null && m.stock_after===null) ||
    (m.stock_before!==null && m.stock_after!==null && m.stock_after-m.stock_before===m.delta), "在庫の増減記録が不正です。");
  return s;
}

// Only remove historical rows. Balances and pending quantities are independent.
export function prune(s: State, now:number) {
  const cutoff=now-RETAIN;
  const expired=new Set(s.lines.filter(l=>l.status==="closed" && l.completed_at && Date.parse(l.completed_at)<=cutoff).map(l=>l.id));
  const movements=s.movements.filter(m=>Date.parse(m.created_at)>cutoff);
  const events=s.events.filter(e=>!expired.has(e.order_line_id) && Date.parse(e.created_at)>cutoff);
  if (!expired.size && movements.length===s.movements.length && events.length===s.events.length) return s;
  return {...s, lines:s.lines.filter(l=>!expired.has(l.id)),events,movements};
}
