'use strict';
const assert=require('node:assert/strict');
const {prepareRooms}=require('../scripts/build/search3-js/room-warm.cjs');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
const loader=src.slice(src.indexOf('function createPresentationLoader('),src.indexOf('let hotelDetailsRequest='));
const queued=[],scripts=[],connection={},doc={hidden:false,head:{append:s=>scripts.push(s)},createElement:()=>({remove(){}})};
const root={requestAnimationFrame:cb=>queued.push(cb),document:doc,navigator:{connection}};
const create=vm.runInNewContext(loader+'\ncreatePresentationLoader',{document:doc,setTimeout,clearTimeout,Promise});
let owner=null,visible=true;
const load=create(()=>owner,()=>'/hotel-details.js',{failed:'transient'});
const cards={isConnected:true,querySelector:q=>q==='.hotel-card'&&visible};
const schedule=prepareRooms(root,load);
function tick(){for(const f of queued.splice(0))f();}
(async()=>{
 for(const option of [{saveData:true},{effectiveType:'2g'},{effectiveType:'slow-2g'}]){
  root.navigator.connection=option;schedule(cards);assert.equal(queued.length,0);
 }
 root.navigator.connection=connection;
 doc.hidden=true;schedule(cards);assert.equal(queued.length,0);doc.hidden=false;
 for(const pause of [()=>{visible=false;},()=>{cards.isConnected=false;},()=>{doc.hidden=true;}]){
  schedule(cards);schedule(cards);assert.equal(queued.length,1);tick();pause();tick();
  assert.equal(scripts.length,0);cards.isConnected=visible=true;doc.hidden=false;
 }
 schedule(cards);tick();assert.equal(scripts.length,0);
 tick();assert.equal(scripts.length,1);
 const first=load();assert.equal(scripts.length,1);
 scripts[0].onerror();await assert.rejects(first,/transient/);
 schedule(cards);tick();tick();assert.equal(scripts.length,1);
 const retry=load();assert.equal(scripts.length,2);
 owner={create(){}};scripts[1].onload();assert.equal(await retry,owner);
 assert.equal(await load(),owner);assert.equal(scripts.length,2);
 console.log('PASS room module after first paint, data saver, cancellation, concurrent click and retry');
})().catch(err=>{console.error(err);process.exitCode=1;});
