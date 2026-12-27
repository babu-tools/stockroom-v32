import type {supplierGroups} from "../lib/orders.ts";

export type PaperGroup=ReturnType<typeof supplierGroups>[number]&{total:number};
type Dimensions={heading:number;rows:number[]};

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
export function measureShoppingPages(report:HTMLDivElement,groups:PaperGroup[]) {
  const height=(node:Element)=>node.getBoundingClientRect().height;
  const space=(node:Element)=>height(node)+parseFloat(getComputedStyle(node).marginBottom);
  report.classList.add("measure-shopping");
  try{
    const title=report.querySelector("header");
    const tables=Array.from(report.querySelectorAll("table"));
    if(!title||tables.length!==groups.length)return [groups];
    const capacity=height(report)-space(title);
    if(!(capacity>0))return [groups];
    const sizes=tables.map(table=>({
      heading:space(table)-height(table.tBodies[0]),
      rows:Array.from(table.tBodies[0].rows,height),
    }));
    return shoppingPages(groups,sizes,capacity);
  }finally{
    report.classList.remove("measure-shopping");
  }
}
