import {decodePixels} from "../lib/qr-decoder.ts";

// One request at a time. Decode on the device, away from the interactive UI.
self.onmessage=({data}:MessageEvent<ImageData>)=>{
  self.postMessage(decodePixels(data));
};
