// Compare the published tree with the validated build without logging file contents.
import "./verify-release.mjs";
import {readdirSync, readFileSync} from "node:fs";
import assert from "node:assert/strict";

const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true})
  .filter(entry=>!entry.isDirectory())
  .map(entry=>{
    assert.ok(entry.isFile(),"Unexpected non-regular file in release");
    return entry.parentPath.slice(dir.length+1).replaceAll("\\","/")+
      (entry.parentPath===dir?"":"/")+entry.name;
  }).sort();
const expected=files("dist").filter(name=>name!=="_headers");
const published=files("docs");
assert.ok(JSON.stringify(published)===JSON.stringify([".nojekyll",...expected].sort()),"Unexpected Pages file list");
assert.equal(readFileSync("docs/.nojekyll").length,0);
for(const name of expected)assert.ok(readFileSync("dist/"+name).equals(readFileSync("docs/"+name)),"Stale Pages file: "+name);
console.log("GitHub Pages verified",expected.length,"files plus .nojekyll");
