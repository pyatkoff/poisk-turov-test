'use strict';
// node tests/search3-search-data-projection.cjs /path/to/compiled/v2
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {publicBootstrap,publicData}=require('../scripts/build/search3-js/visual-entry.cjs');
const read=(dir,name)=>fs.readFileSync(path.join(dir,name),'utf8');
const root=path.resolve(process.argv[2]),src=path.resolve(__dirname,'../v2');
const manifest=JSON.parse(read(root,'visual-search/asset-size.json'));
const owner=manifest.files.find(f=>f.target==='prototype-search/data.js');
const config=manifest.files.find(f=>f.target==='visual-search/public-config-v1.js');
const bootstrap=read(src,'visual-search/public-bootstrap-v1.js'),php=read(src,'visual-search/entry-v1.php');
const source=read(src,owner.source),pins=[owner.sha256,config.sha256];
function select(template){
 const result=publicBootstrap(bootstrap,template);
 return result===bootstrap?undefined:result;
}
// Exercise the actual content reader, including the flag guard. The fake
// transport records local intent only and never sends an HTTP request.
async function observe(code,home=false,enabled=true){
 const calls=[],window={Search3CanonicalProfilesV1:{create:()=>({})},
  location:{pathname:home?'/':'/poisk-turov/'},AnyTourPublicConfigV1:{valid:true,entry:home?'home':'search'},
  V2_CONFIG:{localTvCatalogEnabled:enabled,search3PublicEntry:'live',search3FormOnly:home}};
 vm.runInNewContext(code,{window,URLSearchParams,AbortController,setTimeout,clearTimeout,
  fetch:async url=>{calls.push(url);return {ok:false};}});
 const data=window.AnyTourPrototypeData;
 assert(Object.isFrozen(data));
 assert.equal(await data.refreshHotelContent([23]),false);
 return calls;
}
(async()=>{
 const direct=read(root,manifest.liveData.target),url='/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php?oldLocalHotelIds%5B%5D=23';
 assert(!direct.includes('search3FormOnly'));
 assert.deepEqual(await observe(direct),[url]);
 assert.deepEqual(await observe(direct,false,false),[]);
 assert.deepEqual(await observe(direct,true),[]);
 assert.deepEqual(await observe(read(root,owner.target),true),[url]);
 const live=select(php);
 assert(live);
 assert.equal(select(php+' '),undefined);
 const changed=source.replace('const publicHomeForm=()=>','const publicHomeForm=() =>');
 assert.notEqual(changed,source);
 for(const [input,proof,settings] of [[source,select(php+' '),config],
  [source,live,{...config,source_sha256:'unreviewed'}],[changed,live,config]]){
  const {code,split}=await publicData(input,pins,owner.private_function_bindings,proof,settings);
  assert(code.includes('search3FormOnly'),'unknown owner must retain navigation-only branches');
  assert.deepEqual(await observe(code),[url]);
  assert.deepEqual(await observe(code,true),[url]);
  assert.equal(split.version,manifest.liveData.onDemand.version,'selected transport identity changed');
 }
 console.log('PASS search data projection, local content reader, PHP/config/adapter fallback');
})().catch(error=>{console.error(error);process.exitCode=1;});
