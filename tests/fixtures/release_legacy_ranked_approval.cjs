'use strict';

// Source-pinned read-only predicates from APP 32bf2773407eb912785eecd0cc85d3596d85d73e.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const REPOSITORY = 'pyatkoff/max-search-bot';
const API_ROOT = '/repos/' + REPOSITORY;
const PREFIX = '.github/workflows/';
const MAX_RECORD = 128 * 1024;
const MAX_ARCHIVE = 4 * 1024 * 1024;
const RANKED_INPUT_BRANCH = /^ops\/anytour-hotel-ranked-plan-([0-9a-f]{64})$/;
const RANKED_CHUNK_DIGEST = '12d7accbf56f3a5a159ac08209168e34b34c3bcd61fdac15702b432eaa7864ce';
const sha = v => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const positive = v => (typeof v === 'string' && /^[1-9][0-9]{0,15}$/.test(v)
  && Number.isSafeInteger(Number(v))) || (Number.isSafeInteger(v) && v > 0);
const HOTEL_FOUR_TRANSFER = Object.freeze({branch:'ops/anytour-hotel-four-apply-20261123',
  workflow:PREFIX+'edit-1566-historical-telegram-with-channel-default.yml',job:'transfer',operation:'hotel_four_transfer',
  owner:'pyatkoff',owner_id:226193297,repository_id:1342493152,
  plan_path:'config/anytour_existing_post_transfer_four_20261123.json',plan_size:11972,
  plan_blob:'648e68b7395fcab65c321448b1a6a68554de17dc',
  plan_digest:'fdda41801951a033715b5ca5d567ef348f2ee885ab40074d35dfa8151d52de56'});
const HOTEL_NEXT_TRANSFER = Object.freeze({...HOTEL_FOUR_TRANSFER,
  branch:'ops/anytour-hotel-next-apply-20261123',
  workflow:PREFIX+'edit-1566-next-historical-telegram.yml',operation:'hotel_next_transfer',
  plan_path:'config/anytour_existing_post_transfer_next_20261123.json',plan_size:5520,
  plan_blob:'297bed885e03f3422e624ac3dff6fd873e689135',
  plan_digest:'30f93518da51279979f7669538f7c09f6096733e9423f755dc21981af821b98d'});
const HOTEL_MAX_SUGAR_TRANSFER = Object.freeze({...HOTEL_FOUR_TRANSFER,
  branch:'ops/anytour-max-sugar-marina-800-apply-20261123',
  workflow:PREFIX+'edit-1566-max-sugar-marina.yml',operation:'hotel_max_sugar_transfer',
  plan_path:'config/anytour_existing_post_transfer_max_800.json',plan_size:1387,
  plan_blob:'34a610598ddd0db2213851ef12af7b3347931d3a',
  plan_digest:'536eac513fc1491363b27d9a909043abfb3ef6fece67245327d1e49eac1f2ab6'});
const HOTEL_MAX_SUGAR_PUBLIC_RECOVERY = Object.freeze({...HOTEL_MAX_SUGAR_TRANSFER,
  branch:'ops/anytour-max-sugar-marina-800-recover-public-caption-20261124',operation:'hotel_max_sugar_public_recovery'});
const ORIGINAL_MAX_SUGAR_PUBLIC_FAILURE = Object.freeze({
  run:45286514435,job:138084128385,sha:'cb63be5342d575cf6515a1f5ea408b186a5908d9',
  artifact:14872141610,digest:'sha256:f3bbc4498062ab72dd7bedae5b9b415ca2874761aedfbbad221dadc179ff9420'});
const HOTEL_RANKED_46 = Object.freeze({...HOTEL_FOUR_TRANSFER,
  branch:'ops/anytour-hotel-ranked-46-apply-20261123',workflow:PREFIX+'edit-1566-ranked-46-historical-telegram.yml',operation:'hotel_ranked_46_transfer',
  plan_path:'config/anytour_ranked_46_20261123.json',plan_size:712,plan_blob:'f3e0d4ee289f189eb5c43aaf85f8024c3de801ba',
  plan_digest:'30d58e6649877a0eb07deb7e2fddcfa99c92081aac5fbef8c3c2b1d7a4a92833',native_run:'45175721919',native_artifact:14818587717,
  native_zip_bytes:94348,native_zip_digest:'cf776ab108e8b023aaf6217fa1d5e43dce6047d462e2c96295cc94175332d0cc'});
class Refusal extends Error { constructor(code) { super(code); this.code = code; } }
function requireValue(ok, code) { if (!ok) throw new Refusal(code); }
function gitBlob(bytes) {
  return crypto.createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
}

// JSON.parse alone silently accepts duplicate authority fields. This bounded
// parser rejects duplicate keys, nonfinite numbers and excessive nesting.
function parseJson(input, limit = MAX_RECORD) {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(String(input),'utf8');
  requireValue(bytes.length > 0 && bytes.length <= limit, 'json_size_limit');
  let text;
  try { text = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { throw new Refusal('invalid_json_encoding'); }
  let i=0,nodes=0;
  const white=()=>{while(i<text.length && /[\x20\t\r\n]/.test(text[i]))i++;};
  const string=()=>{
    const start=i++;
    while(i<text.length) {
      if(text[i]==='\\'){i+=2;continue;}
      if(text[i++]==='"') {
        try { return JSON.parse(text.slice(start,i)); } catch { throw new Refusal('invalid_json'); }
      }
    }
    throw new Refusal('invalid_json');
  };
  const value=depth=>{
    requireValue(depth<=32 && ++nodes<=20000,'json_structure_limit'); white();
    if(text[i]==='"')return string();
    if(text[i]==='{'){
      i++;white();const out=Object.create(null),seen=new Set();
      if(text[i]==='}'){i++;return out;}
      while(i<text.length){
        white();requireValue(text[i]==='"','invalid_json');const k=string();
        requireValue(!seen.has(k),'duplicate_json_key');seen.add(k);white();
        requireValue(text[i++]===':','invalid_json');out[k]=value(depth+1);white();
        if(text[i]==='}'){i++;return out;}
        requireValue(text[i++ ]===',','invalid_json');
      }
    } else if(text[i]==='['){
      i++;white();const out=[];
      if(text[i]===']'){i++;return out;}
      while(i<text.length){
        out.push(value(depth+1));white();if(text[i]===']'){i++;return out;}
        requireValue(text[i++ ]===',','invalid_json');
      }
    } else {
      for(const [literal,result] of [['true',true],['false',false],['null',null]])
        if(text.startsWith(literal,i)){i+=literal.length;return result;}
      const m=/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(i));
      if(m){i+=m[0].length;const x=Number(m[0]);requireValue(Number.isFinite(x)
        && (!Number.isInteger(x)||Number.isSafeInteger(x)),'invalid_number');return x;}
    }
    throw new Refusal('invalid_json');
  };
  const out=value(0);white();requireValue(i===text.length,'invalid_json');return out;
}
async function approvedRankedInput(api, head, digest, branch) {
  requireValue(sha(head) && RANKED_INPUT_BRANCH.exec(branch)?.[1]===digest
    && digest!==HOTEL_RANKED_46.plan_digest,'ranked_input_not_approved');
  const read = async path => {
    const item = await api('GET',API_ROOT+'/contents/'+path+'?ref='+head);
    requireValue(item?.type==='file' && item.path===path && item.encoding==='base64'
      && Number.isSafeInteger(item.size) && item.size>0 && item.size<=64000 && typeof item.content==='string','ranked_input_changed');
    const encoded=item.content.replace(/\n/g,''), bytes=Buffer.from(encoded,'base64');
    requireValue(bytes.toString('base64')===encoded && bytes.length===item.size && gitBlob(bytes)===item.sha,'ranked_input_changed');
    return {document:parseJson(bytes), blob:item.sha, bytes:item.size, digest:crypto.createHash('sha256').update(bytes).digest('hex')};
  };
  const approvals=(await read('config/anytour_ranked_approved_indexes.json')).document;
  requireValue(Array.isArray(approvals),'ranked_input_not_approved');
  const entries=approvals.filter(row=>row?.sha256===digest);
  requireValue(entries.length===1 && /^config\/anytour_[a-z0-9_]+\.json$/.test(entries[0].path),'ranked_input_not_approved');
  const item=await read(entries[0].path), index=item.document, proof=index.native_preflight, source=index.native_source;
  requireValue(item.digest===digest && index.schema===1 && Array.isArray(index.plans) && index.plans.length===1
    && /^[a-f0-9]{64}$/.test(index.plans[0].sha256) && index.plans[0].sha256!==RANKED_CHUNK_DIGEST
    && proof?.run_attempt===1 && typeof proof.run_id==='string' && positive(proof.run_id)
    && Number.isSafeInteger(proof.artifact_id) && positive(proof.artifact_id) && sha(source?.head_sha)
    && positive(source.job_id) && typeof source.step==='string' && /^[a-zA-Z0-9 ,.()_-]{1,150}$/.test(source.step)
    && /^[a-zA-Z0-9_-]{1,100}$/.test(source.artifact_name) && /^[0-9a-f]{64}$/.test(proof.artifact_zip_sha256)
    && Number.isSafeInteger(index.native_zip_bytes) && index.native_zip_bytes>0 && index.native_zip_bytes<=MAX_ARCHIVE,
    'ranked_input_proof_invalid');
  return {...HOTEL_RANKED_46, branch, operation:'hotel_ranked_approved_input', plan_path:entries[0].path,
    plan_size:item.bytes, plan_blob:item.blob, plan_digest:digest, native_run:proof.run_id, native_artifact:proof.artifact_id,
    native_zip_bytes:index.native_zip_bytes, native_zip_digest:proof.artifact_zip_sha256, native_source:source};
}

async function compareApproval() {
  const head = 'a'.repeat(40);
  const digest = 'b'.repeat(64);
  const selected = 'config/anytour_fixture_index.json';
  const approvals = 'config/anytour_ranked_approved_indexes.json';
  const branch = 'ops/anytour-hotel-ranked-plan-' + digest;
  const outcomes = {};
  for (const active of [true, false]) {
    const seen = [];
    const api = async (method, url) => {
      assert.equal(method, 'GET');
      const path = url.replace(API_ROOT + '/contents/', '').replace('?ref=' + head, '');
      seen.push(path);
      if (path === selected) throw new Refusal('fixture_index_requested');
      assert.equal(path, approvals);
      const bytes = Buffer.from(JSON.stringify(active ? [{sha256:digest,path:selected}] : []));
      return {type:'file',path,encoding:'base64',size:bytes.length,sha:gitBlob(bytes),content:bytes.toString('base64')};
    };
    try {
      await approvedRankedInput(api, head, digest, branch);
      assert.fail('Unexpected full packet admission in fixture');
    } catch (error) {
      const expected = active ? 'fixture_index_requested' : 'ranked_input_not_approved';
      assert.equal(error.code, expected);
      assert.deepEqual(seen, active ? [approvals, selected] : [approvals]);
      outcomes[active ? 'active' : 'revoked'] = error.code;
    }
  }
  console.log(JSON.stringify(outcomes));
}
compareApproval().catch(error => { console.error(error); process.exitCode = 1; });
