'use strict';
// Readable owners remain in v2. Only the isolated artifact/browser fixture gets
// these derived assets. Shared graphs use exact printing. The optional LIVE
// homepage variant also eliminates its statically unreachable results path.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),zlib=require('node:zlib');
const terser=require('terser');
const {parsed}=require('./compact.cjs');
const {printCSS,compactHomeCSS,compactFormDeclarations}=require('./compact-css.cjs');
const {verify:verifyLeadRuntime}=require('./lead-runtime.cjs');
const cssTree=require('css-tree');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
function syntax(node,rename=false,context=''){
 if(Array.isArray(node))return node.filter(n=>n?.type!=='EmptyStatement').map(n=>syntax(n,rename,context));
 if(!node||typeof node!=='object')return node;
 const result={};
 for(const[k,v]of Object.entries(node)){
  // Property spelling/shorthand is presentation; retain the exact public key.
  if(node.type==='Property'&&!node.computed&&k==='key'){
   result[k]={type:'Literal',value:String(v.type==='Identifier'?v.name:v.value)};continue;
  }
  if(node.type==='Property'&&k==='shorthand'&&node.key?.name!=='__proto__'){result[k]=false;continue;}
  if(rename&&node.type==='Identifier'&&k==='name'&&context!=='member-key')continue;
  // Untagged templates observe cooked text. Tagged templates also observe raw.
  if(node.type==='TemplateElement'&&k==='value'&&context!=='tagged'){result[k]={cooked:v.cooked};continue;}
  const next=node.type==='TemplateLiteral'?context:
   node.type==='TaggedTemplateExpression'&&k==='quasi'?'tagged':
   (node.type==='MemberExpression'&&!node.computed&&k==='property')?'member-key':
   /^(?:LabeledStatement|BreakStatement|ContinueStatement)$/.test(node.type)&&k==='label'?'label':node.type;
  result[k]=syntax(v,rename,next);
 }return result;
}
// These local callback identities are used only by the two form bundles.
// Neither the DOM listeners, picker helpers nor the internal renderer use
// Function.name. Terser leaves object keys and public module names intact.
// Keep the full controller, deferred modules and diagnostic names unchanged.
const formCallbacks=['syncDestinationViewport','rememberUIRoute','normalizeSearch',
 'hotelCountText','countMatchingHotels','paintGeneratedRoots','appendGeneratedRoots',
 'compareMealLabels','currentFilterBudgetEdit','showFilterBudgetValidity','readBudgetFields','budgetLabel',
 // Calendar mapping, scrolling and private helpers passed positionally
 // to the result factory. No property or factory argument is renamed.
 'monthFrame','scheduleHotelNavigation','operatorLabel','recoveredCover',
 'hotelOffers','matchingHotelPlan','countFacetOptions'];
// Only direct-call-only declarations inside one private, anonymous IIFE
// may lose their diagnostic name. Any escape/inspection/shadow or dynamic
// lookup keeps the name; the default compiler still retains every name.
function privateFunctionBindings(tree,{preserveFunctions=[]}={}){
 const wrappers=tree.body.filter(n=>n.type==='ExpressionStatement'&&n.expression.type==='CallExpression'&&['FunctionExpression','ArrowFunctionExpression'].includes(n.expression.callee.type));
 if(wrappers.length!==1)return [];
 const call=wrappers[0].expression;
 if(call.callee.params.some(param=>param.type!=='Identifier')||call.callee.id||call.callee.body.type!=='BlockStatement')return [];
 const declarations=new Map(call.callee.body.body.filter(n=>n.type==='FunctionDeclaration').map(n=>[n.id.name,n]));
 // Include private const arrow bindings only under the same no-escape,
 // no-shadowing and no-introspection gate as function declarations.
 for(const node of call.callee.body.body){
  if(node.type!=='VariableDeclaration'||node.kind!=='const')continue;
  for(const binding of node.declarations){
   if(binding.id.type==='Identifier'&&binding.init?.type==='ArrowFunctionExpression')declarations.set(binding.id.name,binding);
  }
 }
 const candidates=new Set(declarations.keys()),called=new Set();let dynamic=false;
 function visit(node,parent,key){
  if(!node||typeof node!=='object')return;
  if(node.type==='WithStatement'||node.type==='Identifier'&&['eval','Function'].includes(node.name))dynamic=true;
  if(node.type==='MemberExpression'){
   const property=node.computed?node.property.value:node.property.name;
   if(['eval','Function','caller','callee','stack','prepareStackTrace','constructor'].includes(property))dynamic=true;
  }
  if(node.type==='Identifier'&&candidates.has(node.name)&&node!==declarations.get(node.name).id){
   if(parent?.type==='CallExpression'&&key==='callee')called.add(node.name);
   else candidates.delete(node.name);
  }
  for(const[k,v]of Object.entries(node)){
   if(Array.isArray(v))v.forEach(child=>visit(child,node,k));
   else if(v&&typeof v==='object')visit(v,node,k);
  }
 }
 visit(tree);return dynamic?[]:[...candidates].filter(name=>called.has(name)&&!preserveFunctions.includes(name)).sort();
}
function retainedNames(privateNames){
 return privateNames.length?new RegExp('^(?!(?:'+privateNames.map(name=>name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')$)'):true;
}
// Join adjacent same-kind lexical declarations in one block. The
// block already owns every TDZ before its first initializer runs. Change
// only the separator; never cross comments, different blocks or statements.
function groupBlockConstants(code){
 const cuts=[];
 function inspect(node,collect){
  if(!node||typeof node!=='object')return;
  if(node.type==='BlockStatement'){
   const body=[];
   for(const statement of node.body){
    const previous=body.at(-1);
    if(statement.type==='VariableDeclaration'&&(statement.kind==='const'||statement.kind==='let')
       &&previous?.type===statement.type&&previous.kind===statement.kind){
     const start=previous.end-1,end=statement.declarations[0].start;
     if(collect&&/^;(?:const|let)\s*$/.test(code.slice(start,end)))cuts.push([start,end]);
     previous.declarations.push(...statement.declarations);
     if(collect)previous.end=statement.end;
    }else body.push(statement);
   }
   node.body=body;
  }
  for(const value of Object.values(node))inspect(value,collect);
 }
 const tree=require('acorn').parse(code,{ecmaVersion:2022});
 inspect(tree,true);
 if(!cuts.length)return code;
 let index=0,output='';
 for(const [start,end]of cuts.sort((a,b)=>a[0]-b[0])){
  assert(index<=start);
  output+=code.slice(index,start)+',';
  index=end;
 }
 output+=code.slice(index);
 const original=parsed(code).tree,combined=parsed(output).tree;
 inspect(original,false);inspect(combined,false);
 assert.deepEqual(combined,original,'joining block declarations changed executable syntax');
 return output;
}
async function compileAsset(code,{privateFunctions=false,preserveFunctions=[]}={}){
 const source=parsed(code),privateNames=privateFunctions?privateFunctionBindings(source.tree,{preserveFunctions}):[];
 const keepNames=retainedNames(privateNames);
 const exact=await terser.minify(code,{compress:false,mangle:false,keep_fnames:true,keep_classnames:true,
  format:{comments:'all',quote_style:3,keep_quoted_props:true,keep_numbers:true}});
 assert.deepEqual(syntax(parsed(exact.code).tree),syntax(source.tree),'Visual asset printing changed executable syntax');
 // Print {key} for {key:key}. Exclude prototype setters, including
 // escaped spellings, since {__proto__} creates an own property instead.
 const shorthand=!JSON.stringify(source.tree).includes('__proto__');
 const result=await terser.minify(code,{compress:false,mangle:{toplevel:false,eval:false,properties:false},keep_fnames:keepNames,keep_classnames:true,
  format:{shorthand,comments:/^!|@(?:license|preserve|cc_on)|copyright|source(?:mapping)?url/i,quote_style:0,keep_quoted_props:true,keep_numbers:true}});
 assert.deepEqual(syntax(parsed(result.code).tree,true),syntax(source.tree,true),'Visual asset renaming changed statement/literal/arithmetic/public key structure');
 const output=result.code+'\n';return {code:Buffer.byteLength(output)<Buffer.byteLength(code)?output:code,privateNames};
}
async function compile(code,options={}){
 return (await compileAsset(code,options)).code;
}
function inventory(root){
 const php=fs.readFileSync(path.join(root,'visual-search/entry-v1.php'),'utf8');
 const html=fs.readFileSync(path.join(root,'visual-search/index.html'),'utf8');
 function declaredArray(name){
  const matches=[...php.matchAll(new RegExp('\\$'+name+'\\s*=\\s*\\[([\\s\\S]*?)\\];','g'))];assert.equal(matches.length,1,'one explicit '+name+' declaration');
  const body=matches[0][1],values=[...body.matchAll(/'([^']+\.js)'/g)].map(m=>m[1]);
  assert(values.length&&!body.replace(/'[^']+\.js'/g,'').replace(/[\s,]/g,''),'static '+name+' declaration');return values;
 }
 const live=declaredArray('scripts'),publicBeforeApp=declaredArray('publicBeforeApp');
 assert.deepEqual(publicBeforeApp,['./public-url-v1.js','./public-bootstrap-v1.js','./public-analytics-v1.js'],'bounded public graph companions');
 assert.equal((php.match(/\$publicConfigScript = '\.\/public-config-v1\.js';/g)||[]).length,1,'public config owner');
 assert.equal((php.match(/\$publicAnalyticsScript = '\.\.\/analytics-v4\.js';/g)||[]).length,1,'existing analytics owner');
 const offline=[...html.matchAll(/<script src="([^"?]+\.js)"/g)].map(m=>m[1]);
 const ondemand=[...html.matchAll(/data-(?:offer-list|hotel-details|flight-picker)-src="([^"?]+\.js)"/g)].map(m=>m[1]);assert.equal(ondemand.length,3,'three explicit cold presentation owners');
 assert.equal(live[0],'../prototype-search/config.js');assert.equal(live[1],'../runtime-v3.js');assert.equal(live.at(-1),'./app.js');
 assert.equal(offline[0],'./fixture-data.js');assert.equal(offline.at(-1),'./app.js');
 const public_live=['./public-config-v1.js',live[1],'../analytics-v4.js',...live.slice(2,-1),...publicBeforeApp,'./app.js'];
 const public_review=['./public-config-v1.js',...offline.slice(0,-1),...publicBeforeApp.slice(0,2),'./app.js'];
 const graphs={live,offline,ondemand,public_live,public_review};
 for(const graph of Object.values(graphs)){
  assert.equal(new Set(graph).size,graph.length,'one script owner per graph');
  for(const src of graph)assert(/^\.\.?\/[\w./-]+\.js$/.test(src)&&!src.includes('/../'),'bounded visual script path');
 }
 return graphs;
}
// Keep visual CSS separate from the existing JS graph/size contract. Only these
// two visual stylesheets and the one canonical shared header owner receive
// printing. Only styles.css also uses the checked cascade reduction.
// The historical two-file entry remains readable;
// any other extra/reordered stylesheet still needs an explicit graph review.
const visualStyleOwners=['./styles.css','./mobile-controls-v1.css'];
const sharedHeaderStyle='../site-header-v2.css';
function stylesheetInventory(root){
 const html=fs.readFileSync(path.join(root,'visual-search/index.html'),'utf8');
 const initial=[...html.matchAll(/<link\b[^>]*>/g)]
  .filter(match=>/\brel="stylesheet"/.test(match[0]))
  .map(match=>match[0].match(/\bhref="([^"?]+\.css)"/)?.[1]);
 assert.deepEqual(initial,initial.length===2?visualStyleOwners:[...visualStyleOwners,sharedHeaderStyle],
  'explicit visual and canonical shared-header stylesheet graph');
 return {initial};
}
// A bounded artifact allowlist, never a source/API edit. Other assets keep names.
const privateBindingAssets=new Set(['visual-search/app.js','visual-search/public-config-v1.js','tour-controller-v4.js','prototype-search/data.js',
 'search3-local-db-provider-v1.js','visual-search/local-db-parser.js','visual-search/flight-picker-v18.js',
 'visual-search/public-url-v1.js','visual-search/public-bootstrap-v1.js',
 'prototype-search/calendar-exact-hotel-v1.js','prototype-search/source-receipt-v1.js']);
// The full 132/1000-flight oracle extracts the real normalizer from served code.
// Its entry/boundary declarations are observed instrumentation, not private names.
const observedBindings={'prototype-search/data.js':['andromedaPoint','normalizeAndromedaQuote']};
// Constructing a presentation loader only allocates a closure. Calling that
// closure still loads a script. Let Terser drop unused constructions on the
// navigation forms only, and keep the original behaviour on any shape drift.
function formLoaderHints(code){
 const tree=require('acorn').parse(code,{ecmaVersion:2022});
 const name='createPresentationLoader';
 if(!privateFunctionBindings(tree).includes(name))return [];
 const body=tree.body.at(-1)?.expression?.callee?.body?.body;
 const factory=body?.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
 if(!factory||factory.body.body.length!==2)return [];
 const returned=factory.body.body[1];
 if(returned.type!=='ReturnStatement'||returned.argument?.type!=='ArrowFunctionExpression')return [];
 const prefix=code.slice(factory.start,returned.argument.start);
 return prefix==='function createPresentationLoader(owner,source,errors,async=false){\n let load=null;\n return '?[name]:[];
}
// The landing form hydrates only #search-form and #modal. These eight
// paths belong to other views. Keep the complete table if the controller,
// the markup or the set of icons injected by PHP changes.
function projectLanding(code,html,php){
 const iconLines=php.split('\n').filter(line=>line.includes('data-icon')).map(line=>line.trim());
 if(hash(code)!=='c4e568929462faf0889fcc5587fa874c1b4df418defbe4229d7ce26d5255e631'
    ||hash(html)!=='96091fb0fed9e6c097fb4f91855e840249b91461e7a4eb791b7efed6111cc996'
    ||hash(iconLines.join('\n'))!=='7ba05a83589d3c8a186e49132a219c9d976cbd25946b69f74c8e3cf005713aa8')return code;
 // On this pinned navigation-only controller every reachable write to
 // hasSearched is false. Leave writes and the explicit searched=1 handoff
 // intact. A different owner must be reviewed before folding any reads.
 code=code.replace(/(?<!\.)\bstate\.hasSearched\b(?!\s*=[^=])/g,'false');
 const start=code.indexOf('{',code.indexOf('const paths ='));
 const table=require('acorn').parseExpressionAt(code,start,{ecmaVersion:2022});
 const omit=new Set(['sort','info','suitcase','heart','sliders','shield','waves','food']);
 const keep=table.properties.filter(p=>!omit.has(p.key.name));
 assert.equal(keep.length+omit.size,table.properties.length);
 return code.slice(0,start)+'{'+keep.map(p=>code.slice(p.start,p.end)).join(',')+'}'+code.slice(table.end);
}
// A clean LIVE home can only navigate to results. Specialize that single
// constant in the same closure, then let Terser discard unreachable owners.
// Do not specialize API, URL, party, price or tracking predicates. The public
// search, links and previews always retain the complete original compilation.
async function homeForm(code,appHash,privateNames=[],standalone=false){
 const required=['openDates','openDeparture','openDestination','openGuests','openNights','openMeals','openBudget','commitSearchDraft'];
 const forbidden=['renderRealOffer','openFlightPicker','openAnexPackageQuote','renderOfferList','renderResultCards'];
 // Reuse only names proven private on the full app. Keep diagnostic boundaries
 // spelled out so renaming cannot mask a failed reachability check below.
 const keepNames=retainedNames((standalone?privateNames:privateNames.concat(formCallbacks))
  .filter(name=>!required.includes(name)&&!forbidden.includes(name)));
 const binding='const homeFormOnly=window.AnyTourPublicConfigV1?.valid===true&&window.V2_CONFIG?.search3FormOnly===true;';
 assert.equal(code.split(binding).length,2,'home route guard changed');
 const condition=binding.slice('const homeFormOnly='.length,-1);
 const calendar='const omitCalendarPrices=homeFormOnly;';
 assert.equal(code.split(calendar).length,2,'calendar route guard changed');
 const projected=require('./result-views.cjs').viewportProjection(code,true);
 const input=require('./live-views.cjs').modalForm(projected).replace(calendar,'const omitCalendarPrices='+!standalone+';').replace(binding,`if(!(${condition}))return;const homeFormOnly=true;`);
 const result=await terser.minify(input,{
  compress:{defaults:false,collapse_vars:true,dead_code:true,unused:true,join_vars:true,sequences:true,if_return:true,keep_fnames:true,evaluate:true,conditionals:true,booleans:true,passes:4,
   ...(!standalone?{inline:true,reduce_funcs:true,arrows:true,computed_props:true,loops:true,switches:true,properties:true,negate_iife:true}:{}),
   reduce_vars:true,side_effects:true,pure_funcs:formLoaderHints(input)},
  mangle:{toplevel:false,eval:false,properties:false},keep_fnames:keepNames,keep_classnames:true,
  format:{comments:/^!|@(?:license|preserve|cc_on)|copyright|source(?:mapping)?url/i,quote_style:0,keep_numbers:true}
 });
 parsed(result.code);
 for(const name of required){
  assert(result.code.includes('function '+name+'('),name+' missing from home form');
 }
 for(const name of forbidden){
  assert(!result.code.includes('function '+name+'('),name+' unexpectedly reachable on home');
 }
 assert(!/AnyTourPrototypeLead|V2LeadFormGuard|V2TourController/.test(result.code),'home must not invoke application or lead code');
 assert.equal(result.code.includes('.calendarPrices('),standalone,'price reads only on the standalone search form');
 return '/* Search3 '+(standalone?'standalone':'home')+' '+appHash+' */\n'+groupBlockConstants(result.code)+'\n';
}
// Unused table initializers would otherwise keep entire quote normalizers
// alive on the navigation-only page. Mark only known static allocations.
// Terser still decides reachability. Never mark arbitrary calls or getters.
function homeTableHints(code,ast){
 const wrapper=ast.body.at(-1).expression.callee;
 if(ast.body.length!==1||wrapper.id||wrapper.params.length!==1||wrapper.params[0].name!=='root')return code;
 const body=wrapper.body.body;
 if(body.some(n=>n.type==='ClassDeclaration'))return code;
 const tables=new Set(['tvFailureCodes','anexSearchFailureCodes','anexSearchDiagnosticEnums',
  'anexSearchDiagnosticBounds','anexClientGuards','anexSearchMealCodePolicy','anexFollowUps']);
 const declared=new Set(body.filter(n=>n.type==='FunctionDeclaration').map(n=>n.id.name));
 const offsets=[];
 function literal(node,marks){
  if(node.type==='Literal')return true;
  if(node.type==='Identifier')return declared.has(node.name);
  if(node.type==='ObjectExpression')return node.properties.every(p=>p.type==='Property'&&p.kind==='init'&&!p.computed&&!p.method&&literal(p.value,marks));
  if(node.type==='NewExpression'&&node.callee.name==='Set'&&node.arguments.length===1&&node.arguments[0].type==='ArrayExpression'
   &&node.arguments[0].elements.every(v=>v?.type==='Literal'&&typeof v.value==='string')){
   marks.push(node.start);return true;
  }
  return false;
 }
 for(const n of body)if(n.type==='VariableDeclaration')for(const v of n.declarations){
  if(v.id.type!=='Identifier')return code;
  const init=v.init,marks=[];
  if(n.kind==='const'&&tables.has(v.id.name)&&init){
   if(init.type==='CallExpression'&&code.slice(init.start,init.callee.end)==='Object.freeze'&&init.arguments.length===1
    &&init.arguments[0].type==='ObjectExpression'&&literal(init.arguments[0],marks))offsets.push(init.start,...marks);
   if(init.type==='NewExpression'&&literal(init,marks))offsets.push(...marks);
  }
  declared.add(v.id.name);
 }
 if(declared.has('Object')||declared.has('Set'))return code;
 for(const i of offsets.sort((a,b)=>b-a))code=code.slice(0,i)+'/*#__PURE__*/'+code.slice(i);
 return code;
}
const formNames=['init','countries','regions','stop','lookupHotels','restoreHotel','catalog','date','text','meal','stayLabel'];
// Printed only into the five-pin navigation-only home adapter. An ordinary
// lookup uses the linked catalogue directly. Restoring an existing own ID
// still requires the canonical reader and all its profile/identity checks.
function homeProfileReader(root,src,integrity,photos){
 const config=root.AnyTourPublicConfigV1;
 if(!config?.valid||config.entry!=='home'||config.profile!=='live'||root.location.pathname!=='/')return null;
 let pending;
 function load(){
  return new Promise((resolve,reject)=>{
   const script=root.document.createElement('script');
   const fail=()=>finish(false);
   const timer=setTimeout(fail,5000);
   function finish(ok){
    clearTimeout(timer);script.onload=script.onerror=null;script.remove();
    try{
     const api=ok&&root.Search3CanonicalProfilesV1?.create(()=>{},photos);
     if(typeof api?.readProfile==='function')resolve(api);
     else reject(new Error('Hotel catalogue unavailable'));
    }catch(error){reject(error);}
   }
   script.src=src;script.integrity=integrity;
   script.onload=()=>finish(true);script.onerror=fail;
   root.document.head.append(script);
  }).catch(error=>{pending=null;throw error;});
 }
 return {async readProfile(id){
  const api=await (pending??=load());
  return api.readProfile(id);
 }};
}
// Share all catalog, validation, autocomplete and restoration code. Project
// the canonical adapter's final export, with no substitute search or quote API.
async function projectedAPI(code,{namespace,names,extra='',scope,hashes,privateNames=[]}){
 const ast=require('acorn').parse(code,{ecmaVersion:2022});
 const body=ast.body.at(-1).expression.callee.body.body;
 const assignment=body.at(-1).expression;
 assert.equal(code.slice(assignment.left.start,assignment.right.arguments[0].start),'root.'+namespace+'=Object.freeze(');
 const api=assignment.right.arguments[0];
 assert.equal(api.type,'ObjectExpression');
 for(const name of names){
  const prop=api.properties.filter(p=>p.key?.name===name);
  assert(prop.length===1&&prop[0].shorthand&&!prop[0].computed,'canonical '+scope+' dependency: '+name);
 }
 const projected=code.slice(0,api.start)+'{'+extra+names.join(',')+'}'+code.slice(api.end);
 const form=(scope==='home'||scope==='standalone')&&namespace==='AnyTourPrototypeData';
 let input=form?homeTableHints(projected,ast):projected;
 // No search can become active on the navigation-only form. Keep the
 // profile reader for restoring hotels, without retaining the result renderer.
 if(form&&names.includes('restoreHotel')){
  assert.equal(extra,'navigationOnly:true,');
  assert.deepEqual(names,scope==='home'?formNames:[...formNames,'calendarPrices','observationScopeSupported']);
  const refresh='root.Search3CanonicalProfilesV1.create(() => publish(),rememberPhotos)';
  assert.equal(input.split(refresh).length,2,'profile refresh callback changed');
  assert(input.includes('function publish(recheckedUnion){\n    if(!owner||!context||!activeSearch||!current(activeSearch))return;'),
   'profile refresh must be inert before a search');
  if(scope==='home'&&hashes.length===5){
   // The pinned, navigation-only HOME adapter is never the receiver or
   // the preview. Keep its exact HOME guards, omit unrelated fallback paths.
   const begin=input.indexOf("    if(root.V2_CONFIG?.search3PublicEntry==='live'&&['/poisk-turov/'");
   const end=input.indexOf('\n  }',begin);
   assert(begin>0&&end>begin&&input.slice(0,begin).endsWith("    if(homeEntry)return '/_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php';\n"));
   input=input.slice(0,begin)+'    return null;'+input.slice(end);
   const pin=hashes[4];
   assert.match(pin,/^[a-f0-9]{64}$/);
   const url='/search3-canonical-profiles-v1.js?v='+pin.slice(0,12);
   const sri='sha256-'+Buffer.from(pin,'hex').toString('base64');
   input=input.replace(refresh,`(${homeProfileReader.toString()})(root,'${url}','${sri}',rememberPhotos)`);
  }else input=input.replace(refresh,'root.Search3CanonicalProfilesV1.create(() => {},rememberPhotos)');
 }
 const result=await terser.minify(input,{
  // The navigation-only adapter never owns results. Use the same safe
  // expression passes as publicData, preserving arity and observable reads.
  compress:{defaults:false,unused:true,join_vars:true,sequences:true,if_return:true,passes:3,side_effects:true,
   ...(scope==='home'&&form?{evaluate:true,conditionals:true,booleans:true,dead_code:true,
    collapse_vars:true,reduce_vars:true,keep_fargs:true,keep_fnames:true,pure_getters:false}:{})},
  mangle:{toplevel:false,eval:false,properties:false},keep_fnames:retainedNames(privateNames),keep_classnames:true,
  format:{comments:/^!|@(?:license|preserve|cc_on)|copyright|source(?:mapping)?url/i,quote_style:3,keep_numbers:true}
 });
 parsed(result.code);
 for(const name of ['search','quote','verifyAnexPackage','verifyAndromeda','bindProviderApplication','providerLeadPayload']){
  assert(!result.code.includes('function '+name+'('),name+' unexpectedly reachable in '+scope);
 }
 return '/* Search3 '+scope+' '+hashes.join(' ')+' */\n'+groupBlockConstants(result.code)+'\n';
}
// Ignore only whole rules where EVERY selector requires a result-only class.
// Never infer that a selector is unreachable from :not(), :has(), etc.
// Copy retained slices verbatim so order, media and declaration values survive.
function homeSheet(code){
 const results=/^(?:tour|hotel|flight|application|offers?|comparison|quality|saved|card|anex|room|favorites?|operator|grouped|rehearsal|gallery|compare|facet|photo|messenger|quote|listing|verification|package)(?:-|$)/;
 const tree=cssTree.parse(code,{positions:true,onParseError(e){throw e}});
 const cuts=[];
 cssTree.walk(tree,{visit:'Rule',enter(rule){
  if(rule.prelude.type!=='SelectorList')return;
  const selectors=rule.prelude.children.toArray();
  // Destination suggestions also render the shared hotel star label.
  const requiresResult=n=>n.type==='ClassSelector'&&n.name!=='hotel-stars'&&results.test(n.name);
  if(selectors.length&&selectors.every(s=>s.children.toArray().some(requiresResult))){
   if(!cuts.length||rule.loc.start.offset>=cuts.at(-1).end.offset)cuts.push(rule.loc);
  }
 }});
 let output='/* Search3 home '+hash(code)+' */\n',index=0;
 for(const {start,end} of cuts){
  assert(start.offset>=index);
  output+=code.slice(index,start.offset);index=end.offset;
 }
 output+=code.slice(index);
 cssTree.parse(output,{onParseError(e){throw e}});
 return compactHomeCSS(output);
}
// Specialize only the audited post-partition closure. It includes the
// adapter version (hash of the deferred factory, arguments and methods).
// Unknown owners keep the original compiler, including all diagnostics.
function inactiveAndromeda({initial,bind}){
 if(hash(initial)!=='1cb5dfbccd748494f2f998612ffc6b7bb048ce1307270fefa34a1bba1b9763b3')return initial;
 assert(initial.includes('async function enrichAndromeda(run,p){\n    const url=null;\n    if(!url||!current(run))'));
 assert(initial.includes('const base=andromedaQuoteRequest(o);\n    const url=null;\n    if(!base||!url)throw'));
 assert.deepEqual(bind.match(/safeQuoteFailureReason\([^)]*\)/g),["safeQuoteFailureReason('anex',payload?.data?.reason)"]);
 // A skipped search cannot populate continuation pages. Keep the skipped
 // status and every settlement await, including the empty continuation.
 return initial
  .replace('andromedaCan=andromedaContinuationAvailable(run)','andromedaCan=false')
  .replaceAll('run.andromedaCanContinue=andromedaContinuationAvailable(run);','run.andromedaCanContinue=false;')
  .replaceAll('run.andromedaCanContinue||anexContinuationAvailable(run)','anexContinuationAvailable(run)')
  // Both remaining calls prepare the base offer with one argument. Retain
  // reads, validation and cloning even for malformed or expired offers.
  .replace('function andromedaQuoteRequest(o,flightSelection=null){','function andromedaQuoteRequest(o){const flightSelection=null;')
  .replace('const andromedaQuoteChoices=new Map(),andromedaQuoteAttempts=new Map();','')
  .replace('andromedaQuoteChoices.clear();andromedaQuoteAttempts.clear();','')
  .replace('return !!prepared&&andromedaQuoteAttempts.has(prepared.key);','return false;')
  // Only the unreachable quote transport consulted the Andromeda codes.
  // The selected factory still uses the original ANEX allowlist.
  .replace("]:provider==='andromeda'?[","]:false?[");
}
const publicConfigHash='28d4f9e159db4ddf3e42864ae8a291235c05cb86a89d4397164ec9880153a284';
// The reviewed PHP entry selects public-data only for the in-page search.
// The two navigation-only forms have their own adapters. Keep their branches
// on unknown templates, configs or post-partition sources.
function searchDataProjection(split,liveBootstrap,config){
 const source=inactiveAndromeda(split);
 if(source===split.initial||!liveBootstrap||config?.source_sha256!==publicConfigHash)return source;
 const start=source.indexOf('    const homeEntry='),end=source.indexOf("    if(root.V2_CONFIG?.search3PublicEntry==='live'",start);
 assert(start>0&&end>start,'home content endpoint boundary changed');
 const result=(source.slice(0,start)+source.slice(end))
  .replace("(root.AnyTourPublicConfigV1.entry==='home'&&publicHomeForm()?'/':'/poisk-turov/')","'/poisk-turov/'")
  .replace('const homeForm=publicHomeForm();','const homeForm=false;')
  .replace('if(publicHomeForm()){','if(false){');
 assert(!result.includes('publicHomeForm()')&&!result.includes('homeEntry'));
 return result;
}
// Public config fixes both Andromeda URLs to null. Only this derivative is
// tied to that config and the complete adapter. Keep the original API and
// its skipped-source and expired-quote paths, including their async behavior.
async function publicData(code,hashes,privateNames=[],liveBootstrap,config){
 const search="nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.andromedaApi,'/_preview/search3-anex-candidate/api-andromeda-search3-preview.php')";
 const quote="nativeEndpoint(root.V2_CONFIG&&root.V2_CONFIG.andromedaQuoteApi,'/_preview/search3-anex-candidate/api-andromeda-quote-preview.php')";
 const continuation='const andromedaUrl=andromedaCan\n        ?'+search+'\n        :null;';
 const resume='if(andromedaUrl)run.andromedaContinuation=continueDirectAndromeda(run,andromedaUrl.href);';
 assert(code.includes("function nativeEndpoint(value,expectedPath){\n    if(typeof value!=='string'||typeof expectedPath!=='string'||!root.location)return null;"),'null endpoint guard changed');
 for(const statement of ['const url='+search+';','const url='+quote+';',continuation,resume])
  assert.equal(code.split(statement).length,2,'public endpoint guard changed: '+statement);
 // Keep the remaining continuation (ANEX) and every TV branch untouched.
 const input=code.replace(continuation,'').replace(resume,'').replace(search,'null').replace(quote,'null');
 assert(!/\b(?:andromedaUrl|andromedaApi|andromedaQuoteApi)\b/.test(input),'unaccounted public endpoint');
 const split=await require('./selected-data.cjs').splitSelectedData(input,hash);
 const compileData=source=>terser.minify(source,{
  compress:{defaults:false,dead_code:true,unused:true,join_vars:true,if_return:true,evaluate:true,conditionals:true,booleans:true,passes:4,
   reduce_vars:true,reduce_funcs:true,collapse_vars:true,side_effects:true,keep_fnames:true,keep_fargs:true,pure_getters:false},
  mangle:{toplevel:false,eval:false,properties:false},keep_fnames:retainedNames(privateNames),keep_classnames:true,
  format:{comments:/^!|@(?:license|preserve|cc_on)|copyright|source(?:mapping)?url/i,quote_style:0,keep_quoted_props:true,keep_numbers:true}
 });
 function api(source){
  const body=parsed(source).tree.body.at(-1).expression.callee.body.body;
  const assignment=body.at(-1).expression;
  assert.equal(assignment.left.property.name,'AnyTourPrototypeData');
  assert.equal(assignment.right.callee.property.name,'freeze');
  return assignment.right.arguments[0].properties.map(p=>[p.key.name,p.kind]);
 }
 const emit=async source=>{
  const result=await compileData(source);
  assert.deepEqual(api(result.code),api(code),'public data export changed');
  return '/* Search3 selecteddata '+hashes.join(' ')+' */\n'+groupBlockConstants(result.code)+'\n';
 };
 // Keep the deferred identity computed from the same unprojected owner.
 // The served data and both controller headers always use actual bytes.
 const original=await emit(split.initial),projected=searchDataProjection(split,liveBootstrap,config);
 if(projected===split.initial)return {code:original,split};
 return {code:await emit(projected),split:{...split,viewOwner:hash(original)}};
}

const grouped=new Set(['visual-search/app.js','visual-search/public-config-v1.js','visual-search/public-bootstrap-v1.js','visual-search/public-url-v1.js','visual-search/public-analytics-v1.js',
 'prototype-search/calendar-exact-hotel-v1.js','prototype-search/source-receipt-v1.js']);
// The public route reads LOCAL through the data adapter. Only the isolated
// /_preview/search3-local-candidate/ lifecycle uses the reset listener and
// its private HTTP scope checks. Keep every exported method and its original
// implementation. Unknown owners and all preview builds keep the full script.
function publicLocalProvider(source){
 if(hash(source)!=='dda460cd0dc5ac5c77d21ce8e237f37787c72ed631430e3e74b24fbac34d78af')return source;
 const start=source.indexOf('// Compare the complete HTTP intent');
 const api=source.indexOf('const api=Object.freeze({localCandidate,endpoint,offerTour,parse,apply,version:4});');
 const listener=source.indexOf('const lifecycle=root.V2SearchLifecycle');
 const end=source.indexOf('})(typeof window');
 assert(0<start&&start<api&&api<listener&&listener<end,'LOCAL preview block boundaries changed');
 return source.slice(0,start)+source.slice(api,listener)+source.slice(end);
}
// Only the family review page emits data-search3-handoff-prefetch.
// Keep the live interaction hints, including saveData and the trusted-click
// guard. Unknown templates and bootstrap revisions retain both paths.
function publicBootstrap(source,entry){
 if(hash(entry)!=='2788a9b70da12e784bf009d5cba13a1f8a4990e302df7ca5a157009736651236'
   ||hash(source)!=='d6d57d8ac28c6328b3b50f31a3f9e3a307c132f62d405f5c95af6bba8d32cfa5')return source;
 const begin=source.indexOf('else if(button&&handoffAssets&&!hints){');
 const end=source.indexOf('\n }\n function reject(',begin);
 assert(begin>0&&end>begin,'review handoff prefetch boundary changed');
 const result=(source.slice(0,begin)+source.slice(end))
  .replace(',handoffAssets=script?.dataset?.search3HandoffPrefetch','')
  .replace('(handoffAssets||hints)','hints').replace('(hints||handoffAssets)','hints');
 assert(!result.includes('handoffAssets')&&result.includes('search3ResultHints'));
 return result;
}
// In-place search never navigates away on early submit. Only specialize
// the reviewed live pair and a config that sets formOnly on home/standalone.
// Keep the URL mapper, history guards, analytics wait and lifecycle intact.
async function directBootstrap(source,owner,config){
 if(!source||config?.source_sha256!==publicConfigHash)return;
 const begin=source.indexOf(' const hints=script'),end=source.indexOf(' function reject(',begin);
 assert(begin>0&&end>begin,'home hints boundary changed');
 const input=(source.slice(0,begin)+source.slice(end))
  // A direct in-place search cannot navigate via the home form or
  // switch to a review scenario. Keep conversion and auto-search guards.
  .replace('const home=cfg.search3FormOnly===true;','const home=false;')
  .replace('const leaving=same&&home&&homeQuery&&query===homeQuery;','const leaving=false;')
  .replaceAll('cfg.search3FormOnly===true','false')
  .replaceAll('cfg.search3FormOnly!==true','true')
  .replaceAll("cfg.search3PublicEntry==='review'",'false')
  .replace("cfg.search3PublicEntry==='live'?'live':cfg.search3ReviewScenario","'live'");
 assert(!input.includes('search3ReviewScenario')||input.includes("if(false)output.set('scenario',cfg.search3ReviewScenario)"));
 const {code}=await terser.minify(input,{
  compress:{defaults:false,dead_code:true,unused:true,reduce_vars:true,evaluate:true,conditionals:true,
   join_vars:true,if_return:true,side_effects:true,booleans:true,passes:4},
  mangle:{properties:false},keep_fnames:retainedNames(owner.private_function_bindings),keep_classnames:true
 });
 parsed(code);
 for(const name of ['search3ResultHints','search3ReviewScenario','search3FormOnly','location.assign','Открываем поиск','Повторить переход'])
  assert(!code.includes(name),'unexpected home navigation: '+name);
 for(const name of ['search3Covers','Ищем туры','takeRun','fromLegacy','navigating','AnyTourPublicAnalyticsV1'])
  assert(code.includes(name),'missing in-page bootstrap: '+name);
 const proof=hash(owner.sha256+' '+config.sha256+'\n'+code);
 return '/* Search3 entrybootstrap '+proof+' */\n'+code;
}
// A clean home submission only commits navigation. Include the same
// lifecycle with that condition fixed, so the supplier reducer, callbacks
// and scope observer are not downloaded before reaching the result page.
// The PHP entry still requires the data stamp for all five owners.
async function navigationForm(form,source){
 if(hash(source)!=='fbe8e9052433c0afaee1128338ee4d36b45efc27916614caa55a2637d8d6f60f')return form;
 const input=source.replace('if (window.AnyTourPrototypeSearchLifecycleV1) return;',
   'if (window.AnyTourPrototypeSearchLifecycleV1 || window.AnyTourPrototypeData?.navigationOnly !== true) return;')
  .replace('const navigationOnly = data?.navigationOnly === true;',
   "if(data?.navigationOnly!==true)throw Error('Search3 navigation mismatch');const navigationOnly=true;")
  .replace('scheduleCurrent(inspectSupplierScope)', 'null')
  .replace('if (events && typeof events.addEventListener', 'if (!navigationOnly && events && typeof events.addEventListener');
 const {code}=await terser.minify(input,{
  compress:{dead_code:true,pure_getters:false,keep_fargs:true,passes:3},
  mangle:{properties:false},keep_fnames:true,keep_classnames:true
 });
 assert(!/coverageGap|supplierScope|data\.search|resumeCached|addEventListener\("change"/.test(code));
 for(const name of ['requestSubmit','commit','submit','navigationOnly','AnyTourPrototypeSearchLifecycleV1'])assert(code.includes(name));
 const end=form.indexOf('\n')+1;
 return form.slice(0,end)+'/* Search3 navigation */\n'+code+'\n;\n'+form.slice(end);
}
async function build(root,{publicLive=false}={}){
 root=path.resolve(root);verifyLeadRuntime(root);const graphs=inventory(root),files=[];
 const lifecycleSource=fs.readFileSync(path.join(root,'prototype-search/search-lifecycle-v1.js'),'utf8');
 let home,dataSource,leadSource,appSource,liveBootstrap;
 for(const src of new Set(Object.values(graphs).flat())){
  const relative=path.posix.normalize(path.posix.join('visual-search',src));
  const input=path.resolve(root,relative);assert(input.startsWith(root+path.sep),'source stays inside payload');
  const source=fs.readFileSync(input,'utf8'),privateFunctions=privateBindingAssets.has(relative),preserveFunctions=observedBindings[relative]||[];
  const bootstrap=relative==='visual-search/public-bootstrap-v1.js';
  const selected=!publicLive?source:bootstrap?publicBootstrap(source,fs.readFileSync(path.join(root,'visual-search/entry-v1.php'),'utf8'))
   :relative==='search3-local-db-provider-v1.js'?publicLocalProvider(source):source;
  const compiled=await compileAsset(selected,{privateFunctions,preserveFunctions}),code=(grouped.has(relative)||source!==selected)?groupBlockConstants(compiled.code):compiled.code,target=relative;
  const output=path.join(root,target);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,code);
  if(bootstrap&&selected!==source)liveBootstrap=selected;
  if(relative==='visual-search/public-config-v1.js'){
   assert(source.includes('const config=Object.freeze({')&&source.includes('root.V2_CONFIG=config;')
     &&source.includes('andromedaApi:null,andromedaQuoteApi:null,')
     &&source.split('andromedaApi').length===2&&source.split('andromedaQuoteApi').length===2,
     'public data specialization requires disabled Andromeda endpoints');
   assert(source.includes("search3ContactMode:valid?'messenger-only':null"),'public contact mode changed');
  }
  if(relative==='prototype-search/data.js')dataSource=source;
  if(relative==='prototype-search/lead.js')leadSource=source;
  if(relative==='visual-search/app.js'){
   appSource=source;
   const {initialFormWork,formHandoff}=require('./result-views.cjs');
   const landing=projectLanding(initialFormWork(formHandoff(source),true),
    fs.readFileSync(path.join(root,'visual-search/index.html'),'utf8'),
    fs.readFileSync(path.join(root,'visual-search/entry-v1.php'),'utf8'));
   const variant=await navigationForm(await homeForm(landing,hash(code),compiled.privateNames),lifecycleSource);
   const target='visual-search/home-form-v1.js';
   const gzip=zlib.gzipSync(variant,{level:9}).length;
   assert(gzip<zlib.gzipSync(code,{level:9}).length*0.65,'home must save at least 35%');
   fs.writeFileSync(path.join(root,target),variant);
   home={policy:'LIVE home-only constant and dead-code elimination; no unsafe transforms',source:relative,source_sha256:hash(source),target,sha256:hash(variant),served:Buffer.byteLength(variant),gzip};
   const searchForm=await homeForm(source,hash(code),compiled.privateNames,true);
   const name='visual-search/search-form-v1.js';
   fs.writeFileSync(path.join(root,name),searchForm);
   home.standalone={source:relative,source_sha256:hash(source),target:name,sha256:hash(searchForm),
    served:Buffer.byteLength(searchForm),gzip:zlib.gzipSync(searchForm,{level:9}).length};
  }
  files.push({src,source:relative,target,...(source!==selected?{projection:bootstrap?'live-hints':'public-local-api'}:{}),private_function_bindings:compiled.privateNames,source_sha256:hash(source),sha256:hash(code),raw:Buffer.byteLength(source),served:Buffer.byteLength(code),gzip_before:zlib.gzipSync(source,{level:9}).length,gzip_after:zlib.gzipSync(code,{level:9}).length});
 }
 // Tie the subset to the exact form and lifecycle too. During a rolling
 // deployment an older lifecycle still requires the complete data adapter.
 async function project(source,target,parents,options){
  const hashes=parents.map(name=>hash(fs.readFileSync(path.join(root,name))));
  const variant=await projectedAPI(source,{...options,hashes});
  const gzip=zlib.gzipSync(variant,{level:9}).length;
  const owner=files.find(f=>f.target===parents[0]);
  assert(gzip<owner.gzip_after*0.5,target+' must save at least half the transfer');
  fs.writeFileSync(path.join(root,target),variant);
  return {source:owner.target,source_sha256:owner.source_sha256,target,sha256:hash(variant),served:Buffer.byteLength(variant),gzip};
 }
 const owner=files.find(f=>f.target==='prototype-search/data.js');
 const config=files.find(f=>f.target==='visual-search/public-config-v1.js');
 const {code:publicCode,split:adapter}=await publicData(dataSource,[owner.sha256,config.sha256],owner.private_function_bindings,liveBootstrap,config);
 const liveData={source:owner.source,source_sha256:owner.source_sha256,target:'visual-search/public-data-v1.js',
  sha256:hash(publicCode),served:Buffer.byteLength(publicCode),gzip:zlib.gzipSync(publicCode,{level:9}).length};
 assert(liveData.gzip<owner.gzip_after*.9,'public data must save at least 10%');
 fs.writeFileSync(path.join(root,liveData.target),publicCode);
 home.data=await project(dataSource,'visual-search/home-data-v1.js',
  ['prototype-search/data.js',home.target,'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js','search3-canonical-profiles-v1.js'],
  {scope:'home',namespace:'AnyTourPrototypeData',extra:'navigationOnly:true,',
   privateNames:owner.private_function_bindings,names:formNames});
 home.standalone.data=await project(dataSource,'visual-search/search-data-v1.js',
  ['prototype-search/data.js',home.standalone.target,'prototype-search/search-lifecycle-v1.js','visual-search/live-bridge.js',
   'visual-search/public-config-v1.js','visual-search/public-bootstrap-v1.js','search3-local-db-provider-v1.js'],
  {scope:'standalone',namespace:'AnyTourPrototypeData',extra:'navigationOnly:true,',
   privateNames:owner.private_function_bindings,names:[...formNames,'calendarPrices','observationScopeSupported']});
 // Public LIVE offers use the dedicated messenger owners. The common bridge
 // adds canApply and unavailableMarkup. Only reset is read from the phone form.
 const contact=await project(leadSource,'visual-search/public-contact-v1.js',
  ['prototype-search/lead.js',home.source,'visual-search/public-config-v1.js','visual-search/live-bridge.js'],
  {scope:'messenger',namespace:'AnyTourPrototypeLead',names:['reset']});
 // Only the matched public graph may use the split controller. Its key
 // includes the full app, bridge, config, adapter, contact and exact deferred bytes.
 const appOwner=files.find(f=>f.target==='visual-search/app.js');
 const bridge=files.find(f=>f.target==='visual-search/live-bridge.js');
 // These isolated, transport-free owners are needed on the contact step
 // only. Reuse their exact compiled bytes, in the same execution order.
 const deferred=['prototype-search/messenger-context-v1.js','prototype-search/messenger-flow-v1.js'];
 const units=deferred.map(target=>fs.readFileSync(path.join(root,target),'utf8'));
 const parents=[appOwner.sha256,config.sha256,bridge.sha256,liveData.sha256,contact.sha256,...units.map(hash)];
 const {app,view,version,moved,entry}=await require('./live-views.cjs').splitLive(
  appSource,parents,retainedNames(appOwner.private_function_bindings),groupBlockConstants,units,
  fs.readFileSync(path.join(root,'visual-search/filter-panel-v1.js'),'utf8'),
  fs.readFileSync(path.join(root,'visual-search/flight-picker-v18.js'),'utf8'),adapter,
  retainedNames(appOwner.private_function_bindings.concat(formCallbacks)),
  adapter.viewOwner?parents.map((pin,i)=>i===3?adapter.viewOwner:pin):parents);
 liveData.onDemand={target:'visual-search/tour-view-v4.js',version:adapter.version,moved:adapter.moved};
 function writeView(name,code,parent=appOwner){
  const target='visual-search/'+name;
  fs.writeFileSync(path.join(root,target),code);
  return {source:parent.target,source_sha256:parent.source_sha256,target,sha256:hash(code),
   served:Buffer.byteLength(code),gzip:zlib.gzipSync(code,{level:9}).length};
 }
 // Preserve the reviewed IIFEs byte for byte, in their defer order.
 // Every pair remains optional. The entry verifies both served owners
 // against the header before substituting their adjacent script tags.
 function publicPair(name,scope,first,second){
  const header='/* Search3 '+scope+' '+first.sha256+' '+second.sha256+' */\n';
  const body=[first,second].map(f=>fs.readFileSync(path.join(root,f.target),'utf8')).join('\n;\n');
  return writeView(name,header+body,first);
 }
 const local=files.find(f=>f.projection==='public-local-api');
 const publicProfiles=local&&publicPair('public-profiles-v1.js','profiles',
  files.find(f=>f.target==='search3-canonical-profiles-v1.js'),local);
 // Both wrappers decorate the public data adapter synchronously. A new
 // owner could depend on currentScript or a separate task, so fail open
 // to the original two scripts until its execution order is reviewed.
 const calendar=files.find(f=>f.target==='prototype-search/calendar-exact-hotel-v1.js');
 const receipt=files.find(f=>f.target==='prototype-search/source-receipt-v1.js');
 let publicCalendarReceipt;
 if(publicLive&&calendar?.source_sha256==='7ae9a24e9bbeb0b7fe93c63b0fa42bb66e339c2c99f1191f331d96cbf919336b'
    &&receipt?.source_sha256==='c4d15928230208c94b9183db12b3ea0d860babf552efd79c1f4384c69a569ba9'){
  publicCalendarReceipt=publicPair('public-calendar-receipt-v1.js','calendarreceipt',calendar,receipt);
 }
 const liveApp=writeView('public-app-v1.js',app);
 const bootstrapOwner=files.find(f=>f.target==='visual-search/public-bootstrap-v1.js');
 const direct=await directBootstrap(liveBootstrap,bootstrapOwner,files.find(f=>f.target==='visual-search/public-config-v1.js'));
 const entryBootstrap=direct&&writeView('entry-bootstrap-v1.js',direct,bootstrapOwner);
 const entryApp=writeView('entry-app-v1.js',entry.app);
 const resultView=writeView('result-view-v5.js',entry.view);
 entryApp.onDemand={target:resultView.target,version:entry.version,moved:entry.moved};
 const tourView=writeView('tour-view-v4.js',view);
 liveApp.onDemand={target:tourView.target,version,moved,deferred};
 assert(liveApp.gzip<appOwner.gzip_after*.82,'split controller must save at least 18% initially');
 const completeGraphs={...graphs,complete_live:[...graphs.live,...graphs.ondemand],complete_offline:[...graphs.offline,...graphs.ondemand],
  complete_public_live:[...graphs.public_live,...graphs.ondemand],complete_public_review:[...graphs.public_review,...graphs.ondemand]};
 const totals={};for(const[name,graph]of Object.entries(completeGraphs))totals[name]=files.filter(f=>graph.includes(f.src)).reduce((s,f)=>Object.fromEntries(Object.keys(s).map(k=>[k,s[k]+f[k]])),{raw:0,served:0,gzip_before:0,gzip_after:0});
 const cssGraphs=stylesheetInventory(root),cssFiles=[];
 for(const src of cssGraphs.initial){
  const relative=path.posix.join('visual-search',src),input=path.resolve(root,relative);
  assert(input.startsWith(root+path.sep),'stylesheet source stays inside payload');
  const source=fs.readFileSync(input,'utf8'),printed=printCSS(source);
  const code=relative==='visual-search/styles.css'?compactFormDeclarations(printed):printed;
  fs.writeFileSync(input,code);
  if(relative==='visual-search/styles.css'||relative==='visual-search/mobile-controls-v1.css'){
   const mobile=relative==='visual-search/mobile-controls-v1.css';
   const variant=homeSheet(code),target=mobile?'visual-search/home-mobile-v1.css':'visual-search/home-form-v1.css';
   const gzip=zlib.gzipSync(variant,{level:9}).length;
   assert(gzip<zlib.gzipSync(code,{level:9}).length*0.65,'HOME must omit the results rules');
   fs.writeFileSync(path.join(root,target),variant);
   home[mobile?'mobileStyles':'styles']={source:relative,source_sha256:hash(source),target,sha256:hash(variant),served:Buffer.byteLength(variant),gzip};
  }
  cssFiles.push({src,source:relative,target:relative,source_sha256:hash(source),sha256:hash(code),raw:Buffer.byteLength(source),served:Buffer.byteLength(code),gzip_before:zlib.gzipSync(source,{level:9}).length,gzip_after:zlib.gzipSync(code,{level:9}).length});
 }
 const getCSS=variant=>fs.readFileSync(path.join(root,variant.target),'utf8');
 const sheets=require('./result-styles.cjs').compileStyles(entry.app,getCSS(home.styles),getCSS(home.mobileStyles),
  fs.readFileSync(path.join(root,home.styles.source),'utf8'),
  fs.readFileSync(path.join(root,home.mobileStyles.source),'utf8'));
 function styleVariant(name,code){
  const item=writeView(name,code);
  return {...item,source:home.styles.source,source_sha256:home.styles.source_sha256};
 }
 // Offsets are relative to the inline form. Preserve v1 for tabs whose
 // form predates this compaction, so they need no full CSS recovery.
 const resultStyles=styleVariant('result-styles-v2.js',sheets.code);
 resultStyles.full_sha256=hash(sheets.full);
 const owners=[home.styles.source,home.mobileStyles.source].map(file=>cssFiles.find(f=>f.target===file));
 assert(resultStyles.gzip<owners.reduce((n,f)=>n+f.gzip_after,0)*.85,'avoid repeating the form CSS');
 // All styles are available in the head on this route. Eliminate only
 // declarations already covered by the same later selector and media rule.
 const initial=fs.readFileSync(path.join(root,'visual-search/initial-form-v1.css'),'utf8');
 const prefix=initial.replace(/^(?:\/\* Search3 [a-f0-9 ]+ \*\/\n)+/,'');
 const boundary='/* Search3 base */';
 const critical=compactFormDeclarations(prefix+boundary+sheets.base).split(boundary)[0];
 const waiting=printCSS(fs.readFileSync(path.join(__dirname,'waiting.css'),'utf8'));
 const stamp=[hash(initial),entryApp.sha256,resultStyles.sha256,home.styles.sha256,home.mobileStyles.sha256];
 const entryStyles=styleVariant('entry-styles-v1.css','/* Search3 entrystyles '+stamp.join(' ')+' */\n'+
  critical+boundary+sheets.base+waiting);
 const cssTotals={initial:cssFiles.reduce((s,f)=>Object.fromEntries(Object.keys(s).map(k=>[k,s[k]+f[k]])),{raw:0,served:0,gzip_before:0,gzip_after:0})};
 const css={schema:1,tool:'css-tree@'+cssTree.version,policy:'exact-AST printing; styles.css also removes overridden declarations with identical selectors or verified #search-form descendants at equal importance when the later media scope is identical or unconditional; empty media blocks removed; retained tokens and order unchanged',graphs:cssGraphs,totals:cssTotals,files:cssFiles};
 const manifest={schema:1,tool:'terser@5.51.2',policy:'shared graphs: binding renaming and joining adjacent block const declarations; no expression compression; globals/properties/classes/arity retained; names retained except proven direct-call-only private declarations in the bounded visual asset allowlist',graphs,totals,files,css,home,contact,liveData,liveApp,tourView,entryApp,resultView,resultStyles,entryStyles,publicProfiles,publicCalendarReceipt,entryBootstrap};
 fs.writeFileSync(path.join(root,'visual-search/asset-size.json'),JSON.stringify(manifest,null,2)+'\n');return manifest;
}
module.exports={navigationForm,groupBlockConstants,compile,syntax,inventory,stylesheetInventory,build,privateFunctionBindings,homeForm,projectLanding,projectedAPI,publicBootstrap,publicData};
// A whole-site archive carries an isolated review plus the separate, pinned
// public variants. Both use the same unminified owners. Review tags and
// permissions stay untouched. Do not mix the two profiles in a single graph.
async function compileSite(directory,publicLive){
 const root=path.resolve(directory),profile=path.join(root,'visual-search/public-build.json');
 if(!publicLive&&fs.existsSync(profile)){
  const {schemaVersion,scenario,profile:mode}=JSON.parse(fs.readFileSync(profile,'utf8'));
  if(schemaVersion===1&&scenario==='family'&&mode==='review'){
   const output=path.join(root,'visual-search/live-artifacts');
   assert(!fs.existsSync(output),'unexpected source of public derivatives');
   const stage=fs.mkdtempSync(path.join(path.dirname(root),'.search3-public-'));
   try{
    fs.cpSync(root,stage,{recursive:true});
    const live=await build(stage,{publicLive:true});
    const variants=[live.entryApp,live.entryBootstrap,live.entryStyles,live.liveApp,live.publicCalendarReceipt,
     live.liveData,live.publicProfiles,live.resultStyles,...live.files.filter(f=>f.projection)];
    assert.equal(variants.length,10);
    for(const {target,sha256}of variants){
     const data=fs.readFileSync(path.join(stage,target));
     assert.equal(hash(data),sha256);
     const dest=path.resolve(output,target);
     assert(dest.startsWith(output+path.sep)&&/\.(?:js|css)$/.test(target));
     fs.mkdirSync(path.dirname(dest),{recursive:true});
     fs.writeFileSync(dest,data,{flag:'wx'});
    }
   }finally{fs.rmSync(stage,{recursive:true,force:true});}
  }
 }
 return build(root,{publicLive});
}
if(require.main===module)compileSite(process.argv[2]||'v2',process.argv[3]==='--public-live').then(m=>console.log('VISUAL_COMPILED_ASSETS '+JSON.stringify(m.totals))).catch(e=>{console.error(e);process.exitCode=1});
