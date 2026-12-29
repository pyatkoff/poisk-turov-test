<?php
/** Synthetic coverage only. No DB, transport, current site or supplier. */
declare(strict_types=1);
if (PHP_SAPI!=='cli' || $argc!==2) exit(1);
require_once $argv[1].'/v2/data/hotel-details-v1.php';
require_once __DIR__.'/../scripts/catalog/anytour_cover3_gallery.php';
function galleryAssert(bool $ok): void {
    if (!$ok) throw new RuntimeException('fixture mismatch');
}
function galleryReject(callable $run): void {
    try { $run(); }
    catch (RuntimeException $error) {
        galleryAssert($error->getMessage()==='GALLERY_GUARD');
        return;
    }
    throw new RuntimeException('unexpected acceptance');
}
$invoke=static fn(string $name,...$args)=>(new ReflectionMethod(AnyTourCover3Gallery::class,$name))->invoke(null,...$args);
$encode=static fn($doc)=>json_encode($doc,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
$hash=static fn($v)=>hash('sha256',$v);
galleryAssert($invoke('coordinatePair',['latitude'=>'27.2567326','longitude'=>33.8318095])===[272567326,338318095]);
foreach ([null,[],['latitude'=>27],['latitude'=>0,'longitude'=>0],['latitude'=>54,'longitude'=>33],
          ['latitude'=>'bad','longitude'=>33],['latitude'=>27,'longitude'=>null]] as $pair) {
    galleryAssert($invoke('coordinatePair',$pair)===null);
}
$targets=$media=$selected=$before=[];
$dir=sys_get_temp_dir().'/gallery-'.bin2hex(random_bytes(12));
umask(0077);
galleryAssert(mkdir($dir,0700));
try {
    foreach ([151784=>15847,162300=>4286] as $id=>$own) {
        $region=$id===151784?11:6;
        $first="https://static.tourvisor.ru/hotel_pics/verybig/1/$id-101.jpg";
        $second=str_replace('-101','-102',$first);
        $raw=$encode(['id'=>(string)$id,'name'=>'Fixture','country'=>['id'=>1],'region'=>['id'=>$region],
            'images'=>[['src'=>$first],['url'=>$second]]]);
        $row=['id'=>$id,'countryId'=>1,'regionId'=>$region,'nameSha256'=>$hash('FIXTURE'),
            'outcome'=>'verified','attempted'=>true,'rawSha256'=>$hash($raw),'observedAt'=>1730000000,'photos'=>[$first,$second]];
        $review=['replaceRegional'=>$id===162300,'photoSha256'=>$hash($second),
            'nativeGallery'=>['rawSha256'=>$hash($raw),'observedAt'=>1730000000,
                'images'=>[['url'=>$second,'sha256'=>$hash($second)],['url'=>$first,'sha256'=>$hash($first)]]]];
        $bytes=$raw."\n";
        $expected=['primaryImage'=>$second,'images'=>[$second,$first]];
        $media[$id]=$invoke('checkSource',$id,$row,$review,$bytes);
        galleryAssert($media[$id]===$expected);
        foreach (['id'=>151010,'observedAt'=>1730000001,'attempted'=>false,'outcome'=>'identity_hold',
                  'countryId'=>2,'regionId'=>5,'photos'=>[$second],'nameSha256'=>$hash('other'),'rawSha256'=>$hash('other')] as $key=>$v) {
            galleryReject(fn()=>$invoke('checkSource',$id,[$key=>$v]+$row,$review,$bytes));
        }
        foreach ([$raw,$bytes."\n",' '.$bytes] as $changed) {
            galleryReject(fn()=>$invoke('checkSource',$id,$row,$review,$changed));
        }
        foreach ([$second,"https://static.tourvisor.ru/hotel_pics/reg-400/$region.jpg",
            str_replace((string)$id,'151010',$first),str_replace('101','999',$first)] as $url) {
            $edit=$review;
            $edit['nativeGallery']['images'][1]['url']=$url;
            $other=$row; $other['photos'][]=$url;
            galleryReject(fn()=>$invoke('checkSource',$id,$other,$edit,$bytes));
        }
        file_put_contents($dir.'/'.$id.'-response.json',$bytes);
        $targets[]=['localHotelId'=>$id,'anytourHotelId'=>$own,'fields'=>['images','primaryImage'],'coverReview'=>$review];
        $parent['native']['rows'][]=$row;
        $before[$id]=['profileSha256'=>$hash('{}')];
        $selected[]=['localHotelId'=>$id,'anytourHotelId'=>$own,'expectedRevision'=>$region===11?2:1,
            'expectedProfileSha256'=>$hash('{}'),'beforeProfileJson'=>'{}','patch'=>$expected,'coverReview'=>$review];
    }
    galleryAssert($invoke('evidence',$targets,$parent,$dir)===$media);
    foreach ([['localHotelId'=>151010],['anytourHotelId'=>7300],['fields'=>['description']]] as $bad) {
        $changed=$targets; $changed[0]=$bad+$changed[0];
        galleryReject(fn()=>$invoke('evidence',$changed,$parent,$dir));
    }
    $wrong=$targets; $wrong[1]['coverReview']['replaceRegional']=false;
    galleryReject(fn()=>$invoke('evidence',$wrong,$parent,$dir));
    $plan=['selected'=>array_reverse($selected),'writes'=>0];
    galleryAssert(count($invoke('checkPlan',$plan,$before,$media))===2);
    foreach ([['patch'=>['description'=>'X']+$media[162300]],['expectedRevision'=>2],['beforeProfileJson'=>'[]']] as $bad) {
        $drift=$plan; $drift['selected'][0]=$bad+$drift['selected'][0];
        galleryReject(fn()=>$invoke('checkPlan',$drift,$before,$media));
    }
    galleryReject(fn()=>$invoke('parent',$encode($parent)."\n"));
    // Only a separate, unchanged check receipt may authorize the exact plan.
    $class=new ReflectionClass(AnyTourCover3Gallery::class);
    $check=AnyTourCover3Gallery::CHECK;
    $commit=AnyTourCover3Gallery::OPERATION;
    $control=str_repeat('b',40);
    $dbHash=$class->getConstant('DATABASE');
    $now=time();
    $snapshot=$before;
    foreach ($snapshot as $id=>$row) $snapshot[$id]['next']=['revision'=>3];
    $plan['planSha256']=$hash('synthetic plan');
    $items=$invoke('checkPlan',$plan,$before,$media);
    $checkpoint=$invoke('checkpoint',$snapshot,null,$now,$plan,$items,$media);
    galleryAssert($checkpoint['writes']===0 && !$checkpoint['previousBackup']
        && array_column($checkpoint['rows'],'revision')===[2,1]
        && array_column($checkpoint['rows'],'tvRevision')===[3,3]);
    $withBackup=$invoke('checkpoint',$snapshot,compact('plan'),$now,$plan,$items,$media);
    galleryAssert($withBackup['previousBackup'] && $withBackup['snapshotSha256']!==$checkpoint['snapshotSha256']);
    galleryAssert($invoke('approval',$check,'',$dir,$control)===null);
    galleryReject(fn()=>$invoke('approval',$check,$hash('x'),$dir,$control));
    galleryReject(fn()=>$invoke('approval',$commit,'',$dir,$control));
    galleryReject(fn()=>$invoke('approval',$class->getConstant('PREVIOUS'),'',$dir,$control));
    $checkdir=$dir.'/'.$check;
    galleryAssert(mkdir($checkdir,0700));
    try {
        $accepted=$invoke('sorted',$checkpoint+['operation'=>$check,'source'=>AnyTourCover3Gallery::SOURCE,
            'control'=>$control,'database'=>$dbHash,'observed'=>$now]);
        $file=$checkdir.'/gallery.json';
        $bytes=$invoke('save',$file,$accepted);
        $digest=$hash($bytes);
        $review=$invoke('approval',$commit,$digest,$dir,$control);
        galleryAssert($accepted===$review);
        $invoke('confirm',$checkpoint,$review);
        galleryReject(fn()=>$invoke('confirm',$withBackup,$review));
        galleryReject(fn()=>$invoke('confirm',['planSha256'=>$hash('changed')]+$checkpoint,$review));
        galleryReject(fn()=>$invoke('approval',$commit,$hash('wrong'),$dir,$control));
        galleryReject(fn()=>$invoke('approval',$commit,$digest,$dir,str_repeat('e',40)));
        foreach (['database'=>$hash('test'),'operation'=>$commit,'writes'=>1,'through'=>$now-3601,
                  'observed'=>$now-2,'source'=>str_repeat('a',40)] as $key=>$value) {
            $changed=$accepted;
            $changed[$key]=$value;
            $wrong=$encode($changed)."\n";
            file_put_contents($file,$wrong);
            galleryReject(fn()=>$invoke('approval',$commit,$hash($wrong),$dir,$control));
        }
    } finally {
        if (is_file($file)) unlink($file);
        rmdir($checkdir);
    }
    $backup=$dir.'/before.json';
    galleryAssert($invoke('save',$backup,$before)===$encode($before)."\n" && (fileperms($backup)&0777)===0600);
} finally {
    foreach (glob($dir.'/*.json') as $f) unlink($f);
    rmdir($dir);
}
echo "COVER3_GALLERY_OFFLINE_OK\n";
