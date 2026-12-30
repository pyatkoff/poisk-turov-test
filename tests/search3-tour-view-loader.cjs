'use strict';
// Run the exact build-side controller and application loader against a held
// response. Keep races repeatable without a network or an actual supplier.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),acorn=require('acorn');

function declaration(file,name,closure=false){
 const text=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
 const tree=acorn.parse(text,{ecmaVersion:2022});
 const body=closure?tree.body.at(-1).expression.callee.body.body:tree.body;
 const fn=body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
 assert(fn,'Missing '+name);
 return text.slice(fn.start,fn.end);
}
const source=declaration('v2/visual-search/app.js','createPresentationLoader',true)+'\n'
 +declaration('scripts/build/search3-js/live-views.cjs','viewController')
 +'\nviewController("current","/tour-view-v1.js?v=fixture",1,create=>create())';
function fixture(){
 const calls=[],scripts=[],messages=[];
 const state={window:{},searchResponse:{},selectionGeneration:0,modalType:'hotel-details',actionTrigger:null,
  selectedOffer:{hotelId:1,key:'A'},listing:{raw:{},total:120000},
  offerFromKey:key=>key==='A'?state.listing:null,toast:text=>messages.push(text),
  setTimeout,clearTimeout,document:{createElement:()=>({remove(){}}),head:{append:script=>scripts.push(script)}}};
 const [warm,invoke]=vm.runInNewContext(source,state);
 function resolve(version='current'){
  state.window.AnyTourSelectedViewV1={version,create:()=>[action=>{calls.push(action);return action;}]};
  scripts.at(-1).onload();
 }
 return {state,scripts,warm,invoke,resolve,calls,messages};
}
(async()=>{
 for(const hidden of [true,false]){
  for(const effectiveType of ['slow-2g','2g','4g']){
   const x=fixture();x.state.document.hidden=hidden;
   x.state.window.navigator={connection:{effectiveType}};
   x.warm();x.warm();
   assert.equal(x.scripts.length,hidden||effectiveType!=='4g'?0:1,'respect visibility and slow connections');
   const pending=x.invoke('A');assert.equal(x.scripts.length,1,'an explicit click always proceeds');
   x.resolve();await pending;assert.deepEqual(x.calls,['A']);
  }
 }
 {
  const x=fixture();x.state.window.navigator={connection:{saveData:true}};
  x.warm();x.warm();
  assert.equal(x.scripts.length,0,'data saver skips speculative tour and contact code');
  const pending=x.invoke('A');assert.equal(x.scripts.length,1);
  x.scripts[0].onerror();await pending;
  assert.equal(x.messages.length,1);assert.deepEqual(x.calls,[]);
  x.warm();assert.equal(x.scripts.length,1,'no speculative retry on data saver');
  const retry=x.invoke('A');x.resolve();await retry;
  assert.equal(x.scripts.length,2);assert.deepEqual(x.calls,['A']);
 }
 {
  const x=fixture();x.state.window.navigator={connection:{saveData:true}};
  x.warm();assert.equal(x.scripts.length,0);
  x.state.window.navigator.connection.saveData=false;
  x.warm();assert.equal(x.scripts.length,1,'warm-up can resume when data saver is off');
  x.resolve();assert.deepEqual(x.calls,[]);
 }
 {
  const x=fixture();x.warm();x.warm();
  const first=x.invoke('A'),latest=x.invoke('B');assert.equal(x.scripts.length,1);
  x.resolve();await Promise.all([first,latest]);assert.deepEqual(x.calls,['B']);
  assert.equal(x.invoke('A'),'A','loaded actions keep synchronous return values');
 }
 for(const change of [s=>s.selectionGeneration++,s=>s.modalType='',s=>s.searchResponse={}]){
  const x=fixture(),pending=x.invoke('A');change(x.state);x.resolve();await pending;
  assert.deepEqual(x.calls,[]);assert.deepEqual(x.messages,[]);
 }
 for(const key of ['A',1]){
  const x=fixture(),pending=x.invoke(key);x.state.listing={...x.state.listing,raw:{}};x.resolve();await pending;
  assert.deepEqual(x.calls,[]);assert.match(x.messages[0],/изменилось/);
 }
 {
  const x=fixture(),pending=x.invoke('A');x.state.listing={...x.state.listing};x.resolve();await pending;
  assert.deepEqual(x.calls,['A'],'unchanged supplier offer survives a merge');
 }
 {
  const x=fixture();x.warm();x.scripts[0].onerror();x.warm();
  assert.equal(x.scripts.length,1,'no background retry loop on each provider event');
  const mismatched=x.invoke('A');x.resolve('stale');await mismatched;
  assert.equal(x.messages.length,1);assert.deepEqual(x.calls,[]);
  const retry=x.invoke('A');x.resolve();await retry;assert.deepEqual(x.calls,['A']);
  assert.equal(x.scripts.length,3);
 }
 console.log('PASS selected tour loader: single request, last intent, cancel, changes of search/offer, group minimum, retry and mismatched releases');
})().catch(error=>{console.error(error);process.exitCode=1;});
