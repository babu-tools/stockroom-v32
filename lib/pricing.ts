import {ordered, type Item, type Line} from "./domain.ts";

type SupplierRows={id:number|null;name:string;rows:Line[]};
export type Amount={yen:bigint;missing:number;count:number};

function gcd(a:bigint,b:bigint){
  while(b!==0n)[a,b]=[b,a%b];
  return a;
}

// Keep the tax and partial-case fractions until the entire supplier is summed.
// Money never enters storage as a bigint; only the view uses these computed totals.
function supplierAmount(rows:Line[],items:Map<number,Item>,rate:number):Amount {
  let numerator=0n,denominator=1n,missing=0;
  for(const line of rows){
    const price=items.get(line.item_id)!.price;
    if(!price){missing++;continue}
    const units=BigInt(ordered(line));
    const taxFactor=BigInt(price.tax==="excluded"?100+rate:100);
    const value=BigInt(price.yen)*units*taxFactor;
    const divisor=100n*BigInt(price.basis==="case"?line.units_per_case:1);
    const scale=divisor/gcd(denominator,divisor);
    denominator*=scale;
    numerator=numerator*scale+value*(denominator/divisor);
  }
  const yen=(numerator+denominator/2n)/denominator;
  return {yen,missing,count:rows.length};
}

export function orderTotals(groups:SupplierRows[],items:Map<number,Item>,rate:number) {
  const suppliers=new Map<number|null,{name:string;amount:Amount}>();
  const total:Amount={yen:0n,missing:0,count:0};
  for(const {id,name,rows} of groups){
    const amount=supplierAmount(rows,items,rate);
    suppliers.set(id,{name,amount});
    total.yen+=amount.yen;
    total.count+=amount.count;
    total.missing+=amount.missing;
  }
  return {suppliers,total,rate};
}

const currency=new Intl.NumberFormat("ja-JP");
export const yen=(value:bigint|number)=>currency.format(value)+"円";
export const totalLabel=(amount:Amount)=>amount.missing?"設定分の合計（税込）":"発注総額（税込）";
export const amountText=(amount:Amount)=>amount.count===amount.missing?"—":yen(amount.yen);
export const missingText=(amount:Amount)=>amount.missing?"金額未設定 "+amount.missing+"品目":"";

// Blank is deliberately different from an explicit zero. Reject partial numbers and bad grouping.
export function parsePrice(raw:string){
  const input=raw.trim().normalize("NFKC");
  if(!input)return null;
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(input))return NaN;
  const value=Number(input.replaceAll(",",""));
  return Number.isSafeInteger(value)?value:NaN;
}
