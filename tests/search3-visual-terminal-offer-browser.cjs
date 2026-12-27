// Actual compiled presentation: terminal tours have no flight/application actions.
'use strict';
const {canonicalLogoFixture}=require('./search3-visual-live-fixture.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(process.env.SEARCH3_VISUAL_ASSET_ROOT||path.join(__dirname,'../v2')),base='/_preview/search3-next-candidate/',evidence=path.resolve('visual-live-evidence/terminal-offers');fs.mkdirSync(evidence,{recursive:true});
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://fixture');if(!url.pathname.startsWith(base)){res.writeHead(403).end();return;}
 const local=path.resolve(root,url.pathname.slice(base.length)||'index.php');if(!local.startsWith(root+'/')){res.writeHead(403).end();return;}
 const file=fs.existsSync(local)&&fs.statSync(local).isDirectory()?path.join(local,'index.php'):local;
 if(!fs.existsSync(file)){res.writeHead(404).end();return;}
 if(file.endsWith('.php')){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(execFileSync('php',['-r','$_SERVER["SCRIPT_NAME"]="/_preview/search3-next-candidate/visual-search/index.php"; $_GET["scenario"]=$argv[2]; include $argv[1];',file,url.searchParams.get('scenario')||'mixed']));return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'application/octet-stream');res.end(fs.readFileSync(file));
});
// First-image outage and user-selected failure use the same local gallery.
async function checkHotelCover(browser,origin,width){
 const page=await browser.newPage({viewport:{width,height:900}});
 try{
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin||u.pathname.endsWith('/assets/photo-1.jpg'))return route.abort();
   return route.continue();
  });
  await page.goto(origin+base+'visual-search/?scenario=flights');
  const card=page.locator('.hotel-card').first(),image=card.locator('.hotel-image');
  await card.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{const img=document.querySelector('.hotel-card .hotel-image');return img?.naturalWidth>0&&img.src.endsWith('/assets/photo-2.jpg');},null,{timeout:7000});
  assert.equal(await card.locator('.photo-index').textContent(),'2');
  assert.equal(await card.locator('.card-thumb').nth(1).getAttribute('aria-pressed'),'true');
  await card.locator('.hotel-image-button').click();
  await page.waitForFunction(()=>document.querySelector('#gallery-image')?.src.endsWith('/assets/photo-2.jpg'),null,{timeout:4000});
  await page.locator('#modal .modal-header [data-action="close-modal"]').first().click();
  await card.locator('.card-photo-arrow.prev').click();
  await card.locator('.hotel-photos.photo-failed').waitFor({state:'attached',timeout:4500});
  assert.equal(await card.locator('.photo-index').textContent(),'1');
  assert.equal(await image.evaluate(el=>el.src.endsWith('/assets/photo-1.jpg')),true);
  assert(!await card.evaluate(el=>el.classList.contains('compact-photo')));
  console.log('PASS cover and gallery selection',width);
 }finally{await page.close();}
}
// Isolate the same pair in its full and compact presentation, under the
// compiled page styles. This is a component comparison, not a supplier run.
async function compareAnexPair(page,width){
 const app=fs.readFileSync(path.join(__dirname,'../v2/visual-search/app.js'),'utf8');
 const start=app.indexOf('function anexLegHTML('),end=app.indexOf('function openAnexPackageQuote(',start);
 assert(start>=0&&end>start);
 const {row,overview}=require('node:vm').runInNewContext(app.slice(start,end)+';({row:anexPairRowHTML,overview:anexPairOverview})',{esc:String});
 const pair={choiceRef:'example',legs:[
  {label:'AJet · VF 278 · 06:00 · 10:25 · Внуково · Сабиха Гёкчен / AJet · VF 255 · 23:55 · 01:35+1 · Сабиха Гёкчен · Шарм-эль-Шейх'},
  {label:'AJet · VF 256 · 05:10 · 09:00 · Шарм-эль-Шейх · Сабиха Гёкчен / AJet · VF 275 · 18:05 · 21:35 · Сабиха Гёкчен · Внуково'}
 ]};
 const css=await page.evaluate(()=>[...document.styleSheets].filter(sheet=>!sheet.href||new URL(sheet.href).origin===location.origin)
  .flatMap(sheet=>[...sheet.cssRules].map(rule=>rule.cssText)).join('\n'));
 assert(css.includes('.anex-route-brief'));
 const view=await page.context().newPage();
 try{
  await view.route('**/*',route=>route.abort());
  await view.setViewportSize({width,height:1600});
  await view.setContent('<!doctype html><html lang="ru"><body><dialog open id="modal" class="tour-dialog tour-flight-editing"><div id="modal-body"><div class="tour-layout"><section class="tour-section flight-summary"><fieldset class="flight-options anex-package-options"><legend>Перелёт туда и обратно</legend></fieldset></section></div></div></dialog></body></html>');
  await view.addStyleTag({content:css});
  const field=view.locator('.anex-package-options'),card=field.locator('.anex-pair-option'),measurements={};
  for(const mode of ['full','compact','expanded']){
   if(mode==='expanded'){
    await card.locator('summary').click();
    assert.equal(await card.locator('input').isChecked(),false,'inspecting a route does not select it');
    assert.equal(await card.locator('.anex-segment:visible').count(),4);
   }else{
    const html=row(pair,0,{brief:mode==='full'?'':overview(pair.legs),priceHTML:'Цена тура с этими рейсами требует расчёта'});
    await field.evaluate((el,markup)=>{el.querySelector('.anex-pair-option')?.remove();el.insertAdjacentHTML('beforeend',markup);},html);
   }
   const box=await card.evaluate(el=>{
    const rect=el.getBoundingClientRect(),body=document.querySelector('#modal-body');
    return {height:Math.round(rect.height),width:Math.round(rect.width),overflow:rect.left<0||rect.right>innerWidth+1||el.scrollWidth>el.clientWidth+1||body.scrollWidth>body.clientWidth+1};
   });
   assert(!box.overflow&&box.width>200&&box.height>100,mode+' card fits '+width+'px');
   measurements[mode]=box;
   await field.screenshot({path:path.join(evidence,`anex-pair-${width}-${mode}.png`)});
  }
  assert(measurements.compact.height<measurements.full.height,'the brief is shorter than the full route');
  await card.locator('.anex-route-brief b').first().click();assert(await card.locator('input').isChecked());
  console.log('PASS ANEX pair layout',width,JSON.stringify(measurements));
 }finally{await view.close();}
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;const receipts=[];
 try{browser=await chromium.launch({headless:true});for(const width of [390,1280])for(const scenario of ['expired','unavailable','flight-error','flights']){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage(),errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',async route=>{
    const logoResponse=canonicalLogoFixture(route.request(),'http://127.0.0.1:'+server.address().port);if(logoResponse){await route.fulfill(logoResponse);return;}if(new URL(route.request().url()).hostname!=='127.0.0.1'){if(route.request().resourceType()!=='image')external.push(route.request().url());await route.abort();return;}await route.continue();});
  try{
   await page.goto(`http://127.0.0.1:${server.address().port}${base}visual-search/?scenario=${scenario}`);
   await page.locator('.hotel-card [data-action="offer"]').first().click();
   if(scenario==='flights'){
    await page.locator('[data-action="start-lead"]').click();await page.locator('#prototype-lead-form').waitFor();
    await page.getByRole('button',{name:'К деталям тура',exact:true}).click();
    await page.locator('[data-action="retry-flights"]').click();
    await page.getByRole('heading',{name:'Выберите перелёт',exact:true}).waitFor();
    await page.locator('[data-action="apply-flight"]').waitFor({state:'attached',timeout:10000});
    assert.equal(await page.locator('[data-action="apply-flight"]').count(),1,'retry after application opens flight picker directly');
    await page.screenshot({path:path.join(evidence,`${scenario}-retry-${width}.png`)});
   }else await page.locator('[data-action="start-tour-flights"]').click();
   if(scenario==='flight-error'){
    await page.locator('[data-action="retry-flights"]').waitFor();assert.equal(await page.locator('[data-action="confirm-tour"]').count(),1,'available tour keeps application after flight failure');
    await page.screenshot({path:path.join(evidence,`${scenario}-${width}.png`)});
    await page.locator('[data-action="confirm-tour"]').click();await page.locator('#prototype-lead-form').waitFor();assert.match(await page.locator('#modal-body').textContent(),/Рейс уточнит менеджер/);
   }else if(scenario!=='flights'){
    await page.locator('#modal-body .error-text[role="alert"]').waitFor();
    for(const action of ['start-tour-flights','offer-flights','retry-flights','choose-flight','confirm-tour','start-lead'])assert.equal(await page.locator(`#modal [data-action="${action}"]`).count(),0,`${scenario} removes ${action}`);
    assert.equal(await page.locator('#prototype-lead-form').count(),0);assert(!(await page.locator('#modal-body').textContent()).includes('Рейс уточнит менеджер'),'terminal tour removes the optional-flight invitation');
    await page.screenshot({path:path.join(evidence,`${scenario}-${width}.png`)});await page.locator('#modal-footer [data-action="close-modal"]').click();await page.waitForFunction(()=>!document.querySelector('#modal').open);assert(await page.locator('.hotel-card').first().isVisible(),'terminal tour returns to results');
   }
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');receipts.push({width,scenario,terminal_flights_removed:['expired','unavailable'].includes(scenario),available_application_retained:scenario==='flight-error',retry_opens_picker:scenario==='flights',supplier_requests:0,lead_requests:0});
   if(scenario==='flights'){await compareAnexPair(page,width);await checkHotelCover(browser,'http://127.0.0.1:'+server.address().port,width);}
  }finally{await context.close();}
 }
 if(process.env.SEARCH3_ANEX_AND_PHOTO_REVIEW_5686==='true')await require('./search3-visual-preview-journey.cjs')(browser,'http://127.0.0.1:'+server.address().port,base,root);
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
 fs.writeFileSync(path.join(evidence,'receipt.json'),JSON.stringify(receipts,null,2)+'\n');console.log('PASS compiled terminal offer browser',JSON.stringify(receipts));
})().catch(error=>{console.error(error);process.exitCode=1;});
