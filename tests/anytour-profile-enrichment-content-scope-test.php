<?php
/** HC-1 opt-in scope. All records are fictional; only the disposable CI DB is allowed. */
declare(strict_types=1);
require_once __DIR__ . '/../v2/data/anytour-profile-enrichment-v1.php';

$checked = 0;
function hc1_need(bool $ok, string $label): void {
    global $checked;
    if (!$ok) throw new RuntimeException('HC1_CHECK_FAILED:' . $label);
    ++$checked;
}
function hc1_reject(callable $call, string $needle): void {
    try { $call(); } catch (Throwable $e) {
        hc1_need(str_contains($e->getMessage(), $needle), 'expected ' . $needle . ', got ' . $e->getMessage());
        return;
    }
    throw new RuntimeException('HC1_EXPECTED_REJECTION:' . $needle);
}
$scopeMethod = new ReflectionMethod(AnyTourProfileEnrichmentV1::class, 'contentScope');
$normalize = static fn(?array $value, int $limit): ?array => $scopeMethod->invoke(null, $value, $limit);
$target = static fn(int $local, int $own, array $fields): array =>
    ['localHotelId'=>$local,'anytourHotelId'=>$own,'fields'=>$fields];
$a=$target(101,1,['images','description','primaryImage']);
$b=$target(202,2,['images']);
hc1_need($normalize(null,250)===null,'null is the only default queue selector');
$normalized=$normalize([$b,$a],2);
hc1_need(array_keys($normalized)===[1,2],'stable ID order');
hc1_need($normalized[1]['fields']===['description','images','primaryImage'],'stable field order');
$rankedSql=new ReflectionMethod(AnyTourProfileEnrichmentV1::class,'rankedSql');
$scopedSql=$rankedSql->invoke(null,$normalized);
hc1_need(str_contains($scopedSql,'FROM tour_price_observations WHERE hotel_id IN (101,202) AND observed_at<=:through GROUP BY hotel_id')
    && str_contains($scopedSql,'AND h.id IN (1,2)'),'restrict demand by local IDs before grouping, profiles by own IDs');
hc1_need($rankedSql->invoke(null,null)===str_replace(['hotel_id IN (101,202) AND ',' AND h.id IN (1,2)'],'',$scopedSql),
    'unscoped demand query differs only by the two filters');
foreach ([[],[$a,$a],[$a,$target(101,3,['images'])],[$a+['extra'=>1]],
    [$target(101,1,[])],[$target(101,1,['images','images'])],[$target(101,1,['rating'])],
    [$target(101,1,['hotelInformation.meals'])],[$target(101,1,[null])],
    array_fill(0,21,$a),[9=>$a]] as $bad) {
    hc1_reject(fn()=> $normalize($bad,count($bad)), 'ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE');
}
hc1_reject(fn()=> $normalize([$a],2), 'ANYTOUR_PROFILE_ENRICH_CONTENT_SCOPE');
hc1_reject(fn()=> $normalize([$target(0,1,['images'])],1), 'ANYTOUR_PROFILE_ENRICH_ID');
hc1_reject(fn()=> $normalize([['localHotelId'=>'1 OR 1','anytourHotelId'=>1,'fields'=>['images']]],1), 'ANYTOUR_PROFILE_ENRICH_ID');
$coverReview=['beforeSha256'=>str_repeat('a',64),'savedSha256'=>str_repeat('b',64),
    'photoSha256'=>str_repeat('c',64),'replaceRegional'=>true];
$pair=$target(101,1,['primaryImage','images'])+['coverReview'=>$coverReview];
hc1_need($normalize([$pair],1)[1]['coverReview']===$coverReview,'explicit photo evidence');
$other = $target(202,2,['images','primaryImage']) + ['coverReview'=>array_replace($coverReview,
    ['beforeSha256'=>hash('sha256','other before'),'savedSha256'=>hash('sha256','other saved'),'replaceRegional'=>false])];
hc1_reject(fn()=> $normalize([$pair,$other],2),'HC1_COVER_DUPLICATE_PHOTO');
$other['coverReview']['photoSha256']=hash('sha256','different photo');
hc1_need(count($normalize([$other,$pair],2))===2,'distinct reviewed photos allowed');
foreach ([['coverReview'=>null],['fields'=>['images']],['fields'=>['primaryImage','images','description']]] as $change) {
    hc1_reject(fn()=> $normalize([array_replace($pair,$change)],1),'CONTENT_SCOPE_COVER');
}
foreach (['beforeSha256'=>'','savedSha256'=>'fake','photoSha256'=>0,'replaceRegional'=>1,'unrelated'=>true] as $key=>$value) {
    $bad=$pair; $bad['coverReview'][$key]=$value;
    hc1_reject(fn()=> $normalize([$bad],1),'CONTENT_SCOPE_COVER');
}
hc1_reject(fn()=> $scopeMethod->invoke(null,[$pair],1,true),'CONTENT_SCOPE');
$withNative = static function (array $entry, int $count = 2): array {
    $local = $entry['localHotelId'];
    $photos = [];
    for ($i = 0; $i < $count; ++$i) {
        $photos[] = ['url'=>"https://static.tourvisor.ru/hotel_pics/verybig/1/$local-900$i.jpg",
            'sha256'=>$i === 0 ? $entry['coverReview']['photoSha256'] : hash('sha256',"mock file $local $i")];
    }
    $entry['coverReview']['nativeGallery'] = ['rawSha256'=>hash('sha256',"mock response $local"),
        'observedAt'=>strtotime('2026-09-17T20:30:00Z'),'images'=>$photos];
    return $entry;
};
$native = $withNative($pair);
$gallery = $native['coverReview']['nativeGallery'];
foreach ([1,10] as $count) {
    $good = $withNative($pair,$count);
    hc1_need($normalize([$good],1)[1]['coverReview']===$good['coverReview'],'native gallery bounds');
}
hc1_reject(fn()=> $scopeMethod->invoke(null,[$native],1,true),'CONTENT_SCOPE');
hc1_reject(fn()=> $normalize([$withNative($pair,11)],1),'NATIVE_GALLERY');
foreach ([null, $gallery+['extra'=>true], array_replace($gallery,['rawSha256'=>'invalid']),
    array_replace($gallery,['observedAt'=>'1798562451']), array_replace($gallery,['observedAt'=>0]),
    array_replace($gallery,['images'=>[]]), array_replace($gallery,['images'=>[1=>$gallery['images'][0]]])] as $wrong) {
    $bad=$native; $bad['coverReview']['nativeGallery']=$wrong;
    hc1_reject(fn()=> $normalize([$bad],1),'NATIVE_GALLERY');
}
$first=$gallery['images'][0]['url'];
foreach ([$first,$first.'?x=1',$first.'#tail',str_replace('/101-', '/102-', $first),
    str_replace('/1/', '/4/', $first), str_replace('static.', 'evil.', $first),
    'https://static.tourvisor.ru/hotel_pics/reg-400/40.jpg','https://static.tourvisor.ru/hotel_pics/main400/101.jpg'] as $url) {
    $bad=$native; $bad['coverReview']['nativeGallery']['images'][1]['url']=$url;
    hc1_reject(fn()=> $normalize([$bad],1),'NATIVE_IMAGE');
}
$bad=$native; $bad['coverReview']['nativeGallery']['images'][1]['sha256']='invalid';
hc1_reject(fn()=> $normalize([$bad],1),'NATIVE_IMAGE');
$bad=$native; $bad['coverReview']['photoSha256']=hash('sha256','another photo');
hc1_reject(fn()=> $normalize([$bad],1),'NATIVE_PRIMARY');
$bad=$native; $bad['coverReview']['nativeGallery']['images'][1]['sha256']=$coverReview['photoSha256'];
hc1_reject(fn()=> $normalize([$bad],1),'DUPLICATE_PHOTO');
$bad=$withNative($other); $bad['coverReview']['nativeGallery']['rawSha256']=$gallery['rawSha256'];
hc1_reject(fn()=> $normalize([$native,$bad],2),'DUPLICATE_SOURCE');
$bad=$other; $bad['coverReview']['photoSha256']=$gallery['images'][1]['sha256'];
hc1_reject(fn()=> $normalize([$native,$bad],2),'DUPLICATE_PHOTO');
hc1_reject(fn()=> $normalize([$withNative($bad),$native],2),'DUPLICATE_PHOTO');
$regional='https://static.tourvisor.ru/hotel_pics/reg-400/40.jpg';
$remove=new ReflectionMethod(AnyTourProfileEnrichmentV1::class,'withoutImportedRegion');
foreach ([$regional.'?x=1',str_replace('/40.', '/41.', $regional),'https://own.example/40.jpg',
    'https://other.example/hotel_pics/reg-400/40.jpg'] as $candidate) {
    hc1_reject(fn()=> $remove->invoke(null,['primaryImage'=>$candidate,'images'=>[$candidate]],40),'NOT_SOLE_REGION');
}
hc1_reject(fn()=> $remove->invoke(null,['primaryImage'=>$regional,'images'=>[$regional,'https://img.example/2.jpg']],40),'NOT_SOLE_REGION');
$regionId=new ReflectionMethod(AnyTourProfileEnrichmentV1::class,'coverRegionId');
$geo=['name'=>'Sample hotel','country'=>['id'=>4,'name'=>'Country'],'region'=>['id'=>40,'name'=>'Coast'],
    'subRegion'=>['id'=>401,'name'=>'Bay']];
$ownGeo=AnyTourCanonicalCatalog::initialProfile($geo);
hc1_need($regionId->invoke(null,$geo,$geo,$ownGeo)===40,'use proven region ID despite canonical ID removal');
foreach (['country','region','subRegion'] as $field) {
    $changed=$geo; ++$changed[$field]['id'];
    hc1_reject(fn()=> $regionId->invoke(null,$geo,$changed,$ownGeo),'COVER_GEOGRAPHY_CHANGED');
    $changed=$geo; $changed[$field]['name']='Other';
    hc1_reject(fn()=> $regionId->invoke(null,$geo,$changed,$ownGeo),'COVER_GEOGRAPHY_CHANGED');
    hc1_reject(fn()=> $regionId->invoke(null,$geo,$geo,AnyTourCanonicalCatalog::initialProfile($changed)),'COVER_GEOGRAPHY_CHANGED');
    $changed=$geo; $changed[$field]['id']=0;
    hc1_reject(fn()=> $regionId->invoke(null,$changed,$changed,$ownGeo),'COVER_GEOGRAPHY_CHANGED');
}
$noBay=$geo; $noBay['subRegion']=null;
hc1_need($regionId->invoke(null,$noBay,$noBay,AnyTourCanonicalCatalog::initialProfile($noBay))===40,'optional subregion absent throughout');
hc1_reject(fn()=> $regionId->invoke(null,$geo,$noBay,$ownGeo),'COVER_GEOGRAPHY_CHANGED');
hc1_reject(fn()=> $regionId->invoke(null,$noBay,$geo,$ownGeo),'COVER_GEOGRAPHY_CHANGED');
if (getenv('HC1_SCOPE_PURE_ONLY')==='1') {
    echo 'HC1_SCOPE_PURE_OK checks=' . $checked . "\n";
    exit(0);
}
// Reuse the existing guarded fixture/schema/factories and execute its legacy tests unchanged.
require __DIR__ . '/anytour-profile-enrichment-v1-test.php';
$through='2026-09-17T21:00:00Z';
$h5=$insertHotel($db,$baseProfile('HC1 scoped hotel')); $insertAlias($db,505,$h5);
$insertCatalog($db,505,'HC1 scoped hotel','Exact saved description','https://img.example/505.jpg',['Pool'],['Spa'],'DO NOT COPY MEAL','DO NOT COPY ROOM');
$p6=$baseProfile('HC1 own content');
$p6['description']='Preserve manual text'; $p6['primaryImage']='https://own.example/606.jpg';
$p6['images']=['https://own.example/gallery.jpg'];
$h6=$insertHotel($db,$p6); $insertAlias($db,606,$h6);
$insertCatalog($db,606,'HC1 own content','Do not overwrite','https://img.example/606.jpg',[],[],'OTHER MEAL','OTHER ROOM');
$scope=[$target(505,$h5,['primaryImage','images','description']),$target(606,$h6,['primaryImage','images','description'])];
$untouched=$readProfile($db,$h3);
$emptyDemand=$engine->plan(2,$through,$scope);
$observe($db,303,'user_search','2026-09-17 20:59:00',100);
$observe($db,505,'user_search','2026-09-17 21:00:01',1);
hc1_need($engine->plan(2,$through,$scope)===$emptyDemand,'outside scope and after cutoff leave the plan unchanged');
$observe($db,505,'scheduled_monitor','2026-09-17 20:00:00',2);
$observe($db,505,'user_search','2026-09-17 21:00:00',1);
hc1_reject(fn()=> $engine->apply('hc1-demand-drift',2,$through,$emptyDemand['planSha256'],$scope),'ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
$explain=$db->prepare('EXPLAIN '.$rankedSql->invoke(null,$normalize($scope,2)));
$explain->execute(['through'=>'2026-09-17 21:00:00']);
$demandAccess=array_column($explain->fetchAll(PDO::FETCH_ASSOC),null,'table')['tour_price_observations']??[];
hc1_need(($demandAccess['key']??null)==='ix_hotel_seen' && in_array($demandAccess['type'],['ref','range'],true),
    'scoped demand uses the fixture hotel index without a full scan');
$plan=$engine->plan(2,$through,$scope);
hc1_need($plan['selected'][0]['demand']===['userSearches'=>1,'observations'=>3,'lastSeenAt'=>'2026-09-17 21:00:00'],
    'demand retains all sources and includes the exact cutoff');
hc1_need($plan['writes']===0 && count($plan['selected'])===1,'only exact fillable target, not demand leader');
hc1_need($plan['selected'][0]['anytourHotelId']===$h5,'selected exact own ID');
hc1_need(array_keys($plan['selected'][0]['patch'])===['description','primaryImage','images'],'only three content fields');
hc1_need(hash('sha256',$plan['selected'][0]['beforeProfileJson'])===$plan['selected'][0]['expectedProfileSha256'],'exact private before-image');
hc1_need(strlen($plan['selected'][0]['expectedAliasSha256'])===64,'alias evidence is bound');
$canonicalScope=$plan['contentScope'];
hc1_need($engine->plan(2,$through,array_reverse($scope))['planSha256']===$plan['planSha256'],'order-independent same plan');
// A changed field scope cannot reuse a broader plan hash.
$narrow=[$target(505,$h5,['images']),$target(606,$h6,['images'])];
hc1_reject(fn()=> $engine->apply('hc1-wrong-scope',2,$through,$plan['planSha256'],$narrow),'ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
hc1_need($readProfile($db,$h5)['revision']===1,'scope drift writes nothing');
hc1_reject(fn()=> $engine->plan(1,$through,[$target(999,$h5,['images'])]),'ANYTOUR_PROFILE_ENRICH_SCOPE_IDENTITY');
hc1_reject(fn()=> $engine->plan(1,$through,[$target(999,999999,['images'])]),'ANYTOUR_PROFILE_ENRICH_SCOPE_IDENTITY');
// Source changes between plan and apply must also reject without a partial write.
$db->exec("UPDATE catalog_hotel_details SET description='Changed evidence' WHERE hotel_id=505");
hc1_reject(fn()=> $engine->apply('hc1-source-drift',2,$through,$plan['planSha256'],$scope),'ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
$db->exec("UPDATE catalog_hotel_details SET description='Exact saved description' WHERE hotel_id=505");
// Even a valid alias with the same two IDs cannot silently change its provenance.
$q=$db->prepare("SELECT source_json,source_sha256 FROM anytour_hotel_sources WHERE namespace='anytour_local_id' AND external_key=?");
$q->execute(['505']); $aliasBefore=$q->fetch();
$alias=json_decode($aliasBefore['source_json'],true,512,JSON_THROW_ON_ERROR);
$alias['derived_from_source_sha256']=str_repeat('b',64);
$j=AnyTourProfileEnrichmentV1::json($alias);
$u=$db->prepare("UPDATE anytour_hotel_sources SET source_json=?,source_sha256=? WHERE namespace='anytour_local_id' AND external_key=?");
$u->execute([$j,hash('sha256',$j),'505']);
hc1_reject(fn()=> $engine->apply('hc1-alias-drift',2,$through,$plan['planSha256'],$scope),'ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
$u->execute([$aliasBefore['source_json'],$aliasBefore['source_sha256'],'505']);
$result=$engine->apply('hc1-content-only',2,$through,$plan['planSha256'],$scope);
hc1_need($result['status']==='committed_verified' && $result['profilesUpdated']===1 && $result['fieldsFilled']===3,'scoped commit verified');
hc1_need($result['fieldCounts']===['description'=>1,'images'=>1,'primaryImage'=>1],'three fields only');
$after=$readProfile($db,$h5); $expected=$baseProfile('HC1 scoped hotel');
foreach ($plan['selected'][0]['patch'] as $key=>$value) $expected[$key]=$value;
hc1_need(AnyTourProfileEnrichmentV1::json($after['profile'])===AnyTourProfileEnrichmentV1::json($expected),'all other profile fields byte-semantically preserved');
hc1_need($readProfile($db,$h6)['revision']===1,'manual profile not written');
hc1_need(AnyTourProfileEnrichmentV1::json($readProfile($db,$h6)['profile'])===AnyTourProfileEnrichmentV1::json($p6),'manual content exact');
hc1_need($readProfile($db,$h3)===$untouched,'unscoped demand hotel untouched');
$repeat=$engine->plan(2,$through,$scope);
hc1_need($repeat['selected']===[],'repeat does not advance to another hotel');
$noop=$engine->apply('hc1-noop',2,$through,$repeat['planSha256'],$scope);
hc1_need($noop['profileWrites']===0 && $noop['provenanceWrites']===0,'verified no-op');
hc1_reject(fn()=> $engine->apply('hc1-stale-plan',2,$through,$plan['planSha256'],$scope),'ANYTOUR_PROFILE_ENRICH_PLAN_DRIFT');
hc1_need(!array_key_exists('contentScope',$engine->plan(1,$through)),'legacy default output remains unchanged');
// Per-target masks: a stored description must not be filled when this target allows only images.
$h7=$insertHotel($db,$baseProfile('HC1 partial scope')); $insertAlias($db,707,$h7);
$insertCatalog($db,707,'HC1 partial scope','Must remain unselected','https://img.example/707.jpg',[],[],'M','R');
$only=[$target(707,$h7,['images'])]; $p=$engine->plan(1,$through,$only);
$r=$engine->apply('hc1-gallery-only',1,$through,$p['planSha256'],$only);
$after=$readProfile($db,$h7);
hc1_need($r['fieldCounts']===['images'=>1] && $after['profile']['description']===null && $after['profile']['primaryImage']===null,'per-target mask enforced at commit');
hc1_need($r['mappingWrites']===0 && $r['supplierCalls']===0 && $r['legacyWrites']===0,'protected boundaries unchanged');
// Explicit HC-1 review can repair an original placeholder, never a partial or manually changed gallery.
$hcHash=static fn(array $v): string=>hash('sha256',AnyTourProfileEnrichmentV1::json($v));
$hcImage=static fn(int $id): string=>'https://static.tourvisor.ru/hotel_pics/main400/'.$id.'.jpg';
$mediaScope=[]; $nativeScope=[]; $initial=[];
foreach ([901,902,903,904,905] as $local) {
    $insertCatalog($db,$local,'Cover '.$local,'Other saved text',$hcImage($local),[],[],'','');
    if ($local>=904) $db->exec("UPDATE catalog_hotels SET country_id=1 WHERE id=$local");
    $db->exec("UPDATE catalog_hotel_details SET images_json=NULL WHERE hotel_id=$local");
    if ($local===903) $db->exec("DELETE FROM catalog_hotel_details WHERE hotel_id=$local");
    $saved=hotel_presentation_read_many($db,[$local])['items'][0];
    $seed=$saved; $seed['description']=$local===903 ? 'Keep imported text' : null;
    $replace=in_array($local,[901,904],true);
    $seed['primaryImage']=$replace ? $regional : null;
    $seed['images']=$replace ? [$regional] : [];
    $profile=AnyTourCanonicalCatalog::initialProfile($seed);
    $id=$insertHotel($db,$profile); $insertAlias($db,$local,$id);
    $q->execute([(string)$local]);
    $record=json_decode($q->fetch()['source_json'],true,32,JSON_THROW_ON_ERROR);
    $record['derived_from_source_sha256']=$hcHash($seed);
    $u->execute([AnyTourProfileEnrichmentV1::json($record),$hcHash($record),(string)$local]);
    $db->prepare("INSERT INTO anytour_hotel_sources(namespace,external_key,anytour_hotel_id,acquired_via,source_json,source_sha256,first_seen_at,last_seen_at)
        VALUES('legacy_catalog',?,?,'saved_catalog',?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())")
        ->execute([(string)$local,$id,AnyTourProfileEnrichmentV1::json($seed),$hcHash($seed)]);
    if ($local===902 || $local===905) {
        // A proven later text-only revision must still allow the empty pair.
        $textScope=[$target($local,$id,['description'])];
        $textPlan=$engine->plan(1,$through,$textScope);
        $textFill=$engine->apply('hc1-before-photo',1,$through,$textPlan['planSha256'],$textScope);
        hc1_need($textFill['fieldCounts']===['description'=>1],'prior text-only receipt');
    }
    $initial[$local]=$readProfile($db,$id);
    $entry=$target($local,$id,['primaryImage','images'])+['coverReview'=>[
        'beforeSha256'=>$hcHash($initial[$local]['profile']+['id'=>$id,'catalog'=>'anytour','revision'=>$initial[$local]['revision']]),
        'savedSha256'=>$hcHash($saved),'photoSha256'=>hash('sha256','test image '.$local),'replaceRegional'=>$replace,
    ]];
    if ($local>=904) $nativeScope[]=$withNative($entry,10);
    else $mediaScope[]=$entry;
}
$own=$mediaScope[0]['anytourHotelId'];
$regular=$mediaScope[0];unset($regular['coverReview']);
hc1_need($engine->plan(1,$through,[$regular])['selected']===[],'ordinary mode preserves non-empty regional fields');
$media=$engine->plan(3,$through,$mediaScope);
hc1_need(count($media['selected'])===3 && $media['writes']===0,'three reviewed previews');
foreach ($media['selected'] as $item) {
    $url=$hcImage($item['localHotelId']);
    hc1_need($item['patch']===['primaryImage'=>$url,'images'=>[$url]],'strict reviewed pair only');
}
$applyMedia=static fn(array $s)=>$engine->apply('hc1-reviewed-cover',3,$through,$media['planSha256'],$s);
$duplicate=$mediaScope;
$duplicate[2]['coverReview']['photoSha256']=$mediaScope[0]['coverReview']['photoSha256'];
hc1_reject(fn()=> $engine->plan(3,$through,$duplicate),'HC1_COVER_DUPLICATE_PHOTO');
hc1_reject(fn()=> $applyMedia($duplicate),'HC1_COVER_DUPLICATE_PHOTO');
// Search3 resolves legacy_catalog, so a valid but stale local alias alone is insufficient.
$move=$db->prepare("UPDATE anytour_hotel_sources SET anytour_hotel_id=? WHERE namespace='legacy_catalog' AND external_key='902'");
$move->execute([$mediaScope[2]['anytourHotelId']]);
hc1_reject(fn()=> $applyMedia($mediaScope),'HC1_COVER_TARGET_CHANGED');
hc1_reject(fn()=> $engine->plan(3,$through,$mediaScope),'HC1_COVER_TARGET_CHANGED');
$move->execute([$mediaScope[1]['anytourHotelId']]);
$db->exec("UPDATE anytour_hotel_sources SET external_key='909' WHERE namespace='legacy_catalog' AND external_key='903'");
hc1_reject(fn()=> $applyMedia($mediaScope),'HC1_COVER_TARGET_CHANGED');
$db->exec("UPDATE anytour_hotel_sources SET external_key='903' WHERE namespace='legacy_catalog' AND external_key='909'");
foreach ($mediaScope as $s) hc1_need($readProfile($db,$s['anytourHotelId'])===$initial[$s['localHotelId']],'no changes on bridge drift');
$bad=$mediaScope; $bad[0]['coverReview']['photoSha256']=str_repeat('d',64);
hc1_reject(fn()=> $applyMedia($bad),'PLAN_DRIFT');
$bad=$mediaScope; $bad[0]['coverReview']['replaceRegional']=false;
hc1_reject(fn()=> $applyMedia($bad),'ALREADY_PRESENT');
$bad=$mediaScope; $bad[0]['coverReview']['savedSha256']=str_repeat('d',64);
hc1_reject(fn()=> $applyMedia($bad),'SOURCE_CHANGED');
$bad=$mediaScope; $bad[0]['coverReview']['beforeSha256']=str_repeat('d',64);
hc1_reject(fn()=> $applyMedia($bad),'BEFORE_CHANGED');
$db->exec("UPDATE anytour_hotels SET revision=2 WHERE id=$own");
hc1_reject(fn()=> $applyMedia($mediaScope),'BEFORE_CHANGED');
$db->exec("UPDATE anytour_hotels SET revision=1 WHERE id=$own");
$db->exec("UPDATE catalog_hotels SET primary_image_url='".$hcImage(902)."' WHERE id=901");
$bad=$mediaScope;
$bad[0]['coverReview']['savedSha256']=$hcHash(hotel_presentation_read_many($db,[901])['items'][0]);
hc1_reject(fn()=> $applyMedia($bad),'SOURCE_CHANGED');
$db->exec("UPDATE catalog_hotels SET primary_image_url='".$hcImage(901)."' WHERE id=901");
// Freshly hashing the saved DTO cannot authorize changed dictionary IDs, even with identical labels.
foreach ([0=>901,1=>902] as $index=>$local) {
    foreach (['country_id'=>4,'region_id'=>40,'subregion_id'=>401] as $field=>$originalId) {
        $db->exec("UPDATE catalog_hotels SET $field=$field+1 WHERE id=$local");
        $bad=$mediaScope;
        $bad[$index]['coverReview']['savedSha256']=$hcHash(hotel_presentation_read_many($db,[$local])['items'][0]);
        hc1_reject(fn()=> $engine->plan(3,$through,$bad),'COVER_GEOGRAPHY_CHANGED');
        hc1_reject(fn()=> $applyMedia($bad),'COVER_GEOGRAPHY_CHANGED');
        $db->exec("UPDATE catalog_hotels SET $field=$originalId WHERE id=$local");
    }
}
$change=$db->prepare("UPDATE anytour_hotel_sources SET source_sha256=? WHERE namespace='legacy_catalog' AND anytour_hotel_id=?");
$seedHash=$db->query("SELECT source_sha256 FROM anytour_hotel_sources WHERE namespace='legacy_catalog' AND anytour_hotel_id=$own")->fetchColumn();
$change->execute([str_repeat('0',64),$own]);
hc1_reject(fn()=> $applyMedia($mediaScope),'SOURCE_INTEGRITY');
$change->execute([$seedHash,$own]);
// An empty pair is not proof of import. Both preview and apply must recheck the actual lineage.
$emptyId=$mediaScope[1]['anytourHotelId'];
$emptySeed=$db->query("SELECT source_sha256 FROM anytour_hotel_sources WHERE namespace='legacy_catalog' AND anytour_hotel_id=$emptyId")->fetchColumn();
$change->execute([str_repeat('0',64),$emptyId]);
hc1_reject(fn()=> $engine->plan(3,$through,$mediaScope),'SOURCE_INTEGRITY');
hc1_reject(fn()=> $applyMedia($mediaScope),'SOURCE_INTEGRITY');
$change->execute([$emptySeed,$emptyId]);
$q->execute(['902']);$original=$q->fetch();
$foreign=json_decode($original['source_json'],true,32,JSON_THROW_ON_ERROR);
$foreign['derived_from_source_sha256']=str_repeat('f',64);
$u->execute([AnyTourProfileEnrichmentV1::json($foreign),$hcHash($foreign),'902']);
hc1_reject(fn()=> $engine->plan(3,$through,$mediaScope),'ORIGIN_CHANGED');
$u->execute([$original['source_json'],$original['source_sha256'],'902']);
$db->exec("UPDATE catalog_hotel_details SET fetched_at='2026-09-16 20:00:00' WHERE hotel_id=902");
$bad=$mediaScope;
$bad[1]['coverReview']['savedSha256']=$hcHash(hotel_presentation_read_many($db,[902])['items'][0]);
hc1_reject(fn()=> $engine->plan(3,$through,$bad),'ORIGIN_CHANGED');
$db->exec("UPDATE catalog_hotel_details SET fetched_at='2026-09-17 20:00:00' WHERE hotel_id=902");
$q->execute(['901']);$original=$q->fetch();
$foreign=json_decode($original['source_json'],true,32,JSON_THROW_ON_ERROR);
$foreign['derived_from_source_sha256']=str_repeat('e',64);
$u->execute([AnyTourProfileEnrichmentV1::json($foreign),$hcHash($foreign),'901']);
hc1_reject(fn()=> $applyMedia($mediaScope),'ORIGIN_CHANGED');
$u->execute([$original['source_json'],$original['source_sha256'],'901']);
// Even a newly reviewed before digest cannot authorize replacement of a manually altered seed.
$manual=$initial[901]['profile'];$manual['description']='Unproven manual update';
$put=$db->prepare('UPDATE anytour_hotels SET profile_json=?,profile_sha256=? WHERE id=?');
$edited=$initial[902]['profile'];$edited['description']='Unproven edit with empty photos';
$put->execute([AnyTourProfileEnrichmentV1::json($edited),$hcHash($edited),$emptyId]);
$bad=$mediaScope;$bad[1]['coverReview']['beforeSha256']=$hcHash($edited+['id'=>$emptyId,'catalog'=>'anytour','revision'=>2]);
hc1_reject(fn()=> $engine->plan(3,$through,$bad),'UNPROVEN_OR_MANUAL');
$put->execute([AnyTourProfileEnrichmentV1::json($initial[902]['profile']),$hcHash($initial[902]['profile']),$emptyId]);
$put->execute([AnyTourProfileEnrichmentV1::json($manual),$hcHash($manual),$own]);
$bad=$mediaScope;$bad[0]['coverReview']['beforeSha256']=$hcHash($manual+['id'=>$own,'catalog'=>'anytour','revision'=>1]);
hc1_reject(fn()=> $applyMedia($bad),'UNPROVEN_OR_MANUAL');
$put->execute([AnyTourProfileEnrichmentV1::json($initial[901]['profile']),$hcHash($initial[901]['profile']),$own]);
hc1_reject(fn()=> $engine->plan(3,'2026-09-16T21:00:00Z',$mediaScope),'COVER_TIME');
foreach ($mediaScope as $s) hc1_need($readProfile($db,$s['anytourHotelId'])===$initial[$s['localHotelId']],'no partial writes');
$result=$applyMedia($mediaScope);
hc1_need($result['profilesUpdated']===3 && $result['fieldCounts']===['images'=>3,'primaryImage'=>3]
    && $result['provenanceWrites']===3 && !$result['supplierCalls'] && !$result['mappingWrites'] && !$result['legacyWrites'],'only photos, no external effects');
foreach ($mediaScope as $s) {
    $local=$s['localHotelId'];$expected=$initial[$local]['profile'];
    $expected['primaryImage']=$hcImage($local);$expected['images']=[$hcImage($local)];
    hc1_need($hcHash($readProfile($db,$s['anytourHotelId'])['profile'])===$hcHash($expected),'every non-photo field preserved');
}
$receipt=json_decode($db->query("SELECT source_json FROM anytour_hotel_sources WHERE namespace='profile_enrichment:legacy_saved_v1' AND anytour_hotel_id=$own")->fetchColumn(),true,64,JSON_THROW_ON_ERROR);
hc1_need($receipt['cover_review']['seedSha256']===$seedHash && $receipt['cover_review']['photoSha256']===$mediaScope[0]['coverReview']['photoSha256']
    && $receipt['fields_updated']===['images','primaryImage'] && !isset($receipt['fields_filled']),'repair provenance');
$history=$db->query("SELECT source_json,source_sha256 FROM anytour_hotel_sources WHERE namespace='profile_enrichment:legacy_saved_v1' AND anytour_hotel_id=$emptyId ORDER BY id")->fetchAll(PDO::FETCH_ASSOC);
$review=json_decode($history[1]['source_json'],true,64,JSON_THROW_ON_ERROR)['cover_review'];
hc1_need($review['seedSha256']===$emptySeed && $review['receipts']===[$history[0]['source_sha256']],'empty cover bound to import and text revision');
hc1_need($engine->plan(3,$through,$mediaScope)['selected']===[],'repeat has no writes');
// The same URL can serve different bytes. Require the exact review in the active chain.
$afterMedia = $db->query("SELECT id,revision,profile_sha256 FROM anytour_hotels ORDER BY id")->fetchAll();
$afterSources = $db->query("SELECT id,source_sha256 FROM anytour_hotel_sources ORDER BY id")->fetchAll();
foreach ($mediaScope as $i=>$entry) {
    foreach (['photoSha256','beforeSha256','replaceRegional'] as $key) {
        $changed=$mediaScope;
        $changed[$i]['coverReview'][$key]=$key==='replaceRegional'
            ? !$entry['coverReview'][$key] : hash('sha256','changed '.$key);
        hc1_reject(fn()=> $engine->plan(3,$through,$changed),'HC1_COVER_REVIEW_MISMATCH');
        hc1_reject(fn()=> $applyMedia($changed),'HC1_COVER_REVIEW_MISMATCH');
    }
}
hc1_need($db->query("SELECT id,revision,profile_sha256 FROM anytour_hotels ORDER BY id")->fetchAll()===$afterMedia
    && $db->query("SELECT id,source_sha256 FROM anytour_hotel_sources ORDER BY id")->fetchAll()===$afterSources,
    'rejected reviews left all profiles and provenance intact');
$repeat=$engine->plan(3,$through,array_reverse($mediaScope));
$noOp=$engine->apply('hc1-reviewed-repeat',3,$through,$repeat['planSha256'],$mediaScope);
hc1_need($repeat['selected']===[] && $noOp['profileWrites']===0 && $noOp['provenanceWrites']===0,
    'exact repeat remains idempotent');
// A newer text receipt does not invalidate the earlier reviewed photo.
$laterText=[$target(901,$own,['description'])];
$textPlan=$engine->plan(1,$through,$laterText);
$textFill=$engine->apply('hc1-after-photo',1,$through,$textPlan['planSha256'],$laterText);
hc1_need($textFill['fieldCounts']===['description'=>1]
    && $engine->plan(3,$through,$mediaScope)['selected']===[],'review survives a later text-only revision');
// An otherwise consistent pair written without review must not be certified on replay.
$receiptChange=$db->prepare("UPDATE anytour_hotel_sources SET source_json=?,source_sha256=?
    WHERE namespace='profile_enrichment:legacy_saved_v1' AND external_key=?");
$withoutReview=json_decode($history[1]['source_json'],true,64,JSON_THROW_ON_ERROR);
$ambiguous=$withoutReview;
$ambiguous['fields_updated']=$ambiguous['fields_filled'];
$ambiguous['fields_filled']=['description'];
$receiptChange->execute([AnyTourProfileEnrichmentV1::json($ambiguous),$hcHash($ambiguous),$emptyId.':3']);
hc1_reject(fn()=> $engine->plan(3,$through,$mediaScope),'HC1_COVER_REVIEW_MISMATCH');
$falseRepair=$withoutReview;
$falseRepair['fields_updated']=$falseRepair['fields_filled'];
unset($falseRepair['fields_filled'],$falseRepair['cover_review']['receipts']);
$falseRepair['cover_review']['replaceRegional']=true;
$falseRepair['cover_review']['regionId']=40;
$changed=$mediaScope;
$changed[1]['coverReview']['replaceRegional']=true;
$receiptChange->execute([AnyTourProfileEnrichmentV1::json($falseRepair),$hcHash($falseRepair),$emptyId.':3']);
hc1_reject(fn()=> $engine->plan(3,$through,$changed),'HC1_COVER_REVIEW_MISMATCH');
unset($withoutReview['cover_review']);
$receiptChange->execute([AnyTourProfileEnrichmentV1::json($withoutReview),$hcHash($withoutReview),$emptyId.':3']);
hc1_reject(fn()=> $engine->plan(3,$through,$mediaScope),'HC1_COVER_REVIEW_MISMATCH');
$receiptChange->execute([$history[1]['source_json'],$history[1]['source_sha256'],$emptyId.':3']);
hc1_need($engine->plan(3,$through,$mediaScope)['selected']===[],'restored proof permits exact repeat');
$db->exec('UPDATE catalog_hotels SET subregion_id=NULL WHERE id=901');
$bad=$mediaScope;
$bad[0]['coverReview']['savedSha256']=$hcHash(hotel_presentation_read_many($db,[901])['items'][0]);
hc1_reject(fn()=> $engine->plan(3,$through,$bad),'COVER_GEOGRAPHY_CHANGED');
$db->exec('UPDATE catalog_hotels SET subregion_id=401 WHERE id=901');
hc1_reject(fn()=> $applyMedia($mediaScope),'PLAN_DRIFT');

// Native responses supply only the reviewed gallery. The saved single main400
// projection, its geography and the original profile remain independent guards.
$nativePlan=$engine->plan(2,$through,$nativeScope);
hc1_need(count($nativePlan['selected'])===2 && $nativePlan['writes']===0,'two native previews');
$applyNative=static fn(array $scope)=>$engine->apply('hc1-native',2,$through,$nativePlan['planSha256'],$scope);
foreach (['2026-09-17T19:59:59Z','2026-09-17T21:00:01Z'] as $invalidTime) {
    $bad=$nativeScope;
    $bad[0]['coverReview']['nativeGallery']['observedAt']=strtotime($invalidTime);
    hc1_reject(fn()=> $applyNative($bad),'NATIVE_TIME');
}
hc1_reject(fn()=> $engine->plan(1,$through,[$withNative($mediaScope[0])]),'NATIVE_COUNTRY');
$bad=$nativeScope; $bad[0]['coverReview']['savedSha256']=hash('sha256','wrong saved');
hc1_reject(fn()=> $applyNative($bad),'SOURCE_CHANGED');
$bad=$nativeScope; $bad[1]['coverReview']['beforeSha256']=hash('sha256','wrong before');
hc1_reject(fn()=> $applyNative($bad),'BEFORE_CHANGED');
$changedPhoto=$nativeScope;
$changedPhoto[0]['coverReview']['nativeGallery']['images'][9]['sha256']=hash('sha256','another last photo');
$changedRaw=$nativeScope;
$changedRaw[1]['coverReview']['nativeGallery']['rawSha256']=hash('sha256','another response');
foreach ([$changedPhoto,$changedRaw] as $bad) hc1_reject(fn()=> $applyNative($bad),'PLAN_DRIFT');
foreach ($nativeScope as $s) {
    hc1_need($readProfile($db,$s['anytourHotelId'])===$initial[$s['localHotelId']],'native drift leaves all rows untouched');
}
$nativeResult=$applyNative($nativeScope);
hc1_need($nativeResult['profilesUpdated']===2 && $nativeResult['fieldCounts']===['images'=>2,'primaryImage'=>2]
    && $nativeResult['provenanceWrites']===2 && !$nativeResult['supplierCalls']
    && !$nativeResult['mappingWrites'] && !$nativeResult['legacyWrites'],'native pair commit');
$public=(new AnyTourCanonicalCatalog($db))->readLegacyProfiles([904,905]);
foreach ($nativeScope as $index=>$entry) {
    $local=$entry['localHotelId']; $id=$entry['anytourHotelId'];
    $review=$entry['coverReview']; $gallery=$review['nativeGallery'];
    $photos=array_column($gallery['images'],'url');
    $expected=$initial[$local]['profile']; $expected['images']=$photos; $expected['primaryImage']=$photos[0];
    $updated=$readProfile($db,$id);
    hc1_need($hcHash($updated['profile'])===$hcHash($expected) && $updated['revision']===$initial[$local]['revision']+1,
        'native preserves non-media fields and revision chain');
    hc1_need($public['items'][$index]['id']===$id && $public['items'][$index]['images']===$photos
        && $public['items'][$index]['primaryImage']===$photos[0],'public projection keeps native URLs and order');
    hc1_need($hcHash(hotel_presentation_read_many($db,[$local])['items'][0])===$review['savedSha256'],'saved main400 intact');
    $key=$id.':'.$updated['revision'];
    $receipt=json_decode($db->query("SELECT source_json FROM anytour_hotel_sources
        WHERE namespace='profile_enrichment:legacy_saved_v1' AND external_key='$key'")->fetchColumn(),true,64,JSON_THROW_ON_ERROR);
    hc1_need($receipt['source_kind']==='reviewed_tourvisor_gallery' && $receipt['source_raw_sha256']===$gallery['rawSha256']
        && $receipt['details_fetched_at']==='2026-09-17 20:30:00'
        && $hcHash($receipt['cover_review']['nativeGallery'])===$hcHash($gallery),'bind native evidence and time');
    $wrong=$receipt; $wrong['source_raw_sha256']=hash('sha256','different native bytes');
    $receiptChange->execute([AnyTourProfileEnrichmentV1::json($wrong),$hcHash($wrong),$key]);
    hc1_reject(fn()=> $engine->plan(2,$through,$nativeScope),'HC1_COVER_REVIEW_MISMATCH');
    $receiptChange->execute([AnyTourProfileEnrichmentV1::json($receipt),$hcHash($receipt),$key]);
}
foreach ([$changedPhoto,$changedRaw] as $bad) {
    hc1_reject(fn()=> $engine->plan(2,$through,$bad),'HC1_COVER_REVIEW_MISMATCH');
}
$repeat=$engine->plan(2,$through,$nativeScope);
$noop=$engine->apply('hc1-native-repeat',2,$through,$repeat['planSha256'],$nativeScope);
hc1_need(!$repeat['selected'] && !$noop['profileWrites'] && !$noop['provenanceWrites'],'exact native replay is a no-op');
hc1_reject(fn()=> $applyNative($nativeScope),'PLAN_DRIFT');
// Run in the same disposable database, after the legacy scope and its EXPLAIN checks.
require __DIR__.'/anytour-reviewed-native-link-test.php';
echo 'HC1_SCOPE_MYSQL_OK checks=' . $checked . "\n";
