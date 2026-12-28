// Regenerate the checked-in illustrations in an empty directory on macOS.
// No system fonts, network, or extra package is required for the artwork.
import {createServer} from "vite";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {mkdirSync,writeFileSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join} from "node:path";

const dir=process.argv[2]||"public";
mkdirSync(dir,{recursive:true});
const svg=join(dir,"janken.svg"),sizes=[180,192,512];
const png=n=>join(dir,"janken-"+n+".png");
if([svg,...sizes.map(png)].some(file=>existsSync(file)))throw new Error("Choose an empty output directory with node scripts/icons.mjs <directory>.");
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:"custom",optimizeDeps:{noDiscovery:true}});
let Glove;
try {({Glove}=await vite.ssrLoadModule("/app/hands.tsx"))} finally {await vite.close()}
const hand=renderToStaticMarkup(createElement(Glove,{hand:"グー",face:true}));
// Keep the face and wrist within the safe circle even when the launcher crops the icon.
const icon=`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 256 256">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop stop-color="#8eebff"/><stop offset="1" stop-color="#369bff"/>
  </linearGradient></defs>
  <rect width="256" height="256" fill="url(#sky)"/>
  <path fill="#fff" d="M42 36l6 12 12 6-12 6-6 12-6-12-12-6 12-6zM218 142l5 11 11 5-11 5-5 11-5-11-11-5 11-5z"/>
  <path fill="#ffdd36" d="M188 26l7 14 14 7-14 7-7 14-7-14-14-7 14-7zM47 155l5 10 10 5-10 5-5 10-5-10-10-5 10-5z"/>
  <g transform="translate(128 128) rotate(-9) translate(-100 -118)">${hand}</g>
</svg>\n`;
writeFileSync(svg,icon,{flag:"wx"});
for(const n of sizes)execFileSync("sips",["-s","format","png","-z",String(n),String(n),svg,"--out",png(n)]);
