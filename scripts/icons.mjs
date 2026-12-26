// Draw the same parcel as favicon.svg with clear margins for masked launchers.
import {writeFileSync} from "node:fs";
import {deflateSync,crc32} from "node:zlib";
function int(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(name,bytes) {
  const data=Buffer.concat([Buffer.from(name),bytes]);
  return Buffer.concat([int(bytes.length),data,int(crc32(data))]);
}
const points=[[14,24],[32,15],[50,24],[50,44],[32,53],[14,44],[14,24],[32,33],[50,24]];
const lines=points.slice(1).map((p,i)=>[points[i],p]).concat([[[32,33],[32,53]]]);
for (const n of [180,192,512]) {
  const pixels=Buffer.alloc(n*(3*n+1));
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const px=(x+.5)*64/n,py=(y+.5)*64/n+2;
    const distance=Math.min(...lines.map(([[x0,y0],[x1,y1]])=>{
      const dx=x1-x0,dy=y1-y0;
      const t=Math.max(0,Math.min(1,((px-x0)*dx+(py-y0)*dy)/(dx*dx+dy*dy)));
      return Math.hypot(px-(x0+t*dx),py-(y0+t*dy));
    }));
    const blend=Math.max(0,Math.min(1,(2-distance)*n/64+.5));
    let i=y*(3*n+1)+1+x*3;
    for(const c of [20,95,159])pixels[i++]=Math.round(c+(255-c)*blend);
  }
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",Buffer.concat([int(n),int(n),Buffer.from([8,2,0,0,0])])),chunk("IDAT",deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]);
  writeFileSync("public/icon-"+n+".png",png);
}
