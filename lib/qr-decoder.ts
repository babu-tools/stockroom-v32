import {BinaryBitmap, DecodeHintType, HybridBinarizer, QRCodeReader, RGBLuminanceSource} from "@zxing/library";

const hints=new Map([[DecodeHintType.TRY_HARDER,true]]);
const flat=new Map([[DecodeHintType.PURE_BARCODE,true]]);
function detect(gray:Uint8ClampedArray,width:number,height:number){
  const pixels=new RGBLuminanceSource(gray,width,height);
  const bitmap=new BinaryBitmap(new HybridBinarizer(pixels));
  const reader=new QRCodeReader();
  try{return reader.decode(bitmap,hints).getText()}catch{/* Try a clean digital symbol. */}
  try{return reader.decode(bitmap,flat).getText()}catch{return null}
}
// A second sampling scale avoids aliasing when photographing a screen. Resample
// luminance only, so retries don't require another copy of the full RGBA image.
function resample(gray:Uint8ClampedArray,w:number,h:number,scale:number){
  const width=Math.round(w*scale),height=Math.round(h*scale);
  const out=new Uint8ClampedArray(width*height);
  for(let y=0;y<height;y++){
    const row=Math.min(h-1,Math.max(0,(y+.5)*h/height-.5));
    const a=Math.floor(row)*w,b=Math.min(a+w,(h-1)*w),fy=row-Math.floor(row);
    for(let x=0;x<width;x++){
      const col=Math.min(w-1,Math.max(0,(x+.5)*w/width-.5));
      const p=Math.floor(col),q=Math.min(w-1,p+1),fx=col-p;
      out[y*width+x]=(gray[a+p]*(1-fx)+gray[a+q]*fx)*(1-fy)+(gray[b+p]*(1-fx)+gray[b+q]*fx)*fy;
    }
  }
  return detect(out,width,height);
}
// Read one QR only. The caller accepts only the STOCKROOM transfer format, never a URL.
export function decodePixels({data,width,height}:Pick<ImageData,"data"|"width"|"height">):string|null {
  const size=width*height;
  if(width<48||height<48||size>2048*2048||data.length!==4*size)return null;
  const gray=new Uint8ClampedArray(size);
  for(let n=0,i=0;n<size;n++,i+=4)gray[n]=(data[i]+2*data[i+1]+data[i+2])>>2;
  const result=detect(gray,width,height);
  if(result)return result;
  // In dense symbols, scanning from the opposite corner can avoid false finders.
  gray.reverse();
  return detect(gray,width,height)??resample(gray,width,height,.95);
}
