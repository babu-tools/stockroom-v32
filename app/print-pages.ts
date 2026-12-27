import type {supplierGroups} from "../lib/orders.ts";

export type PaperGroup=ReturnType<typeof supplierGroups>[number]&{total:number};
type Dimensions={heading:number;rows:number[]};
type PaperSize={capacity:number;sizes:Dimensions[]};

// Keep the supplier name and the first item together. A continuation gets its own heading.
export function shoppingPages(groups:PaperGroup[],sizes:Dimensions[],capacity:number) {
  let page:PaperGroup[]=[];
  const pages=[page];
  let used=0;
  for(const [index,group] of groups.entries()){
    const size=sizes[index];
    let section:PaperGroup|undefined;
    for(const [i,row] of group.rows.entries()){
      const height=size.rows[i];
      if(page.length&&used+(section?0:size.heading)+height>capacity){
        page=[];
        pages.push(page);
        section=undefined;
        used=0;
      }
      if(!section){
        section={...group,rows:[]};
        page.push(section);
        used+=size.heading;
      }
      section.rows.push(row);
      used+=height;
    }
  }
  return pages;
}

// Safari can cut a table row in two despite break-inside:avoid. Use the actual
// font to account for wrapped product names and quantities before printing.
function measureTables(report:HTMLDivElement,compact=false):PaperSize|null {
  const height=(node:Element)=>node.getBoundingClientRect().height;
  const space=(node:Element)=>height(node)+parseFloat(getComputedStyle(node).marginBottom);
  report.classList.add("measure-print");
  if(compact)report.classList.add("measure-compact");
  try{
    const title=report.querySelector("header");
    const tables=Array.from(report.querySelectorAll("table"));
    if(!title||!tables.length)return null;
    const capacity=height(report)-space(title);
    if(!(capacity>0))return null;
    const sizes=tables.map(table=>({
      heading:space(table)-height(table.tBodies[0]),
      rows:Array.from(table.tBodies[0].rows,height),
    }));
    return {capacity,sizes};
  }finally{
    report.classList.remove("measure-print","measure-compact");
  }
}

export function measureShoppingPages(report:HTMLDivElement,groups:PaperGroup[]) {
  const paper=measureTables(report);
  return paper&&paper.sizes.length===groups.length
    ?shoppingPages(groups,paper.sizes,paper.capacity):[groups];
}

// Each supplier starts on a fresh sheet, even when the previous one has room.
// End positions are exclusive, so they can be passed directly to Array.slice.
function sheetEnds({heading,rows}:Dimensions,capacity:number){
  const ends:number[]=[];
  let used=heading;
  for(const [i,row] of rows.entries()){
    if(i>0&&used+row>capacity){
      ends.push(i);
      used=heading;
    }
    used+=row;
  }
  if(rows.length)ends.push(rows.length);
  return ends;
}

export function warehousePages(normal:PaperSize,compact?:PaperSize|null){
  return normal.sizes.map((size,i)=>{
    const ends=sheetEnds(size,normal.capacity);
    // Reduce vertical padding only if doing so actually saves a sheet.
    if(ends.length>1&&compact&&compact.sizes[i]?.rows.length===size.rows.length){
      const tighter=sheetEnds(compact.sizes[i],compact.capacity);
      if(tighter.length<ends.length)return {ends:tighter,compact:true};
    }
    return {ends,compact:false};
  });
}

export function measureWarehousePages(report:HTMLDivElement) {
  const normal=measureTables(report);
  if(!normal)return;
  const pages=warehousePages(normal);
  return pages.some(p=>p.ends.length>1)?warehousePages(normal,measureTables(report,true)):pages;
}
