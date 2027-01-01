'use strict';
// Offline release staging only. Use an approved URL list and an immutable
// snapshot of JPEGs. Never download, infer URLs or alter the full gallery.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {build}=require('./search3_hotel_media.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function buildSuggestions(urls,cache,out){
 if(!Array.isArray(urls)||!urls.length)throw Error('Expected non-empty canonical photo list');
 if(fs.lstatSync(out,{throwIfNoEntry:false}))throw Error('Expected a new output directory');
 const unique=[...new Set(urls)].sort();
 const stage=fs.mkdtempSync(path.join(path.dirname(out),'.suggestions-'));
 try{
  const variants=path.join(stage,'variants');
  const {images,missing}=await build(unique,cache,variants);
  if(missing||images!==unique.length)throw Error('Incomplete cached set: '+missing+' missing');
  const index={},seen=new Set(),sizes={64:0,128:0};
  const release=path.join(stage,'release');
  fs.mkdirSync(release);
  const shards=new Map();
  for(const url of unique){
   const key=hash(url),shard=key.slice(0,2);
   if(!shards.has(shard))shards.set(shard,JSON.parse(fs.readFileSync(path.join(variants,shard+'.json'),'utf8')));
   const digest=shards.get(shard)[key];
   if(!/^[a-f0-9]{32}$/.test(digest))throw Error('Invalid image index');
   index[url]=digest;
   if(seen.has(digest))continue;
   seen.add(digest);
   const widths=[64,128,384,768];
   const buffers=widths.map(w=>fs.readFileSync(path.join(variants,digest.slice(0,2),digest+'-'+w+'.webp')));
   if(hash(Buffer.concat(buffers)).slice(0,32)!==digest)throw Error('Unexpected image bytes');
   for(const [w,b] of [[64,buffers[0]],[128,buffers[1]]]){
    fs.writeFileSync(path.join(release,'hotel-'+digest+'-'+w+'.webp'),b,{flag:'wx'});
    sizes[w]+=b.length;
   }
  }
  fs.writeFileSync(path.join(release,'hotel-suggestions-v1.json'),JSON.stringify(index),{flag:'wx'});
  if(fs.lstatSync(out,{throwIfNoEntry:false}))throw Error('Output directory appeared during build');
  fs.renameSync(release,out);
  return {urls:images,sets:seen.size,webp:seen.size*2,sizes};
 }finally{
  fs.rmSync(stage,{recursive:true,force:true});
 }
}
if(require.main===module){
 const [list,cache,out]=process.argv.slice(2);
 if(!list||!cache||!out)throw Error('Usage: node search3_hotel_suggestions.cjs urls.json cache new-directory');
 buildSuggestions(JSON.parse(fs.readFileSync(list,'utf8')),cache,out).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1});
}
module.exports={buildSuggestions};
