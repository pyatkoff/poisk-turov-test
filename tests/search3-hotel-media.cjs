'use strict';
// Local fixtures only. No database, supplier, CDN, or production directory.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const sharp=require('sharp');
const {build}=require('../scripts/build/search3_hotel_media.cjs');

const php=path.resolve(__dirname,'../v2/data/search3-hotel-media-v1.php');
const hash=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
const base='https://static.tourvisor.ru/hotel_pics/verybig/1/';
const a=base+'hotel-1.jpg',b=base+'hotel-b.2.jpg',unknown=base+'other-70.jpg';
const digestPattern=/^[a-f0-9]{32}$/;
const widths=[64,128,384,768];
function mockCompleteSet(directory,digest){
 const folder=path.join(directory,digest.slice(0,2));
 fs.mkdirSync(folder,{recursive:true});
 for(const width of widths)fs.writeFileSync(path.join(folder,digest+'-'+width+'.webp'),'fixture');
}
const cached=(directory,url)=>path.join(directory,hash(url)+'.jpg');
const index=(directory,url)=>path.join(directory,hash(url).slice(0,2)+'.json');
const jpeg=(width=1024,height=640,background='#005280')=>sharp({create:{width,height,channels:3,background}}).jpeg().toBuffer();
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'search3-hotel-media-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const cache=path.join(root,'cache');fs.mkdirSync(cache);
 return {root,cache,out:path.join(root,'out')};
}
function hints(packet,directory){
 const runner=`
  set_error_handler(static function ($level,$message) {throw new ErrorException($message,0,$level);});
  require $argv[1];
  $packet=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
  $before=$packet;
  $sets=search3_photo_sets($packet,$argv[2]);
  if ($before !== $packet) throw new Exception('Profile changed');
  echo json_encode($sets,JSON_THROW_ON_ERROR);
 `;
 return JSON.parse(execFileSync('php',['-d','allow_url_fopen=0','-r',runner,php,directory],{
  input:JSON.stringify(packet),encoding:'utf8',timeout:5000
 }));
}
test('exact URL key, WebP content digest, image dimensions and PHP hints agree',async t=>{
 const {root,cache,out}=fixture(t);
 const first=await jpeg(),second=await jpeg(240,160,'#c04000');
 fs.writeFileSync(cached(cache,a),first);fs.writeFileSync(cached(cache,b),second);
 assert.equal(index(out,unknown),index(out,a),'force a cache miss inside an existing shard');
 const stats=await build([a,b,a,unknown,unknown],cache,out);
 assert.equal(stats.images,2);assert.equal(stats.missing,1);
 assert.equal(stats.input,first.length+second.length);
 assert.deepEqual(fs.readFileSync(cached(cache,a)),first);
 assert.equal(fs.existsSync(cached(cache,unknown)),false);
 const expected={},sizes={64:0,128:0,384:0,768:0};
 for(const url of [a,b]){
  const digest=JSON.parse(fs.readFileSync(index(out,url),'utf8'))[hash(url)];
  assert.match(digest,digestPattern);
  const bytes=[];
  for(const w of widths){
   const buffer=fs.readFileSync(path.join(out,digest.slice(0,2),digest+'-'+w+'.webp'));
   bytes.push(buffer);sizes[w]+=buffer.length;
   const {format,width,height}=await sharp(buffer).metadata();
   assert.equal(format,'webp');
   const expectedSize=w<=128?[w,w]:url===a?[w,w*5/8]:[240,160];
   assert.deepEqual([width,height],expectedSize,'square previews, proportional covers, no enlargement');
  }
  assert.equal(digest,hash(Buffer.concat(bytes)).slice(0,32));
  expected[url]=digest;
 }
 assert.deepEqual(stats.sizes,sizes);
 assert.notEqual(expected[a],expected[b]);
 assert.deepEqual(hints({item:{primaryImage:a,images:[a,{src:b},unknown]}},out),expected);
 assert.deepEqual(hints({items:[null,'bad',{primaryImage:{url:b}},{images:[{url:a},false,{},b]}]},out),expected);
 assert.deepEqual(hints({items:[{images:[unknown,unknown,unknown,unknown,a]}]},out),[],'only first four gallery positions');
 assert.deepEqual(hints({items:[{primaryImage:unknown,images:[null,123,{url:[a]},a+'?version=1']}]},out),[]);
 await assert.rejects(build([a],cache,out),{code:'EEXIST'});
 const next=path.join(root,'next');
 fs.writeFileSync(cached(cache,a),second);
 await build([a],cache,next);
 assert.deepEqual(hints({item:{primaryImage:a}},next),{[a]:expected[b]},'a replaced cover gets new immutable names');
 assert.deepEqual(hints({item:{primaryImage:a}},out),{[a]:expected[a]},'an existing package is never overwritten');
});
test('absent, oversized, malformed and linked indexes omit hints without losing a valid shard',t=>{
 const {root,out}=fixture(t);
 const packet={items:[{images:[a,b]}]},good='a'.repeat(32);
 assert.deepEqual(hints(packet,out),[]);
 fs.mkdirSync(out);assert.deepEqual(hints(packet,out),[]);
 for(const items of ['invalid',42,false])assert.deepEqual(hints({items},out),[]);
 assert.notEqual(index(out,a),index(out,b));
 fs.writeFileSync(index(out,b),JSON.stringify({[hash(b)]:good}));
 assert.deepEqual(hints(packet,out),[],'a stale index alone cannot advertise absent files');
 mockCompleteSet(out,good);
 const cover=path.join(out,'aa',good+'-384.webp');
 fs.truncateSync(cover,0);
 assert.deepEqual(hints(packet,out),[],'a partially copied set cannot break image loads');
 fs.renameSync(cover,cover+'.part');
 assert.deepEqual(hints(packet,out),[],'one missing width is sufficient to skip the set');
 mockCompleteSet(out,good);
 const invalid=['{}','null','1','{"broken":',JSON.stringify({[hash(a)]:good})+' '.repeat(1048576),
  ...[null,1,[good],{},'A'.repeat(32),'../'+good,good+'\n',good+'a'].map(value=>JSON.stringify({[hash(a)]:value}))];
 for(const body of invalid){
  fs.writeFileSync(index(out,a),body);
  assert.deepEqual(hints(packet,out),{[b]:good});
 }
 fs.renameSync(index(out,a),path.join(root,'linked'));
 fs.writeFileSync(path.join(root,'linked'),JSON.stringify({[hash(a)]:good}));
 fs.symlinkSync(path.join(root,'linked'),index(out,a));
 assert.deepEqual(hints(packet,out),{[b]:good});
});
test('both owners reject noncanonical originals even when a matching index entry exists',async t=>{
 const {root,cache,out}=fixture(t);fs.mkdirSync(out);
 mockCompleteSet(out,'1'.repeat(32));
 const invalid=[a.replace('https:','http:'),a.replace('tourvisor.ru','tourvisor.ru.example.invalid'),
  a.replace('verybig','reg-400'),base+'../hotel.jpg',base+'space%20here.jpg',a+'?v=1',a+'#fragment',
  a+'\n',base+'.jpg',base+'a'.repeat(512)+'.jpg',a.replace('/1/','/01/'),a.replace('/1/','/100/')];
 for(const url of invalid){
  fs.writeFileSync(index(out,url),JSON.stringify({[hash(url)]:'1'.repeat(32)}));
  assert.deepEqual(hints({item:{primaryImage:url}},out),[]);
 }
 const target=path.join(root,'bad-list');
 for(const urls of [null,{},'string',[a,null],[false],[{url:a}],...invalid.map(url=>[a,url])]){
  await assert.rejects(build(urls,cache,target),/canonical Tourvisor JPEG URLs/);
  assert.equal(fs.existsSync(target),false);
 }
});
test('reject corrupt, undersized, non-JPEG and symlink cache entries before publishing a shard',async t=>{
 const {cache,root}=fixture(t),file=cached(cache,a);
 const png=await sharp({create:{width:128,height:128,channels:3,background:'white'}}).png().toBuffer();
 for(const [name,data] of [['broken',Buffer.from('bad')],['tiny',await jpeg(63,128)],['png',png]]){
  fs.writeFileSync(file,data);
  const out=path.join(root,name);
  await assert.rejects(build([a],cache,out));
  assert.equal(fs.existsSync(index(out,a)),false);
 }
 fs.truncateSync(file,16*1024*1024+1);
 await assert.rejects(build([a],cache,path.join(root,'oversize')),/Unsafe cached photo/);
 fs.renameSync(file,cached(cache,b));fs.writeFileSync(cached(cache,b),await jpeg());
 fs.symlinkSync(cached(cache,b),file);
 await assert.rejects(build([a],cache,path.join(root,'link')),/Unsafe cached photo/);
});
test('picker export is offline, complete, immutable and keyed by exact URL',async t=>{
 const {buildSuggestions}=require('../scripts/build/search3_hotel_suggestions.cjs');
 const {root,cache,out}=fixture(t);
 const first=await jpeg();
 for(const url of [a,b])fs.writeFileSync(cached(cache,url),first);
 const stats=await buildSuggestions([b,a,a],cache,out);
 assert.deepEqual([stats.urls,stats.sets,stats.webp],[2,1,2]);
 const file='hotel-suggestions-v1.json';
 const projection=JSON.parse(fs.readFileSync(path.join(out,file),'utf8'));
 assert.deepEqual(Object.keys(projection),[a,b].sort());
 assert.match(projection[a],digestPattern);
 assert.equal(projection[b],projection[a]);
 assert.equal(projection[a+'?v=1'],undefined);
 assert.equal(fs.readdirSync(out).length,3);
 for(const w of [64,128]){
  const buf=fs.readFileSync(path.join(out,'hotel-'+projection[a]+'-'+w+'.webp'));
  assert.equal(buf.length,stats.sizes[w]);
  const {format,width,height}=await sharp(buf).metadata();
  assert.deepEqual([format,width,height],['webp',w,w]);
 }
 await assert.rejects(buildSuggestions([a],cache,out),/new output directory/);
 const next=path.join(root,'next');
 await assert.rejects(buildSuggestions([a,unknown],cache,next),/Incomplete cached set/);
 await assert.rejects(buildSuggestions([a+'?version=1'],cache,next),/canonical/);
 await assert.rejects(buildSuggestions([],cache,next),/non-empty/);
 assert.equal(fs.existsSync(next),false);
 assert.deepEqual(fs.readdirSync(root).sort(),['cache','out']);
});

test('the gallery map retains existing URLs and every added set has all four exact WebP sizes',async()=>{
 const root=path.resolve(__dirname,'../v2/visual-search');
 const name='hotel-covers-d901e14b9bf5.json',raw=fs.readFileSync(path.join(root,name));
 assert.equal('hotel-covers-'+hash(raw).slice(0,12)+'.json',name);
 const map=JSON.parse(raw),seen=new Set();
 for(const [photo,key]of Object.entries(map)){
  if(!key.startsWith('v:'))continue;
  assert.match(photo,/^[1-9]\d?\/[\w-][\w.-]*$/);
  assert.match(key,/^v:[a-f0-9]{32}$/);
  const digest=key.slice(2),bytes=[];
  for(const size of widths){
   const buffer=fs.readFileSync(path.join(root,'hotel-'+digest+'-'+size+'.webp'));
   const {format,width,height}=await sharp(buffer).metadata();
   assert.equal(format,'webp');
   assert(width>0&&width<=size&&height>0);
   if(size<=128)assert.deepEqual([width,height],[size,size]);
   bytes.push(buffer);
  }
  assert.equal(hash(Buffer.concat(bytes)).slice(0,32),digest);
  seen.add(digest);
  delete map[photo];
 }
 assert.equal(seen.size,26);
 assert.equal(Object.keys(map).length,555);
 assert.equal(hash(JSON.stringify(map)),'397995576ef55e881133676367daae8a0c058f302acb465f0fcaba386a171f83');
});
