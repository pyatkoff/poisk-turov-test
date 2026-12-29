'use strict';
// The clean page must only forward selected-tour helpers, never consume
// them before the result renderer has installed its synchronous actions.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),acorn=require('acorn');
const {partition}=require('../scripts/build/search3-js/live-views.cjs');
const root=path.resolve(process.argv[2]||'v2');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const parse=source=>acorn.parse(source,{ecmaVersion:2022});
const manifest=JSON.parse(read('visual-search/asset-size.json'));
const entry=read(manifest.entryApp.target),full=read(manifest.liveApp.target);
const body=parse(entry).body.at(-1).expression.callee.body.body;
const declarations=body.flatMap(statement=>statement.declarations||[]);
const controller=name=>declarations.find(d=>d.init?.callee?.id?.name===name);
const results=controller('resultController'),tour=controller('viewController');
// A partial build can have a matching digest and still point at an older
// filename. Check the URL and handshake separately for both lazy owners.
for(const [controller,parent,asset] of [[results,manifest.entryApp,manifest.resultView],[tour,manifest.liveApp,manifest.tourView]]){
 const [version,url]=controller.init.arguments;
 assert.equal(version.value,parent.onDemand.version);
 assert.equal(url.left.arguments[0].value,path.basename(asset.target));
 assert.equal(url.right.value,'?v='+asset.sha256.slice(0,12));
}
const compiler=fs.readFileSync(path.resolve(__dirname,'../scripts/build/search3-js/result-views.cjs'),'utf8');
const names=parse(compiler).body.flatMap(s=>s.declarations||[]).find(d=>d.id.name==='selectedHelpers').init.elements.map(n=>n.value);
const forwarded=tour.init.arguments.at(-1).body.arguments.map(n=>n.name);
const aliases=results.id.elements.slice(-names.length);
for(const [i,name] of names.entries()){
 assert(manifest.entryApp.onDemand.moved.includes(name),name);
 assert.equal(forwarded.filter(n=>n===aliases[i].name).length,1,name+' forwarded exactly once');
}
const context={window:{}};
vm.runInNewContext(read(manifest.resultView.target),context);
vm.runInNewContext(read(manifest.tourView.target),context);
assert.equal(context.window.AnyTourSelectedViewV1.version,manifest.liveApp.onDemand.version);
const owner=context.window.AnyTourResultViewV1;
assert.equal(owner.version,manifest.entryApp.onDemand.version);
assert.equal(results.init.arguments[0].value,owner.version);
const api=owner.create();
assert.equal(api.length,results.id.elements.length);
const actions=Object.fromEntries(names.map((name,i)=>[name,api[api.length-names.length+i]]));
const price='Итоговая цена выбранного тура не подтверждена. Повторите проверку.';
assert(full.includes(price)&&!entry.includes(price));
assert.equal(actions.offerQuoteErrorText({quoteErrorCode:'price_unknown'}),price);
assert.equal(actions.anexAdditionalUnconfirmed({type:'anex-current',result:{additionalPrices:{state:'additional_prices_unconfirmed'}}}),true);
assert.equal(actions.anexAdditionalUnconfirmed(null),false);
assert.equal(actions.otherAnexOperator({provider:'anex'}),false);
assert.equal(actions.contactActionLabel('Заявка'),'Выбрать способ связи');
const leg={number:'AT123',departure:{time:'13:10'},arrival:{time:'18:00'}};
const trip={provider:'tourvisor',variants:[{}]},pair={forward:[leg],backward:[leg]};
assert.equal(actions.canExplainFlightPrice(trip,pair),true);
assert.equal(actions.canExplainFlightPrice(trip,{...pair,backward:[]}),false);

(async()=>{
 const fixture=`(()=>{function helper(n){return n+1}function render(){return helper(1)}
 const [warmTourView]=loader(create=>create(helper));})();`;
 const build=source=>partition(source,['render','helper'],['helper']);
 const {bind}=await build(fixture);
 const [render,helper]=vm.runInNewContext(bind)();
 assert.equal(render(),2);assert.equal(helper(5),6);
 await assert.rejects(build(fixture.replace('const [warmTourView]','helper(2);const [warmTourView]')),/early reference/);
 await assert.rejects(build(fixture.replace('create(helper)','create(helper(1))')),/selected-view binding/);
 console.log('PASS synchronous shared result and selected-tour helpers, price and flight rules, early-consumer guard');
})().catch(error=>{console.error(error);process.exitCode=1;});
