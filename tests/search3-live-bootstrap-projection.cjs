'use strict';
// node tests/search3-live-bootstrap-projection.cjs [compiled/v2]
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {publicBootstrap}=require('../scripts/build/search3-js/visual-entry.cjs');
const read=(dir,name)=>fs.readFileSync(path.join(dir,'visual-search',name),'utf8');
const source=path.resolve(__dirname,'../v2');
const input=read(source,'public-bootstrap-v1.js'),php=read(source,'entry-v1.php');
const live=publicBootstrap(input,php);
assert(input.includes('search3HandoffPrefetch'));
assert(!live.includes('search3HandoffPrefetch'));
assert.equal(publicBootstrap(input+' ',php),input+' ');
assert.equal(publicBootstrap(input,php+' '),input);
const urls=['/visual-search/styles.css?v=0123456789ab','/visual-search/public-data-v1.js?v=ab0123456789'];
const app='/visual-search/public-app-v1.js?v=12345678abcd';
const valid={search3ResultHints:urls.join(' '),search3ResultApp:app};
function check(code,connection,dataset=valid,desktop=true){
 const links=[],field={};
 let click;
 const form={querySelector:()=>({}),addEventListener(type,fn){if(type==='click')click=fn;},
  removeEventListener(type,fn){if(type==='click'&&click===fn)click=null;}};
 const root={navigator:{connection},matchMedia:desktop===null?undefined:query=>{
  assert.equal(query,'(min-width: 1024px) and (hover: hover) and (pointer: fine)');return {matches:desktop};
 },AnyTourPublicConfigV1:{valid:true,entry:'home'},
  V2_CONFIG:{search3FormOnly:true,search3PublicEntry:'live'},
  document:{currentScript:{dataset},getElementById:()=>form,
   createElement:()=>({}),head:{append:link=>links.push(link.href)}}};
 vm.runInNewContext(code,{window:root});
 const tap=(isTrusted,button=field)=>click?.({isTrusted,target:{closest:()=>button}});
 assert.deepEqual(links,[]);
 tap(false);
 assert.deepEqual(links,[]);
 tap(true);tap(true);tap(true,{});
 return links;
}
for(const code of [input,live,...process.argv.slice(2).map(dir=>{
 const file=JSON.parse(read(dir,'asset-size.json')).files.find(f=>f.target==='visual-search/public-bootstrap-v1.js');
 assert.equal(file.projection,'live-hints');
 return read(dir,'public-bootstrap-v1.js');
})]){
 assert.deepEqual(check(code,{effectiveType:'4g'}),[...urls,app]);
 assert.deepEqual(check(code,{effectiveType:'4g'},{search3ResultHints:urls.join(' ')}),urls);
 for(const desktop of [false,null])assert.deepEqual(check(code,{effectiveType:'4g'},valid,desktop),[],
  'touch and unknown devices must not prefetch on the first or second field');
 assert.deepEqual(check(code,{saveData:true}),[]);
 assert.deepEqual(check(code,{effectiveType:'3g'}),[]);
 assert.deepEqual(check(code,{},{search3ResultHints:urls.join(' ')+' bad'}),[]);
 if(code!==input)assert.deepEqual(check(code,{},{search3HandoffPrefetch:urls.join(' ')}),[]);
}
console.log('PASS public bootstrap build gates, trusted desktop click, touch suppression, saveData, 3G and invalid hints');

// The empty search can acquire a query between the initial read and a
// retry. Verify URL validation happens before any new catalog read.
async function validateDirect(dir){
 const manifest=JSON.parse(read(dir,'asset-size.json'));
 assert(manifest.entryBootstrap);
 const direct=read(dir,'entry-bootstrap-v1.js');
 const window={location:{pathname:'/poisk-turov/',search:'',hash:''},V2_CONFIG:{search3PublicEntry:'live'},
  AnyTourPublicConfigV1:{valid:true,entry:'search'}};
 const ctx=vm.createContext({window,URLSearchParams});
 vm.runInContext(read(dir,'public-url-v1.js'),ctx);
 vm.runInContext(direct,ctx);
 const api=window.AnyTourPublicBootstrapV1;
 assert(Object.isFrozen(api));
 assert.equal(api.navigating,false);
 assert.equal(api.started,false);
 assert.equal(api.takeRun(),null);
 const calls=[];
 const data={text:row=>row.name,init(origin,options){
  calls.push([origin,options.departureId]);
  return {origin,departures:[{name:'Москва',id:1}],countries:[{id:4,tourvisorIds:[17]}]};
 }};
 for(const [query,reason] of [['from=1&scenario=live','mixed_namespace'],['unknown=1','unknown_parameters']]){
  await assert.rejects(api.prepare(data,{query}),error=>error.publicSearchURL&&error.reason===reason&&error.fallback.endsWith('?'+query));
 }
 assert.deepEqual(calls,[]);
 const old=await api.prepare(data,{query:'from=1&country=17'});
 assert.equal(old.namespace,'legacy');
 assert.equal(new URLSearchParams(old.query).get('country'),'4');
 assert.equal(old.rewrite,true);
 const query='origin=Kazan&country=4&searched=1';
 const next=await api.prepare(data,{query});
 assert.equal(next.query,query);
 assert.equal(next.autoSearch,true);
 assert.deepEqual(calls,[['Москва','1'],['Kazan',undefined]]);
}
Promise.all(process.argv.slice(2).map(validateDirect)).catch(e=>{console.error(e);process.exitCode=1;});
