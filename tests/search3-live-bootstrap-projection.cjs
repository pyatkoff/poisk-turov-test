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
function check(code,connection,dataset={search3ResultHints:urls.join(' ')}){
 const links=[],field={};
 let click;
 const form={querySelector:()=>({}),addEventListener(type,fn){if(type==='click')click=fn;},
  removeEventListener(type,fn){if(type==='click'&&click===fn)click=null;}};
 const root={navigator:{connection},AnyTourPublicConfigV1:{valid:true,entry:'home'},
  V2_CONFIG:{search3FormOnly:true,search3PublicEntry:'live'},
  document:{currentScript:{dataset},getElementById:()=>form,
   createElement:()=>({}),head:{append:link=>links.push(link.href)}}};
 vm.runInNewContext(code,{window:root});
 const tap=isTrusted=>click?.({isTrusted,target:{closest:()=>field}});
 assert.deepEqual(links,[]);
 tap(false);
 assert.deepEqual(links,[]);
 tap(true);tap(true);
 return links;
}
for(const code of [input,live,...process.argv.slice(2).map(dir=>{
 const file=JSON.parse(read(dir,'asset-size.json')).files.find(f=>f.target==='visual-search/public-bootstrap-v1.js');
 assert.equal(file.projection,'live-hints');
 return read(dir,'public-bootstrap-v1.js');
})]){
 assert.deepEqual(check(code,{effectiveType:'4g'}),urls);
 assert.deepEqual(check(code,{saveData:true}),[]);
 assert.deepEqual(check(code,{effectiveType:'3g'}),[]);
 assert.deepEqual(check(code,{},{search3ResultHints:urls.join(' ')+' bad'}),[]);
 if(code!==input)assert.deepEqual(check(code,{},{search3HandoffPrefetch:urls.join(' ')}),[]);
}
console.log('PASS public bootstrap build gates, trusted click, saveData, 3G and invalid hints');
