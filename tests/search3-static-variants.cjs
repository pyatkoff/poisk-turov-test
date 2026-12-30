'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib');
const assert=require('node:assert/strict'),{prepare,smallestGzip}=require('../scripts/build/search3_static_variants.cjs');
// Test both the small-file shortcut and real application-sized text.
const application=fs.readFileSync(path.join(__dirname,'../v2/prototype-search/data.js'));
for(const source of [Buffer.from('Главная'),application]){
 const previous=zlib.gzipSync(source,{level:9});
 const result=smallestGzip(source);
 assert(zlib.gunzipSync(result).equals(source));
 assert(result.length<=previous.length);
 if(source.length<8192)assert(previous.equals(result));
 else assert.equal(result.length,Math.min(...[6,7,8,9].map(memLevel=>zlib.gzipSync(source,{level:9,memLevel}).length)));
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'search3-sidecars-'));
try{
 const root=path.join(dir,'package'),overlay=path.join(root,'overlay');
 const raw=application;
 const sha256=require('node:crypto').createHash('sha256').update(raw).digest('hex');
 const file=path.join(overlay,'visual-search/app.js');
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,raw);
 fs.writeFileSync(path.join(overlay,'visual-search/styles.css'),raw);
 const row=name=>({path:name,served:{size:raw.length,sha256}});
 const manifest={deployable:false,profile:{profile:'live'},candidate:{sha:'sample'},main:{sha:'base'},
  purpose:'local_public_live_install_candidate',overlay_root:'overlay',
  files:{added:[row('visual-search/app.js'),row('visual-search/styles.css'),row('index.php')],protected:[row('analytics-v4.js')]}};
 const write=()=>fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify(manifest));
 write();
 const out=path.join(dir,'out'),rejected=path.join(dir,'rejected');
 const info=prepare(root,out);assert.equal(info.files.length,2);
 for(const f of info.files){
  const base=path.join(out,f.path);
  assert(zlib.brotliDecompressSync(fs.readFileSync(base+'.br')).equals(raw));
  const gzip=fs.readFileSync(base+'.gz');
  assert(gzip.equals(smallestGzip(raw)));
  assert.equal(f.versions.gz.bytes,gzip.length);
  assert(zlib.gunzipSync(gzip).equals(raw));
 }
 assert(!fs.existsSync(path.join(out,'analytics-v4.js.br'))&&!fs.existsSync(path.join(out,'index.php.gz')));
 assert.throws(()=>prepare(root,out),/EEXIST/);
 assert.throws(()=>prepare(root,path.join(root,'out')),/outside/);
 for(const name of ['../app.js','visual-search/../app.js','/app.js','visual-search/app.js']){
  manifest.files.added.push(row(name));write();
  assert.throws(()=>prepare(root,rejected),/invalid|duplicate/);manifest.files.added.pop();
 }
 write();fs.writeFileSync(file,Buffer.alloc(raw.length));
 assert.throws(()=>prepare(root,rejected),/app.js/);
 fs.unlinkSync(file);fs.symlinkSync('styles.css',file);
 assert.throws(()=>prepare(root,rejected),/linked asset/);
 assert(!fs.existsSync(rejected));
 console.log('PASS offline compression, identity, scope, stale sources, paths and no overwrite');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
