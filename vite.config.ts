import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
import {readFileSync} from "node:fs";

export default defineConfig({
  base:"./",
  plugins:[react(),{
    name:"pages-content-security-policy",
    apply:"build",
    transformIndexHtml(html) {
      // GitHub Pages does not apply _headers. frame-ancestors is HTTP-only.
      const headers=readFileSync("public/_headers","utf8");
      const policy=headers.match(/Content-Security-Policy: (.+)/)?.[1];
      if(!policy)throw Error("Missing production CSP");
      const content=policy.replace(/frame-ancestors [^;]*; /,"");
      return html.replace('<meta charset="UTF-8" />',tag=>
        tag+'\n  <meta http-equiv="Content-Security-Policy" content="'+content+'" />');
    }
  }],
  build:{target:["safari16.4","chrome111"],sourcemap:false},
});
