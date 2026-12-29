'use strict';
// Regenerate with a locally rendered clean public search and its compiled asset root.
// node scripts/build/search3-js/initial-form.cjs search.html compiled/v2 [--write|--add-equivalent]
// --write starts a new extract. Add a second set of served stylesheet pins
// only after generating and checking both the installed and package graphs.
// Requires Playwright + Chromium. No script from the input page runs, no page requests.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),css=require('css-tree');
const {compactFormDeclarations}=require('./compact-css.cjs');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(x).digest('hex');
const [page,assets,mode]=process.argv.slice(2);
assert(page&&assets&&(!mode||['--write','--add-equivalent'].includes(mode)),'expected search.html compiled/v2 [--write|--add-equivalent]');
const target=path.resolve(__dirname,'../../../v2/visual-search/initial-form-v1.css');
const html=fs.readFileSync(page,'utf8').replace(/<style data-search3-initial>[^<]*<\/style>/,'');
const widths=[320,360,390,430,720,760,768,1024,1100,1280,1440];
assert(html.includes('data-search3-empty')&&html.includes('results-pristine-active'));
const names=['visual-search/styles.css','visual-search/mobile-controls-v1.css','site-header-v2.css'];
const files=[...html.matchAll(/<link rel="stylesheet" href="\/(.*?)\?v=([a-f0-9]{12})">/g)].map(([,file,pin],index)=>{
 assert.equal(file,names[index]);
 const text=fs.readFileSync(path.resolve(assets,file),'utf8');assert(hash(text).startsWith(pin),file);
 const src=text.replaceAll("url(./assets/","url(/visual-search/assets/");
 return {file,pin,src,ast:css.parse(src,{positions:true,onParseError(e){throw e}})};
});
assert.equal(files.length,names.length);
// Retain all matching media conditions. Keep the original selectors in
// the output, including pseudo elements and states that cannot be queried.
const ids=new Map(),groups=[];
function rules(list,src){
 return list.toArray().map(n=>{
 const slice=v=>src.slice(v.loc.start.offset,v.loc.end.offset);
 if(n.type==='Atrule'){
  if(n.name==='font-face')return {literal:slice(n)};
  if(n.name==='keyframes')return null;
  assert.equal(n.name,'media');return {prefix:src.slice(n.loc.start.offset,n.block.loc.start.offset),children:rules(n.block.children,src)};
 }
 if(n.type!=='Rule')return null;
 const sels=n.prelude.children.toArray().map(sel=>{
  const original=slice(sel),q=original.replace(/::[\w-]+(?:\([^)]*\))?|(?<!\():(?:before|after|hover|focus-visible|focus-within|focus|active)\b/g,'').trim()||'*';
  if(!ids.has(q)){ids.set(q,groups.length);groups.push(q)}
  return [original,ids.get(q)];
 });
 const decl=slice(n.block),hide=/\b(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/.test(decl);
 return {sels,decl,hide};
 }).filter(Boolean)
}
const all=files.flatMap(f=>rules(f.ast.children,f.src));
const markup=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<link\b[^>]*>/gi,'').replace(/<head\b[^>]*>/,'$&<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const c=await b.newContext({offline:true,serviceWorkers:'block'}),p=await c.newPage(),requested=[];
  await p.route('**/*',r=>{requested.push(r.request().resourceType());return r.abort()});
  await p.setContent(markup);
  const sheet=await p.addStyleTag({content:files.map(f=>f.src).join('\n')});
  await p.evaluate(groups=>{
   window.vis=new Set();window.errors=[];window.hits=groups.map(s=>{try{return [...document.querySelectorAll(s)]}catch{errors.push(s);return []}});
  },groups);
  const check=()=>p.evaluate(()=>{
   const seen=new Set(),boxes=[];
   for(const node of document.querySelectorAll('body *'))if(node.getClientRects().length){
     let el=node;while(el){seen.add(el);el=el.parentElement}
     const r=node.getBoundingClientRect();boxes.push([node.id||String(node.className),r.x,r.y,r.width,r.height]);
   }
   for(const node of seen)vis.add(node);return boxes;
  });
  const expected={};for(const width of widths){await p.setViewportSize({width,height:844});expected[width]=await check()}
  const stats=await p.evaluate(()=>({status:hits.map(matches=>matches.some(n=>vis.has(n))?2:matches.length?1:0),errors}));
  assert.deepEqual(stats.errors,[], 'all selectors must parse');
  let kept=0;
  const print=list=>list.map(n=>{
   if(n.literal)return n.literal;
   if(n.children){const inner=print(n.children);return inner?n.prefix+'{'+inner+'}':''}
   const sel=n.sels.filter(([s,i])=>stats.status[i]===2||(n.hide&&stats.status[i]===1)).map(([s])=>s).join(',');
   if(!sel)return '';kept++;return sel+n.decl
  }).join('');
  const out=compactFormDeclarations(print(all));
  assert(!/https?:|@import|<\/style|url\((?!\/visual-search\/assets\/)/i.test(out),'non-local URL');
  await sheet.evaluate((el,out)=>el.textContent=out,out);
  const diff={};
  for(const width of widths){await p.setViewportSize({width,height:844});const actual=await check();if(JSON.stringify(actual)!==JSON.stringify(expected[width]))diff[width]=[expected[width].length,actual.length,actual.find((r,i)=>JSON.stringify(r)!==JSON.stringify(expected[width][i]))]}
  assert.deepEqual(diff,{},'form layout changed');assert.deepEqual(requested,[]);
  const result='/* Search3 '+files.map(f=>f.pin).join(' ')+' */\n'+out+'\n';
  assert(!result.includes('<')&&Buffer.byteLength(result)<=40000);
  if(mode==='--write')fs.writeFileSync(target,result);
  else {
   const current=fs.readFileSync(target,'utf8');
   const pins=current.match(/^(?:\/\* Search3 [a-f0-9]{12} [a-f0-9]{12} [a-f0-9]{12} \*\/\n){1,2}/)?.[0];
   assert(pins,'Missing critical CSS version');
   const [stamp,body]=[result.slice(0,result.indexOf('\n')+1),current.slice(pins.length)];
   // Only the space after a top-level @media keyword can differ. The layout
   // of the second extraction has also been checked at every width above.
   const normalized=s=>s.replace(/(^|})@media \(/g,'$1@media(');
   assert.equal(normalized(body),normalized(out+'\n'),'Regenerate the form styles and review the diff');
   if(!pins.includes(stamp)){
    assert.equal(mode,'--add-equivalent','Unverified stylesheet versions');
    const combined=pins.split('\n')[0]+'\n'+stamp+body;
    assert(Buffer.byteLength(combined)<=40000);
    fs.writeFileSync(target,combined);
   }
  }
  console.log('Search3 first paint OK',widths.length,'widths,',kept,'rules,',Buffer.byteLength(result),'bytes');
 }finally{await b.close()}
})().catch(err=>{console.error(err.message.slice(0,320),err.stack.split('\n').slice(1,4));process.exitCode=1});
