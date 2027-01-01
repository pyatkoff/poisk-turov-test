'use strict';
// The clean search initially has the two compact sheets. The full cascade
// interleaves form rules and result rules, so an appended stylesheet would
// silently change selector precedence. Reuse literal ranges in the original
// order instead. Only the build walks the CSS, never the browser.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {directFormCSS}=require('./compact-css.cjs');
const {gzipSync}=require('node:zlib');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
function inline(source){
 const css=source.replaceAll('url(./assets/', 'url(/visual-search/assets/');
 assert(!/<|\r|@import|url\((?!\/visual-search\/assets\/|"data:image\/svg\+xml,%3Csvg)/i.test(css),'unsupported inline style or relative URL');
 return css;
}
function ranges(base,full){
 // Offsets and slices both use JS strings. Short matches cost more than
 // leaving the declarations to gzip. Bound the work on repetitive input.
 const width=84,lookup=new Map(),parts=[];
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
// Compress only the literal gaps between the copied form ranges. Codes are
// two UTF-8 bytes and one UTF-16 unit. Never reinterpret an existing code.
function unpack(parts,words){
 return parts.map(s=>typeof s==='string'?s.replace(/[\u0100-\u03ff]/g,c=>words[c.charCodeAt(0)-256]):s);
}
function packedParts(parts,grouped=false){
 // Literal runs only, not a CSS parser. Keep repeated class names and
 // property/value pairs together when that beats the word dictionary.
 // A selector prefix must stay reusable across pseudo-classes. Allow
 // standalone var() references, numbered selectors and comma-separated
 // values. Only pack exact runs, with no whitespace in dictionary keys.
 const tokens=grouped?/var\(--[a-z-]+\)|[.#][a-zA-Z0-9-]{3,}|[a-zA-Z-]{3,}(?::[a-zA-Z0-9.%(),-]+)?|\d{1,4}(?:px|rem)/g:/[a-zA-Z-]{3,}/g;
 const counts=new Map();
 for(const part of parts){
  if(typeof part!=='string')continue;
  if(/[\u0100-\u03ff]/.test(part))return null;
  for(const word of part.match(tokens)||[])counts.set(word,(counts.get(word)||0)+1);
 }
 // Estimate the benefit after dictionary storage, then check real gzip.
 const gain=word=>(word.length-2)*counts.get(word)-word.length-3;
 const words=[...counts.keys()].filter(w=>gain(w)>0).sort((a,b)=>gain(b)-gain(a)).slice(0,768);
 if(!words.length)return null;
 // Stop before Cyrillic. Reserve all 768 codes even for short dictionaries
 // so that a literal in the range always forces the plain representation.
 // Select by gain first, then place shared prefixes together for gzip.
 if(grouped)words.sort();
 const codes=new Map(words.map((word,i)=>[word,String.fromCharCode(i+256)]));
 const packed=parts.map(s=>typeof s==='string'?s.replace(tokens,w=>codes.get(w)||w):s);
 assert.deepEqual(unpack(packed,words),parts);
 // Neither tokenizer accepts spaces. A single delimited string avoids
 // hundreds of separately quoted JS literals on the first result.
 assert.deepEqual(words.join(' ').split(' '),words);
 return '('+unpack.toString()+')('+JSON.stringify(packed)+','+JSON.stringify(words.join(' '))+'.split(" "))';
}
function compileStyles(entry,form,mobile,styles,controls){
 const base=inline(directFormCSS(form))+'\n'+inline(mobile);
 const full=inline(styles)+'\n'+inline(controls);
 const parts=ranges(base,full);
 assert.strictEqual(restore(base,parts),full);
 const signature=[entry,form,mobile,styles,controls].map(hash).join(' ');
 // The transport contains data, not generated executable CSS expressions.
 // Source and output are pinned independently. A version mismatch falls
 // back to the same external sheets as the ordinary search.
 const render=body=>'/* Search3 resultstyles '+signature+' */\n'+
  '"use strict";window.AnyTourResultStylesV1=Object.freeze({url:document.currentScript.src,sha:"'+hash(full)+
  '",expand:base=>('+restore.toString()+')(base,'+body+')});\n';
 let code=render(JSON.stringify(parts));
 for(const grouped of [false,true]){
  const packed=packedParts(parts,grouped);
  if(!packed)continue;
  const candidate=render(packed);
  if(Buffer.byteLength(candidate)<Buffer.byteLength(code)
   &&[6,9].every(level=>gzipSync(candidate,{level}).length<gzipSync(code,{level}).length))code=candidate;
 }
 return {base,full,code};
}
module.exports={compileStyles,inline,ranges,restore};
