export type BulkItem = { id: number; name: string; unit_name: string; units_per_case: number; warehouse_units: number; supplier_id: number | null };
export type WithdrawalDraft = { key: string; inputName: string; itemId: number | null; cases: number; loose: number; issue: string };
export function normalizeName(s: string) {
  return s.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/醤油/g, "しょうゆ").replace(/味噌/g, "みそ").replace(/烏龍/g, "うーろん").replace(/ウーロン/g, "うーろん").replace(/[\s・ー]/g, "");
}
function readCount(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  // Accept only unambiguous Japanese numbers, with place values in descending order.
  if (!/^(?:〇|零|(?:[一二三四五六七八九]?千)?(?:[一二三四五六七八九]?百)?(?:[一二三四五六七八九]?十)?[一二三四五六七八九]?)$/.test(s)) return NaN;
  const digits: Record<string, number> = { "〇":0,"零":0,"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9 };
  let total = 0, current = 0;
  for (const c of s) { if (c in digits) current = digits[c]; else { total += (current || 1) * ({ "十":10,"百":100,"千":1000 }[c] || 0); current = 0; } }
  return total + current;
}
function trimName(s: string) { return s.replace(/^[\s、,。]+|[\s、,。]+$/g, ""); }
export function parseWithdrawal(text: string, items: BulkItem[]): WithdrawalDraft[] {
  const input = text.normalize("NFKC").replace(/(?:を)?(?:引き出して|引き出す|持ち出して|持ち出す|出してください|出して|お願いします|ください)[。.!！\s]*$/, "").trim();
  if (!input) return [];
  const byName = new Map<string, BulkItem[]>();
  const byId = new Map(items.map(i => [i.id, i]));
  for (const item of items) {
    const name = normalizeName(item.name);
    if (name) byName.set(name, [...(byName.get(name) ?? []), item]);
  }
  function resolveName(raw:string, afterQuantity:boolean) {
    let name=trimName(raw);
    // Check the full name first. Both particles and connectives can belong to a product.
    for (const candidate of afterQuantity ? [name, name.replace(/^(?:と|及び)\s*/, "")] : [name]) {
      if (byName.has(normalizeName(candidate))) return candidate;
      name=candidate.replace(/(?:を|は|が|の)\s*$/, "").trim();
      if (byName.has(normalizeName(name))) return name;
    }
    return name;
  }
  const unitNames = [...new Set(["ケース", "ケ-ス", "バラ", "個", "本", "袋", "缶", "枚", "箱", "パック", ...items.map(i => i.unit_name.normalize("NFKC"))])].sort((a,b)=>b.length-a.length);
  const escaped = unitNames.map(u=>u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const quantity = new RegExp("([-−+]?[0-9〇零一二三四五六七八九十百千]+(?:[.,][0-9]+)*)\\s*(" + escaped + ")", "g");
  const tokens = [...input.matchAll(quantity)];
  const drafts: WithdrawalDraft[] = [];
  let end = 0;
  function make(name: string): WithdrawalDraft {
    const exact = byName.get(normalizeName(name)) ?? [];
    return { key: crypto.randomUUID(), inputName: name, itemId: exact.length === 1 ? exact[0].id : null, cases: 0, loose: 0, issue: exact.length > 1 ? "同名の品目があります。発注元を確認して選んでください。" : exact.length ? "" : "品目を選んでください。" };
  }
  for (let k = 0; k < tokens.length; k++) {
    const token=tokens[k];
    // A product name can contain its own size, e.g. 天然水2本パック.
    const next=tokens[k+1];
    if(next && byName.has(normalizeName(resolveName(input.slice(end,next.index),drafts.length>0))))continue;
    const separated = resolveName(input.slice(end,token.index),drafts.length>0);
    let draft = drafts.at(-1);
    if (separated || !draft) { draft = make(separated || "品目名が不明"); drafts.push(draft); }
    const n = readCount(token[1]);
    const unit = token[2];
    const item = byId.get(draft.itemId??0);
    const cases = unit === "ケース" || unit === "ケ-ス";
    if (!Number.isSafeInteger(n) || n < 0 || n > 1000000) {
      draft.issue = "数量を確認してください。";
      // A separate field edit must never silently drop the invalid quantity.
      draft[cases ? "cases" : "loose"] = NaN;
    } else if (cases) draft.cases += n;
    else if (item && unit !== item.unit_name.normalize("NFKC") && unit !== "バラ") {
      draft.loose = NaN;
      draft.issue = `単位「${unit}」を確認してください。登録単位は「${item.unit_name}」です。`;
    } else draft.loose += n;
    end = token.index! + token[0].length;
  }
  const tail = trimName(input.slice(end));
  if (tail || !tokens.length) drafts.push({ ...make(tail || input), issue: "品目と数量・単位を確認してください。" });
  for (const draft of drafts) {
    const item = byId.get(draft.itemId??0);
    if (item && !draft.issue && Number.isSafeInteger(draft.loose) && draft.loose >= item.units_per_case) {
      draft.cases += Math.floor(draft.loose / item.units_per_case);
      draft.loose %= item.units_per_case;
    }
  }
  return drafts;
}
