'use strict';
// Exercise the real bar code with an instrumented layout read. No browser I/O.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
const first=app.indexOf('function updateCompactSearch('),end=app.indexOf('if(!homeFormOnly){\naddEventListener',first);
assert(first>0&&end>first);
function page(options={}){
 let reads=0,bottom=110;
 const frames=[],classes=new Set(),bar={hidden:true,offsetHeight:64};
 const ctx={emptyInitialForm:true,homeFormOnly:false,location:{search:'',hash:''},history:{state:null},
  state:{hasSearched:false},innerWidth:390,compactSearchFrame:0,searchEditSession:null,
  document:{documentElement:{style:{removeProperty(){},setProperty(){}}},body:{classList:{toggle:(name,on)=>on?classes.add(name):classes.delete(name)}}},
  $:selector=>({'#search-form':{hidden:true},'#compact-search':bar,'#search':{getBoundingClientRect(){reads++;return {bottom};}}})[selector],
  requestAnimationFrame:cb=>frames.push(cb),...options};
 vm.runInNewContext(app.slice(first,end),ctx);
 return {ctx,bar,classes,frames,reads:()=>reads,scrollTo:y=>bottom=y};
}
for(const width of [390,1280]){
 const {ctx,bar,frames,reads,scrollTo}=page({innerWidth:width});
 ctx.updateCompactSearch();ctx.updateCompactSearch();ctx.updateCompactSearch();
 assert.equal(reads(),0,'initial writes do not synchronously measure the search form');
 assert.equal(frames.length,1);assert.equal(bar.hidden,true);
 frames.shift()();assert.equal(reads(),1);assert.equal(bar.hidden,true);
 scrollTo(82);ctx.scheduleCompactSearch();ctx.scheduleCompactSearch();
 assert.equal(frames.length,1);frames.shift()();assert.equal(bar.hidden,false);
 scrollTo(112);ctx.updateCompactSearch();assert.equal(bar.hidden,true);
}
for(const opts of [{location:{search:'?country=4'}},{location:{hash:'#search'}},{history:{state:{restored:true}}},{emptyInitialForm:false}]){
 const {ctx,reads,frames}=page(opts);
 ctx.updateCompactSearch();assert.equal(reads(),1);assert.equal(frames.length,0);
}
{
 const {ctx,frames,bar,classes}=page();
 ctx.updateCompactSearch();ctx.state.hasSearched=true;ctx.updateCompactSearch();
 assert.equal(bar.hidden,false);assert(classes.has('mobile-results'));
 frames.shift()();assert.equal(bar.hidden,false,'a queued measurement reads current result state');
}
{
 const {ctx,reads,frames}=page({homeFormOnly:true});
 ctx.updateCompactSearch();assert.equal(reads(),0);assert.equal(frames.length,0);
}
console.log('PASS pristine bar: one frame for boot, restored scroll and results remain current');
