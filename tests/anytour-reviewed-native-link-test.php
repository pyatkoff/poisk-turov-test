<?php
/** Disposable gallery test. No production config, no credentials or provider clients in this file. */
declare(strict_types=1);
umask(0077);
$release=dirname(__DIR__);
require_once $release.'/tests/anytour-profile-enrichment-v1-test.php';
enrich_need($db->query('SELECT DATABASE()')->fetchColumn()==='anytour_profile_enrich_fixture','dedicated_fixture');
require_once $release.'/v2/data/local-tv-catalog-v1.php';
function check_gallery(bool $ok): void
{
    if (!$ok) throw new RuntimeException('gallery_check_line_'.debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS,1)[0]['line']);
}
$hash=fn($v)=>hash('sha256',AnyTourProfileEnrichmentV1::json($v));
$tv=190111;
$own=7302;

$region=5;
$picture="https://static.tourvisor.ru/hotel_pics/main400/$tv.jpg";
$insertCatalog($db,$tv,'Test '.$tv,'Prior text',$picture,[],[],'','');
$db->exec("UPDATE catalog_hotels SET country_id=1,region_id=$region,region_name='Хургада',
    subregion_id=NULL,subregion_name=NULL,rating=0,hotel_type=0,category=4 WHERE id=$tv");
$db->exec("DELETE FROM catalog_hotel_details WHERE hotel_id=$tv");
$saved=hotel_presentation_read_many($db,[$tv])['items'][0];
$seed=$saved;
$seed['description']=null;
$seed['primaryImage']=null;
$seed['images']=[];
$p=AnyTourCanonicalCatalog::initialProfile($seed);
// Real revision-one rows preserve the original key order, not the sorted HC-1 projection.
$original=AnyTourCanonicalCatalog::json($p);
$seedJson=AnyTourCanonicalCatalog::json($seed);
$seedHash=hash('sha256',$seedJson);
$db->prepare("INSERT INTO anytour_hotels(id,profile_json,profile_sha256,revision,is_active,created_at,updated_at)
    VALUES(?,?,?,1,1,UTC_TIMESTAMP(),UTC_TIMESTAMP())")->execute([$own,$original,hash('sha256',$original)]);
$insertAlias($db,$tv,$own);
$q=$db->prepare("SELECT source_json FROM anytour_hotel_sources WHERE namespace='anytour_local_id' AND external_key=?");
$q->execute([(string)$tv]); $record=json_decode($q->fetchColumn(),true);
$record['derived_from_source_sha256']=$seedHash;
$db->prepare("UPDATE anytour_hotel_sources SET source_json=?,source_sha256=? WHERE namespace='anytour_local_id' AND external_key=?")->execute([AnyTourProfileEnrichmentV1::json($record),$hash($record),(string)$tv]);
$db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
    VALUES('legacy_catalog',?,?,'saved_catalog',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())")
    ->execute([(string)$tv,$own,$seedJson,$seedHash]);
$previous=$readProfile($db,$own);
$before=$hash($previous['profile']+['id'=>$own,'catalog'=>'anytour','revision'=>$previous['revision']]);
$all=[];
foreach (range(1,10) as $n) $all[$n]="https://static.tourvisor.ru/hotel_pics/verybig/1/$tv-$n.jpg";
$photos=array_map(static fn($n)=>['url'=>$all[$n],'sha256'=>hash('sha256','fixture-'.$n)],[1,2,3,9,8]);
$target=['anytourHotelId'=>$own, 'localHotelId'=>$tv, 'fields'=>['images','primaryImage'],
    'coverReview'=>['photoSha256'=>$photos[0]['sha256'],'replaceRegional'=>false,
        'nativeGallery'=>['rawSha256'=>hash('sha256','fixture'),'observedAt'=>1798562452,'images'=>$photos]]];
$target['coverReview']['beforeSha256']=$before;
$target['coverReview']['savedSha256']=$hash($saved);
check_gallery(($saved['detailsFetchedAt']??null)===null);
$time='2026-12-29T18:00:00Z';

$db->exec('DROP TABLE IF EXISTS local_tv_legacy_links, local_tv_hotels');
$schema=file_get_contents($release.'/v2/data/migrations/20261010-local-tv-catalog.sql');
foreach(explode(';',preg_replace('/^\s*--.*$/m','',$schema)) as $stmt)if(trim($stmt)!=='')$db->exec($stmt);
$failure=function(array $item,string $reason)use($engine,$time){
    try { $engine->plan(1,$time,[$item]); } catch (DomainException $e) {
        if ($e->getMessage()===$reason) return;
        throw $e;
    }
    throw new LogicException('Expected hold '.$reason);
};
$failure($target,'HC1_COVER_NATIVE_TIME');
$native=$target['coverReview']['nativeGallery'];
$images=array_column($native['images'],'url');
$native['sourceKind']='linked_local_tv_v1';
$raw=['id'=>(string)$tv,'name'=>strtoupper($saved['name']),'country'=>['id'=>'1'],'region'=>['id'=>'5'],
    'images'=>array_map(static fn($url)=>['url'=>$url],array_values($all))];
check_gallery(count($raw['images'])===10);
$json=json_encode($raw,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
$native['rawSha256']=hash('sha256',$json);
$observed=gmdate('Y-m-d H:i:s',$native['observedAt']);

$db->prepare("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,state,discovery_json,
    content_json,manual_json,source_absent_json,revision)
    VALUES(?,NOW(),NOW(),NOW(),'pending','{}','{}','{}','[]',1)")->execute([$tv]);
// Another equally eligible hotel must remain untouched. Detect an accidental bulk migration.
$other=$tv+1;
$second=$seed;
$second['id']=$other;
$secondId=$insertHotel($db,AnyTourCanonicalCatalog::initialProfile($second));
$db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
    VALUES('legacy_catalog',?,?,'saved_catalog',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())")
    ->execute([(string)$other,$secondId,AnyTourProfileEnrichmentV1::json($second),$hash($second)]);
$db->prepare("INSERT INTO local_tv_hotels(id,first_seen_at,last_seen_at,pending_since,state,discovery_json,
    content_json,manual_json,source_absent_json,revision)
    VALUES(?,NOW(),NOW(),NOW(),'pending','{}','{}','{}','[]',1)")->execute([$other]);
$control=static fn()=>$db->query("SELECT * FROM local_tv_hotels WHERE id=$other")->fetch();
$untouched=$control();
$local=new LocalTvCatalogV1($db);
// An accepted fixture link already exists. The photo operation may never create or change it.
$profileRow=$db->query("SELECT id,profile_json,profile_sha256,revision,is_active FROM anytour_hotels WHERE id=$own")->fetch();
$sources=$db->query("SELECT namespace,external_key,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at
    FROM anytour_hotel_sources WHERE anytour_hotel_id=$own ORDER BY namespace,external_key")->fetchAll();
$history=LocalTvCatalogV1::json(['profile'=>$profileRow,'sources'=>$sources]);
$native['historySha256']=hash('sha256',$history);
$native['receiptSha256']=hash('sha256','synthetic-link-receipt');
$target['coverReview']['nativeGallery']=$native;
$proof=['approved'=>true,'images'=>$native['images'],'bytes'=>$json,
    'receiptSha256'=>$native['receiptSha256'],'observedAt'=>$native['observedAt']];
$reader=static function(PDO $connection,int $id,int $localId,array $g)use($db,$own,$tv,&$proof) {
    check_gallery($connection===$db && $connection->inTransaction() && $own===$id && $localId===$tv);
    return $proof;
};
$run=AnyTourProfileEnrichmentV1::forAcceptedLink($db,$reader);
enrich_expect(fn()=>$run->plan(1,$time),'HC1_LINK_SINGLE','no implicit demand queue');
$plan=static fn()=>$run->plan(1,$time,[$target]);
$apply=static fn($sha)=>$run->apply('hc1-linked-native-local-test',1,$time,$sha,[$target]);
$hold=static fn()=>enrich_expect($plan,'HC1_COVER_LINKED_NATIVE','expected hold');
$hold();
$insert=$db->prepare("INSERT INTO local_tv_legacy_links VALUES(?,?,?,?,'{}',NOW())");
$insert->execute([$own,$tv,$history,$native['historySha256']]);
$failure($target,'HC1_COVER_LINKED_NATIVE');
$beforePair=static fn()=>[
    $db->query("SELECT * FROM local_tv_hotels WHERE id=$tv")->fetch(),
    $db->query("SELECT * FROM local_tv_legacy_links WHERE old_local_id=$own")->fetchAll(),
    $db->query("SELECT * FROM anytour_hotels WHERE id=$own")->fetch(),
    $db->query("SELECT * FROM anytour_hotel_sources WHERE anytour_hotel_id=$own ORDER BY id")->fetchAll()
];
$intact=$beforePair();
$insert->execute([9999,$tv,$history,$native['historySha256']]);
$hold();
$db->exec('DELETE FROM local_tv_legacy_links WHERE old_local_id=9999');
$db->exec("UPDATE anytour_hotel_sources SET last_seen_at=DATE_ADD(last_seen_at, INTERVAL 1 SECOND)
    WHERE namespace='legacy_catalog' AND anytour_hotel_id=$own");
$hold();
$db->exec("UPDATE anytour_hotel_sources SET last_seen_at=DATE_SUB(last_seen_at, INTERVAL 1 SECOND)
    WHERE namespace='legacy_catalog' AND anytour_hotel_id=$own");
$initial=$proof;
foreach (['approved'=>false,'bytes'=>$json."\n",'receiptSha256'=>str_repeat('a',64),
    'images'=>array_reverse($native['images']),'observedAt'=>$native['observedAt']+1] as $k=>$v) {
    $proof[$k]=$v;
    $hold();
    $proof=$initial;
}
$db->exec("UPDATE local_tv_hotels SET manual_json='{\"images.0\":\"user\"}' WHERE id=$tv");
$hold();
$db->exec("UPDATE local_tv_hotels SET manual_json='{}' WHERE id=$tv");
$proposal=$plan();
check_gallery($proposal['status']==='prepared_read_only' && $proposal['writes']===0 && $beforePair()===$intact);
$sha=$proposal['planSha256'];
enrich_expect(fn()=>$apply(str_repeat('f',64)),'PLAN_DRIFT','reject stale plan');
$proof['approved']=false;
enrich_expect(fn()=>$apply($sha),'HC1_COVER_LINKED_NATIVE','approval must remain valid');
$proof=$initial;
check_gallery($beforePair()===$intact);
$db->exec("CREATE TRIGGER reject_test_origin AFTER INSERT ON anytour_hotel_sources
    FOR EACH ROW UPDATE anytour_hotels SET revision=revision+1 WHERE id=$secondId");
try { enrich_expect(fn()=>$apply($sha),'HC1_LINK_PLAN','guard hidden trigger writes'); }
finally { $db->exec('DROP TRIGGER reject_test_origin'); }
check_gallery($beforePair()===$intact);
// Force a late error after both pending photo writes and verify rollback of the complete pair.
$db->exec("ALTER TABLE anytour_hotel_sources ADD CONSTRAINT fixture_deny_receipt
    CHECK (external_key<>'$own:2' OR namespace<>'profile_enrichment:legacy_saved_v1')");
enrich_expect(fn()=>$apply($sha),'fixture_deny_receipt','fail on provenance');
check_gallery(!$db->inTransaction() && $beforePair()===$intact && $untouched===$control());
$drop=str_contains((string)$db->query('SELECT VERSION()')->fetchColumn(),'MariaDB')?'DROP CONSTRAINT':'DROP CHECK';
$db->exec("ALTER TABLE anytour_hotel_sources $drop fixture_deny_receipt");
$result=$apply($sha);
check_gallery($result['status']==='committed_verified' && $result['legacyLinkWrites']===0
    && $result['localTvProfilesUpdated']===1 && $result['profilesUpdated']===1 && $result['provenanceWrites']===1
    && $result['fieldCounts']===['images'=>1,'primaryImage'=>1] && !$result['mappingWrites'] && !$result['supplierCalls']);
$again=$plan();
check_gallery($again['selected']===[] && $apply($again['planSha256'])['profilesUpdated']===0);
$after=$beforePair();
check_gallery($after[1]===$intact[1]);
$receiptRow=$after[3][2];
$receipt=json_decode($receiptRow['source_json'],true,64,JSON_THROW_ON_ERROR);
check_gallery($receiptRow['source_sha256']===hash('sha256',$receiptRow['source_json'])
    && $receipt['previous_profile_sha256']===$profileRow['profile_sha256']
    && $receipt['result_profile_sha256']===$after[2]['profile_sha256']
    && $receipt['source_kind']==='reviewed_tourvisor_gallery' && $receipt['source_raw_sha256']===$native['rawSha256']
    && $receipt['details_fetched_at']===$observed && $receipt['cover_review']['seedSha256']===$seedHash
    && $hash($receipt['cover_review']['nativeGallery'])===$hash($native)
    && $receipt['fields_filled']===['images','primaryImage']);
// Same URLs are insufficient when the retained bridge receipt differs.
$wrong=$receipt;
$wrong['cover_review']['nativeGallery']['receiptSha256']=hash('sha256','foreign receipt');
$change=$db->prepare('UPDATE anytour_hotel_sources SET source_json=?,source_sha256=? WHERE id=?');
$change->execute([AnyTourProfileEnrichmentV1::json($wrong),$hash($wrong),$receiptRow['id']]);
enrich_expect($plan,'HC1_COVER_REVIEW_MISMATCH','proof substitution');
$change->execute([$receiptRow['source_json'],$receiptRow['source_sha256'],$receiptRow['id']]);
check_gallery($beforePair()===$after && $plan()['selected']===[]);
$expect=$intact[0];
$expect['revision']=2;
$expect['manual_json']=LocalTvCatalogV1::json(['primaryImage'=>$images[0],'images'=>$images]);
check_gallery($after[0]===$expect);
$ownView=(new AnyTourCanonicalCatalog($db))->readLegacyProfiles([$tv])['items'][0];
$item=$local->read([$own],true)['items'][0];
check_gallery($ownView['id']===$own && $ownView['images']===$images && $ownView['primaryImage']===$item['primaryImage']);
check_gallery($item['id']===$tv && $item['images']===$images && $item['contentState']==='pending' && !$item['detailsAvailable']);
check_gallery($untouched===$control());
check_gallery((int)$db->query('SELECT COUNT(*) FROM local_tv_legacy_links')->fetchColumn()===1);
check_gallery($hash(hotel_presentation_read_many($db,[$tv])['items'][0])===$hash($saved));
echo "SYNTHETIC_MEDIA_ONLY_OK links_changed=0 LOCAL=5 NEXT=5 repeated_updates=0 legacy_changes=0 raw_changes=0 control_intact=1\n";
