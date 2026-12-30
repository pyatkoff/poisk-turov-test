'use strict';
// The clean search initially has the two compact sheets. The full cascade
// interleaves form rules and result rules, so an appended stylesheet would
// silently change selector precedence. Reuse literal ranges in the original
// order instead. Only the build walks the CSS, never the browser.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
function inline(source){
 const css=source.replaceAll('url(./assets/', 'url(/visual-search/assets/');
 assert(!/<|\r|@import|url\((?!\/visual-search\/assets\/|"data:image\/svg\+xml,%3Csvg)/i.test(css),'unsupported inline style or relative URL');
 return css;
}
function ranges(base,full){
 // Offsets and slices both use JS strings. Short matches cost more than
 // leaving the declarations to gzip. Bound the work on repetitive input.
 const width=80,lookup=new Map(),parts=[];
 for(let i=0;i<=base.length-width;i++){
  const key=base.slice(i,i+width);
  if(!lookup.has(key))lookup.set(key,i);
 }
 // Encode signed distances from the end of the preceding base slice.
 // Consecutive rules are usually nearby, even when the cascade reorders them.
 let start=0,previous=0;
 for(let j=0;j<=full.length-width;){
  const pos=lookup.get(full.slice(j,j+width));
  if(pos===undefined){j++;continue;}
  let n=width;
  while(pos+n<base.length&&base[pos+n]===full[j+n])n++;
  parts.push(full.slice(start,j),pos-previous,n);
  previous=pos+n;
  j+=n;start=j;
 }
 parts.push(full.slice(start));
 return parts;
}
function restore(base,parts){
 let text=parts[0],end=0;
 for(let i=1;i<parts.length;i+=3){
  const start=end+parts[i];
  end=start+parts[i+1];
  text+=base.slice(start,end)+parts[i+2];
 }
 return text;
}
function compileStyles(entry,form,mobile,styles,controls){
 const base=inline(form)+'\n'+inline(mobile);
 const full=inline(styles)+'\n'+inline(controls);
 const parts=ranges(base,full);
 assert.strictEqual(restore(base,parts),full);
 const signature=[entry,form,mobile,styles,controls].map(hash).join(' ');
 // The transport contains data, not generated executable CSS expressions.
 // Source and output are pinned independently. A version mismatch falls
 // back to the same external sheets as the ordinary search.
 const code='/* Search3 resultstyles '+signature+' */\n'+
  '"use strict";window.AnyTourResultStylesV1=Object.freeze({url:document.currentScript.src,sha:"'+hash(full)+
  '",expand:base=>('+restore.toString()+')(base,'+JSON.stringify(parts)+')});\n';
 return {base,full,code};
}
module.exports={compileStyles,inline,ranges,restore};
