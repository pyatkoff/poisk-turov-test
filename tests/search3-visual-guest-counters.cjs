'use strict';
// Exercise the real picker, counter markup and delegated actions in isolation.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {JSDOM}=require('jsdom'),acorn=require('acorn');
const app=fs.readFileSync(path.resolve(__dirname,'../v2/visual-search/app.js'),'utf8');
const body=acorn.parse(app,{ecmaVersion:2022}).body.at(-1).expression.callee.body.body;
const functions=['pickerFooter','restoredGuestDraft','openGuests','updateGuestSelection','guestCounter','renderGuests','handleSearchParameterAction'];
const helpers=['childAgeText','childAgesText','childAgesLabel','partyLabel'];
const owner=body.filter(node=>node.type==='FunctionDeclaration'&&functions.includes(node.id.name)
 ||node.type==='VariableDeclaration'&&helpers.includes(node.declarations[0].id.name)).map(node=>app.slice(node.start,node.end)).join('\n');

const dom=new JSDOM('<dialog id="modal"><div id="modal-body"></div><div id="modal-footer" hidden></div></dialog>');
const {document}=dom.window,$=selector=>document.querySelector(selector);
const ctx={document,$,guestDraft:null,draft:{adults:2,ages:[]},urlPartyIssues:[],agesNeedReview:false,
 focusReference:()=>null,rememberUIRoute(){},showModal(){},icon:()=>''};
vm.runInNewContext(owner,ctx);
const action=name=>$('[data-action="'+name+'"]');
function check(){
 const {adults,ages}=ctx.guestDraft;
 assert.equal(document.querySelectorAll('.counter-row').length,2);
 for(const [type,total,min,max,person,group] of [
  ['adults',adults,1,6,'взрослого','взрослых'],
  ['children',ages.length,0,3,'ребёнка','детей']
 ]){
  const less=action(type+'-minus'),more=action(type+'-plus'),output=less.closest('.counter').querySelector('output');
  assert.equal(less.disabled,total===min);assert.equal(more.disabled,total===max);
  assert.equal(less.getAttribute('aria-label'),'Убрать '+person);
  assert.equal(more.getAttribute('aria-label'),'Добавить '+person);
  assert.equal(output.getAttribute('aria-label'),'Количество '+group);
  assert.equal(output.textContent,String(total));
 }
 assert($('#modal').classList.contains('guests-dialog'));assert.equal($('#modal-footer').hidden,false);
 assert.equal(action('apply-guests').disabled,ages.includes(null));
 assert.equal(document.querySelectorAll('[data-action="child-age"]').length,ages.length);
}
try{
 for(let adults=1;adults<=6;adults++)for(const ages of [[],[0],[1,17],[null,0,9]]){
  ctx.openGuests({draft:{adults,ages}});
  assert.equal(ctx.guestDraft.adults,adults);assert.deepEqual([...ctx.guestDraft.ages],ages);
  check();
 }
 ctx.openGuests();
 for(const [name,adults,ages] of [['adults-minus',1,[]],['adults-plus',2,[]],['children-plus',2,[null]],['children-minus',2,[]]]){
  ctx.handleSearchParameterAction(name,action(name));
  assert.equal(ctx.guestDraft.adults,adults);assert.deepEqual([...ctx.guestDraft.ages],ages);check();
 }
 assert.deepEqual(ctx.draft,{adults:2,ages:[]},'changing a picker must leave the unsubmitted form alone');
 console.log('PASS guest counters: 24 restored parties, limits, labels, missing ages, four actions and draft isolation');
}finally{dom.window.close();}
