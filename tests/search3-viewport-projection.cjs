'use strict';
// Preserve the order of writes when result handlers are available. The
// navigation-only forms have neither a drawer nor floating prices.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {viewportProjection}=require('../scripts/build/search3-js/result-views.cjs');
const app=fs.readFileSync(path.join(__dirname,'../v2/visual-search/app.js'),'utf8');
const anchor="window.visualViewport?.addEventListener('resize',syncDestinationViewport);";
const source=app.slice(app.indexOf('function syncDestinationViewport(){'),app.indexOf(anchor)+anchor.length);
const projected=viewportProjection(source),form=viewportProjection(source,true);
assert.throws(()=>viewportProjection(source.replace('drawerKeyboard=','drawerChanged=')),/viewport owner/);
assert.doesNotMatch(form,/filter-panel|footer-total|scrolling-price/);
function trace(code,type,width=390,height=420){
 const log=[];
 const node=(name,classes=[])=>({
  classList:{contains:key=>classes.includes(key),toggle:(key,value)=>log.push([name,key,value]),remove:key=>log.push([name,key,false])},
  style:{setProperty:(key,value)=>log.push([name,key,value]),removeProperty:key=>log.push([name,key,null])},
  contains:()=>false,clientHeight:165,getBoundingClientRect:()=>({height:80,top:40,bottom:120}),
  append:()=>log.push([name,'append']),prepend:()=>log.push([name,'prepend']),
  querySelector:key=>key==='.footer-total'?price:key==='[name="phone"]'?phone:null
 });
 const price=node('price'),phone={...node('phone'),closest:()=>null};
 const nodes={'#modal':{...node('modal',[type+'-dialog']),open:type!=='drawer'},
  '#filter-panel':node('panel',type==='drawer'?['open']:[]),'#modal-body':node('body'),'#modal-footer':node('footer')};
 vm.runInNewContext(code.slice(0,code.indexOf(anchor))+'syncDestinationViewport();',{
  $:key=>nodes[key],modalType:type,innerWidth:width,innerHeight:800,window:{visualViewport:{scale:1,offsetTop:10,height}},
  requestAnimationFrame:cb=>cb(),document:{activeElement:{matches:()=>false}}
 });
 return log;
}
for(const type of ['drawer','tour','application','destination']){
 for(const width of [390,1280])for(const height of [420,800]){
  const expected=trace(source,type,width,height);
  assert.deepEqual(trace(projected,type,width,height),expected,type);
  if(type==='destination')assert.deepEqual(trace(form,type,width,height),
   expected.filter(([node,key])=>node==='modal'&&!key.endsWith('-scrolling-price')));
 }
}
assert(trace(projected,'drawer').some(([node,key,value])=>node==='panel'&&key==='viewport-keyboard'&&value));
for(const type of ['tour','application'])assert(trace(projected,type).some(([node,key])=>node==='body'&&key==='append'));
console.log('PASS form viewport, drawer and scrolling prices on mobile and desktop');
if(process.argv[2]){
 for(const name of ['entry-app-v1','home-form-v1','search-form-v1','result-view-v2']){
  const code=fs.readFileSync(path.resolve(process.argv[2],'visual-search',name+'.js'),'utf8');
  for(const marker of ['--filter-viewport-height','application-scrolling-price'])
   assert.equal(code.includes(marker),name==='result-view-v2',name+' '+marker);
 }
 console.log('PASS viewport handlers emitted only in result view');
}
