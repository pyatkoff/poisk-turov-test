'use strict';
// node tests/search3-public-date-labels.cjs [compiled/v2]
// Run the public preview and the app's presentation helpers in the same realm.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=path.resolve(__dirname,'../v2');
const read=(dir,name)=>fs.readFileSync(path.resolve(dir,'visual-search',name),'utf8');
const app=read(source,'app.js');
const start=app.indexOf('const amountFormatter='),end=app.indexOf('const nightsText',start);
assert(start>=0&&end>start,'review the date helper boundary');
const helpers=new vm.Script(app.slice(start,end)+'\n({dateText,departureRangeText})');
const short=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});
const long=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
const day=s=>new Date(s+'T12:00:00Z');
const shortText=date=>short.format(date).replace('.','');

function realm(options){
 const ctx=vm.createContext({...options,constructions:0,requests:0});
 vm.runInContext(`
  globalThis.window=globalThis;
  globalThis.fetch=()=>{requests++;throw Error('unexpected network request');};
  for(const key of ['DateTimeFormat','NumberFormat']){
   Intl[key]=new Proxy(Intl[key],{
    construct(target,args){constructions++;return Reflect.construct(target,args);},
    apply(target,self,args){constructions++;return Reflect.apply(target,self,args);}
   });
  }
  Date.prototype.toLocaleDateString=()=>{throw Error('implicit date formatter');};
 `,ctx);
 return ctx;
}

function labels(api){
 for(let month=1;month<=12;month++){
  const prefix='2024-'+String(month).padStart(2,'0')+'-';
  const first=prefix+'01',last=new Date(Date.UTC(2024,month,0)).toISOString().slice(0,10);
  for(const value of [first,last]){
   assert.equal(api.dateText(value),shortText(day(value)),value);
   assert.equal(api.departureRangeText(value,value),long.format(day(value)),value);
  }
  assert.equal(api.departureRangeText(first,last),'1–'+long.format(day(last)));
 }
 for(const [from,to,expected] of [
  ['2024-02-29','2024-02-29','29 февраля'],
  ['2026-09-28','2026-10-03','28 сент — 3 окт'],
  ['2026-12-28','2027-01-03','28 дек 2026 — 3 янв 2027'],
  ['2026-02-29','2026-02-29','1 марта'] // JS normalizes the non-leap date.
 ])assert.equal(api.departureRangeText(from,to),expected);
 for(const value of ['','invalid','2026-13-01','2026-03-32',null,undefined]){
  assert.equal(api.dateText(value),'Invalid Date');
  if(typeof value==='string')assert.equal(api.departureRangeText(value,value),'Invalid Date');
 }
}

async function preview(bootstrap,home,from,to,valid=true){
 const field={setAttribute(){}},dates={textContent:'Выбрать даты'},button={disabled:true};
 const attrs=new Map([['aria-busy','true']]);
 const form={isConnected:true,addEventListener(){},setAttribute:(name,value)=>attrs.set(name,value),querySelectorAll:()=>[],
  querySelector:s=>s==='#dates-label'?dates:s==='.search-submit'?button:field};
 const ctx=realm({
  URLSearchParams,location:{pathname:home?'/':'/poisk-turov/',search:'',hash:''},
  document:{querySelector:()=>form,addEventListener(){}},
  V2_CONFIG:{search3PublicEntry:'live',search3FormOnly:home},
  AnyTourPublicConfigV1:{valid:true,entry:home?'home':'search'},
  AnyTourPublicSearchURLV1:{inspect:()=>({ok:true,namespace:'empty'})},
  AnyTourPrototypeSearchLifecycleV1:{},AnyTourPublicAnalyticsV1:{},
  AnyTourSearch3StartV1:{claimed:true,stars:()=>[]},
  AnyTourPrototypeData:{live:true,text:row=>row.name,
   initialSearch:{from,to,origin:'Москва',country:'4',adults:2,ages:[],minNights:7,maxNights:7},
   init:origin=>({origin,departures:[{name:origin}],countries:[{id:4,name:'Турция'}]})}
 });
 bootstrap.runInContext(ctx);
 const owner=ctx.AnyTourPublicBootstrapV1;
 assert.equal(owner.selected,true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(ctx.requests,0);
 assert.equal(ctx.constructions,valid?(from.slice(0,7)===to.slice(0,7)?1:2):0,'only format validated dates');
 if(!valid){
  assert.equal(field.disabled,false,'the catalog loaded before date validation');
  assert.equal(dates.textContent,'Выбрать даты','leave the placeholder intact for invalid dates');
  assert.equal(button.disabled,true,'an invalid range cannot authorize early submission');
  assert.equal(attrs.has('data-search3-early'),false);
  assert.equal(attrs.get('aria-busy'),'true');
  return;
 }
 assert.equal(button.disabled,false,'the real preview must have initialized the date field');
 const api=helpers.runInContext(ctx);
 assert.equal(dates.textContent,api.departureRangeText(from,to),'preview and app agree');
 labels(api);
 assert.equal(ctx.requests,0);
}

(async()=>{
 for(const dir of [source,...process.argv.slice(2)]){
  const bootstrap=new vm.Script(read(dir,'public-bootstrap-v1.js'),{filename:'public-bootstrap-v1.js'});
  const direct=path.resolve(dir,'visual-search/entry-bootstrap-v1.js');
  if(fs.existsSync(direct)){
   const selected=new vm.Script(fs.readFileSync(direct,'utf8'),{filename:direct});
   await preview(selected,false,'2026-12-28','2027-01-03');
   await preview(selected,false,'2026-02-23','2026-02-29',false);
  }
  await preview(bootstrap,true,'2024-02-23','2024-02-29');
  await preview(bootstrap,false,'2026-05-01','2026-05-01');
  await preview(bootstrap,true,'2026-09-28','2026-10-03');
  await preview(bootstrap,false,'2026-12-28','2027-01-03');
  await preview(bootstrap,true,'2024-02-xx','2024-02-29',false);
  await preview(bootstrap,false,'2026-12-28','2027-13-03',false);
  await preview(bootstrap,false,'2026-02-23','2026-02-29',false);
  await preview(bootstrap,true,'2026-11-02','2026-11-01',false);
 }
 console.log('PASS public date labels: UTC month and year boundaries, leap day, preview, hydration, malformed and reversed ranges, no network');
})().catch(error=>{console.error(error);process.exitCode=1;});
