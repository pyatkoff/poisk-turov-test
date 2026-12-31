'use strict';
// Preserve the order of writes when result handlers are available. The
// navigation-only forms have neither a drawer nor floating prices.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {viewportProjection,messengerViewport}=require('../scripts/build/search3-js/result-views.cjs');
const app=fs.readFileSync(path.join(__dirname,'../v2/visual-search/app.js'),'utf8');
const anchor="window.visualViewport?.addEventListener('resize',syncDestinationViewport);";
const source=app.slice(app.indexOf('function syncDestinationViewport(){'),app.indexOf(anchor)+anchor.length);
const projected=viewportProjection(source),form=viewportProjection(source,true);
assert.throws(()=>viewportProjection(source.replace('drawerKeyboard=','drawerChanged=')),/viewport owner/);
assert.doesNotMatch(form,/filter-panel|footer-total|scrolling-price|prototype-lead-form|name="consent"/);
assert.match(source,/name="consent"/);
// The compiled receiver and deferred result view share the same LIVE
// restriction. Keep the original controller usable with a phone input.
const guard="if(window.V2_CONFIG.search3ContactMode!=='messenger-only')throw Error('Search3 LIVE build mismatch');const homeFormOnly=false;";
function live(code){
 return messengerViewport(code,(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,b);});
}
assert.throws(()=>live(source),/LIVE contact guard/);
assert.throws(()=>live(guard+source.replace('phone=body.querySelector','phone=form.querySelector')),assert.AssertionError);
assert.throws(()=>live(guard.replace('messenger-only','phone')+source),/LIVE contact guard/);
const applications=['selected-tour','provider-application','anex-application'];
const receivers=[source,projected].map(code=>live(guard+code).slice(guard.length));
function trace(code,type,width=390,height=420,hasPhone=true){
 const log=[];
 const node=(name,classes=[])=>({
  classList:{contains:key=>classes.includes(key),toggle:(key,value)=>log.push([name,key,value]),remove:key=>log.push([name,key,false])},
  style:{setProperty:(key,value)=>log.push([name,key,value]),removeProperty:key=>log.push([name,key,null])},
  contains:()=>false,clientHeight:165,getBoundingClientRect:()=>({height:80,top:40,bottom:120}),
  append:()=>log.push([name,'append']),prepend:()=>log.push([name,'prepend']),
  querySelector:key=>key==='.footer-total'?price:
   hasPhone&&(key==='[name="phone"]'||key==='#prototype-lead-form')?phone:null
 });
 const price=node('price'),phone={...node('phone'),closest:()=>null};
 const dialog=applications.includes(type)?'application':type;
 const nodes={'#modal':{...node('modal',[dialog+'-dialog']),open:type!=='drawer'},
  '#filter-panel':node('panel',type==='drawer'?['open']:[]),'#modal-body':node('body'),'#modal-footer':node('footer')};
 vm.runInNewContext(code.slice(0,code.indexOf(anchor))+'syncDestinationViewport();',{
  $:key=>nodes[key],modalType:type,innerWidth:width,innerHeight:800,window:{visualViewport:{scale:1,offsetTop:10,height}},
  requestAnimationFrame:cb=>cb(),document:{activeElement:{matches:()=>false}}
 });
 return log;
}
for(const type of ['drawer','tour',...applications,'destination']){
 for(const width of [390,1280])for(const height of [420,800]){
  const expected=trace(source,type,width,height);
  assert.deepEqual(trace(projected,type,width,height),expected,type);
  const messenger=trace(source,type,width,height,false);
  for(const code of receivers)assert.deepEqual(trace(code,type,width,height,false),messenger,type);
  if(type==='destination')assert.deepEqual(trace(form,type,width,height),
   expected.filter(([node,key])=>node==='modal'&&!key.endsWith('-scrolling-price')));
 }
}
assert(trace(projected,'drawer').some(([node,key,value])=>node==='panel'&&key==='viewport-keyboard'&&value));
for(const type of applications){
 const raised=([node,key,value])=>node==='modal'&&key==='application-keyboard'&&value;
 assert(trace(projected,type).some(raised));
 for(const code of receivers)assert(!trace(code,type,390,420,false).some(raised));
}
for(const type of ['tour',...applications])assert(trace(projected,type).some(([node,key])=>node==='body'&&key==='append'));
console.log('PASS form viewport, drawer, contact modes and scrolling prices on mobile and desktop');
if(process.argv[2]){
 for(const name of ['public-app-v1','result-view-v4']){
  const code=fs.readFileSync(path.resolve(process.argv[2],'visual-search',name+'.js'),'utf8');
  assert.doesNotMatch(code,/rehearsal-phone-hint|prototype-phone-error|\[name="phone"\]/,name);
  assert(code.includes('tour-scrolling-price')&&code.includes('--filter-viewport-height'),name);
 }

 for(const name of ['entry-app-v1','home-form-v1','search-form-v1','result-view-v4']){
  const code=fs.readFileSync(path.resolve(process.argv[2],'visual-search',name+'.js'),'utf8');
  assert(!code.includes('input[type="checkbox"][name="consent"]'),name+' cannot mount the phone form');
  for(const marker of ['--filter-viewport-height','application-scrolling-price'])
   assert.equal(code.includes(marker),name==='result-view-v4',name+' '+marker);
 }
 console.log('PASS viewport handlers emitted only in result view');
}
