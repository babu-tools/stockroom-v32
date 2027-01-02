import {
  type State, type HandoffNote, type Item, type Line, type ItemInput, type Schedule, type Movement,
  type OrderEvent, CONFLICT, arrivalDate, ensure, checked, prune, itemInput, emailSchema, taxRateSchema,
  scheduleSchema, validWindow, noSchedule, supplierName, jstDate, candidates, remaining,
  suggestedCases, targetUnits, MAX_ORDER_CASES, UNIT_NAMES
} from "./domain.ts";

type Quantities = {cases:number;loose:number};
type Withdrawal = Quantities & { itemId:number; perCase:number };
export type Receipt = {id:number; units:number; cancelRest:boolean};
export type Action =
  | {action:"note";id?:number;kind:HandoffNote["kind"];body:string}
  | {action:"finishNote"|"restoreNote";id:number}
  | {action:"supplier";id?:number;name:string}
  | {action:"taxRate";rate:number}
  | {action:"recipient";email:string}
  | {action:"item";id?:number;details:ItemInput;stock?:number}
  | {action:"archive";id:number}
  | {action:"setStock"|"withdraw";itemId:number;units:number}
  | {action:"withdrawMany";entries:Withdrawal[]}
  | {action:"add";ids:number[];onlyCandidates?:boolean}
  | {action:"remove";id:number}
  | {action:"quantity";id:number;cases:number;loose:number}
  | {action:"orderMode";id:number;automatic:boolean}
  | {action:"select";ids:number[];selected:boolean}
  | {action:"schedule";schedule:Schedule}
  | {action:"order";ids:number[];channel:"self"|"mail";schedule:Schedule;reviewedDay?:string}
  | {action:"reschedule";ids:number[];schedule:Schedule}
  | {action:"receive";entries:Receipt[]}
  | {action:"undo";id:number;from:"closed"|"sent"}
  | {action:"hide"|"show";ids:number[]}
  | {action:"backupConfirmed";at:string};

function count(v:number, min=0, max=Number.MAX_SAFE_INTEGER) {
  ensure(Number.isSafeInteger(v) && v>=min && v<=max, "数量は範囲内の整数で入力してください。");
  return v;
}
function unique(ids:number[]) {
  ensure(ids.length>0 && new Set(ids).size===ids.length,"品目の選択や重複を確認してください。");
}
function checkSchedule(schedule:Schedule, now:number, allowEmpty=false) {
  ensure(scheduleSchema.safeParse(schedule).success && validWindow(schedule),"配達の開始・終了時刻を確認してください。");
  if (allowEmpty && !schedule.date && !schedule.start) return;
  ensure(schedule.date && schedule.date>=jstDate(now),"お届け予定日は今日以降を指定してください。");
}
function findItem(s:State,id:number) {
  const i=s.items.find(v=>v.id===id && v.active);
  ensure(i,"品目が見つかりません。登録状況を確認してください。");
  return i;
}
function findLine(s:State,id:number,status:Line["status"]) {
  const l=s.lines.find(v=>v.id===id && v.status===status);
  ensure(l,"該当する注文がありません。最新の内容を確認してください。");
  return l;
}
function stock(s:State,i:Item,units:number,action:Movement["action"],stamp:string) {
  ensure(i.kind==="warehouse","倉庫管理品を選んでください。");
  ensure(units>=0,i.name+"の在庫が不足しています。");
  count(units);
  const before=i.warehouse_units;
  if (units===before) return;
  i.warehouse_units=units;
  i.inventory_revision++;
  s.movements.unshift({id:"local-"+s.nextId++,item_name:i.name,unit_name:i.unit_name,units_per_case:i.units_per_case,
    action,delta:units-before,stock_before:before,stock_after:units,created_at:stamp});
}
function log(s:State,l:Line,kind:Item["kind"],type:OrderEvent["event_type"],qty:number,cancel:number,stamp:string) {
  s.events.unshift({id:s.nextId++,order_line_id:l.id,event_type:type,received_delta:qty,
    cancelled_delta:cancel,warehouse_delta:kind==="warehouse"?qty:0,created_at:stamp});
}
function saveItem(s:State, a:Extract<Action,{action:"item"}>, stamp:string) {
  const parsed=itemInput.safeParse(a.details);
  ensure(parsed.success,"品目名、単位、入数、発注数、日数、単価を確認してください。");
  const v=parsed.data;
  ensure(v.supplier_id===null || s.suppliers.some(t=>t.id===v.supplier_id),"発注元を選び直してください。");
  const sameProduct=(i:Item)=>i.active && i.supplier_id===v.supplier_id && i.kind===v.kind &&
    i.name.normalize("NFKC").toLowerCase()===v.name.normalize("NFKC").toLowerCase();
  // Keep legacy duplicates editable without creating new indistinguishable entries.
  if(!s.items.some(i=>i.id===a.id && sameProduct(i))) {
    ensure(!s.items.some(sameProduct),"同じ発注元・管理方法に同名の品目があります。登録済みの品目を確認してください。");
  }
  // Older editors may omit the target. An unrelated edit must not reset it.
  const existing=a.id===undefined?undefined:findItem(s,a.id);
  // 旧版で登録した単位は、変更しない限りそのまま保存できる。
  if(v.unit_name!==existing?.unit_name)
    ensure(UNIT_NAMES.includes(v.unit_name),"バラの単位を選択してください。");
  if(v.target_units===undefined&&v.kind==="warehouse"&&existing?.kind==="warehouse")
    v.target_units=Math.max(v.reorder_line_units,targetUnits(existing));
  v.target_units=targetUnits(v);
  if (v.kind==="warehouse") {
    ensure(v.reorder_line_units>0, "発注基準は1以上にしてください。");
    ensure(v.target_units>=v.reorder_line_units,"目標在庫数は発注基準以上にしてください。");
  } else v.reorder_line_units=0;
  if (!existing) {
    const i:Item={...v,id:s.nextId++,active:1,inventory_revision:0,warehouse_units:0};
    s.items.push(i);
    if (v.kind==="warehouse") stock(s,i,count(a.stock??0),"saveItem",stamp);
    else ensure(!a.stock,"店舗のみの品目に倉庫在庫は設定できません。");
    return;
  }
  const i=existing;
  const lines=s.lines.filter(l=>l.item_id===i.id);
  if (i.kind!==v.kind || i.unit_name!==v.unit_name)
    ensure(!i.warehouse_units && !lines.length,"在庫や発注が残る品目は管理方法・単位を変えられません。別の品目として登録してください。");
  for (const l of lines) if (l.status==="draft") {
    ensure(l.loose<v.units_per_case,"新しい入数よりバラが多いため、先に発注リストのバラ数を調整してください。");
    l.units_per_case=v.units_per_case;
  }
  Object.assign(i,v);
}
function addDrafts(s:State, ids:number[], onlyCandidates=false) {
  unique(ids);
  const allowed=onlyCandidates ? new Set(candidates(s).map(i=>i.id)):null;
  for (const id of ids) {
    const i=findItem(s,id);
    ensure(!allowed || allowed.has(id), "発注候補が変わりました。再度選択してください。");
    ensure(!s.lines.some(l=>l.item_id===id && (l.status==="draft" || (l.status==="sent" && i.kind==="warehouse"))),
      i.name+"はリストに追加済みか到着待ちです。");
    const suggested=suggestedCases(i);
    s.lines.unshift({
      id:s.nextId++,item_id:id,status:"draft",cases:i.kind==="store"?i.fixed_order_cases:suggested||1,
      auto_cases:suggested>0?1:0,loose:0,units_per_case:i.units_per_case,
      received_units:0,cancelled_units:0,inventory_revision_at_receipt:null,selected:true,
      item_name:null,supplier_name:null,supplier_id_at_order:null,unit_name_at_order:null,
      batch_id:null,channel:null,sent_at:null,due_date:null,start:null,end:null,hidden_at:null,completed_at:null
    });
  }
}
function refreshDrafts(s:State) {
  const items=new Map(s.items.map(i=>[i.id,i]));
  s.lines=s.lines.filter(l=>{
    if(l.status!=="draft"||!l.auto_cases)return true;
    const i=items.get(l.item_id)!;
    l.cases=suggestedCases(i);
    l.loose=0;
    l.units_per_case=i.units_per_case;
    return l.cases>0;
  });
}
function submitOrder(s:State,a:Extract<Action,{action:"order"}>,now:number) {
  unique(a.ids);
  const self=a.channel==="self";
  if (self) {
    checkSchedule(a.schedule,now,true);
    if(!a.schedule.date && a.reviewedDay!==undefined)
      ensure(a.reviewedDay===jstDate(now),"日付が変わりました。新しい到着目安を確認してください。");
  } else ensure(a.channel==="mail" && s.recipient, "メールの送信先を登録してください。");
  const schedule=self?a.schedule:noSchedule();
  const batch=crypto.randomUUID();
  for (const id of a.ids) {
    const l=findLine(s,id,"draft");
    const i=findItem(s,l.item_id);
    ensure(l.selected, "注文対象から外れた品目があります。");
    ensure(l.units_per_case===i.units_per_case, i.name+"の入数が変わっています。品目設定を保存し直してください。");
    ensure(i.kind==="store" || !s.lines.some(v=>v.item_id===i.id && v.status==="sent"),"この倉庫品は到着待ちです。");
    l.status="sent";
    l.auto_cases=0;
    l.batch_id=batch;
    l.sent_at=new Date(now).toISOString();
    l.channel=a.channel;
    l.due_date=schedule.date??arrivalDate(now,i.lead_days);
    l.start=schedule.start;
    l.end=schedule.end;
    l.item_name=i.name;
    l.unit_name_at_order=i.unit_name;
    l.supplier_id_at_order=i.supplier_id;
    l.supplier_name=supplierName(s,i.supplier_id);
  }
  if (self || !s.lines.some(l=>l.status==="draft")) s.schedule=noSchedule();
}

function receive(s:State,entries:Receipt[],stamp:string) {
  unique(entries.map(e=>e.id));
  const batch=findLine(s,entries[0].id,"sent").batch_id;
  for(const e of entries) {
    const l=findLine(s,e.id,"sent");
    const i=findItem(s,l.item_id);
    ensure(l.batch_id===batch,"別の注文が含まれています。注文ごとに処理してください。");
    const left=remaining(l);
    const units=count(e.units,0,left);
    ensure(typeof e.cancelRest==="boolean" && (units || e.cancelRest),"受け取る数量または残数の扱いを選んでください。");
    if (units) {
      if (i.kind==="warehouse") {
        // Never make an earlier receipt reversible after an intervening stock change.
        const reversible=!l.received_units || l.inventory_revision_at_receipt===i.inventory_revision;
        stock(s,i,i.warehouse_units+units,"receive",stamp);
        l.inventory_revision_at_receipt=reversible ? i.inventory_revision : null;
      }
      l.received_units+=units;
      log(s,l,i.kind,"receive",units,0,stamp);
    }
    if (e.cancelRest && left>units) {
      l.cancelled_units+=left-units;
      log(s,l,i.kind,"cancel_remaining",0,left-units,stamp);
    }
    if (remaining(l)===0) {
      l.status="closed"; l.completed_at=stamp;
    }
  }
}
export function undoProblem(s:State,l:Line) {
  const i=s.items.find(v=>v.id===l.item_id);
  if(!i?.active) return "登録から外した品目は戻せません。";
  if(l.hidden_at || l.status==="draft" || (l.status==="sent" && !l.received_units)) return "取り消せる受取がありません。";
  if(i.kind==="warehouse"){
    if(s.lines.some(v=>v.id!==l.id && v.item_id===l.item_id && v.status!=="closed"))
      return "同じ品目の発注リストまたは到着待ちを先に確認してください。";
    if(l.received_units && (l.inventory_revision_at_receipt!==i.inventory_revision || i.warehouse_units<l.received_units))
      return "受取後に在庫が変わったか、過去の記録で安全を確認できません。倉庫在庫から実数を確認してください。";
  }
  return "";
}
function undo(s:State,l:Line,stamp:string) {
  const problem=undoProblem(s,l);
  ensure(!problem,problem);
  const i=findItem(s,l.item_id);
  const type=l.status==="sent"?"undoReceipts":"restoreCompletion";
  if (i.kind==="warehouse") stock(s,i,i.warehouse_units-l.received_units,type,stamp);
  log(s,l,i.kind,type==="undoReceipts"?"undo_receipts":"restore_completion",-l.received_units,-l.cancelled_units,stamp);
  l.received_units=0;
  l.cancelled_units=0;
  l.inventory_revision_at_receipt=null;
  l.completed_at=null;
  l.status="sent";
}

// One intent, one snapshot, one revision. Caller only persists a completed result.
export function transition(current:State,a:Action,expected:number,now=Date.now()):State {
  ensure(current.revision===expected,CONFLICT);
  const stamp=new Date(now).toISOString();
  const s=structuredClone(prune(current,now));
  switch (a.action) {
    case "note": {
      const body=a.body.trim();
      ensure(body,"メモの内容を入力してください。");
      if(a.id===undefined) {
        s.notes.push({id:s.nextId++,kind:a.kind,body,created_at:stamp,completed_at:null});
      } else {
        const note=s.notes.find(n=>n.id===a.id);
        ensure(note&&!note.completed_at,"編集中のメモが見つかりません。");
        note.kind=a.kind;
        note.body=body;
      }
      break;
    }
    case "finishNote":
    case "restoreNote": {
      const note=s.notes.find(n=>n.id===a.id);
      const finish=a.action==="finishNote";
      ensure(note && !!note.completed_at!==finish,"メモの状態が変わりました。");
      ensure(!finish||note.kind!=="pinned","固定を解除してから完了してください。");
      note.completed_at=finish?stamp:null;
      break;
    }
    case "supplier": {
      const name=a.name.trim();
      ensure(name && name.length<=80,"発注元の名前を入力してください。");
      ensure(!s.suppliers.some(t=>t.id!==a.id && t.name.toLowerCase()===name.toLowerCase()),"同じ名前の発注元が登録されています。");
      if (a.id===undefined) s.suppliers.push({id:s.nextId++,name});
      else {
        const t=s.suppliers.find(t=>t.id===a.id);
        ensure(t,"発注元が見つかりません。"); t.name=name;
      }
      break;
    }
    case "taxRate":
      ensure(taxRateSchema.safeParse(a.rate).success,"共通税率は0〜100の整数で入力してください。");
      s.tax_rate=a.rate;
      break;
    case "recipient":
      ensure(emailSchema.safeParse(a.email).success,"メールアドレスを確認してください。");
      s.recipient=a.email.trim();
      break;
    case "item":
      saveItem(s,a,stamp); break;
    case "archive": {
      const i=findItem(s,a.id);
      ensure(!i.warehouse_units && !s.lines.some(l=>l.item_id===i.id && l.status==="sent"),
        "在庫または到着待ちがある品目は登録から外せません。");
      i.active=0;
      s.lines=s.lines.filter(l=>l.item_id!==i.id || l.status!=="draft");
      break;
    }
    case "withdraw":
    case "setStock": {
      const i=findItem(s,a.itemId);
      const to=a.action==="withdraw" ? i.warehouse_units-count(a.units,1) : count(a.units);
      stock(s,i,to,a.action,stamp); break;
    }
    case "withdrawMany": {
      unique(a.entries.map(e=>e.itemId));
      ensure(a.entries.length<=100,"一度に持ち出せるのは100品目までです。");
      for (const e of a.entries) {
        const i=findItem(s,e.itemId);
        ensure(i.units_per_case===e.perCase,"ケース入数が変わっています。数量を確認してください。");
        const q=count(e.cases,0,10000)*i.units_per_case+count(e.loose,0,i.units_per_case-1);
        stock(s,i,i.warehouse_units-count(q,1,1000000),a.action,stamp);
      }
      break;
    }
    case "add":
      addDrafts(s,a.ids,a.onlyCandidates);
      break;
    case "remove":
      findLine(s,a.id,"draft"); s.lines=s.lines.filter(l=>l.id!==a.id); break;
    case "quantity": {
      const l=findLine(s,a.id,"draft");
      l.cases=count(a.cases,0,MAX_ORDER_CASES);
      l.loose=count(a.loose,0,l.units_per_case-1);
      ensure(l.cases+l.loose>0,"発注数を入力してください。");
      l.auto_cases=0;
      break;
    }
    case "orderMode": {
      const l=findLine(s,a.id,"draft"),i=findItem(s,l.item_id);
      ensure(i.kind==="warehouse"&&typeof a.automatic==="boolean","倉庫管理品の発注方法を選んでください。");
      l.auto_cases=a.automatic?1:0;
      break;
    }
    case "select":
      unique(a.ids);
      for (const id of a.ids) findLine(s,id,"draft").selected=a.selected;
      break;
    case "schedule":
      checkSchedule(a.schedule,now,true);
      s.schedule={...a.schedule}; break;
    case "order":
      submitOrder(s,a,now); break;
    case "reschedule": {
      unique(a.ids);
      checkSchedule(a.schedule,now);
      const batch=findLine(s,a.ids[0],"sent").batch_id;
      for (const id of a.ids) {
        const l=findLine(s,id,"sent");
        ensure(l.batch_id===batch,"配達日を変更する注文を確認してください。");
        l.due_date=a.schedule.date; l.start=a.schedule.start; l.end=a.schedule.end;
      }
      break;
    }
    case "receive":
      receive(s,a.entries,stamp); break;
    case "undo":
      undo(s,findLine(s,a.id,a.from),stamp); break;
    case "hide":
    case "show":
      unique(a.ids);
      for(const id of a.ids) {
        const l=findLine(s,id,"closed");
        ensure(!!l.hidden_at===(a.action==="show"),"履歴の表示状態が変わっています。");
        l.hidden_at=a.action==="hide"?stamp:null;
      }
      break;
    case "backupConfirmed":
      ensure(Date.parse(a.at)<=now,"保存日時を確認してください。");
      s.backup_at=a.at; break;
    default:
      throw new Error("未対応の操作です。");
  }
  if(a.action==="item"||a.action==="withdraw"||a.action==="withdrawMany"||a.action==="setStock"||a.action==="orderMode")
    refreshDrafts(s);
  if (!s.lines.some(l=>l.status==="draft")) s.schedule=noSchedule();
  s.revision++;
  return checked(s);
}
