'use strict';
// node tests/search3-result-styles.cjs <compiled v2 directory>
// Offline. Exercise the generated style module and the application's real
// activation/fallback logic, without a browser or a supplier transport.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createHash,webcrypto}=require('node:crypto'),{gzipSync}=require('node:zlib');
const {compileStyles,ranges,restore}=require('../scripts/build/search3-js/result-styles.cjs');
const {printCSS}=require('../scripts/build/search3-js/compact-css.cjs');
assert(process.argv[2],'Provide the compiled v2 directory');
const read=name=>fs.readFileSync(path.resolve(process.argv[2],'visual-search',name),'utf8');
const src=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const zip=(text,level=9)=>gzipSync(text,{level}).length;
const manifest=JSON.parse(read('asset-size.json'));
const app=read('entry-app-v1.js'),initial=read('initial-form-v1.css');
const form=read('home-form-v1.css'),mobile=read('home-mobile-v1.css');
const styles=read('styles.css'),controls=read('mobile-controls-v1.css');
const entry=read('entry-styles-v1.css'),code=read('result-styles-v2.js');
const url=(name,body)=>'/visual-search/'+name+'?v='+sha(body).slice(0,12);
const moduleURL=url('result-styles-v2.js',code);
const origin='https://search.test/poisk-turov/';
for(const [name,text] of [['entryApp',app],['entryStyles',entry],['resultStyles',code]]){
 const meta=manifest[name];
 assert.equal(meta.sha256,sha(text));
 assert.equal(meta.served,Buffer.byteLength(text));
 assert.equal(meta.gzip,zip(text));
}
const stamp=(scope,owners)=>'/* Search3 '+scope+' '+owners.map(sha).join(' ')+' */\n';
assert(code.startsWith(stamp('resultstyles',[app,form,mobile,styles,controls])));
assert(entry.startsWith(stamp('entrystyles',[initial,app,code,form,mobile])));
const split=entry.split('/* Search3 base */');
assert.equal(split.length,2);
const [prefix,base]=split;
assert(!prefix.includes('@font-face'), 'the critical entry must not duplicate the active font set');
assert(Buffer.byteLength(entry)<=95000 && !/<|\r|@import/i.test(entry));
const rebase=text=>text.replaceAll('url(./assets/','url(/visual-search/assets/');
// The last desktop block belongs to sections below the homepage form.
const homeOnly='@media screen and (min-width:761px){.at-home-page :is(.home-season-grid,#how,#contacts,.ds2-site-footer)'
 +'{content-visibility:auto;contain-intrinsic-block-size:auto 240px}.at-home-page .ds2-site-footer{contain-intrinsic-block-size:auto 440px}}';
assert(form.endsWith(homeOnly));
assert(!base.includes('.at-home-page'),'direct search must not ship homepage sections');
const compact=rebase(form.slice(0,-homeOnly.length))+'\n'+rebase(mobile);
for(const other of [form+'/* later */',form.replace(/(home )[a-f0-9]{64}/,'$1'+'0'.repeat(64)),form.replace('auto 440px','auto 441px')]){
 assert.notEqual(other,form);
 const variant=compileStyles(app,other,mobile,styles,controls);
 assert.equal(variant.base,rebase(other)+'\n'+rebase(mobile),'preserve an unknown stylesheet or a changed suffix');
}
const expected=rebase(styles)+'\n'+rebase(controls);
const faces=css=>css.match(/@font-face\{[^{}]+\}/g);
assert.equal(faces(initial).length,3);
assert.deepEqual(faces(base),faces(initial),'the initial form supplies every face in order');
const busy='body:has(#search-form[data-search3-empty][aria-busy=true]){--at-font:InterHome,sans-serif}';
assert.equal(form.split(busy).length,2,'only the initial disabled form may skip the full fallback');
assert(form.includes('@media screen and (min-width:761px){.at-home-page :is(.home-season-grid,#how,#contacts,.ds2-site-footer){content-visibility:auto;'));
assert(base.includes(busy),'preserve the font override on direct entry');
assert(!mobile.includes(busy)&&!expected.includes(busy));
assert.deepEqual(faces(expected),faces(initial),'both result activation paths preserve the same font set');
const wait=printCSS(src('scripts/build/search3-js/waiting.css'));
// Loading-state selectors must disappear with the compact sheet.
assert.equal(base,compact+wait);
assert(wait.includes('body.results-pristine-active>main{justify-content:flex-start}'),
 'partial forms must stay anchored while the HTML is streaming');
assert.equal(manifest.resultStyles.full_sha256,sha(expected));
assert.equal(compileStyles(app,form,mobile,styles,controls).code,code);
function evaluate(text){
 const context={window:{},document:{currentScript:{src:new URL(moduleURL,origin).href}}};
 vm.runInNewContext(text,context,{contextCodeGeneration:{strings:false,wasm:false}});
 return context.window.AnyTourResultStylesV1;
}
const owner=evaluate(code);
assert(Object.isFrozen(owner));
assert.equal(owner.url,new URL(moduleURL,origin).href);
assert.equal(owner.sha,sha(expected));
for(const source of new Set([base,compact,compact+wait])){
 const result=owner.expand(source);
 assert(result===expected,'full selectors, values, order and mobile overrides must match exactly');
 assert.equal(sha(result),owner.sha);
}
for(const level of [6,9])assert(zip(code,level)<.85*(zip(styles,level)+zip(controls,level)));
// The compact representation must save both transfer and source bytes.
// Derive the plain form from the same ranges, including the original SHA.
function plainModule(result){
 const header=result.code.slice(0,result.code.indexOf('expand:base=>'));
 return header+'expand:base=>('+restore.toString()+')(base,'+JSON.stringify(ranges(result.base,result.full))+')});\n';
}
const plain=plainModule({code,base:compact,full:expected});
assert(Buffer.byteLength(code)<Buffer.byteLength(plain));
for(const level of [6,9])assert(zip(code,level)<zip(plain,level),'dictionary must reduce gzip '+level);
// The current cascade benefits from grouping classes and declarations.
// Check the actual delimited dictionary, not a match in the literal gaps.
const dictionary=text=>JSON.parse(text.match(/,("[^"]+")\.split\(" "\)\)/)[1]).split(' ');
const words=dictionary(code);
assert(words.length>512&&words.length<=768);
assert(words.some(w=>/^\.[a-z-]+$/.test(w)));
assert(words.some(w=>/^var\(--[a-z-]+\)$/.test(w)), 'reuse variable references across properties');
assert(words.some(w=>/^font-size:\d+px$/.test(w)));
assert(words.some(w=>/^\d+px$/.test(w)), 'common dimensions share a token');
assert(words.some(w=>/^[a-z-]+:var\(--[a-z-]+\)$/.test(w)), 'keep complete variable references');
assert(!words.some(w=>/^[.#][a-z-]+:/.test(w)), 'reuse selectors without their pseudo-classes');
// With almost entirely distinct values, the previous word representation
// saves more. Grouping must not displace it or alter the recovered sheet.
const unique=Array.from({length:300},(_,i)=>
 '.item'+i+'{long-property-name:'+i+'px;some-other-property-name:'+((i*1613)%15331)+'px}').join('');
const fallback=compileStyles('entry','','',unique,'');
assert(dictionary(fallback.code).includes('long-property-name'));
assert.equal(evaluate(fallback.code).expand(fallback.base),fallback.full);
const corruptCode=code.replace(/[\u0300-\u03ff]/,c=>String.fromCharCode(c.charCodeAt(0)^1));
assert.notEqual(code,corruptCode);
const corrupt=evaluate(corruptCode);
assert.notEqual(sha(corrupt.expand(base)),corrupt.sha,'a modified dictionary reference must fail the full SHA');
for(const css of ['.tiny{}','.long-identifier{background-color:transparent}'.repeat(300),
 'a{content:"\u0100\u02ff"}'+styles,'a{content:"\u0300\u03ff"}'+styles]){
 const variant=compileStyles('entry','','',css,'');
 assert.equal(variant.code,plainModule(variant),'avoid tiny, highly compressible or conflicting dictionaries');
 assert.equal(evaluate(variant.code).expand(variant.base),variant.full);
}
const damaged=base.replace("font-family:'Inter'","font-family:'InTer'");
assert.notEqual(damaged,base);
assert.notEqual(sha(owner.expand(damaged)),owner.sha,'reject stale copied ranges');
for(const invalid of ['url(../missing.png)','url(https://other.invalid/file)','@import "sheet.css"','</style>','\r']){
 for(const index of [1,2,3,4]){
  const args=[app,form,mobile,styles,controls];
  args[index]='.probe{background:'+invalid+'}';
  assert.throws(()=>compileStyles(...args),/unsupported inline/);
 }
}
// Prefixes differ in UTF-8 bytes, Unicode code points and UTF-16 code units.
const lead='.a{content:"Поиск 🏝️"}',shared='.проба{content:"✈️🚀"}'.repeat(12);
const parts=ranges(lead+shared,'!'+shared+'?');
assert.equal(parts[1],lead.length);
assert.notEqual(parts[1],Buffer.byteLength(lead));
assert.notEqual(parts[1],Array.from(lead).length);
assert.equal(restore(lead+shared,parts),'!'+shared+'?');
// Reordered and repeated rules must allow negative distances, in UTF-16.
const left='a'.repeat(110),right='b'.repeat(105);
const original=left+lead+right, target=right+'!'+left+'?'+left;
const backwards=ranges(original,target);
assert.deepEqual(backwards,['',left.length+lead.length,right.length,'!',-original.length,left.length,'?',-left.length,left.length,'']);
assert.equal(restore(original,backwards),target);
assert.equal(restore(original,ranges(original,'tiny')),'tiny');
const unicode=compileStyles('entry',lead+shared,'','.b{}'+shared,'.после{color:red}');
assert.equal(evaluate(unicode.code).expand(unicode.base),unicode.full);

// Run the actual controller with held script and CSS events. A private VM
// supplies DOM leaf operations and the two already-verified script owners.
const controller=src('scripts/build/search3-js/result-views.cjs');
const start=controller.indexOf('function resultController('),end=controller.indexOf('\n}',start);
assert(start>=0&&end>start);
const expression='('+controller.slice(start,end+2)+')("v","/view.js",1,fn=>fn(),install)';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function exercise(mode,submitEarly=false,innerWidth=1280){
 const order=[],loads=[],events={},calls=[];
 let inserted;
 const insertion=new Promise(resolve=>{inserted=resolve;});
 const make=tag=>({tag,dataset:{},setAttribute(){},contains(){return false;},
  after(item){order.splice(order.indexOf(this)+1,0,item);inserted();},
  remove(){if(order.includes(this))order.splice(order.indexOf(this),1);},
  get sheet(){return mode==='blocked'?null:{cssRules:[{}]};}});
 const old=make('style'),header=make('header');
 old.dataset={styleModule:moduleURL,fullSheet:url('styles.css',styles),fullMobile:url('mobile-controls-v1.css',controls)};
 old.textContent=mode==='damaged'?damaged:base;
 order.push(old,header);
 const button={addEventListener(type,listener){events[type]=listener;}};
 const noop=()=>{},document={body:{},createElement:make,addEventListener:noop};
 const env={window:{AnyTourResultStylesV1:mode==='stale'?{...owner,url:'obsolete'}:mode==='corrupt'?corrupt:owner},
  document,innerWidth,URL,location:{href:origin},TextEncoder,Uint8Array,crypto:mode==='unavailable'?{}:webcrypto,
  state:{hasSearched:true},navigator:{},searchResponse:{},modalType:'',searchEditSession:null,
  updateURL:noop,renderResultHeadings:noop,updateNav:noop,renderSummary:noop,refreshResultPickerPreviews:noop,
  updateSearchUI:defer=>{assert.equal(defer,innerWidth>1100);calls.push('header');},mobileRunOptions:noop,install:()=>calls.push('install'),renderResults:()=>calls.push('paint'),
  $:s=>({'style[data-search3-base]':old,'#search-form .search-submit':button,'#results':{before:noop}})[s],
  setTimeout:noop,clearTimeout:noop,
  createPresentationLoader(get,source){
   return async()=>{
    const file=source();loads.push(file);
    if(file==='/view.js')return {create:()=>[noop]};
    assert.equal(file,moduleURL);
    if(mode==='error'||!get())throw Error('Style module unavailable');
    return get();
   };
  }};
 const [before]=vm.runInNewContext(expression,env);
 events.pointerdown({isTrusted:true});
 if(submitEarly){
  assert.equal(before({}),true,'an immediate submit must wait for the pending styles');
  assert.deepEqual(calls,[]);
 }
 // The first insertion and any synchronous replacement happen in the
 // same task. Wait on the DOM event even when WebCrypto is busy.
 let timer;
 const timeout=new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(new Error('Style insertion timed out: '+mode)),5000);
 });
 try{await Promise.race([insertion,timeout]);}finally{clearTimeout(timer);}
 const ok=mode==='ready';
 const staged=order.filter(n=>n.media==='not all');
 assert.equal(order[0],old);
 assert.equal(order.at(-1),header);
 assert.equal(staged.length,ok?1:2,mode);
 if(ok){
  assert.equal(staged[0].tag,'style');
  assert(staged[0].textContent===expected);
 }else{
  assert.deepEqual(staged.map(n=>n.href),[old.dataset.fullSheet,old.dataset.fullMobile]);
  staged[1].onload();
  await settle();
  assert(staged.every(n=>n.media==='not all'));
  staged[0].onload();
 }
 await settle();
 if(submitEarly){
  assert.deepEqual(calls,['install','paint','header'],'update the route bar once after rendering the cards');
  assert.deepEqual(order,[...staged,header]);
  assert(staged.every(n=>n.media==='all'));
  assert.deepEqual(loads.sort(),['/view.js',moduleURL].sort());
  return;
 }
 assert.deepEqual(calls,[],'intent may prepare but must not mount the results');
 assert(staged.every(n=>n.media==='not all'));
 assert.equal(before({}),false,'prepared styles must let the original renderer paint synchronously');
 assert.deepEqual(calls,['install']);
 assert.deepEqual(order,[...staged,header]);
 assert(staged.every(n=>n.media==='all'));
 env.renderResults();
 await settle();
 assert.deepEqual(calls,['install','paint'],'no additional deferred paint');
 assert.deepEqual(loads.sort(),['/view.js',moduleURL].sort(),'one request per owner');
}
(async()=>{
 for(const mode of ['ready','damaged','corrupt','stale','error','blocked','unavailable']){
  await exercise(mode);
  for(const width of [390,1100,1101,1280])await exercise(mode,true,width);
 }
 console.log('PASS result styles: exact restoration, SHA, UTF-16, unsafe URLs, delayed activation and fallback. gzip6',
  zip(styles,6)+zip(controls,6),'→',zip(code,6));
})().catch(err=>{console.error(err.message.slice(0,300),err.stack.split('\n').slice(-5));process.exitCode=1;});
