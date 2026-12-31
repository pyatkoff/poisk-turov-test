// Characterize actual presentation owners against the pre-O11 baseline.
// No bootstrap, supplier request, quote or lead submission is executed.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const {JSDOM}=require('jsdom');
const acorn=require('../scripts/build/search3-js/node_modules/acorn');
const appSource=fs.readFileSync(__dirname+'/../v2/visual-search/app.js','utf8');
const panelSource=fs.readFileSync(__dirname+'/../v2/visual-search/filter-panel-v1.js','utf8');
let source=appSource+'\n'+panelSource;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const {mealFilterLabel,mealFieldText}=vm.runInNewContext(appSource.slice(appSource.indexOf('const mealLabel='),appSource.indexOf('const matchesMeal='))+'({mealFilterLabel,mealFieldText})',{data:{}});
const declarationCache=new Map();
function functions(source,names){let declarations=declarationCache.get(source);if(!declarations){const selected=[];function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name)selected.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);}walk(acorn.parse(source,{ecmaVersion:'latest'}));declarations=selected;declarationCache.set(source,declarations);}return declarations.filter(n=>names.includes(n.id.name)).map(n=>source.slice(n.start,n.end)).join('\n');}
function context(c){
 c.homeFormOnly??=false;
 c.destinationIds=f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[];c.destinationHotels||=new Map();c.destinationCountryList=false;c.hotelStarsHTML=h=>'<span class="hotel-stars">'+h.stars+'★</span>';c.hotelCountText=n=>n+' отелей';
 c.getHotels=()=>c.hotels;c.getFilterDraft=()=>c.filterDraft;c.getViewportWidth=()=>c.innerWidth;
 if(c.countFacetOptions&&!c.countFacetOptionGroups)c.countFacetOptionGroups=(model,groups,selectedInventory,discover)=>{
  groups=new Map([...groups].map(([group,values])=>[group,[...values]]));
  if(discover)for(const h of c.hotels||[])discover(h,(group,value)=>{const values=groups.get(group);if(values&&!values.includes(value))values.push(value);});
  const counts=new Map();let selection=selectedInventory;
  for(const [group,values] of groups){counts.set(group,values.length?c.countFacetOptions(model,group,values,selection):new Map());if(values.length)selection=null;}
  return counts;
 };
 return vm.createContext(c);
}
function environment(html){const dom=new JSDOM(html);const document=dom.window.document;return {dom,document,$:s=>document.querySelector(s),$$:s=>[...document.querySelectorAll(s)],esc,icon:n=>`<i>${n}</i>`,hotelCountText:n=>`${n} отелей`,normalizeSearch:s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ё/g,'е').trim()};}
function facet(source,s){
 const c=environment('<div id="host"></div>'),selected=s.selected?[0,8,18].filter(v=>v<s.n).map(v=>'v'+v):[],filters={resorts:[],operators:[],meals:[],amenities:[],[s.group]:selected};
 Object.assign(c,{editingFilterModel:()=>({filters}),countMatchingHotels:m=>{const value=m.filters[s.group]?.[0];return value?Number(value.slice(1))%4:0;},facetQueries:new Map([[s.group,s.query]]),expandedFacets:new Set(s.expanded?[s.group]:[]),amenityNames:new Map()});
 c.countFacetOptions=(model,group,values)=>new Map(values.map(value=>[value,c.countMatchingHotels({...model,filters:{...model.filters,[group]:[value]}})]));
 context(c);vm.runInContext(functions(source,['compareMealLabels','comparePopularFacetOptions','filterCheckRowHTML','checkRows','fullCheckRows','applyFacetSearch','amenityFilterGroups']),c);
 const options=Array.from({length:s.n},(_,i)=>['v'+i,'Вариант '+i+(i===8?' Ёлка <&':'')]);
 c.$('#host').innerHTML=c.checkRows(s.group,options);
 let reads=0;const originalQuery=c.dom.window.Element.prototype.querySelector;c.dom.window.Element.prototype.querySelector=function(selector){if(this.matches('.check-row'))reads++;return originalQuery.call(this,selector);};
 const host=c.$('.facet-options');if(host){
  const input=host.querySelector(s.focus==='search'?'[data-facet-search]':`.check-row:nth-of-type(${s.focus==='last'?7:1}) input`);input?.focus();
  c.applyFacetSearch(host);
  // A second pass covers updates, moved nodes and checked-but-unavailable rows.
  const first=host.querySelector('.check-row input');if(first)first.checked=!first.checked;
  c.applyFacetSearch(host);
 }
 const result={html:c.$('#host').innerHTML,focus:c.document.activeElement.outerHTML};c.dom.window.close();return s.work?{result,reads}:result;
}
function amenities(source,selected){
 const c=environment(''),filters={amenities:selected?['pool','retained']:[]};
 Object.assign(c,{editingFilterModel:()=>({filters}),countMatchingHotels:model=>model.filters.amenities.includes('pool')?3:0,countFacetOptions:(model,group,values)=>new Map(values.map(value=>[value,value==='pool'||filters.amenities.includes('pool')?3:0])),amenityNames:new Map([['retained',{key:'retained',label:'Сохранённое <&',groupId:2,group:'Другие'}]])});
 context(c);vm.runInContext(functions(source,['filterCheckRowHTML','amenityFilterGroups']),c);
 const fact={key:'pool',label:'Бассейн <&',groupId:1,group:'Удобства'},input=source.includes('function filterPresentationInventory(')?new Map([['pool',fact]]):[{amenities:[fact,{key:'hidden',label:'Нет данных',filterable:false}]}],html=c.amenityFilterGroups(input,filters);c.dom.window.close();return html;
}
function destination(source,s){
 const c=environment(('<input id="destination-query"><button data-action="clear-destination-query"></button><p id="destination-scope"></p><div id="destination-country-context"></div><div id="destination-summary"></div><details id="destination-selection"><summary></summary><div class="destination-selected-resorts"></div><p class="picker-caption"></p></details><div id="destination-results"></div><button data-action="apply-destination"></button><div class="destination-apply-context"></div>').replace('<details id="destination-selection"><summary></summary><div class="destination-selected-resorts"></div><p class="picker-caption"></p></details>',functions(source,['renderDestination']).includes("selection.querySelector")?'<details id="destination-selection"><summary></summary><div class="destination-selected-resorts"></div><p class="picker-caption"></p></details>':'<div id="destination-selection"></div>'));
 const rows=Array.from({length:24},(_,i)=>({id:i+1,country:'4',name:i%3?'Hotel '+i:'Resort '+i+' hotel',resort:'Курорт <&',stars:i%6,photos:['x<&']}));
 let calls=0;
 Object.assign(c,{MutationObserver:c.dom.window.MutationObserver,generatedRootBindings:new WeakMap(),destinationMatchItems:[],destinationChoice:{country:'4',resorts:s.resorts?['Регион <&']:[],hotelId:s.hotel?2:0},countryNames:{'4':'Турция','5':'Египет'},catalogReady:s.ready,catalogError:s.error?'Ошибка <&':'',catalogDeparture:'Москва',destinationHotel:id=>rows.find(h=>h.id===id),recentDestinations:()=>[{country:'4',resorts:[],hotelId:0}],destinationLabel:()=> 'Турция <&',destinationOrder:(a,b)=>a.localeCompare(b,'ru'),resortGroups:()=>[{parent:{country:'4',name:'Регион <&'},children:[]}],resortChoiceHTML:r=>'<button>'+esc(r.name)+'</button>',destinationResortsExpanded:false,destinationResortPreviewLimit:6,resortLoads:new Map(),data:{catalog:{regions:{'4':[]}}},hotels:rows.slice(0,12),matchesHotelQuery:()=>true,normalizeHotelQuery:value=>{calls++;return c.normalizeSearch(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();},destinationLookup:{status:s.status,query:s.lookupQuery,country:'4',rows:rows.slice(8)},destinationHotelLimit:8,destinationHotelPageSize:8,destinationResolvedQuery:s.resolved?s.query:'',photoUrl:h=>h.photos[0],rememberUIRoute:()=>{}});
 c.$('#destination-query').value=s.query;
 c.homeFormOnly=false;c.data={catalog:{}};context(c);vm.runInContext(functions(appSource,['previewSet','previewAttribute']),c);vm.runInContext(functions(source,['parseGeneratedRoot','paintGeneratedRoots','appendGeneratedRoots','destinationNameMatches','rankDestinationHotels','destinationHotelEntries','renderMoreDestinationHotels','homeDestinationWaitingForCatalogue','renderDestination','focusReference','restoreFocus']),c);c.renderDestination();
 if(s.retain)return {c,calls};
 const result={html:c.document.body.innerHTML,disabled:c.$('[data-action="apply-destination"]').disabled};c.dom.window.close();return {result,calls};
}
function destinationPaginationWork(code,fast){
 const c=environment('<input id="destination-query" value="hotel"><button data-action="clear-destination-query"></button><p id="destination-scope"></p><div id="destination-country-context"></div><div id="destination-summary"></div><details id="destination-selection"><summary></summary><div class="destination-selected-resorts"></div><p class="picker-caption"></p></details><div id="destination-results"></div><button data-action="apply-destination"></button><div class="destination-apply-context"></div>');
 const rows=Array.from({length:1000},(_,i)=>({id:i+1,country:'4',name:'Hotel '+i,resort:'Курорт '+i,stars:i%6,photos:['photo-'+i]}));
 let calls=0,hotelMarkup=0,routes=0;
 Object.assign(c,{MutationObserver:c.dom.window.MutationObserver,generatedRootBindings:new WeakMap(),destinationMatchItems:[],__rows:rows,
  destinationChoice:{country:'4',resorts:[],hotelId:0},countryNames:{'4':'Турция','5':'Египет'},catalogReady:true,catalogError:'',catalogDeparture:'Москва',destinationHotel:()=>null,recentDestinations:()=>[],destinationLabel:()=> 'Турция',destinationOrder:(a,b)=>a.localeCompare(b,'ru'),resortGroups:()=>[],resortChoiceHTML:()=>'',destinationResortsExpanded:false,destinationResortPreviewLimit:6,resortLoads:new Map(),data:{catalog:{regions:{'4':[]}}},hotels:[],matchesHotelQuery:()=>true,normalizeHotelQuery:value=>{calls++;return c.normalizeSearch(value).replace(/[^\p{L}\p{N}]+/gu,' ').trim();},destinationLookup:{status:'complete',query:'hotel',country:'4',rows},destinationHotelLimit:8,destinationHotelPageSize:8,destinationResolvedQuery:'hotel',photoUrl:h=>h.photos[0],rememberUIRoute:()=>routes++});
 c.esc=value=>{if(/^Hotel [0-9]+$/.test(String(value)))hotelMarkup++;return esc(value);};c.homeFormOnly=false;c.data={catalog:{}};context(c);vm.runInContext(functions(appSource,['previewSet','previewAttribute']),c);vm.runInContext(functions(code,['parseGeneratedRoot','paintGeneratedRoots','appendGeneratedRoots','destinationNameMatches','rankDestinationHotels','destinationHotelEntries','renderMoreDestinationHotels','homeDestinationWaitingForCatalogue','renderDestination','focusReference','restoreFocus']),c);c.renderDestination();
 const retained=[...c.$$('.destination-hotel')];retained[0].querySelector('strong').textContent='stale';
 while(c.destinationHotelLimit<80){if(fast)c.renderMoreDestinationHotels();else{c.destinationHotelLimit+=c.destinationHotelPageSize;c.renderDestination();}}
 const live=[...c.$$('.destination-hotel')],result={calls,hotelMarkup,routes,count:live.length,html:c.$('#destination-results').innerHTML,order:live.map(node=>node.dataset.id),retained:retained.slice(1).every((node,index)=>live[index+1]===node),dirtyReplaced:live[0]!==retained[0],dirtyRepaired:live[0].querySelector('strong').textContent==='Hotel 0',rawIdentity:vm.runInContext('destinationMatchItems.every((row,index)=>row===__rows[index])',c)};
 const freshRows=rows.map(row=>({...row,name:'Fresh '+row.name}));c.destinationLookup={status:'complete',query:'hotel',country:'4',rows:freshRows};c.__rows=freshRows;c.destinationHotelLimit=8;c.renderDestination();result.freshIdentity=vm.runInContext('destinationMatchItems.every((row,index)=>row===__rows[index])',c);c.destinationHotelLimit=80;c.renderDestination();result.historyCount=c.$$('.destination-hotel').length;
 c.dom.window.close();return result;
}
function facetRefresh(source,legacy=false){
 let reads=0,scalarCalls=0,groupCalls=0;const inputs=[],batchCalls=[],tails=[];
 const fake=(dataset,value,index)=>{const tracked=new Proxy(dataset,{get(target,key){if(key==='filter')reads++;return target[key];}}),label={textContent:'',ariaLabel:'',setAttribute(name,value){if(name==='aria-label')this.ariaLabel=value;}},row={dataset:{},hidden:false,querySelector:()=>label,closest:()=>null};return {dataset:tracked,value,checked:index%17===0,closest:()=>row,row,label};};
 let index=0;for(const group of ['meals','operators','flight','resorts','stars'])for(let i=0;i<(group==='stars'?5:20);i++)inputs.push(fake({filter:group},group==='stars'?i+1:group+i,index++));
 for(let i=0;i<5;i++)inputs.push(fake({filter:'amenities'},'amenity'+i,index++));
 for(let i=0;i<4;i++)inputs.push(fake({filterBool:'boolean'+i},'',index++));
 const model={filters:{amenities:[],stars:[]}},c={hotels:[1,2,3,4,5].map(stars=>({country:'4',stars})),state:{search:{country:'4'}},editingFilterModel:()=>model,$:()=>null,$$:selector=>selector==='[data-filter],[data-filter-bool]'?inputs:[],countFacetOptions:(current,group,values)=>{batchCalls.push([group,[...values]]);return new Map(values.map((value,i)=>[value,group==='amenities'?2:i%4]));},countFacetOptionGroups:(current,groups,selection,discover)=>{groupCalls++;groups=new Map([...groups].map(([group,values])=>[group,[...values]]));if(discover)for(const h of c.hotels)discover(h,(group,value)=>{const values=groups.get(group);if(values&&!values.includes(value))values.push(value);});const counts=new Map();for(const [group,values] of groups){counts.set(group,values.length?c.countFacetOptions(current,group,values,selection):new Map());if(values.length)selection=null;}return counts;},countMatchingHotels:()=>{scalarCalls++;return 2;},hotelCountText:n=>n+' отелей',applyFacetSearch:()=>tails.push('facet'),updateFilterStars:()=>tails.push('stars'),syncAvailableFilterGroups:()=>tails.push('groups'),renderFilterNavigation:()=>tails.push('nav'),settleFilterRoots:()=>{}};
 const previous=`function updateFacetCounts(){const model=editingFilterModel(),inputs=\$\$('[data-filter],[data-filter-bool]'),counts=new Map();
 for(const input of inputs){const group=input.dataset.filter;if(group&&group!=='amenities'&&!counts.has(group))counts.set(group,countFacetOptions(model,group,inputs.filter(row=>row.dataset.filter===group).map(row=>row.value)));}
 inputs.forEach(input=>{const key=input.dataset.filter||input.dataset.filterBool,value=key==='amenities'?[...new Set([...(model.filters.amenities||[]),input.value])]:input.dataset.filter?[input.value]:true,count=counts.get(key)?.get(input.value)??countMatchingHotels({...model,filters:{...model.filters,[key]:value}}),row=input.closest('.check-row'),label=row?.querySelector('small'),available=count>0||input.checked;if(label){label.textContent=count;label.setAttribute('aria-label',hotelCountText(count))}if(row){row.dataset.available=String(available);if(!row.closest('.facet-options'))row.hidden=!available;}});\$\$('[data-facet-options]').forEach(applyFacetSearch);updateFilterStars();syncAvailableFilterGroups();renderFilterNavigation();}`;
 context(c);vm.runInContext(legacy?previous:functions(source,['filterStarOptions','updateFacetCounts']),c);c.updateFacetCounts();
 return {reads,scalarCalls,groupCalls,batchCalls,rows:inputs.map(input=>[input.label.textContent,input.label.ariaLabel,input.row.dataset.available,input.row.hidden]),tails};
}
function observations(source){const records=[];for(const group of ['resorts','operators','meals'])for(const n of [0,1,7,8,20])for(const query of ['', 'Вариант 1','елка','несуществующий'])for(const selected of [false,true])for(const expanded of [false,true])for(const focus of ['first','last','search'])records.push(facet(source,{group,n,query,selected,expanded,focus}));for(const selected of [false,true])records.push(amenities(source,selected));for(const query of ['', 'h','hotel','hot el','Ёлка'])for(const status of ['idle','loading','error','complete'])for(const ready of [false,true])for(const hotel of [false,true])for(const resorts of [false,true])for(const resolved of [false,true])records.push(destination(source,{query,status,ready,hotel,resorts,resolved,error:status==='error'}).result);return records;}
const historicalDestination={"renderDestination": "function renderDestination(){\n const root=$('#destination-selection').contains(document.activeElement)?$('#destination-selection'):$('#destination-country-context').contains(document.activeElement)?$('#destination-country-context'):$('#destination-results'),focus=focusReference(document.activeElement,root);\n destinationMatchItems=[];\n const d=destinationChoice,q=normalizeSearch($('#destination-query').value),ids=destinationIds(d);\n $('#destination-query').setAttribute('aria-busy',String(destinationLookup.status==='loading'));\n $('[data-action=\"clear-destination-query\"]').hidden=!q;\n $('#destination-scope').textContent='Отели — '+(countryNames[d.country]||'в выбранной стране')+' · страны и курорты можно выбрать по названию';\n $('#destination-country-context').innerHTML=`<div class=\"destination-current-country\"><strong>${q.length>=2?'Отели: ':''}${esc(countryNames[d.country]||'Направление')}</strong><button class=\"text-button\" data-action=\"destination-countries\" aria-expanded=\"${destinationCountryList}\">Изменить</button></div>`;\n $('#destination-selection').hidden=!ids.length&&!d.resorts.length;\n $('#destination-selection').innerHTML=`<div class=\"destination-selection-heading\">ВЫБРАНО</div><div class=\"destination-selected-resorts\">${ids.length?ids.map(id=>`<button data-action=\"destination-remove\" data-id=\"${id}\" aria-label=\"${destinationHotel(id)?.name?'Убрать отель '+esc(destinationHotel(id).name):'Убрать выбранный отель'}\"><span>${esc(destinationHotel(id)?.name||'Выбранный отель')}</span>${icon('x')}</button>`).join(''):d.resorts.map(r=>`<button data-action=\"destination-remove\" data-value=\"${esc(r)}\" aria-label=\"Убрать курорт ${esc(r)}\"><span>${esc(r)}</span>${icon('x')}</button>`).join('')}</div><p class=\"picker-caption\">${ids.length?'Только выбранные отели':'Любой из выбранных курортов'}</p>`;\n let html='';const countryRows=Object.entries(countryNames).filter(([k,n])=>destinationCountryList||q&&normalizeSearch(n).includes(q)).sort((a,b)=>destinationOrder(a[1],b[1]));\n if(countryRows.length)html+=`<section class=\"destination-section\"><h3>Страны</h3>${countryRows.map(([k,n])=>`<button class=\"destination-row\" data-action=\"destination-country\" data-value=\"${k}\"><span><strong>${esc(n)}</strong><small>Страна${k===d.country?' · текущий выбор':''}</small></span><span class=\"chevron\">›</span></button>`).join('')}</section>`;\n if(!q&&!destinationCountryList)html+=`<button class=\"destination-row\" data-action=\"destination-all\" aria-pressed=\"${!ids.length&&!d.resorts.length}\"><span><strong>Вся страна</strong><small>Все курорты и отели ${esc(countryNames[d.country])}</small></span><span class=\"choice-check\">${!ids.length&&!d.resorts.length?icon('check'):''}</span></button>`;\n const groups=resortGroups(q,d.country),visible=q||destinationResortsExpanded?groups:groups.filter((g,i)=>i<destinationResortPreviewLimit||[g.parent,...g.children].some(r=>d.resorts.includes(r.name)));\n if(visible.length&&!destinationCountryList)html+=`<section class=\"destination-section\"><h3>Курорты${q?'':' · '+esc(countryNames[d.country])}</h3>${visible.map(({parent,children})=>`${resortChoiceHTML(parent,d.country,d.resorts,q?'Курорт · '+countryNames[parent.country]:'')}${children.filter(r=>q||d.resorts.includes(r.name)).map(r=>resortChoiceHTML(r,d.country,d.resorts,'Курорт · '+countryNames[r.country])).join('')}`).join('')}${!q&&groups.length>destinationResortPreviewLimit?`<button class=\"secondary destination-list-toggle\" data-action=\"toggle-destination-resorts\" aria-expanded=\"${destinationResortsExpanded}\">${destinationResortsExpanded?'Свернуть список':'Все курорты ('+groups.length+')'}</button>`:''}</section>`;\n const currentRows=destinationLookup.status==='complete'&&destinationLookup.query===q&&destinationLookup.country===d.country?destinationLookup.rows.filter(h=>String(h.country)===String(d.country)):[];\n const words=normalizeHotelQuery(q).split(' ').filter(Boolean),matches=destinationMatchItems=q.length>=2&&!destinationCountryList?rankDestinationHotels([...new Map([...hotels,...destinationHotels.values(),...destinationLookup.rows].filter(h=>String(h.country)===String(d.country)&&matchesHotelQuery(h,q)).concat(currentRows).map(h=>[h.id,h])).values()],words):[];\n if(matches.length)html+='<section id=\"destination-hotel-results\" class=\"destination-section\"></section>';\n if(!q&&!destinationCountryList)html+='<p class=\"picker-caption\">Для отеля введите название выше</p>';\n if(destinationLookup.status==='loading'&&!destinationCountryList)html+=`<p role=\"status\">Ищем отели · ${esc(countryNames[d.country]||'выбранная страна')}…</p>`;\n if(destinationLookup.status==='error')html+='<div class=\"destination-empty\" role=\"status\"><p>Не удалось загрузить отели. Запрос и выбранное направление сохранены.</p><button class=\"secondary\" data-action=\"retry-destination\">Повторить</button></div>';\n $('#destination-results').innerHTML=html||'<div class=\"destination-empty\" role=\"status\"><h3>Совпадений нет</h3><p>Проверьте название или сократите запрос. Выбранное направление сохранено.</p><button class=\"text-button\" data-action=\"clear-destination-query\">Очистить запрос</button></div>';\n if(matches.length)paintGeneratedRoots($('#destination-hotel-results'),[{id:'destination-hotels-heading',markup:`<h3 id=\"destination-hotels-heading\">Отели · ${matches.length} в списке</h3>`},...destinationHotelEntries(matches)],false);\n restoreFocus(focus,null,root);\n $('#destination-summary').textContent=destinationLabel(d,true);$('.destination-apply-context').textContent=ids.length?'Только выбранные отели':d.resorts.length?'Любой из выбранных курортов':'Все курорты и отели страны';const apply=$('[data-action=\"apply-destination\"]');apply.textContent=ids.length===1?'Выбрать отель':ids.length?'Выбрать отели ('+ids.length+')':d.resorts.length?'Выбрать курорты':'Выбрать страну';apply.disabled=!catalogReady||!countryNames[d.country];rememberUIRoute();\n}", "destinationHotelEntries": "function destinationHotelEntries(matches,start=0,limit=destinationHotelLimit){\n const ids=destinationIds(destinationChoice),entries=matches.slice(start,limit).map(h=>({id:'destination-hotel-'+h.id,markup:`<button id=\"destination-hotel-${h.id}\" class=\"destination-row destination-hotel\" data-action=\"destination-hotel\" data-id=\"${h.id}\" aria-pressed=\"${ids.includes(h.id)}\"><span class=\"destination-hotel-thumb\" aria-hidden=\"true\">${icon('image')}${h.photos?.length?`<img class=\"destination-hotel-image\" src=\"${esc(photoUrl(h))}\" alt=\"\" loading=\"lazy\" decoding=\"async\" width=\"64\" height=\"52\">`:''}</span><span class=\"destination-hotel-label\"><strong>${esc(h.name)}</strong><small>Отель · ${esc(h.resort)}, ${esc(countryNames[h.country]||'')}${h.stars?' · '+h.stars+'★':''}</small></span><span class=\"choice-check\">${ids.includes(h.id)?icon('check'):''}</span></button>`}));\n if(matches.length>limit)entries.push({id:'destination-more-hotels',markup:'<button id=\"destination-more-hotels\" class=\"secondary destination-list-toggle\" data-action=\"destination-more-hotels\">Показать ещё отели</button>'});return entries;\n}"};
function destinationIdentityDigest(rows){const dom=new JSDOM(''),d=dom.window.document;const values=rows.map(r=>{d.body.innerHTML=r.html;return {disabled:r.disabled,rows:[...d.querySelectorAll('#destination-results [data-action]')].map(e=>[e.dataset.action,e.dataset.id,e.dataset.value,e.getAttribute('aria-pressed')])};});dom.window.close();return crypto.createHash('sha256').update(JSON.stringify(values)).digest('hex');}
let historicalProjection;
if(process.env.SEARCH3_FACET_HISTORICAL==='1'){for(const [name,code]of Object.entries(historicalDestination))source=source.replace(functions(source,[name]),()=>code);}
else{const output=require('node:child_process').execFileSync(process.execPath,[__filename],{encoding:'utf8',env:{...process.env,SEARCH3_FACET_HISTORICAL:'1'},maxBuffer:1024*1024});historicalProjection=JSON.parse(output.match(/HISTORICAL_FACET (.+)/)[1]);}
const actual=observations(source),digest=crypto.createHash('sha256').update(JSON.stringify(actual)).digest('hex');
// Actual destination action owner must retain the focused exact row across
// selection and later inventory paints. Geometry is covered by compiled CI.
function destinationFocus(code){
 const {c}=destination(code,{query:'hotel',status:'complete',ready:true,retain:true});
 c.CSS={escape:value=>String(value).replace(/[^a-zA-Z0-9_-]/g,char=>'\\'+char)};
 c.dom.window.HTMLElement.prototype.getClientRects=function(){return this.isConnected&&!this.hidden?[{top:0}]:[];};
 Object.assign(c,{validIds:values=>[...new Set(values.filter(value=>Number.isSafeInteger(value)&&value>0))],loadResorts:()=>{}});
 vm.runInContext(functions(code,['setDestinationIds','requestDestination','settleDestinationChoice','handleSearchParameterAction']),c);
 const active=()=>c.document.activeElement.id,choose=id=>{const button=c.$('#destination-hotel-'+id);button.focus();c.handleSearchParameterAction('destination-hotel',button,id);};
 try{
  choose(1);assert.equal(active(),'destination-hotel-1','select retains exact hotel row focus');assert.equal(c.$('#destination-hotel-1').getAttribute('aria-pressed'),'true');
  const countries=()=>c.$('[data-action="destination-countries"]');
  countries().focus();c.handleSearchParameterAction('destination-countries',countries());
  assert.strictEqual(c.document.activeElement,countries(),'opening countries retains disclosure focus');assert.equal(countries().getAttribute('aria-expanded'),'true');
  c.renderDestination();assert.strictEqual(c.document.activeElement,countries(),'later catalogue paint retains country disclosure focus');
  c.handleSearchParameterAction('destination-countries',countries());assert.strictEqual(c.document.activeElement,countries(),'closing countries retains disclosure focus');assert.equal(countries().getAttribute('aria-expanded'),'false');
  assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1],'country disclosure preserves exact selected hotel');assert.equal(c.$('#destination-query').value,'hotel','country disclosure preserves query');
  c.$('#destination-hotel-1').focus();
  c.renderDestination();assert.equal(active(),'destination-hotel-1','later catalogue/resort paint retains row focus');
  choose(2);assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1,2]);assert.equal(active(),'destination-hotel-2','second exact selection retains its row');
  choose(2);assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1]);assert.equal(active(),'destination-hotel-2','deselect retains its row');assert.equal(c.$('#destination-hotel-2').getAttribute('aria-pressed'),'false');
  const remove=id=>{const button=c.$('[data-action="destination-remove"][data-id="'+id+'"]');button.focus();c.handleSearchParameterAction('destination-remove',button,id);};
  choose(2);choose(3);remove(2);assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1,3]);assert.equal(c.document.activeElement.dataset.id,'3','removing a middle chip keeps focus on the next chip');
  c.renderDestination();assert.equal(c.document.activeElement.dataset.id,'3','later inventory paint keeps the remaining chip focused');
  remove(3);assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1]);assert.equal(c.document.activeElement.dataset.id,'1','removing the trailing chip keeps focus on the preceding chip');
  const input=c.$('#destination-query');input.focus();input.setSelectionRange(2,4);c.renderDestination();
  assert.strictEqual(c.document.activeElement,input,'typing keeps the original input');assert.deepEqual([input.value,input.selectionStart,input.selectionEnd],['hotel',2,4],'paint preserves query and caret');
  if(process.env.SEARCH3_FACET_HISTORICAL!=='1'){
   const chip=c.$('[data-action="destination-remove"][data-id="1"]'),footer=c.$('#destination-summary').firstChild;
   const selection=c.$('#destination-selection'),caption=c.$('.destination-apply-context').firstChild;
   const status=c.destinationLookup,match=c.matchesHotelQuery;
   c.matchesHotelQuery=(hotel,q)=>hotel.name.toLowerCase().includes(q);
   input.value='Zzzz';c.destinationLookup={status:'loading',rows:[]};
   c.renderDestination(true);
   assert.strictEqual(chip,c.$('[data-action="destination-remove"][data-id="1"]'),'typing keeps the selected hotel node');
   assert.strictEqual(footer,c.$('#destination-summary').firstChild,'typing keeps the selection summary');
   assert.strictEqual(caption,c.$('.destination-apply-context').firstChild);
   assert(!selection.hidden&&c.$('#destination-results').textContent.includes('Ищем отели'));
   assert.equal(input.getAttribute('aria-busy'),'true');
   assert(!c.$('#destination-hotel-1'),'typing still removes stale results');
   input.value='hotel';c.matchesHotelQuery=match;c.destinationLookup=status;c.renderDestination();
   assert.equal(input.getAttribute('aria-busy'),'false');
   assert(c.$('#destination-hotel-1'),'inventory updates still render');
  }
  choose(2);input.focus();c.handleSearchParameterAction('destination-remove',c.$('[data-action="destination-remove"][data-id="2"]'),2);assert.strictEqual(c.document.activeElement,input,'removing an unfocused chip does not steal query focus');assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1]);
  const apply=c.$('[data-action="apply-destination"]');apply.focus();c.renderDestination();assert.strictEqual(c.document.activeElement,apply,'later paint does not steal footer focus');
  c.$('#destination-hotel-1').focus();c.destinationLookup={status:'complete',rows:[]};c.hotels=[];c.renderDestination();assert.equal(active(),'','a removed row cannot force focus into the input');
  assert.deepEqual([...c.destinationIds(c.destinationChoice)],[1],'inventory paint never changes exact selection');
  remove(1);assert.deepEqual([...c.destinationIds(c.destinationChoice)],[]);assert.strictEqual(c.document.activeElement,apply,'removing the final chip keeps focus on confirmation');
 }finally{c.dom.window.close();}
}
destinationFocus(source);
assert.throws(()=>destinationFocus(source.replace("restoreFocus(focus,null,root);",'')),/select retains exact hotel row focus/,'focus-loss mutation is caught');
assert.throws(()=>destinationFocus(source.replace("restoreFocus(focusReference(remaining[Math.max(0,Math.min(index,remaining.length-1))]),$('[data-action=\"apply-destination\"]'));",'')),/removing a middle chip keeps focus/,'chip-removal focus mutation is caught');
const countryRoot=process.env.SEARCH3_FACET_HISTORICAL==='1'?"$('#destination-country-context')":'countryContext';
assert.throws(()=>destinationFocus(source.replace(countryRoot+'.contains(document.activeElement)?'+countryRoot+':','')),/opening countries retains disclosure focus/,'country-disclosure focus mutation is caught');
console.log('PASS destination keyboard focus: actual select/deselect/multi-ID action, later paint, input caret, external focus and removed row; supplier/lead HTTP0');
// Approved hotel photos, country scope and confirmation wording; ordinary
// facet availability, ordering, selection and focus remain characterized.
const projected={full:digest,facets:crypto.createHash('sha256').update(JSON.stringify(actual.slice(0,722))).digest('hex'),destinations:destinationIdentityDigest(actual.slice(722))};
if(process.env.SEARCH3_FACET_HISTORICAL==='1'){assert.equal(projected.full,'e17632718b1d1f2bca649f019dd7e3c7b67733cfed1c4d5ed8e81b98d1b04078','unchanged historical complete facet/destination pin');console.log('HISTORICAL_FACET '+JSON.stringify(projected));process.exit(0);}
assert.equal(projected.facets,historicalProjection.facets,'all 722 facet/amenity HTML/focus observations remain unchanged');
assert.equal(projected.destinations,historicalProjection.destinations,'exact destination ID/order/selection/action and Apply availability retained');
const i=process.argv.indexOf('--compare'),rootBaselineIndex=process.argv.indexOf('--root-baseline'),rootBaseline=rootBaselineIndex>=0?fs.readFileSync(process.argv[rootBaselineIndex+1],'utf8'):null;if(i>=0){const baseline=fs.readFileSync(process.argv[i+1],'utf8');assert.deepEqual(actual,observations(baseline),'before/after presentation');for(const query of ['hotel 1','hotel 22','hotel 0','???'])assert.deepEqual(destination(source,{query,status:'complete',ready:true}).result,destination(baseline,{query,status:'complete',ready:true}).result,'mixed name preference and empty-word query');}
if(source.includes('function filterCheckRowHTML(')){
 const scenario={group:'operators',n:20,query:'Вариант 1',selected:true,expanded:false,focus:'first'};
 assert.notDeepEqual(facet(source.replace('count>0||selected','count>0&&selected'),scenario),facet(source,scenario),'availability mutation detected');
 assert.notDeepEqual(facet(source.replace('row.hidden=!matches','row.hidden=false'),scenario),facet(source,scenario),'facet query mutation detected');
 const current=facet(source,{...scenario,work:true});assert.equal(current.reads,120,'three row DOM reads per item per refresh');
 if(i>=0){const baseline=fs.readFileSync(process.argv[i+1],'utf8');const old=facet(baseline,{...scenario,work:true});assert.equal(current.reads,old.reads,'dynamic row reads remain fresh');const oldDestination=destination(baseline,{query:'hotel',lookupQuery:'hotel',status:'complete',ready:true});assert.equal(oldDestination.calls,25);console.log(`WORK facet row reads ${old.reads}→${current.reads}; destination normalization unchanged25`);}
 const preference={query:'hotel 1',status:'complete',ready:true};assert.notDeepEqual(destination(source.replace('preferred.concat(other)','other.concat(preferred)'),preference).result,destination(source,preference).result,'name ranking mutation detected');
 const work=destination(source,{query:'hotel',lookupQuery:'hotel',status:'complete',ready:true});assert.equal(work.calls,25,'one query normalization plus one per distinct hotel');
 assert.equal(destination(source,{query:'hotel',lookupQuery:'resort',status:'complete',ready:true}).calls,13,'exclude stale remote matches while retaining the 12 local hotels');
}
{
 const previous=destinationPaginationWork(source,false),current=destinationPaginationWork(source,true);
 assert.deepEqual([previous.calls,current.calls],[10010,1001],'page-more reuses the exact latest ranked match inventory');
 assert.deepEqual([previous.hotelMarkup,current.hotelMarkup],[440,80],'page-more builds each visible hotel row once');
 assert.deepEqual({html:current.html,order:current.order,count:current.count},{html:previous.html,order:previous.order,count:previous.count},'fast and full pagination finish with exact DOM/order');
 assert.equal(current.retained,true,'fast pagination retains clean first-page live nodes');assert.equal(previous.retained,false,'full rerender replaces first-page nodes');
 assert.deepEqual([current.dirtyReplaced,current.dirtyRepaired],[true,true],'fast pagination replaces only the externally dirtied retained row');assert.equal(current.rawIdentity,true,'fast pagination retains exact ranked raw hotel objects');
 assert.deepEqual([current.routes,current.freshIdentity,current.historyCount],[10,true,80],'route checkpoint, fresh async object replacement and restored 80-row history remain exact');
 console.log('PASS destination pagination inventory: full rank normalizations 10,010→1,001; visible hotel markup 440→80; exact DOM/order/raw identity/live nodes/dirty repair/async refresh/history; supplier/lead HTTP0');
}
{
 const normalize=value=>String(value).toLowerCase(),legacyMatch=(hotel,words)=>words.every(word=>normalize(hotel.name).includes(word));
 const rank=(rows,words)=>{const context={normalizeHotelQuery:normalize,preferenceCalls:0};context.destinationIds=f=>f?.hotelIds?.length?f.hotelIds:f?.hotelId?[f.hotelId]:[];
 vm.createContext(context);vm.runInContext(functions(source,['destinationNameMatches','rankDestinationHotels'])+'\nconst baseDestinationNameMatches=destinationNameMatches;destinationNameMatches=(...args)=>{preferenceCalls++;return baseDestinationNameMatches(...args)};',context);const input=[...rows],output=[...context.rankDestinationHotels(input,words)];assert.deepEqual(input,rows,'ranking keeps the candidate array untouched');return {output,calls:context.preferenceCalls};};
 for(let seed=0;seed<500;seed++){
  const words=seed%7===0?[]:seed%5===0?['hotel','preferred']:['preferred'],rows=Array.from({length:seed%31},(_,i)=>({id:seed*100+i,name:(i*17+seed)%4?'ordinary '+i:'preferred hotel '+i}));
  const expected=[...rows].sort((a,b)=>Number(legacyMatch(b,words))-Number(legacyMatch(a,words))),actual=rank(rows,words).output;
  assert.deepEqual(actual.map(row=>row.id),expected.map(row=>row.id),'destination rank reference '+seed);
  actual.forEach((row,index)=>assert.strictEqual(row,expected[index],'destination rank identity '+seed+':'+index));
 }
 const rows=Array.from({length:1000},(_,i)=>({id:i,name:i%2?'ordinary':'preferred'})),words=['preferred'];let legacyCalls=0;
 const previous=[...rows].sort((a,b)=>{legacyCalls+=2;return Number(legacyMatch(b,words))-Number(legacyMatch(a,words))}),current=rank(rows,words);
 assert.deepEqual(current.output.map(row=>row.id),previous.map(row=>row.id));assert.equal(legacyCalls,9514);assert.equal(current.calls,1000);
 console.log('PASS destination rank keys: 500 randomized/tie/empty-word reference cases; preference evaluations 9514 → 1000 for 1000 hotels; raw identities retained');
}
console.log(`PASS filter/destination presentation: ${actual.length} original DOM/focus observations; digest ${digest}; supplier/lead HTTP 0`);

// Actual DOM callers retain zero counts, checked availability and the any-meal row.
{
 const c=environment('<div id="host">'+['zero','yes','checked'].map(value=>'<label class="check-row"><input data-filter="operators" value="'+value+'" '+(value==='checked'?'checked':'')+'><small>99</small></label>').join('')+'<label class="check-row"><input data-filter="amenities" value="pool"><small>99</small></label><label class="check-row"><input data-filter-bool="rating"><small>99</small></label></div>');
 let scalarCalls=0,batchCalls=0,groupCalls=0;const filters={operators:[],amenities:[],stars:[],rating:false};
 Object.assign(c,{hotels:[],state:{search:{country:'4'}},editingFilterModel:()=>({filters}),countFacetOptions:(model,group,values)=>{batchCalls++;return new Map(values.map(value=>[value,value==='yes'?5:value==='pool'?3:0]));},countFacetOptionGroups:(model,groups,selection,discover)=>{groupCalls++;groups=new Map([...groups].map(([group,values])=>[group,[...values]]));if(discover)for(const h of c.hotels)discover(h,(group,value)=>{const values=groups.get(group);if(values&&!values.includes(value))values.push(value);});const counts=new Map();for(const [group,values] of groups){counts.set(group,values.length?c.countFacetOptions(model,group,values,selection):new Map());if(values.length)selection=null;}return counts;},countMatchingHotels:model=>{scalarCalls++;return model.filters.rating?2:99;},applyFacetSearch:()=>{},updateFilterStars:()=>{},syncAvailableFilterGroups:()=>{},renderFilterNavigation:()=>{},settleFilterRoots:()=>{}});
 context(c);vm.runInContext(functions(source,['filterStarOptions','updateFacetCounts']),c);c.updateFacetCounts();
 assert.deepEqual(c.$$('.check-row').map(row=>[row.querySelector('small').textContent,row.dataset.available,row.hidden]),[['0','false',true],['5','true',false],['0','true',false],['3','true',false],['2','true',false]]);
 assert.equal(batchCalls,2,'one batch per scalar-independent section');assert.equal(groupCalls,1,'ordinary DOM refresh asks for one grouped facet inventory');assert.equal(scalarCalls,1,'only the boolean option uses scalar fallback');
 c.dom.window.close();
}
{
 const c=environment('<div id="host">'+['','AI','BB'].map(value=>'<label class="meal-option"><input value="'+value+'"><span class="meal-hotel-count">99</span></label>').join('')+'<p id="meal-no-match"></p><p id="meal-selection-status"></p><strong id="meal-result-preview"></strong></div>');let current={filters:{meals:['AI']}},selectedCount=7,scalarCalls=0;
 Object.assign(c,{mealFilterLabel,mealDraft:['AI'],state:{search:{}},responseFor:()=>({phase:'complete'}),mealPreviewModel:()=>current,countFacetOptions:(model,group,values,selectedInventory)=>{selectedInventory.count=selectedCount;return new Map(values.map(value=>[value,value==='AI'?3:0]));},countMatchingHotels:model=>{scalarCalls++;return model.filters.meals.length?5:9;},hotelCountText:n=>n+' отелей'});
 context(c);vm.runInContext(functions(source,['updateMealCounts','updateMealPicker']),c);assert.equal(c.updateMealCounts(),7,'meal inventory exposes selected-model count');
 assert.deepEqual(c.$$('.meal-hotel-count').map(span=>span.textContent),['9','3','0'],'any/known/unavailable meal counts');
 c.updateMealPicker(selectedCount);assert.equal(scalarCalls,1,'same-call picker consumes the selected inventory; only any-meal count stays scalar');assert.equal(c.$('#meal-result-preview').textContent,'7 отелей · по загруженной выдаче');
 c.updateMealPicker(null,true);
 assert.equal(scalarCalls,1,'typing a meal name preserves the already calculated inventory');
 assert.equal(c.$('#meal-result-preview').textContent,'7 отелей · по загруженной выдаче');
 selectedCount=4;c.updateMealPicker();assert.equal(scalarCalls,2,'later picker edit recomputes a fresh selected count');assert.equal(c.$('#meal-result-preview').textContent,'5 отелей · по загруженной выдаче');
 current=null;c.updateMealCounts();assert.equal(c.$$('.meal-hotel-count').length,0,'new draft has no result counts');
 c.dom.window.close();
}
{
 const labels={AI:'Всё включено',UAI:'Ультра всё включено',BB:'Завтраки',HB:'Полупансион',FB:'Полный пансион',RO:'Без питания'};
 const c=environment('<dialog id="modal"><div id="modal-body"></div><div id="modal-footer"></div></dialog>');
 Object.assign(c,{mealFilterLabel,mealNames:Object.fromEntries(Object.values(labels).map(label=>[label,label])),
  pickerFilters:()=>({meals:['Завтраки']}),boundedHistoryStrings:()=>null,boundedHistoryText:()=>'',mealPreviewModel:()=>null,
  compareMealLabels:(a,b)=>a.localeCompare(b,'ru'),showModal:(_type,_title,_kicker,body)=>{c.$('#modal-body').innerHTML=body;}});
 context(c);vm.runInContext(functions(source,['openMeals','updateMealCounts','updateMealPicker']),c);
 c.openMeals();
 function matches(term){
  c.$('#meal-query').value=term;c.updateMealPicker();
  return c.$$('.meal-option').filter(row=>!row.hidden).map(row=>row.querySelector('input').value).filter(Boolean);
 }
 for(const [code,label] of Object.entries(labels)){
  for(const query of [code,code.toLowerCase(),' '+code.toLowerCase()+' '])assert.deepEqual(matches(query),[label],query);
 }
 assert.deepEqual(matches('завтр'),['Завтраки']);
 assert.deepEqual(matches('неизвестный код'),[]);assert.equal(c.$('#meal-no-match').hidden,false);
 assert.equal(matches('').length,6);assert.equal(c.$('#meal-no-match').hidden,true);
 assert.deepEqual(c.$$('.meal-option input:checked').map(input=>input.value),['Завтраки'],'search preserves the active selection');
 c.mealNames['On Request']='On Request';
 c.pickerFilters=()=>({meals:['On Request']});
 c.openMeals();
 assert.deepEqual(matches('уточняется'),['On Request'],'search matches the visible Russian meal label');
 assert.equal(c.$('.meal-option input:checked').value,'On Request');
 assert.equal(c.$('#meal-selection-status').textContent,'Питание уточняется');
 assert.doesNotMatch(c.$('#modal').textContent,/on request/i);
 assert.equal(mealFieldText(['On Request']),'Уточняется');
 assert.equal(mealFieldText(['Завтраки','Upon Request']),'Завтраки · Upon Request');
 c.dom.window.close();
}
{
 const calls=[],c={filterDraft:null,modalType:'meals',updateDrawerPreview:()=>calls.push('drawer'),updateBudgetPreview:()=>calls.push('budget'),updateMealCounts:()=>7,updateMealPicker:value=>calls.push(['meal',value])};
 context(c);vm.runInContext(functions(source,['refreshResultPickerPreviews']),c);c.refreshResultPickerPreviews();assert.deepEqual(calls,[['meal',7]],'result refresh forwards the same-call meal inventory');
 assert.equal((appSource.match(/updateMealPicker\(updateMealCounts\(\)\)/g)||[]).length,2,'both meal open and result refresh reuse the same-call inventory');
}
{
 const c=environment('<div id="host"></div>'),model={filters:{stars:[4]}};
 Object.assign(c,{hotels:[{country:'4',stars:2},{country:'4',stars:3}],state:{search:{country:'4'}},countFacetOptions:(model,group,values)=>new Map(values.map(value=>[value,value===2?5:0]))});
 context(c);vm.runInContext(functions(source,['filterStarOptions','filterStarButtons']),c);c.$('#host').innerHTML=c.filterStarButtons(model);
 assert.deepEqual(c.$$('button').map(button=>[button.dataset.value,button.getAttribute('aria-pressed'),button.querySelector('small')?.textContent||'']),[['0','false',''],['2','false','5'],['3','false','0'],['4','true','0'],['5','false','0']],'selected unavailable star stays visible');
 c.dom.window.close();
}
{
 const c=environment('<div id="filters"><div class="filter-group"><div class="star-options"></div></div></div>'),model={filters:{stars:[5],amenities:[]}};let inventories=0,countryReads=0,starReads=0;
 const hotels=Array.from({length:100},(_,i)=>({get country(){countryReads++;return '4'},get stars(){starReads++;return i%2?3:2}}));
 Object.assign(c,{hotels,state:{search:{country:'4'}},editingFilterModel:()=>model,countFacetOptions:(current,group,values)=>{inventories++;assert.equal(group,'stars');return new Map(values.map(value=>[value,value===2?3:0]));},countMatchingHotels:()=>{throw Error('star scalar fallback')},applyFacetSearch:()=>{},syncAvailableFilterGroups:()=>{},renderFilterNavigation:()=>{},settleFilterRoots:()=>{}});
 context(c);vm.runInContext(functions(source,['filterStarOptions','filterStarButtons','updateFilterStars','updateFacetCounts']),c);c.updateFacetCounts();
 assert.equal(inventories,1,'one complete star inventory per filter refresh');
 assert.equal(countryReads,100,'one canonical star option country pass per filter refresh');
 assert.equal(starReads,100,'one canonical star option value pass per filter refresh');
 assert.deepEqual(c.$$('.star-options button').map(button=>[button.dataset.value,button.getAttribute('aria-pressed'),button.querySelector('small')?.textContent||'']),[['0','false',''],['2','false','3'],['3','false','0'],['4','false','0'],['5','true','0']],'batched star inventory retains available and selected-unavailable buttons');
 c.dom.window.close();
}
{
 const filters={stars:[5],resorts:[],amenities:['retained']},amenityNames=new Map([['retained',{key:'retained',label:'Сохранённое',groupId:2,group:'Другие'}]]),rows=Array.from({length:1000},(_,i)=>({country:'4',stars:i%2?3:2,rating:i===999?4.8:null,places:i===999?['Курорт B']:[],amenities:i%2?[{key:'pool',label:'Бассейн',groupId:1,group:'Удобства'}]:[]}));
 let visits=0;const observed=value=>new Proxy(value,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))visits++;return Reflect.get(target,key,receiver);}}),ratingValue=h=>h.rating,hotelPlaces=h=>h.places;
 const legacy=()=>{const hotels=observed(rows).filter(h=>h.country==='4'),starHotels=observed(rows).filter(h=>h.country==='4'),stars=[...new Set([...observed(starHotels).map(h=>h.stars).filter(n=>Number.isInteger(n)&&n>=1&&n<=5),...filters.stars])].sort((a,b)=>a-b),hasRating=filters.rating||observed(hotels).some(h=>ratingValue(h)!==null),hasResorts=filters.resorts.length||observed(hotels).some(h=>hotelPlaces(h).length),resorts=hasResorts?[...new Set([...filters.resorts,...observed(hotels).flatMap(h=>hotelPlaces(h))])]:[],amenities=new Map();observed(hotels).forEach(h=>(h.amenities||[]).forEach(a=>{if(a?.filterable!==false){amenities.set(a.key,a);amenityNames.set(a.key,a);}}));for(const key of filters.amenities)if(!amenities.has(key)&&amenityNames.has(key))amenities.set(key,amenityNames.get(key));return {stars,resorts,amenities:[...amenities],hasRating};};
 const expected=legacy(),before=visits;visits=0;
 const c={getHotels:()=>observed(rows),state:{search:{country:'4'}},ratingValue,hotelPlaces,amenityNames,countFacetOptionGroups:(model,groups,selection,discover)=>{const counts=new Map([...groups].map(([group,values])=>[group,new Map(values.map(value=>[value,0]))]));for(const h of c.getHotels())discover(h,(group,value)=>{const groupCounts=counts.get(group);if(groupCounts&&!groupCounts.has(value))groupCounts.set(value,0);});return counts;}};vm.createContext(c);vm.runInContext(functions(source,['filterPresentationInventory']),c);const actual=c.filterPresentationInventory({filters},[],[]),after=visits;
 assert.equal(JSON.stringify({stars:[...actual.stars],resorts:[...actual.resorts],amenities:[...actual.amenities],hasRating:actual.hasRating}),JSON.stringify(expected),'single presentation inventory preserves star/resort/amenity order and rating presence');
 assert.deepEqual([before,after],[7000,1000],'seven repeated full source/filtered-list passes become one fresh inventory pass');
 rows.push({country:'4',stars:4,rating:null,places:['Курорт C'],amenities:[]});visits=0;const fresh=c.filterPresentationInventory({filters},[],[]);assert.equal(visits,1001,'next render traverses the replaced live inventory once');assert(fresh.stars.includes(4)&&fresh.resorts.includes('Курорт C'),'next render observes newly added presentation facts');
 console.log(`WORK filter render discovery+counts source visits 2000→1000; historical presentation ${before}→${after}; no cross-render cache`);
}
{
 const current=facetRefresh(source),previous=facetRefresh(source,true);
 assert.deepEqual({rows:current.rows,tails:current.tails},{rows:previous.rows,tails:previous.tails},'one-pass grouping preserves counts, availability and final refresh calls');
 assert.equal(previous.reads,747,'previous grouping rescans the whole input list for each facet section');
 assert.equal(current.reads,277,'current grouping reads each filter identity once before rendering counts');
 assert.deepEqual([previous.batchCalls.length,current.batchCalls.length],[5,6],'amenities join the existing grouped inventory');
 assert.deepEqual([previous.groupCalls,current.groupCalls],[0,1],'one grouped inventory call owns the ordinary filter refresh');
 assert.deepEqual([previous.scalarCalls,current.scalarCalls],[9,4],'five amenity scalar fallbacks are removed');
 console.log(`WORK facet identity reads ${previous.reads}→${current.reads}; amenity scalar calls ${previous.scalarCalls}→${current.scalarCalls}; observable rows preserved`);
}
console.log('PASS facet DOM callers: batch zero/checked availability, batched amenities, scalar boolean, any-meal/null-draft and selected-star counts');

// An in-drawer edit forwards the selected-model count observed by the first
// existing facet pass instead of starting a separate scalar membership pass.
{
 const c=environment('<div id="filters"><label class="check-row"><input data-filter="operators" value="A"><small>0</small></label></div>'),model={filters:{operators:['A'],amenities:[],stars:[]}};
 let observed=0;
 Object.assign(c,{hotels:[],state:{search:{country:'4'}},editingFilterModel:()=>model,countFacetOptions:(current,group,values,selection)=>{observed++;selection.count=7;return new Map(values.map(value=>[value,7]));},countMatchingHotels:()=>{throw Error('selected-count scalar fallback')},applyFacetSearch:()=>{},updateFilterStars:()=>{},syncAvailableFilterGroups:()=>{},renderFilterNavigation:()=>{},settleFilterRoots:()=>{}});
 context(c);vm.runInContext(functions(source,['filterStarOptions','updateFacetCounts']),c);assert.equal(c.updateFacetCounts(),7);assert.equal(observed,1);
 let forwarded=null;Object.assign(c,{homeFormOnly:false,filterDraft:model,updateFacetCounts:()=>7,updateDrawerPreview:value=>{forwarded=value;},rememberUIRoute:()=>{},renderFilters:()=>{},syncFilters:()=>{},renderResults:()=>{},updateSearchUI:()=>{}});
 vm.runInContext(functions(source,['filterEdited']),c);c.filterEdited();assert.equal(forwarded,7,'drawer preview receives batched selected count');c.renderFilters=()=>0;c.filterEdited(true);assert.equal(forwarded,0,'rebuild forwards zero as the actual count');c.dom.window.close();
}
console.log('PASS drawer selected-count reuse: one existing facet observation forwarded; scalar fallback not called');

function facetOrderEnvironment(code,group,n){
 const c=environment('<div id="host"></div>'),filters={resorts:[],operators:[],meals:[],amenities:[]};
 Object.assign(c,{editingFilterModel:()=>({filters}),countMatchingHotels:model=>Number(model.filters[group][0]?.slice(1))%4||0,facetQueries:new Map(),expandedFacets:new Set(),amenityNames:new Map()});
 c.countFacetOptions=(model,key,values)=>new Map(values.map(value=>[value,c.countMatchingHotels({...model,filters:{...filters,[key]:[value]}})]));
 c.esc=value=>{if(/^Hotel [0-9]+$/.test(String(value)))hotelMarkup++;return esc(value);};context(c);vm.runInContext(functions(code,['compareMealLabels','comparePopularFacetOptions','filterCheckRowHTML','checkRows','fullCheckRows','applyFacetSearch']),c);
 c.$('#host').innerHTML=c.checkRows(group,Array.from({length:n},(_,j)=>['v'+j,'Вариант '+j]));
 const host=c.$('.facet-options'),more=host.querySelector('details');c.applyFacetSearch(host);
 const work={reads:0,moves:0};
 const query=c.dom.window.Element.prototype.querySelector;c.dom.window.Element.prototype.querySelector=function(selector){if(this.matches('.check-row'))work.reads++;return query.call(this,selector);};
 for(const node of [host,more]){const insert=node.insertBefore;node.insertBefore=function(row,before){if(row.matches?.('.check-row'))work.moves++;return insert.call(this,row,before);};}
 const append=more.append;more.append=function(...nodes){work.moves+=nodes.filter(row=>row.matches?.('.check-row')).length;return append.apply(this,nodes);};
 const snapshot=()=>({html:c.$('#host').innerHTML,focus:c.document.activeElement===c.document.body?'BODY':c.document.activeElement.outerHTML,checked:[...host.querySelectorAll('.check-row input')].map(input=>[input.value,input.checked])});
 return {c,filters,host,more,work,snapshot};
}
function facetOrderRecords(code){
 const out=[];
 for(const group of ['meals','resorts','operators'])for(const n of [8,20])for(const expanded of [false,true]){
  const {c,filters,host,more,snapshot}=facetOrderEnvironment(code,group,n),refresh=()=>{c.applyFacetSearch(host);out.push(snapshot());},rows=[...host.querySelectorAll('.check-row')];
  c.expandedFacets[expanded?'add':'delete'](group);rows[0].querySelector('input').focus();refresh();refresh();
  c.facetQueries.set(group,'вариант 1');refresh();
  rows.forEach((row,j)=>{row.querySelector('small').textContent=String((n-j)%5);row.dataset.available=String(j%3!==0);});refresh();
  rows.forEach((row,j)=>row.querySelector('input').checked=j%4===0);filters[group]=rows.filter(row=>row.querySelector('input').checked).map(row=>row.querySelector('input').value);refresh();
  rows.forEach((row,j)=>row.querySelector('span').textContent='Ёлка <& '+j);c.facetQueries.set(group,'елка');refresh();
  host.append(rows.at(-1));more.insertBefore(rows[0],more.firstChild);refresh();
  const added=rows[1].cloneNode(true);added.querySelector('input').value='added';added.querySelector('input').checked=true;added.dataset.available='false';more.append(added);filters[group].push('added');refresh();
  more.append(c.document.createTextNode('unowned tail'));host.insertBefore(c.document.createElement('hr'),more);refresh();
  rows[2].innerHTML='<input type="checkbox" value="replaced" checked><span>Новый &lt;&amp; ярлык</span><small>0</small>';rows[2].dataset.available='false';filters[group].push('replaced');c.facetQueries.set(group,'новый');refresh();
  rows[3].remove();c.facetQueries.delete(group);host.querySelector('[data-facet-search]').focus();refresh();
  c.expandedFacets[expanded?'delete':'add'](group);refresh();c.dom.window.close();
 }
 return out;
}
const orderRecords=facetOrderRecords(source),orderDigest=crypto.createHash('sha256').update(JSON.stringify(orderRecords)).digest('hex');
if(process.argv.includes('--capture'))console.log('CAPTURE facet order digest',orderDigest);
else assert.equal(orderDigest,'2c3369db65ee06032e5721f4e70b2c27d39b19982eca5278697b8457bb00db0f','original dynamic rows, child-node repair, labels, availability, order and focus');
if(i>=0)assert.deepEqual(orderRecords,facetOrderRecords(fs.readFileSync(process.argv[i+1],'utf8')),'original/candidate live row reconciliation');
for(const [original,replacement]of [['row.nextSibling!==before','false'],['row.parentNode!==parent||','']]){
 let changed;try{changed=JSON.stringify(facetOrderRecords(source.replace(original,replacement)))!==JSON.stringify(orderRecords);}catch(error){assert.equal(error.name,'NotFoundError');changed=true;}
 assert(changed,'row suffix/parent mutation detected');
}
for(const n of [20,1000]){
 const current=facetOrderEnvironment(source,'operators',n);current.work.reads=current.work.moves=0;current.c.applyFacetSearch(current.host);
 assert.equal(current.work.reads,n*3,'dynamic row descriptors reread on every refresh');assert.equal(current.work.moves,0,'settled order needs no physical row move');
 if(i>=0){const old=facetOrderEnvironment(fs.readFileSync(process.argv[i+1],'utf8'),'operators',n);old.work.reads=old.work.moves=0;old.c.applyFacetSearch(old.host);assert.equal(old.work.moves,n);assert.deepEqual(current.snapshot(),old.snapshot());console.log('WORK settled facet rows',JSON.stringify({n,before:old.work,after:current.work}));old.c.dom.window.close();}
 current.c.dom.window.close();
}
console.log(`PASS facet row reconciliation: ${orderRecords.length} original dynamic DOM/focus states (${orderDigest}); live counts/labels/checked reads retained; settled moves20/1000→0; supplier/lead HTTP0`);

function filterRootMarkup(groups=[334,333,333],changed=-1){return '\n '+groups.map((count,group)=>`<div class="filter-group"><h4>Группа ${group}</h4><div class="facet-options" data-facet-options="g${group}"><div class="facet-search"><input type="search" data-facet-search="g${group}" value=""></div>${Array.from({length:count},(_,row)=>`<label class="check-row" data-available="${row%3!==0}"><input data-filter="g${group}" value="v${row}" ${row===0?'checked':''}><span>Вариант ${row}</span><small>${row===0&&group===changed?9:row%5}</small></label>`).join('')}</div></div>`).join('\n ')+'\n';}
function filterEditorMarkup(){return `\n <div class="filter-group"><h4>Название</h4><input id="hotel-query" type="search" value=""></div>\n <div class="filter-group"><h4>Операторы</h4><div class="facet-options" data-facet-options="operators"><div class="facet-search"><input type="search" data-facet-search="operators" value=""></div><label class="check-row" data-available="true"><input data-filter="operators" value="one"><span>Один</span><small>1</small></label></div></div>\n <div class="filter-group"><h4>Бюджет</h4><input id="min-price" value="0"><input id="max-price" value=""><input id="price-range" type="range" min="0" max="10" value="10"></div>\n`;}
function filterPainter(code){
 const c=environment('<div id="filters"></div>'),filters={};
 Object.assign(c,{MutationObserver:c.dom.window.MutationObserver,filterRootBindings:new WeakMap(),renderedFilterContext:null,filterDraft:null,filterEditorLease:null,filterEditorSelector:'[data-facet-search],#hotel-query,#min-price,#max-price,#price-range',state:{search:{country:'4'}},searchKey:()=> 'scope',editingFilterModel:()=>({filters}),applyFacetSearch:()=>{},syncAvailableFilterGroups:()=>{}});
 c.esc=value=>{if(/^Hotel [0-9]+$/.test(String(value)))hotelMarkup++;return esc(value);};context(c);vm.runInContext(functions(code,['filterRootBinding','filterRootMarkup','settleFilterRoots','reconcileFilterRoots','paintFilters']),c);
 return {c,filters,host:c.$('#filters'),paint:(markup,next=filters)=>c.paintFilters(markup,next)};
}
function paintIdentity(code,markup){
 const e=filterPainter(code);e.paint(markup);const roots=[...e.host.children],descendants=[...e.host.querySelectorAll('*')];e.paint(markup);
 const result={html:e.host.innerHTML,rootCount:roots.filter(node=>e.host.contains(node)).length,descendantCount:descendants.filter(node=>e.host.contains(node)).length,total:descendants.length};e.c.dom.window.close();return result;
}
function editorPaintRecord(code,selector){
 const e=filterPainter(code),markup=filterEditorMarkup();e.paint(markup);const active=e.host.querySelector(selector);active.focus();active.value='draft value';if(active.setSelectionRange)try{active.setSelectionRange(2,5)}catch{}e.paint(markup);const restored=e.host.querySelector(selector),result={html:e.host.innerHTML,value:restored.value,focus:e.c.document.activeElement===restored,selection:restored.selectionStart===null?null:[restored.selectionStart,restored.selectionEnd]};e.c.dom.window.close();return result;
}
{
 const markup=filterRootMarkup(),current=paintIdentity(source,markup),baseline=rootBaseline?paintIdentity(rootBaseline,markup):null;
 assert(current.total>4000,'representative filter tree has more than 4,000 descendants');assert.equal(current.rootCount,3,'unchanged generated filter roots retain identity');assert.equal(current.descendantCount,current.total,'unchanged filter descendants retain identity');
 if(baseline){assert.equal(baseline.rootCount,0,'baseline replaces every generated root');assert.equal(baseline.descendantCount,0,'baseline replaces every descendant');assert.equal(current.html,baseline.html,'unchanged second paint remains byte-identical');console.log(`WORK settled filter roots ${JSON.stringify({descendants:current.total,retainedBefore:baseline.descendantCount,retainedAfter:current.descendantCount,removedInsertedBefore:[baseline.total,baseline.total],removedInsertedAfter:[0,0]})}`);}
}
{
 const e=filterPainter(source),markup=filterRootMarkup([8,8,8]);e.paint(markup);const roots=[...e.host.children];roots[1].querySelector('h4').textContent='Нарушено';e.paint(markup);assert.equal(e.host.querySelectorAll('h4')[1].textContent,'Группа 1','disturbed root is repaired');assert.equal(e.host.children[0],roots[0],'clean preceding root retained');assert.notEqual(e.host.children[1],roots[1],'disturbed root replaced');assert.equal(e.host.children[2],roots[2],'clean following root retained');
 const settled=[...e.host.children];e.paint(filterRootMarkup([8,8,8],1));assert.equal(e.host.children[0],settled[0]);assert.notEqual(e.host.children[1],settled[1],'changed generated group replaced');assert.equal(e.host.children[2],settled[2]);
 e.host.append(e.c.document.createElement('aside'));const before=[...e.host.children];e.paint(filterRootMarkup([8,8,8],1));assert.equal(e.host.children.length,3,'extra root removed');assert(before.slice(0,3).every((node,index)=>e.host.children[index]!==node),'top-level structural disturbance invalidates the root set');e.c.dom.window.close();
}
for(const selector of ['#hotel-query','[data-facet-search="operators"]','#min-price']){
 if(rootBaseline)assert.deepEqual(editorPaintRecord(source,selector),editorPaintRecord(rootBaseline,selector),selector+' ordinary active-editor reference parity');
 const e=filterPainter(source),markup=filterEditorMarkup();e.paint(markup);const active=e.host.querySelector(selector),group=active.closest('.filter-group');active.focus();active.value='draft value';if(active.setSelectionRange)try{active.setSelectionRange(2,5)}catch{}group.querySelector('h4').textContent='Нарушено';e.paint(markup);
 const restored=e.host.querySelector(selector);assert.equal(e.c.document.activeElement,restored,selector+' focus restored after repair');assert.equal(restored.value,'draft value',selector+' unfinished value restored');assert.equal(restored.closest('.filter-group').querySelector('h4').textContent,selector==='[data-facet-search="operators"]'?'Операторы':selector==='#hotel-query'?'Название':'Бюджет',selector+' disturbed group repaired');if(restored.selectionStart!==null)assert.deepEqual([restored.selectionStart,restored.selectionEnd],[2,5],selector+' caret restored');e.c.dom.window.close();
}
{
 const e=filterPainter(source),markup=filterEditorMarkup(),firstModel={},nextModel={};e.paint(markup,firstModel);const active=e.host.querySelector('[data-facet-search="operators"]'),group=active.closest('.filter-group'),shell=e.c.document.createElement('div'),other=e.c.document.createElement('button');shell.className='filter-section-values';group.replaceWith(shell);shell.append(group);e.c.filterRootBindings.get(e.host).observer.takeRecords();e.c.document.body.append(other);active.focus();active.value='draft value';active.setSelectionRange(2,5);e.c.filterEditorLease=active;other.focus();e.c.filterDraft={filters:nextModel};e.paint(markup,nextModel);
 assert.equal(e.host.querySelector('[data-facet-search="operators"]'),active,'progressive mobile draft wrapper replacement retains the editor');assert.equal(e.c.document.activeElement,active,'progressive mobile draft wrapper replacement retains focus');assert.deepEqual([active.selectionStart,active.selectionEnd],[2,5],'progressive mobile draft wrapper replacement retains the caret');
 e.c.filterDraft=null;e.paint(markup,{});assert.notEqual(e.host.querySelector('[data-facet-search="operators"]'),active,'closing the drawer discards the previous draft editor');assert.equal(e.host.querySelector('[data-facet-search="operators"]').value,'','closing the drawer restores applied filter markup');e.c.dom.window.close();
}
{
 const e=filterPainter(source),markup=filterEditorMarkup(),prototype=e.c.dom.window.Element.prototype,inner=Object.getOwnPropertyDescriptor(prototype,'innerHTML');
 let parses=0;
 Object.defineProperty(prototype,'innerHTML',{...inner,set(value){if(this.tagName==='TEMPLATE')parses++;return inner.set.call(this,value);}});
 e.paint(markup);
 const root=e.host.firstElementChild,editor=e.host.querySelector('#hotel-query');
 e.paint(markup);assert.equal(parses,1,'equal generated markup reuses its detached template');assert.equal(e.host.firstElementChild,root);
 editor.focus();editor.value='Рик';editor.setSelectionRange(1,2);e.paint(markup);
 assert.equal(parses,1);assert.equal(e.host.querySelector('#hotel-query'),editor);assert.equal(editor.value,'Рик');assert.equal(editor.selectionStart,1);
 assert(!e.c.filterRootBindings.get(e.host).template.content.contains(editor),'the retained template remains detached from editors');
 editor.blur();e.host.querySelector('h4').textContent='Нарушено';e.paint(markup);
 assert.equal(parses,1,'repair reuses the same generated template');assert.equal(e.host.querySelector('h4').textContent,'Название');
 e.paint(markup.replace('<small>1</small>','<small>2</small>'));assert.equal(parses,2,'a changed count parses exactly once');
 assert.equal(e.host.querySelector('small').textContent,'2');e.c.dom.window.close();
}
console.log('PASS filter root reconciliation: unchanged roots/descendants retained; changed, disturbed and extra roots repaired; active query/facet/budget focus, value and caret restored; supplier/lead HTTP0');

// Exercise the real factory, including its listeners and host input boundary.
// A retained component must observe replacement inventories and draft models.
{
 const c=environment('<aside id="filter-panel"><div class="filter-top"><h3>Фильтры</h3><button id="filter-detail-back"></button></div><select id="filter-section-jump"></select><div id="filters"></div></aside><span id="beach-chip"></span><span id="family-chip"></span>');
 const filters={q:'',min:0,max:null,stars:[],meals:[],resorts:[],operators:[],amenities:[],rating:false};
 Object.assign(c,{window:{},MutationObserver:c.dom.window.MutationObserver,state:{search:{country:'4'},hasSearched:true},data:{scenario:'fixture'},hotels:[{country:'4',stars:2}],filterDraft:null,innerWidth:390,
  editingFilterModel:()=>c.filterDraft||{filters},currentFilterBudgetEdit:()=>null,readBudgetFields:()=>({valid:true}),budgetLabel:()=> 'Без лимита',countMatchingHotels:()=>1,countFacetOptions:(model,group,values)=>new Map(values.map(value=>[value,1])),amenityNames:new Map(),searchKey:()=> 'scope',budgetScale:()=>100000,mealNames:{},ratingValue:()=>null,hotelPlaces:()=>[],operators:Array.from({length:8},(_,i)=>'Оператор '+i),syncFilterResetState:()=>{},showFilterBudgetValidity:()=>{}});
 Object.assign(c,{mealFilterLabel,mealNames:{'On Request':'On Request'}});
 context(c);vm.runInContext(functions(appSource,['compareMealLabels','filterChipData']),c);vm.runInContext(panelSource,c);const panel=c.window.AnyTourFilterPanelV1.create(c);
 c.countFacetOptions=(model,group,values,selection)=>{if(selection)selection.count=model.filters.q?0:1;return new Map(values.map(value=>[value,1]));};
 assert.equal(panel.renderFilters(),undefined,'desktop render does not calculate a draft count');assert.deepEqual(c.$$('.star-options button').map(b=>b.dataset.value),['0','2','3','4','5']);
 c.hotels.push({country:'4',stars:0});panel.renderFilters();
 const categoryValues=()=>c.$$('.star-options button').map(b=>b.dataset.value);
 assert.deepEqual(categoryValues(),['0','2','3','4','5','unrated']);
 assert.equal(c.$('.star-options [data-value="0"]').textContent,'Любая');
 assert.match(c.$('.star-options [data-value="unrated"]').getAttribute('aria-label'),/^Без категории — 1 /);
 filters.stars=[0,2];panel.updateFacetCounts();
 assert.deepEqual(c.$$('.star-options [aria-pressed=true]').map(b=>b.dataset.value),['2','unrated']);
 assert.equal(c.filterChipData({filters:{...filters,flight:[]}})[0].label,'Без категории');
 filters.stars=[];
 assert.equal(c.$('.filter-meals [value="On Request"]+span').textContent,'Питание уточняется');
 const [chip]=c.filterChipData({filters:{...filters,meals:['On Request'],flight:[]}});
 assert.equal(chip.value,'On Request');
 assert.equal(chip.label,'Питание уточняется');
 c.hotels=[{country:'4',stars:5}];panel.renderFilters();assert.deepEqual(c.$$('.star-options button').map(b=>b.dataset.value),['0','3','4','5'],'replacement hotel inventory is read by the retained owner');
 c.filterDraft={filters:{...filters,q:'Новый запрос',stars:[5]}};assert.equal(panel.renderFilters(),0,'the rendered draft returns the selected count from the grouped canonical pass');assert.equal(c.$('#hotel-query').value,'Новый запрос','replacement draft reaches presentation');
 const input=c.$('[data-facet-search="operators"]');input.value='Оператор 7';input.dispatchEvent(new c.dom.window.Event('input',{bubbles:true}));assert.equal(panel.facetQueries.get('operators'),'Оператор 7','real owner input listener records the query');
 assert.equal(c.$$('.facet-options .check-row:not([hidden])').length,1,'real owner input listener updates visible rows');
 assert(c.$('.star-options').closest('.filter-group').classList.contains('core-filter-group'),'approved core stars stay open');const heading=c.$('.filter-operator-group').querySelector('h4');panel.jumpToFilterSection(heading.id);assert(panel.expandedFilterSections.has('Туроператор'),'current narrow viewport expands the jumped group');
 panel.setFilterSectionOpen(heading.closest('.filter-group'),false);c.innerWidth=1280;panel.jumpToFilterSection(heading.id);assert(!panel.expandedFilterSections.has('Туроператор'),'replacement wide viewport is read at navigation time');
 c.filterDraft=null;panel.renderFilters();assert.equal(c.$('#hotel-query').value,'','closing the draft restores the applied model');c.dom.window.close();
 assert(!appSource.includes('function paintFilters(')&&!appSource.includes('function renderFilters('),'presentation has one owner');
 console.log('PASS real filter factory: replacement hotel/draft/viewport inputs, delegated facet query and applied-model restore; supplier/lead HTTP0');
}

// A normal mobile recovery click must replace the leased query/budget editor,
// not just the preview model: Apply reads these actual controls again.
for(const action of ['recover-filters','reset'])for(const editor of ['#max-price','#hotel-query']){
 const c=environment('<aside id="filter-panel"><div class="filter-top"><h3>Фильтры</h3><button id="filter-detail-back"></button></div><select id="filter-section-jump"></select><div id="filters"></div><button id="apply-filters"></button></aside><span id="beach-chip"></span><span id="family-chip"></span>');
 const filters={q:'Azure',min:0,max:185000,stars:[],meals:['Всё включено'],resorts:[],operators:[],amenities:[],rating:false};
 const reset=action==='reset',chosen={filters:reset?{...filters,q:'',max:null,meals:[]}: {...filters,q:editor==='#hotel-query'?'':filters.q,max:187000},onlyFavorites:false,selectedDate:reset?null:'2026-10-01'};
 Object.assign(c,{window:{},MutationObserver:c.dom.window.MutationObserver,state:{search:{country:'4'},hasSearched:true},data:{scenario:'fixture'},hotels:[{country:'4',stars:5}],filterDraft:{filters:{...filters},onlyFavorites:false,selectedDate:'2026-10-01'},innerWidth:430,filterBudgetEdit:null,
  editingFilterModel:()=>c.filterDraft,readBudgetFields:(low,high)=>({valid:true,min:Number(low.value)||0,max:high.value===''?null:Number(high.value)}),budgetLabel:f=>'До '+f.max,countMatchingHotels:m=>m.filters.max===null||m.filters.max>=186400?1:0,countFacetOptions:(model,group,values)=>new Map(values.map(value=>[value,1])),amenityNames:new Map(),searchKey:()=> 'scope',budgetScale:()=>200000,mealNames:{'Всё включено':1},ratingValue:()=>null,hotelPlaces:()=>[],operators:[],syncFilterResetState:()=>{},showFilterBudgetValidity:()=>{},structuredClone,defaultFilters:()=>({...filters,q:'',max:null,meals:[]}),drawerSuggestions:[{model:chosen}],rememberUIRoute:()=>{},emptySuggestions:[]});
 context(c);vm.runInContext(functions(appSource,['compareMealLabels','currentFilterBudgetEdit','syncBudgetControls','handleResultFilterAction']),c);vm.runInContext(panelSource,c);
 const panel=c.window.AnyTourFilterPanelV1.create({...c,getFilterDraft:()=>c.filterDraft,getHotels:()=>c.hotels,getViewportWidth:()=>430});
 c.filterEdited=()=>panel.renderFilters();panel.renderFilters();
 const leased=c.$(editor);leased.focus();c.$('#apply-filters').focus();
 c.handleResultFilterAction(action,{dataset:{source:'drawer',value:'0'},closest:()=>c.$('#filter-panel')});
 assert.equal(c.$('#max-price').value,reset?'':'187000','recovery budget must reach the real editor before Apply');
 assert.equal(c.$('#hotel-query').value,chosen.filters.q,'explicit recovery query must replace a leased previous query');
 assert.equal(c.$('#hotel-query').value===''||c.$('#hotel-query').value==='Azure',true);
 const appliedBudget=c.readBudgetFields(c.$('#min-price'),c.$('#max-price'));
 assert.equal(appliedBudget.max,reset?null:187000,'Apply must not reinstate the pre-recovery budget');
 assert.equal(c.countMatchingHotels({...c.filterDraft,filters:{...c.filterDraft.filters,...appliedBudget}}),1,'the announced recovered hotel survives Apply');
 assert.deepEqual(Array.from(c.filterDraft.filters.meals),reset?[]:['Всё включено'],'reset clears meals; targeted recovery retains them');
 assert.equal(c.filterDraft.selectedDate,reset?null:'2026-10-01','reset clears date facet; targeted recovery retains it');
 c.dom.window.close();
}
console.log('PASS explicit mobile recovery: real retained filter owner/action synchronizes budget/query before Apply; meal/date preserved; supplier/lead HTTP0');

// Blurring a budget editor emits change before the target receives click.
// A repeated preview must keep unchanged recovery/chip buttons connected.
{
 const c=environment('<div id="drawer-context"></div><div id="drawer-selected"></div><div id="drawer-recovery"></div><div id="filter-preview-count"></div><input id="hotel-query" value="Azure"><input id="min-price"><input id="max-price" value="185000"><input id="price-range" type="range" max="200000"><button id="apply-filters"></button>');
 const model={filters:{q:'Azure',min:0,max:185000,meals:['Всё включено']}};
 Object.assign(c,{MutationObserver:c.dom.window.MutationObserver,generatedRootBindings:new WeakMap(),filterDraft:model,state:{search:{country:'4'},hasSearched:true,onlyFavorites:false},countryNames:{4:'Турция'},countMatchingHotels:m=>m.filters.max>=186400?1:0,filterChipData:()=>[{key:'price',value:'',label:'До 185 000 ₽'}],syncFilterResetState:()=>{},departureScopeText:()=> 'Москва',durationText:()=> '7 ночей',guestsText:()=> '2A+[0,8]',recoverySuggestions:()=>[{key:'budget',title:'Бюджет до 187 000 ₽',count:1,model:{...model,filters:{...model.filters,max:187000}}}],responseFor:()=>({phase:'complete'}),readBudgetFields:(low,high)=>({valid:true,min:Number(low.value)||0,max:high.value===''?null:Number(high.value)}),showFilterBudgetValidity:()=>{},searchEditSession:null,filterBudgetEdit:null,editingFilterModel:()=>c.filterDraft,budgetScale:()=>200000,budgetLabel:f=>'До '+f.max,searchKey:()=> 'scope',syncFilterSections:()=>{},rememberUIRoute:()=>{},structuredClone});
 context(c);vm.runInContext(functions(appSource,['parseGeneratedRoot','paintGeneratedRoots','recoveryIntro','recoveryHTML','searchDeliveryIncomplete','onlyProfileOmissions','profileCheckControl','nameSearchRecovery','canRefineAvailableHotels','updateDrawerPreview','editFilterBudget','syncBudgetControls','handleResultFilterChange','handleResultFilterAction']),c);
 c.updateDrawerPreview();const recovery=c.$('[data-action="recover-filters"]'),chip=c.$('[data-action="remove-draft-filter"]');
 c.filterEdited=()=>c.updateDrawerPreview();
 c.$('#max-price').addEventListener('change',()=>c.handleResultFilterChange(c.$('#max-price')));
 c.$('#max-price').dispatchEvent(new c.dom.window.Event('change',{bubbles:true}));
 assert.equal(c.$('[data-action="recover-filters"]'),recovery,'budget blur must not remove the ordinary recovery click target');
 assert.equal(c.$('[data-action="remove-draft-filter"]'),chip,'budget blur must not remove an unchanged filter-chip click target');
 c.document.addEventListener('click',e=>{const target=e.target.closest('[data-action]');if(target)c.handleResultFilterAction(target.dataset.action,target);});
 recovery.dispatchEvent(new c.dom.window.MouseEvent('click',{bubbles:true}));
 assert.equal(c.$('#max-price').value,'187000','the original connected button reaches recovery and its authoritative budget');
 assert.equal(c.readBudgetFields(c.$('#min-price'),c.$('#max-price')).max,187000,'Apply reads the clicked recovered budget');
 assert.equal(c.$('[data-action="recover-filters"]'),null,'changed model removes obsolete recovery actions');
 c.dom.window.close();
 console.log('PASS drawer preview change: unchanged ordinary click targets retained; obsolete recovery removed');
}
// Failed source delivery is unknown availability, even when the lifecycle has
// settled as complete. Exercise the actual results/drawer owners, not a copy.
{
 const c=environment('<div id="filter-preview-count"></div><div id="drawer-context"></div><div id="drawer-selected"></div><div id="drawer-recovery"></div><button id="apply-filters"></button><input id="min-price"><input id="max-price">'),model={filters:{hotelId:0,hotelIds:[4234,684],meals:['Всё включено']},selectedDate:null};
 let response={phase:'complete',pending:false,providers:{tourvisor:'error',anex:'error'},sources:{tourvisor:{status:'error'},anex:{status:'error'}}},recoveryCalls=0;
 Object.assign(c,{state:{search:{country:'4'},hasSearched:true,onlyFavorites:false},data:{preview:false},filterDraft:model,searchEditSession:null,emptySuggestions:[],drawerSuggestions:[],generatedRootBindings:new WeakMap(),countryNames:{4:'Турция'},responseFor:()=>response,appliedFilterModel:()=>model,filterChipData:()=>[],destinationIds:model=>model.hotelIds||[],countMatchingHotels:()=>0,syncFilterResetState:()=>{},departureScopeText:()=> 'Москва',durationText:()=> '7 ночей',guestsText:()=> '2 взрослых',recoverySuggestions:()=>{recoveryCalls++;return [];},emptyCalendarContext:()=>'<strong>Сохранённая цена 93 562 ₽</strong>',readBudgetFields:()=>({min:0,max:null}),showFilterBudgetValidity:()=>{}});
 c.MutationObserver=c.dom.window.MutationObserver;
 context(c);vm.runInContext(functions(appSource,['parseGeneratedRoot','paintGeneratedRoots','recoveryIntro','recoveryHTML','searchDeliveryIncomplete','onlyProfileOmissions','profileCheckControl','nameSearchRecovery','canRefineAvailableHotels','resultDeliveryState','emptyResultsHTML','updateDrawerPreview']),c);
 const scalarCount=c.countMatchingHotels;
 c.countMatchingHotels=()=>{throw Error('shared zero must not run a second count');};
 for(const providers of [{tourvisor:'error',anex:'error'},{tourvisor:'complete',anex:'error'},{tourvisor:'complete',anex:'partial'},{tourvisor:'complete',anex:'unknown'}]){
  response={phase:'complete',pending:false,providers,sources:{}};
  const html=c.emptyResultsHTML();assert.doesNotMatch(html,/Попробуйте другие даты|Выбрать другие даты|Подходящих предложений пока нет|93 562/,'incomplete delivery never claims unavailable tours or advertises date recovery/calendar prices');
  if(Object.values(providers).includes('error'))assert.equal(html,'','one failed-delivery notice above the cards owns the retry action');
  else{assert.match(html,/Отсутствие результатов пока не означает/);assert.match(html,/Даты, туристы и фильтры сохранены/);}
  c.updateDrawerPreview(0);assert.doesNotMatch(c.$('#filter-preview-count').textContent,/туров нет/);assert.equal(c.$('#drawer-recovery .recovery-choice'),null);assert.equal(c.$('#apply-filters').textContent,'Сохранить условия');
 }
 assert.equal(recoveryCalls,0,'failed/partial/unknown source data cannot justify changing correct conditions');
 for(const hotelProfiles of ['loading','unavailable']){
  response={phase:'complete',pending:false,providers:{tourvisor:'complete'},hotelProfiles};
  const html=c.emptyResultsHTML();
  assert.match(html,hotelProfiles==='loading'?/Загружаем данные отелей/:/Данные части отелей недоступны/);
  assert.doesNotMatch(html,/Подходящих предложений пока нет|Выбрать другие даты|Сбросить фильтры|93 562/);
  c.updateDrawerPreview(0);
  assert.equal(c.$('#filter-preview-count').textContent,hotelProfiles==='loading'?'Загружаем данные отелей':'Результат поиска пока не подтверждён');
  assert.equal(c.$('#drawer-recovery .recovery-choice'),null);
  assert.equal(c.$('#apply-filters').textContent,'Сохранить условия');
 }
 assert.equal(recoveryCalls,0,'Pending/unavailable profiles cannot justify modifying the applied filters');
 c.countMatchingHotels=scalarCount;
 response={phase:'complete',pending:false,providers:{tourvisor:'error',anex:'error'},sources:{},canContinue:true,retryRead:true};
 assert.equal(c.emptyResultsHTML(),'','search status owns the single retained read action when delivery fails');
 response={phase:'complete',pending:false,providers:{tourvisor:'complete',anex:'complete'},sources:{}};
 assert.match(c.emptyResultsHTML(),/Подходящих предложений пока нет/,'confirmed successful empty retains the existing date/filter recovery');
 c.updateDrawerPreview();assert.match(c.$('#filter-preview-count').textContent,/туров нет/);
 assert.equal(c.$('#drawer-recovery').children.length,0,'no recovery leaves no empty wrapper or prompt');
 // A missing profile must not prevent recovery among successfully read hotels.
 const savedRecovery={filterChipData:c.filterChipData,hotels:c.hotels,recoverySuggestions:c.recoverySuggestions};
 const completeResponse=response;
 const selected={key:'stars',label:'2 ★',value:'2'};
 c.filterChipData=()=>[selected];c.hotels=[{offers:[{total:72000}]}];
 c.recoverySuggestions=()=>[{key:'budget',title:'Бюджет до 72 000 ₽',count:1,model}];
 response={phase:'complete',pending:false,providers:{tourvisor:'complete',anex:'complete'},sources:{},hotelProfiles:'unavailable',excludedOfferCount:1};
 const recovered=c.emptyResultsHTML();
 assert.match(recovered,/Среди доступных туров нет совпадений/);
 assert.match(recovered,/data-recovery-key="budget"/);
 assert.match(recovered,/data-action="reset"/);
 assert.doesNotMatch(recovered,/Повторить поиск|Сохранённая цена/);
 c.updateDrawerPreview(0);
 assert.match(c.$('#filter-preview-count').textContent,/Среди доступных туров/);
 assert.equal(c.$('#apply-filters').dataset.action,'review-filter-recovery');
 assert.ok(c.$('#drawer-recovery [data-recovery-key="budget"]'));
 for(const patch of [{pending:true},{databaseError:true},{exactRefresh:true},{coverageGap:true},{retryRead:true},{providers:{tourvisor:'partial'}},{providers:{anex:'error'}},{excludedOfferCount:0},{excludedOfferCount:1.5}]){
  assert.equal(c.canRefineAvailableHotels({...response,...patch}),false);
 }
 c.hotels=[{offers:[]}];assert.equal(c.canRefineAvailableHotels(response),false);
 // A terminal catalogue omission can leave the entire result empty.
 // The compact status is then hidden and the empty card owns this action.
 const inactive=response;
 c.data.live=true;c.data.canRecheckMissingHotels=()=>true;
 c.offerCountText=n=>n+(n===1?' тур':' туров');
 const only=c.emptyResultsHTML();
 assert.equal((only.match(/data-action="recheck-hotels"/g)||[]).length,1);
 assert.match(only,/До применения фильтров — 1 тур/);
 assert.doesNotMatch(only,/retry-search|reset|93 562|Подходящих предложений пока нет/);
 c.hotels=[{offers:[{}]}];assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels/,'local filter suggestions stay first');
 const validateBudget=c.showFilterBudgetValidity;
 c.showFilterBudgetValidity=()=>{c.$('#apply-filters').disabled=false;};
 // A name filter can hide the very status that offered the missing-profile check.
 for(const query of ['NEOS','BABA BEACH CLUB']){
  model.filters.q=query;response={...inactive,excludedOfferCount:query==='NEOS'?1:20};
  const html=c.emptyResultsHTML();
  assert.equal((html.match(/data-action="recheck-hotels"/g)||[]).length,1);
  assert.match(html,/В общей выдаче (1 тур без данных об отеле|20 туров без данных об отелях)/);
  assert.match(html,/data-recovery-key="budget"/);
  assert.doesNotMatch(html,/retry-search/);
  c.updateDrawerPreview(0);
  assert.equal(c.$('#apply-filters').dataset.action,'recheck-hotels');
  response.profileCheck='loading';c.data.canRecheckMissingHotels=()=>false;
  c.updateDrawerPreview(0);
  assert(c.$('#apply-filters').disabled);
  response.profileCheck='unchanged';c.updateDrawerPreview(0);
  assert.match(c.$('#drawer-recovery').textContent,/Проверили ещё раз/);
  assert.equal(c.$('#apply-filters').dataset.action,'edit-hotel-query');
  assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels|retry-search/);
  assert.equal(model.filters.q,query);
  c.data.canRecheckMissingHotels=()=>true;
 }
 response=inactive;c.updateDrawerPreview(1);assert(!c.$('#drawer-recovery').children.length);
 model.filters.q=' ';assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels/);
 delete model.filters.q;c.showFilterBudgetValidity=validateBudget;
 c.hotels=[];c.filterChipData=()=>[];
 response={...inactive,excludedOfferCount:17};
 assert.match(c.emptyResultsHTML(),/Проверить данные отелей/);
 response.profileCheck='loading';c.data.canRecheckMissingHotels=()=>false;
 assert.match(c.emptyResultsHTML(),/disabled aria-busy="true"/);
 for(const check of ['unchanged','failed','updated']){
  response.profileCheck=check;
  assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels/);
  assert.match(c.emptyResultsHTML(),/Повторить поиск/);
 }
 response=inactive;assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels/);
 c.data.canRecheckMissingHotels=()=>true;
 for(const patch of [{hotelProfiles:'loading'},{pending:true},{databaseError:true},{exactRefresh:true},{coverageGap:true},{retryRead:true},{providers:{tourvisor:'partial'}},{providers:{anex:'error'}},{excludedOfferCount:0},{excludedOfferCount:1.5}]){
  response={...inactive,...patch};assert.doesNotMatch(c.emptyResultsHTML(),/recheck-hotels/);
 }
 delete c.data.live;delete c.data.canRecheckMissingHotels;delete c.offerCountText;
 Object.assign(c,savedRecovery);response=completeResponse;
 console.log('PASS failed-source zero results: criteria retained, no false availability/calendar/date recovery; successful empty preserved');

 // Compare the choices a visitor sees on the results page and in the filter drawer.
 c.structuredClone=structuredClone;
 c.defaultFilters=()=>({max:null,meals:[],operators:[]});
 c.rangeText=()=>'1–7 октября';
 vm.runInContext(functions(appSource,['recoverySuggestions']),c);
 const recoveryViews=()=>{
  const results=c.document.createElement('section');
  results.innerHTML=c.emptyResultsHTML();
  c.updateDrawerPreview();
  return [results,c.$('#drawer-recovery')];
 };
 const sharedHint='Измените одно условие. Остальные сохранятся.';
 model.filters={max:null,meals:['Всё включено'],operators:['Демо-оператор']};
 c.countMatchingHotelGroups=models=>models.map(m=>m.filters.meals.length?2:4);
 for(const view of recoveryViews()){
  assert.equal(view.textContent.split(sharedHint).length-1,1,'one shared hint for the ordinary alternatives');
  const choices=[...view.querySelectorAll('.recovery-choice')];
  assert.deepEqual(choices.map(button=>button.querySelector('strong').textContent),['Любое питание','Любой туроператор']);
  assert.deepEqual(choices.map(button=>button.querySelector('.recovery-count').firstChild.textContent.trim()),[c.hotelCountText(4),c.hotelCountText(2)]);
  assert.equal(view.querySelector('.recovery-choice small'),null);
 }
 const assertSpecialChoice=(view,key,description)=>{
  assert.equal(view.querySelectorAll('.recovery-choice').length,1);
  assert.equal(view.querySelector('[data-recovery-key="'+key+'"] small').textContent,description);
  assert.equal(view.textContent.includes(sharedHint),false);
 };
 c.countMatchingHotelGroups=models=>models.map(m=>!m.filters.meals.length&&!m.filters.operators.length?4:0);
 for(const view of recoveryViews())assertSpecialChoice(view,'reset','Город, страна, диапазон дат и туристы сохранятся');
 model.filters=c.defaultFilters();
 model.selectedDate='2026-10-02';
 for(const view of recoveryViews())assertSpecialChoice(view,'date','В пределах выбранного диапазона вылета');
 console.log('PASS recovery copy: shared hint, hotel counts and distinct date/reset consequences in results and drawer');
 c.dom.window.close();
}
