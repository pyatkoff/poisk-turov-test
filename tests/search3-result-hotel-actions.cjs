'use strict';
// Exercise the emitted result dispatch table and its real selected-tour
// argument positions, without opening a browser or sending a supplier call.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),acorn=require('acorn');
const {deferHotelActions}=require('../scripts/build/search3-js/result-views.cjs');
const source=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const read=file=>fs.readFileSync(path.resolve(process.argv[2]||'v2',file),'utf8');
const parse=code=>acorn.parse(code,{ecmaVersion:2022});
const app=source('v2/visual-search/app.js');
const once=(text,from,to)=>{assert.equal(text.split(from).length,2);return text.replace(from,()=>to);};
const projected=deferHotelActions(app,once);
assert.throws(()=>deferHotelActions(app.replace("case 'gallery-retry':","case 'unknown':"),once),/review any new/);
assert.throws(()=>deferHotelActions(app.replace("case 'gallery-retry':","case 'gallery-retry':e.preventDefault();"),once),/event scope/);
assert.throws(()=>deferHotelActions(app.replace('if(!homeFormOnly&&handleResultFilterAction','if(handleResultFilterAction'),once),/click boundary/);
// The click body is transferred whole. Keep form actions and control of
// pending searches in the original listener even on a failed renderer load.
const section=app.slice(app.indexOf(" case 'refresh-expired-tour':"),app.indexOf(" case 'favorite':toggleFavorite"));
assert.equal(projected.split(section).length,2);
assert(projected.indexOf(section)<projected.indexOf("document.addEventListener('change',e=>{const t=e.target;"));
const fn=parse(projected).body.at(-1).expression.callee.body.body.find(n=>n.id?.name==='handleResultFilterAction');
const opened=[],offerView={};
const roomAction=vm.runInNewContext('('+projected.slice(fn.start,fn.end)+')',{
 openHotelDetails:(id,target)=>opened.push([id,target]),openAllOffers:id=>opened.push(id),
 renderOfferList:reset=>opened.push([reset,offerView.room,offerView.meal]),offerView
});
const room={dataset:{target:'rooms',room:'Twin',meal:'Завтраки'}};
assert.equal(roomAction('hotel-details',room,51),true);
assert.equal(roomAction('hotel-room-offers',room,51),true);
assert.deepEqual(opened,[[51,'rooms'],51,[true,'Twin','Завтраки']]);

const manifest=JSON.parse(read('visual-search/asset-size.json'));
const entry=read(manifest.entryApp.target),result=read(manifest.resultView.target),full=read(manifest.liveApp.target);
for(const label of ['start-lead','hotel-room-offers','refresh-expired-tour','card-photo-index','anex-package-calculate','hotel-profile-photo-status']){
 assert(!entry.includes(label)&&result.includes(label)&&full.includes(label),label);
}
for(const label of ['destination-hotel-image','retry-search','close-modal','modal-back','stop-search','about'])assert(entry.includes(label),label);

const declarations=parse(entry).body.at(-1).expression.callee.body.body.flatMap(s=>s.declarations||[]);
const controller=name=>declarations.find(d=>d.init?.callee?.id?.name===name);
const tour=controller('viewController'),binding=controller('resultController').init.arguments[3].body.arguments;
const providers=manifest.liveApp.onDemand.moved;
const calls=[],args=[];
for(const name of ['loadAnexPackageQuote','openLeadWithQuote','messengerPhone','messengerOpen']){
 const index=providers.indexOf(name);
 assert(index>=0);
 const alias=tour.id.elements[index+1].name;
 const slot=binding.findIndex(n=>n.name===alias);
 assert(slot>=0,name);
 args[slot]=(...values)=>calls.push([name,...values]);
}
const context={window:{}};
vm.runInNewContext(result,context);
const api=context.window.AnyTourResultViewV1.create(...args);
const names=parse(source('scripts/build/search3-js/result-views.cjs')).body.flatMap(s=>s.declarations||[])
 .find(d=>d.id.name==='actions').init.elements.map(n=>n.value);
const dispatch=api[names.indexOf('handleResultFilterAction')];
const button={dataset:{key:'exact',platform:'telegram'}};
for(const action of ['departure','retry-search','close-modal','stop-search','about'])assert.equal(dispatch(action,button,7),false);
for(const action of ['start-lead','anex-package-quote','anex-package-calculate','messenger-phone','messenger-other','messenger-open'])
 assert.equal(dispatch(action,button,7),true);
assert.deepEqual(calls,[['openLeadWithQuote','exact'],['loadAnexPackageQuote'],['loadAnexPackageQuote',true],
 ['messengerPhone',true],['messengerPhone',false],['messengerOpen','telegram']]);
const photo=api[names.indexOf('setHotelProfilePhotoState')],status={};
const tile={classList:{contains:key=>key==='hotel-profile-photo'},dataset:{},label:'Фото 1',
 getAttribute(){return this.label;},setAttribute(key,value){this.label=value;},querySelector:()=>status};
for(const state of ['failed','failed','ready']){
 photo({parentElement:tile},state);
 assert.equal(tile.label,state==='failed'?'Фото 1 · Фото не загрузилось':'Фото 1');
}
console.log('PASS compiled hotel/ANEX actions, synchronous selection, photo recovery, search controls and projection boundaries');
