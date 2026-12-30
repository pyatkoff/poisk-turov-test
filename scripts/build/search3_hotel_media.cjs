'use strict';
// Offline only. Input: an approved JSON list of canonical photo URLs and their
// existing JPEG cache (<SHA-256 of exact URL>.jpg). Never fetch missing photos.
// Generate in a NEW directory outside the site. Publish files before indexes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const original=/^https:\/\/static\.tourvisor\.ru\/hotel_pics\/verybig\/[1-9]\d?\/[\w-][\w.-]*\.jpg$/;
async function build(urls,cache,out){
 const sharp=require('sharp');
 if(!Array.isArray(urls)||!urls.every(u=>typeof u==='string'&&u.length<=512&&original.test(u)&&new URL(u).href===u))throw Error('Expected canonical Tourvisor JPEG URLs');
 const todo=[...new Set(urls)],indexes=new Map();
 fs.mkdirSync(out);
 let input=0,images=0,missing=0;
 const widths=[64,128,384,768],sizes=Object.fromEntries(widths.map(w=>[w,0]));
 async function worker(){
  while(todo.length){
   const key=hash(todo.pop()),file=path.join(cache,key+'.jpg');
   const stat=fs.lstatSync(file,{throwIfNoEntry:false});
   if(!stat){missing++;continue}
   if(!stat.isFile()||stat.size>16*1024*1024)throw Error('Unsafe cached photo '+key);
   const bytes=fs.readFileSync(file),image=sharp(bytes,{limitInputPixels:24000000,failOn:'warning'});
   const info=await image.metadata();
   if(info.format!=='jpeg'||!info.width||!info.height||Math.min(info.width,info.height)<64)throw Error('Expected a hotel JPEG '+key);
   const variants=[];
   for(const width of widths){
    const small=width<=128;
    const thumb=await image.clone().rotate().resize({width,height:small?width:undefined,fit:'cover',withoutEnlargement:true})
     .webp({quality:small?74:78,effort:4}).toBuffer();
    sizes[width]+=thumb.length;variants.push(thumb);
   }
   const digest=hash(Buffer.concat(variants)).slice(0,32),dir=path.join(out,digest.slice(0,2));
   fs.mkdirSync(dir,{recursive:true});
   variants.forEach((v,i)=>fs.writeFileSync(path.join(dir,digest+'-'+widths[i]+'.webp'),v));
   const shard=key.slice(0,2);
   if(!indexes.has(shard))indexes.set(shard,{});
   indexes.get(shard)[key]=digest;
   images++;input+=bytes.length;
  }
 }
 await Promise.all([worker(),worker()]);
 for(const [shard,entries] of indexes){
  const body=JSON.stringify(entries,Object.keys(entries).sort());
  if(body.length>1048576)throw Error('Photo index too large');
  fs.writeFileSync(path.join(out,shard+'.json'),body);
 }
 return {images,missing,input,sizes};
}
if(require.main===module){
 const [list,cache,out]=process.argv.slice(2);
 if(!list||!cache||!out)throw Error('Usage: node search3_hotel_media.cjs urls.json cache new-directory');
 build(JSON.parse(fs.readFileSync(list,'utf8')),cache,out).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1});
}
module.exports={build};
