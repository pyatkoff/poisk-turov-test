'use strict';
// Selected-tour transport is only used from the selected view. Share its
// already versioned loader, including retry, without an extra fetch. The
// active search, cancellation, guards and receipt maps stay in the adapter.
const assert=require('node:assert/strict');
const acorn=require('acorn');
const {partition}=require('./live-views.cjs');
const methods=['expandAnexGroup','verifyAnexConcrete','verifyAnexAdditional',
 'verifyAnexFlights','verifyAnexPackage','messengerHandoff','quote','flights'];
async function splitSelectedData(source,hash){
 const start="(function (root) {\n  'use strict';",end='})(window);';
 assert(source.startsWith(start)&&source.trimEnd().endsWith(end),'unexpected data wrapper');
 // A private const gives the same root to both halves. Moving the immutable
 // dispatch table with its sole consumer also moves the three validators.
 let input="(()=>{\n'use strict';\nconst root=window;"+source.trimEnd().slice(start.length,-end.length)+'})();';
 assert.equal(input.split('anexFollowUps').length,3);
 assert(input.includes('const anexFollowUps=Object.freeze({')&&input.includes('const operation=anexFollowUps[action]'));
 input=input.replace('const anexFollowUps=Object.freeze({','function selectedOperations(){return Object.freeze({')
  .replace(/(function selectedOperations\(\)[\s\S]*?\n  \}\);)/,'$1}')
  .replace('const operation=anexFollowUps[action]','const operation=selectedOperations()[action]');
 const body=acorn.parse(input,{ecmaVersion:2022}).body.at(-1).expression.callee.body.body;
 const {core,bind,args,moved}=await partition(input,methods);
 const version=hash(JSON.stringify([bind,args,methods]));
 const proxies=methods.map((name,index)=>{
  const fn=body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
  assert(fn.async&&!fn.generator&&fn.params.every(p=>p.type==='Identifier'||p.type==='AssignmentPattern'));
  const arg=fn.params.map((p,i)=>'a'+i+(p.type==='AssignmentPattern'?'=undefined':'')).join(',');
  return 'async function '+name+'('+arg+'){return selectedTransport()['+index+'](...arguments);}';
 });
 // Never capture the current generation or inventory when warming the view.
 // The shared partitioner rewrites reads and writes of let bindings as live
 // accessors. Owner lookup is synchronous, before any supplier operation.
 const attach=`
 let transport;
 function selectedTransport(){
  if(transport)return transport;
  const view=root.AnyTourSelectedViewV1;
  if(view?.adapterVersion!=='${version}')throw Error('Selected adapter mismatch');
  return transport=view.createAdapter(${args});
 }
 ${proxies.join('\n')}
 `;
 const marker='root.AnyTourPrototypeData=Object.freeze(';
 assert.equal(core.split(marker).length,2);
 for(const fn of ['search','init','stop','calendarPrices','quoteRepricing','verifyAndromeda']){
  assert(!moved.has(fn),fn+' must not depend on a selected view');
 }
 return {initial:core.replace(marker,attach+marker),bind,version,moved:[...moved]};
}
module.exports={splitSelectedData,methods};
