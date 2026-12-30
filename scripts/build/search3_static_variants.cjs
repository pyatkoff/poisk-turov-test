'use strict';
// Offline post-build step for the local public LIVE package.
// node scripts/build/search3_static_variants.cjs PACKAGE NEW_DIRECTORY
// Does not modify the package or web server. The files are alternatives to
// their original URLs, never standalone script URLs. Keep the original media
// type and version, negotiate Accept-Encoding, send Vary: Accept-Encoding,
// and use encoding-specific validators. Always retain identity fallback.
// Check the source digest against the exact served file before using a variant.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const sha=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');

// Offline only. Different deflate buffer sizes change block boundaries.
// Keep the original stream on ties.
function smallestGzip(raw){
 let best=zlib.gzipSync(raw,{level:9});
 if(raw.length>=8192){
  for(const memLevel of [6,7,9]){
   const candidate=zlib.gzipSync(raw,{level:9,memLevel});
   if(candidate.length<best.length)best=candidate;
  }
 }
 return best;
}
function prepare(input,output){
 const root=fs.realpathSync(input);
 const dest=path.join(fs.realpathSync(path.dirname(output)),path.basename(output));
 const relative=path.relative(root,dest);
 assert(relative==='..'||relative.startsWith('..'+path.sep),'output must be outside the package');
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
 assert.equal(manifest.purpose,'local_public_live_install_candidate');
 assert.equal(manifest.profile.profile,'live');
 assert.equal(manifest.deployable,false);
 assert.equal(manifest.overlay_root,'overlay');
 const overlay=path.join(root,'overlay');
 const assets=new Map();
 for(const {path:name,served} of manifest.files.added){
  if(!/\.(?:css|js)$/.test(name))continue;
  // No shared MAIN files, dynamic routes or HTML. No traversal or symlinks.
  assert(/^(?:(?:prototype-search|visual-search)\/)?[a-zA-Z0-9_-]+\.(?:js|css)$/.test(name),'invalid static path '+name);
  assert(!assets.has(name),'duplicate asset '+name);
  const target=path.join(overlay,name);
  assert.equal(fs.realpathSync(target),target,'linked asset '+name);
  assert(fs.statSync(target).isFile());
  const raw=fs.readFileSync(target);
  assert.equal(raw.length,served.size,name);
  assert.equal(sha(raw),served.sha256,name);
  assets.set(name,raw);
 }
 assert(assets.size,'empty public asset set');
 const receipt={candidate:manifest.candidate.sha,main:manifest.main.sha,deployable:false,files:[]};
 // Create a fresh directory only after all inputs have passed validation.
 // Write the inventory last so an interrupted run cannot look complete.
 fs.mkdirSync(dest);
 for(const [name,raw] of assets){
  const gz=smallestGzip(raw);
  const br=zlib.brotliCompressSync(raw,{params:{
   [zlib.constants.BROTLI_PARAM_MODE]:zlib.constants.BROTLI_MODE_TEXT,
   [zlib.constants.BROTLI_PARAM_QUALITY]:11,
   [zlib.constants.BROTLI_PARAM_SIZE_HINT]:raw.length
  }});
  assert(zlib.gunzipSync(gz).equals(raw)&&zlib.brotliDecompressSync(br).equals(raw));
  const versions={};
  for(const [ext,data] of [['gz',gz],['br',br]]){
   if(data.length>=raw.length||(ext==='br'&&data.length>=gz.length))continue;
   const file=path.join(dest,name+'.'+ext);
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,data,{flag:'wx'});
   versions[ext]={bytes:data.length,sha256:sha(data)};
  }
  receipt.files.push({path:name,bytes:raw.length,sha256:sha(raw),versions});
 }
 fs.writeFileSync(path.join(dest,'variants.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
 return receipt;
}
module.exports={prepare,smallestGzip};
if(require.main===module){
 assert.equal(process.argv.length,4,'expected PACKAGE NEW_DIRECTORY');
 const info=prepare(process.argv[2],process.argv[3]);
 console.log('Verified '+info.files.length+' local static assets for '+info.candidate);
}
