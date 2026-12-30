'use strict';
// Run against a compiled, isolated v2 tree. No browser, supplier or external IO.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {fixedModalState}=require('../scripts/build/search3-js/result-views.cjs');
const {modalForm}=require('../scripts/build/search3-js/live-views.cjs');
const source=path.resolve(__dirname,'../v2/visual-search');
const read=file=>fs.readFileSync(file,'utf8');
const selector='#search-form[data-next-inline-pickers]';
const preview=read(path.join(source,'index.php'));
assert(preview.includes('data-next-inline-pickers'));
assert(!read(path.join(source,'index.html')).includes('data-next-inline-pickers'));
const code=read(path.join(source,'app.js'));
assert.throws(()=>modalForm(code.replace(selector,'#other')),/boundary/);
assert.throws(()=>modalForm(code.replace('function openInlineSearchPicker(','function renamed(')),/boundary/);
assert.throws(()=>modalForm(code.replace('function closeInlineSearchPicker(','function renamed(')),/boundary/);

const modal=modalForm(code);
const folded=fixedModalState(modal);
assert(folded.includes("if((void 0)==='guests'"),'fold the inactive inline reader');
assert.throws(()=>fixedModalState(code),/modal form guard/);
assert.throws(()=>fixedModalState(modal.replace('let inlineSearchPicker=null;', 'let inlineSearchPicker={};')),/unreviewed picker/);
assert.throws(()=>fixedModalState(modal.replace('let inlineSearchPicker=null;', 'let inlineSearchPicker=null;inlineSearchPicker={};')),/unreviewed picker/);
assert.throws(()=>fixedModalState(modal.replace('if(!nextSearchForm)return;', 'if(true)return;')),/inline writer/);

// The generated branch must reject migration markup rather than silently
// presenting a modal on a form whose owner expects the inline controls.
const probe=modalForm([
 "const nextSearchForm=$('#search-form[data-next-inline-pickers]');",
 'function openInlineSearchPicker(type,trigger,restore){throw Error("inline open");}',
 'function closeInlineSearchPicker({focus=false,handoff=false,fromHistory=false}={}){throw Error("inline close");}',
 'openInlineSearchPicker();closeInlineSearchPicker();nextSearchForm;'
].join('\n'));
assert.equal(vm.runInNewContext(probe,{$:key=>{assert.equal(key,selector);return null;}}),null);
assert.throws(()=>vm.runInNewContext(probe,{$:()=>({})}),/LIVE form mismatch/);

const assets=path.resolve(process.argv[2]||'v2','visual-search');
const app=name=>read(path.join(assets,name));
const full=app('app.js'),initial=app('public-app-v1.js'),contact=app('tour-view-v2.js');
const inline=['data-inline-child-age','inline-adults','search-form-next'];
for(const name of inline)assert(full.includes(name),'full preview keeps '+name);
for(const file of ['entry-app-v1.js','public-app-v1.js','home-form-v1.js','search-form-v1.js']){
 const code=app(file);
 for(const name of inline)assert(!code.includes(name),file+' still includes '+name);
 for(const name of [selector,'Search3 LIVE form mismatch','apply-guests','apply-budget'])
  assert(code.includes(name),file+' missing '+name);
}
const manifest=JSON.parse(app('asset-size.json'));
const moved=manifest.liveApp.onDemand.moved;
for(const name of ['bindMessenger','renderMessenger','messengerInput'])assert(moved.includes(name),name);
assert(!moved.includes('refreshProviderQuoteExpiry'),'expiry stays available before selection');
for(const label of ['#messenger-status','Подготавливаем ссылку']){
 assert(full.includes(label)&&contact.includes(label),'contact view retains '+label);
 assert(!initial.includes(label),'contact UI must stay off the initial graph');
}
console.log('PASS public modal forms, inline preview, marker mismatch, deferred contact rendering and eager expiry owner.');
