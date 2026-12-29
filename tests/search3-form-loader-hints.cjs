'use strict';
// Exercise the production form compiler without a network or a browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {homeForm}=require('../scripts/build/search3-js/visual-entry.cjs');
const controls=['openDates','openDeparture','openDestination','openGuests','openNights','openMeals','openBudget','commitSearchDraft'];
const fixture=`(()=>{
 const homeFormOnly=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3FormOnly===true;
 const omitCalendarPrices=homeFormOnly;
 const nextSearchForm=$('#search-form[data-next-inline-pickers]');
 function openInlineSearchPicker(type,trigger,restore){}
 function closeInlineSearchPicker({focus=false,handoff=false,fromHistory=false}={}){}
 ${controls.map(name=>'function '+name+'(){}').join(' ')}
 window.controls=[${controls.join(',')}];
 function createPresentationLoader(owner,source,errors,async=false){
 let load=null;
 return ()=>{return load??=owner();};
 }
 const unused=createPresentationLoader(()=>window.read('unused'),window.read('argument'));
 const used=createPresentationLoader(()=>window.read('used'));
 window.open=used;
})();`;
async function check(source,expected,pruned){
 const actions=[],window={AnyTourPublicConfigV1:{valid:true},V2_CONFIG:{search3FormOnly:true},read:key=>actions.push(key)};
 const code=await homeForm(source,'owner');
 assert.equal(code.includes('unused'),!pruned);
 vm.runInNewContext(code,{window,$:()=>null});
 assert.deepEqual(actions,expected);
 window.open();window.open();
 assert.deepEqual(actions,[...expected,'used']);
}
(async()=>{
 await check(fixture,['argument'],true);
 await check(fixture.replace('let load=null;','let load=null;window.read("eager");'),['argument','eager','eager'],false);
 await check(fixture.replace('async=false','async=window.read("default")'),['argument','default','default'],false);
 await check(fixture.replace('window.open=used;','window.open=used;window.factory=createPresentationLoader;'),['argument'],false);
 const root=path.resolve(process.argv[2]||'v2','visual-search');
 for(const name of ['app','entry-app-v1','public-app-v1','home-form-v1','search-form-v1']){
  const code=fs.readFileSync(path.join(root,name+'.js'),'utf8');
  for(const marker of ['flightPickerSrc','Hotel details load timed out','Offer list load timed out'])
   assert.equal(code.includes(marker),!name.endsWith('-form-v1'),name+' '+marker);
 }
 console.log('PASS navigation-only forms drop unused loaders, preserving reachable calls, eager effects and result/fallback owners');
})().catch(error=>{console.error(error);process.exitCode=1;});
