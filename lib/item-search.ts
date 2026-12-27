import type {Item,State} from "./domain.ts";

export const matches=(filter:string,id:number|null)=>filter==="all"||filter===String(id??"none");
const collator=new Intl.Collator("ja",{numeric:true});
export const names=(a:{name:string},b:{name:string})=>collator.compare(a.name,b.name);

// Only for finding items. Stock changes and order actions always use the chosen ID.
function fold(value:string) {
  return value.normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));
}
const compact=(value:string)=>value.replace(/[\s・_-]/g,"");
export function itemMatcher(query:string) {
  const words=fold(query).trim().split(/\s+/).filter(Boolean).map(word=>({word,key:compact(word)}));
  return (name:string,supplier:string)=>{
    if(!words.length)return true;
    const product=fold(name),source=fold(supplier);
    const text=compact(product)+" "+compact(source);
    // Separator-only queries must match literally, never every item.
    return words.every(({word,key})=>key?text.includes(key):product.includes(word)||source.includes(word));
  };
}

export type ManualResult={
  item:Item; supplier:string; inDraft:boolean; pending:boolean; canAdd:boolean;
};
export function manualResults(data:State,filter:string,query:string):ManualResult[] {
  const match=itemMatcher(query);
  const suppliers=new Map(data.suppliers.map(s=>[s.id,s.name]));
  const drafts=new Set<number>(),waiting=new Set<number>();
  for(const l of data.lines){
    if(l.status==="draft")drafts.add(l.item_id);
    if(l.status==="sent")waiting.add(l.item_id);
  }
  const byName:ManualResult[]=[],bySupplier:ManualResult[]=[];
  for(const item of data.items){
    if(!item.active||!matches(filter,item.supplier_id))continue;
    const supplier=suppliers.get(item.supplier_id??0)??"発注元未設定";
    const nameMatch=match(item.name,"");
    if(!nameMatch&&!match(item.name,supplier))continue;
    const inDraft=drafts.has(item.id),pending=waiting.has(item.id);
    (nameMatch?byName:bySupplier).push({item,supplier,inDraft,pending,canAdd:!inDraft&&(!pending||item.kind==="store")});
  }
  // Keep each row in place when the shopper taps Add, including identical product names.
  const compare=(a:ManualResult,b:ManualResult)=>names(a.item,b.item)||collator.compare(a.supplier,b.supplier)||a.item.id-b.item.id;
  return byName.sort(compare).concat(bySupplier.sort(compare));
}
