import { z } from "zod";

export const UNIT_NAMES: readonly string[] = [
  "個","本","袋","枚","パック","箱","缶","瓶","束","玉","粒","尾","切","食","人前","セット",
  "組","丁","台","杯","皿","巻","包","冊","膳","足","点","桶","樽","g","kg","mL","L"
];
export const DAY = 86_400_000;
export const RETAIN = 30 * DAY;
export const MAX_ORDER_CASES = 1_000_000;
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
export const DEFAULT_TAX_RATE=10;
export const taxRateSchema=num.max(100);
const priceSchema=z.object({
  yen:num, basis:z.enum(["case","unit"]), tax:z.enum(["included","excluded"])
}).strict();
export type Price=z.infer<typeof priceSchema>;
export const itemInput = z.object({
  // An omitted price leaves existing data intact. Explicit null clears a saved price.
  price:priceSchema.nullable().optional(),
  name: name(100), supplier_id: id.nullable(), kind: z.enum(["warehouse","store"]),
  unit_name:name(12), units_per_case:id.max(100000), fixed_order_cases:id.max(10000),
  reorder_line_units:num.max(1000000), target_units:num.max(1000000).optional(), lead_days:num.max(365)
}).strict();
export const itemSchema = itemInput.extend({
  id, active:flag, warehouse_units:num, inventory_revision:num
});
export const baseLine = z.object({
  id, item_id:id, batch_id:name(160).nullable(),
  cases:num.max(MAX_ORDER_CASES), auto_cases:flag.default(0), units_per_case:id.max(100000), received_units:num, cancelled_units:num,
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
export const NOTE_LIMIT=1000;
export const NOTE_RETENTION=30*DAY;
const noteSchema=z.object({
  id, kind:z.enum(["normal","important","pinned"]),
  body:z.string().trim().min(1).max(NOTE_LIMIT).refine(s=>validText(s.replace(/[\r\n\t]/g,""))),
  created_at:iso, completed_at:iso.nullable()
}).strict();
export type HandoffNote=z.infer<typeof noteSchema>;
export const stateSchema = z.object({
  version:z.literal(32), revision:num, nextId:id, notes:z.array(noteSchema).default([]),
  suppliers:z.array(supplierSchema), items:z.array(itemSchema), lines:z.array(lineSchema),
  events:z.array(eventSchema), movements:z.array(movementSchema),
  tax_rate:taxRateSchema.default(DEFAULT_TAX_RATE),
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
  return {version:32,revision:0,nextId:1,notes:[],items:[],suppliers:[],lines:[],movements:[],events:[],
    tax_rate:DEFAULT_TAX_RATE,recipient:"",schedule:noSchedule(),created_at:new Date(now).toISOString(),backup_at:null};
}
export const ordered = (l: Line) => l.cases*l.units_per_case + l.loose;
export const remaining = (l: Line) => ordered(l)-l.received_units-l.cancelled_units;
type StockSettings=Pick<Item,"kind"|"warehouse_units"|"reorder_line_units"|"target_units"|"units_per_case">;
export function targetUnits(i:Pick<StockSettings,"kind"|"target_units"|"reorder_line_units">) {
  return i.kind==="warehouse" ? i.target_units??i.reorder_line_units : 0;
}
export function requiredCases(target:number,stock:number,per:number) {
  return per>0 ? Math.max(0,Math.ceil((target-stock)/per)) : 0;
}
// The reorder point controls eligibility. The target controls how much to buy.
export function suggestedCases(i:StockSettings) {
  return requiredCases(targetUnits(i),i.warehouse_units,i.units_per_case);
}
// For a partial delivery the received portion is already in the stock balance.
// Pass the proposed pack only when previewing an edit to an unsent draft.
export function stockPlan(i:StockSettings,line?:Line) {
  const stock=i.warehouse_units, target=targetUnits(i), cases=suggestedCases(i);
  const suggested=cases*i.units_per_case;
  const units=line?.status==="sent" ? remaining(line)
    : line?.status==="draft" ? (line.auto_cases?suggested:ordered(line))
    : stock<i.reorder_line_units?suggested:0;
  return {stock,target,cases,suggested,units,after:stock+units};
}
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
  index(s.notes,s.nextId);
  ensure(new Set(s.suppliers.map(t=>t.name)).size===s.suppliers.length, "同名の発注元があります。");
  ensure(validWindow(s.schedule) && (!s.schedule.start||s.schedule.date), "配達日時を確認してください。");
  for (const i of items.values()) {
    // Normalize missing fields on the parsed copy. Opening an old database must
    // neither change its revision nor overwrite its quantities or stock ledger.
    i.target_units??=targetUnits(i);
    ensure(i.kind==="warehouse"?i.target_units>=i.reorder_line_units:i.target_units===0,"目標在庫数を確認してください。");
    ensure(i.supplier_id===null || suppliers.has(i.supplier_id),"品目の発注元が見つかりません。");
    ensure((i.active && i.kind==="warehouse") || !i.warehouse_units,"倉庫管理の対象外に在庫があります。旧版で確認してください。");
  }
  const drafts=new Set<number>(), pending=new Set<number>();
  for (const l of lines.values()) {
    const i=items.get(l.item_id);
    ensure(i && (i.active || l.status==="closed"),"有効な品目のない注文があります。");
    if(l.auto_cases) ensure(l.status==="draft" && i.kind==="warehouse" && l.loose===0 &&
      l.units_per_case===i.units_per_case && l.cases===suggestedCases(i),"自動計算の発注数が在庫設定と一致しません。");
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
  const notes=s.notes.filter(n=>!n.completed_at || Date.parse(n.completed_at)>now-NOTE_RETENTION);
  if (notes.length===s.notes.length && !expired.size && movements.length===s.movements.length && events.length===s.events.length) return s;
  return {...s, notes, lines:s.lines.filter(l=>!expired.has(l.id)),events,movements};
}
