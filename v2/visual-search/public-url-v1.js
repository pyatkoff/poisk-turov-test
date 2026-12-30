'use strict';
// Pure public-link compatibility. The future production entry must call this
// explicitly for the legacy namespace with its loaded departure/country catalog.
// Loading this file does not navigate, rewrite history, fetch or start a search.
(function(root){
 const aliases={from:['date_from','dateFrom'],to:['date_till','dateTo'],minNights:['days_from','daysFrom'],maxNights:['days_till','daysTill'],adults:['count_people']};
 const attribution=['yclid','utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
 const unsupported=['arrival','region','subregion','hotel','operator','hotel_type','stars','rating','food','price_from','price_till','onlyDirect','only_direct','onlyCharter','only_charter','hotel_service[]','hotel_service'];
 // from/country are shared; legacy hotel/stars/rating remain explicit unresolved filters above.
 const nextKeys=['origin','scenario','to','minNights','maxNights','adults','ages','date','searched','favorites','hotels','resorts','meals','operators','flight','amenities','amenityLabels','beach','family','spa','q','min','max','sort'];
 const known=new Set(['from','country','resortName','child_count','child_age[]','child_age',...Object.values(aliases).flat(),...unsupported,...attribution]);
 const shared=new Set(['from','country','hotel','stars','rating']);
 const modern=new Set([...nextKeys,...shared,...attribution]);
 const value=(p,keys)=>{for(const key of keys){const v=p.get(key);if(v!==null&&v!=='')return v;}return '';};
 const positive=v=>/^[1-9]\d*$/.test(v)&&Number.isSafeInteger(Number(v));
 const fail=(code,fields)=>Object.freeze({ok:false,code,fields:Object.freeze(fields)});
 function inspect(query){
  const input=new URLSearchParams(query),keys=[...new Set([...input.keys()])];
  const next=nextKeys.filter(key=>input.has(key));
  const legacy=keys.filter(key=>known.has(key)&&!shared.has(key)&&!attribution.includes(key));
  const nativeDeparture=input.has('from')&&/^[1-9]\d*$/.test(input.get('from')||'');
  if(next.length&&(legacy.length||nativeDeparture))return fail('mixed_namespace',[...legacy,...(nativeDeparture?['from']:[])]);
  const namespace=next.length?'next':keys.some(key=>!attribution.includes(key)&&input.getAll(key).some(v=>v!==''))?'legacy':'empty';
  const allowed=namespace==='next'?modern:known;
  const unknown=keys.filter(key=>!allowed.has(key)&&input.getAll(key).some(v=>v!==''));
  if(unknown.length)return fail('unknown_parameters',unknown);
  return Object.freeze({ok:true,namespace});
 }
 // Only a whole-country search with the default departure can reuse the
 // form snapshot. Filters outside this list need the complete dictionaries.
 function formHandoff(input){
  if(input.get('scenario')!=='live'||input.get('searched')!=='1'||input.get('origin')!=='Москва'
    ||!/^\d{4}-\d\d-\d\d$/.test(input.get('from'))||!/^\d{4}-\d\d-\d\d$/.test(input.get('to'))
    ||!positive(input.get('country')))return false;
  const keys=['scenario','origin','country','from','to','minNights','maxNights','adults','ages','searched','stars','min','max',...attribution];
  return [...input.keys()].every(k=>keys.includes(k)&&input.getAll(k).length===1);
 }
 // Start before the data adapter only for complete, current form values.
 // Partial or edited URLs still follow normal restoration and error handling.
 function completeForm(input,today){
  const inspection=inspect(input);
  if(!inspection.ok||inspection.namespace!=='next'||!formHandoff(input))return false;
  const first=Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()+1),day=86400000;
  const from=Date.parse(input.get('from')),to=Date.parse(input.get('to'));
  if(!(from>=first&&from<=to&&to<=first+180*day&&to-from<=21*day)
     ||new Date(from).toISOString().slice(0,10)!==input.get('from')||new Date(to).toISOString().slice(0,10)!==input.get('to'))return false;
  const low=input.get('minNights'),high=input.get('maxNights');
  if(!positive(low)||!positive(high)||+high>28||+low>+high||high-low>10||!/^[1-6]$/.test(input.get('adults')))return false;
  const ages=input.get('ages');
  if(ages===null||ages!==''&&!/^(?:[0-9]|1[0-7])(?:,(?:[0-9]|1[0-7])){0,2}$/.test(ages))return false;
  if(input.has('stars')){
   const stars=input.get('stars').split('|');
   if(stars.some(s=>s!=='unrated'&&!/^[1-5]$/.test(s))||new Set(stars).size!==stars.length)return false;
  }
  for(const key of ['min','max'])if(input.has(key)&&input.get(key)!=='0'&&!positive(input.get(key)))return false;
  return !input.has('max')||Number(input.get('min'))<=Number(input.get('max'));
 }
 function fromLegacy(query,catalog){
  const input=new URLSearchParams(query),output=new URLSearchParams();
  const modern=nextKeys.filter(key=>input.has(key));if(modern.length)return fail('next_namespace',modern);
  // Only the complete messenger handoff defines stars as a minimum and food as a wizard choice.
  const resort=input.has('resortName');
  const restricted=unsupported.filter(key=>!(resort&&(key==='stars'||key==='food'))&&input.getAll(key).some(v=>v!==''));
  if(restricted.length)return fail('unresolved_filters',restricted);
  if(resort){
   const required=['from','country','dateFrom','dateTo','daysFrom','daysTill','count_people','resortName'];
   const allowed=new Set([...required,'child_count','child_age[]','stars','food',...attribution]);
   if(required.some(k=>!input.get(k))||[...input.keys()].some(k=>!allowed.has(k)||k!=='child_age[]'&&input.getAll(k).length!==1)
      ||!/^[\p{L} -]{1,64}$/u.test(input.get('resortName'))||!input.get('resortName').trim()
      ||input.has('child_age[]')&&!input.get('child_count'))return fail('resort_link_invalid',['resortName']);
   if(input.has('stars')){
    const min=input.get('stars');
    if(!/^[1-5]$/.test(min))return fail('unresolved_filters',['stars']);
    if(min!=='1')output.set('stars',[2,3,4,5].filter(n=>n>=Number(min)).join('|'));
   }
   if(input.has('food')){
    const meal=new Map([['3','BB'],['4','HB'],['5','FB'],['7','AI'],['999','']]).get(input.get('food'));
    if(meal===undefined)return fail('unresolved_filters',['food']);
    if(meal)output.set('meals',meal);
   }
  }
  const unknown=[...new Set([...input].filter(([key,v])=>v!==''&&!known.has(key)).map(([key])=>key))];if(unknown.length)return fail('unknown_parameters',unknown);
  if(!catalog||!Array.isArray(catalog.departures)||!Array.isArray(catalog.countries)||typeof catalog.text!=='function')return fail('catalog_required',[]);
  if(input.has('from')){
   const id=input.get('from'),rows=positive(id)?catalog.departures.filter(row=>String(row.id)===id):[];
   if(rows.length!==1||!catalog.text(rows[0]))return fail('departure_unmapped',['from']);
   const origin=catalog.text(rows[0]);
   if(catalog.origin!==origin)return fail('departure_catalog_required',['from']);
   output.set('origin',origin);
  }
  if(input.has('country')){
   const id=input.get('country'),rows=positive(id)?catalog.countries.filter(row=>Array.isArray(row.tourvisorIds)&&row.tourvisorIds.map(String).includes(id)):[];
   if(rows.length!==1||!positive(String(rows[0].id))||rows[0].tourvisorIds.length!==1)return fail('country_unmapped',['country']);
   output.set('country',String(rows[0].id));
  }
  for(const [key,names] of Object.entries(aliases)){const v=value(input,names);if(v!=='')output.set(key,v);}
  if(output.has('from')||output.has('to')){
   const valid=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
   const from=output.get('from'),to=output.get('to');
   if(!valid(from)||!valid(to)||to<from||(Date.parse(to)-Date.parse(from))/86400000>21)return fail('dates_invalid',['dateFrom','dateTo']);
   if(!valid(catalog.startDay)||!valid(catalog.endDay))return fail('date_bounds_required',[]);
   if(from<catalog.startDay||to>catalog.endDay)return fail('dates_outside_next_window',['dateFrom','dateTo']);
  }
  for(const key of ['minNights','maxNights'])if(output.has(key)&&(!positive(output.get(key))||Number(output.get(key))>28))return fail('nights_invalid',[key]);
  if(output.has('minNights')!==output.has('maxNights'))return fail('nights_incomplete',['daysFrom','daysTill']);
  if(output.has('minNights')){const low=Number(output.get('minNights')),high=Number(output.get('maxNights'));if(high<low||high-low>10)return fail('nights_invalid',['daysFrom','daysTill']);}
  if(output.has('adults')&&!/^[1-6]$/.test(output.get('adults')))return fail('party_invalid',['count_people']);
  const rawAges=input.getAll('child_age[]').concat(input.getAll('child_age')),count=value(input,['child_count']);
  if(rawAges.length||count!==''){
   if(count!==''&&!/^[0-3]$/.test(count)||rawAges.length>3||count!==''&&Number(count)!==rawAges.length)return fail('party_incomplete',['child_count','child_age[]']);
   if(rawAges.some(age=>!/^\d+$/.test(age.trim())||Number(age)>17))return fail('party_invalid',['child_age[]']);
   output.set('ages',rawAges.map(age=>String(Number(age))).join(','));
  }
  if(resort){
   const country=output.get('country');
   if(!Array.isArray(catalog.resortRows))return Object.freeze({...fail('resort_catalog_required',['resortName']),country});
   const normalize=name=>name.trim().toLowerCase().replace(/ё/g,'е').replace(/^(?:о\.\s*|остров\s+)/u,'').replace(/[-\s]+/g,' ');
   const name=normalize(input.get('resortName'));
   const rows=catalog.resortRows.filter(row=>String(row.country)===country&&typeof row.name==='string'&&normalize(row.name)===name);
   if(!name||rows.length!==1||rows[0].name.includes('|')||!['region','subregion'].includes(rows[0].kind)
     ||!Array.isArray(rows[0].tourvisorIds)||rows[0].tourvisorIds.length!==1||!positive(String(rows[0].tourvisorIds[0])))
    return fail('resort_unmapped',['resortName']);
   output.set('resorts',rows[0].name);
   if(!output.has('ages'))output.set('ages','');
  }
  for(const key of attribution)if(input.has(key))output.set(key,input.get(key));
  // Match the old hydrateUrlState decision; this flag alone performs no request.
  const explicit=['date_from','dateFrom','date_till','dateTo','days_from','daysFrom','days_till','daysTill','hotel'];
  const autoSearch=input.has('from')&&input.has('country')&&explicit.some(key=>input.has(key));
  return Object.freeze({ok:true,query:output.toString(),autoSearch});
 }
 root.AnyTourPublicSearchURLV1=Object.freeze({fromLegacy,inspect,formHandoff,completeForm});
})(typeof window==='undefined'?globalThis:window);
