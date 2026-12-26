<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/top500-price-runtime-v1.php';
function rtcheck(bool $v,string $why):void{if(!$v)throw new RuntimeException($why);}
function rtcells(array $ts):array{
    $out=[];foreach($ts as $t)foreach($t['hotel_ids'] as $id)
        for($d=new DateTimeImmutable($t['date_from']);$d<=new DateTimeImmutable($t['date_to']);$d=$d->modify('+1 day'))
            $out[$t['departure_id'].':'.$t['country_id'].':'.$id.':'.$d->format('Y-m-d')]=true;
    ksort($out);return $out;
}
function rtattempt(array $target,int $id,string $status,int $now):array{
    return array_replace($target,['id'=>$id,'status'=>$status,'hotel_ids_json'=>json_encode($target['hotel_ids']),
        'nights_from'=>5,'nights_to'=>14,'started_epoch'=>$now-1800,'finished_epoch'=>$now-1000,
        'search_id'=>100+$id,'error_text'=>$status==='failure'?'Tourvisor HTTP 410 after 1 attempt(s)':null]);
}
$now=500000;$ids=range(1,60);$hotels=array_map(fn($id)=>['id'=>$id,'country_id'=>16,'is_active'=>1],$ids);
$legacy=v2_top500_monthly_plan($ids,$hotels,[['departure_id'=>1,'country_id'=>16]],'2026-12-25',3);
$old=v2_top500_price21_plan($legacy,[],[],$now);
$t=$old['targets'][0];$done=rtattempt($t,1,'success',$now);$failure=rtattempt($t,2,'failure',$now);
rtcheck(v2_top500_price_runtime_mode('legacy',[],true)==='legacy','default remains ordinary before activation');
rtcheck(v2_top500_price_runtime_mode('adaptive',[],true)==='adaptive','explicit native opt in');
rtcheck(v2_top500_price_runtime_mode('legacy',[$done],true)==='rollback','switch off cannot erase rolling receipts');
rtcheck(v2_top500_price_runtime_mode('adaptive',[$done],false)==='rollback','manual/recovery scope cannot lose rolling receipts');
$all=rtcells($legacy['targets']);$covered=rtcells([$done]);
$rollback=v2_top500_price_runtime_admit($legacy,[$failure],[$done],null,$now,24,20,'adaptive');
rtcheck($rollback['mode']==='rollback'&&$rollback['reason']==='raw_incomplete_or_unavailable','raw read failure chooses safe weekly rollback');
rtcheck(rtcells($rollback['queue']['targets'])===array_diff_key($all,$covered),'prior settled coverage survives failed refresh');
$uncertain=v2_top500_price_runtime_admit($legacy,[$failure],[],null,$now,24,20,'adaptive',true);
rtcheck($uncertain['mode']==='rollback'&&$uncertain['queue']['protected_cells']===count($covered)&&$uncertain['queue']['fresh_cells']===0,'uncertain refresh protected without false completion');
rtcheck(rtcells($uncertain['queue']['targets'])===array_diff_key($all,$covered),'other hotel-dates proceed independently');
$rank=['failures'=>[],'queried_route_hotels'=>60,'total_route_hotels'=>60,'history'=>[],'signal'=>[]];
foreach($ids as $id)$rank['history'][1][$id]=['2027-01-02'=>100000+$id*100,'2027-01-03'=>110000+$id*100,'2027-01-04'=>130000+$id*100];
$rank['signal']['1:16']['2027-01-02']=['relative_index'=>.82,'hotels'=>60,'comparable_hotels'=>60];
$adaptive=v2_top500_price_runtime_admit($legacy,[],[],$rank,$now,24,20,'adaptive');
rtcheck($adaptive['mode']==='adaptive'&&count($adaptive['selected'])<=20&&count($adaptive['selected'])>0,'complete raw enables bounded adaptive plan');
rtcheck($adaptive['lanes']['depth']>0,'known cheap dates receive deep search');
$rank['queried_route_hotels']=59;$rank['failures']=[['reason'=>'deadline']];
$partial=v2_top500_price_runtime_admit($legacy,[],[],$rank,$now,24,20,'adaptive');
rtcheck($partial['mode']==='rollback'&&$partial['selected']===null,'partial rank never promoted');
$native=['--if-idle-minutes=35','--preferred-departure-id=1','--months=12','--budget=100','--max-seconds=1320','--page-gap-reserve=0'];
$dir=sys_get_temp_dir().'/price-runtime-marker-'.bin2hex(random_bytes(6));mkdir($dir,0700);$marker=$dir.'/mode';
try{
    rtcheck(v2_top500_price_native_request($native,null,$marker)==='legacy','absent marker legacy');
    file_put_contents($marker,"adaptive\n");chmod($marker,0600);
    rtcheck(v2_top500_price_native_request($native,null,$marker)==='adaptive','exact stock timer can opt in');
    rtcheck(v2_top500_price_native_request($native,'legacy',$marker)==='legacy','operator explicit override');
    rtcheck(v2_top500_price_native_request(array_slice($native,0,-1),null,$marker)==='legacy','noncanonical invocation cannot opt in');
    chmod($marker,0644);rtcheck(v2_top500_price_native_request($native,null,$marker)==='legacy','unsafe permissions rejected');
    chmod($marker,0600);file_put_contents($marker,"rollback\n");rtcheck(v2_top500_price_native_request($native,null,$marker)==='rollback','safe disable retains receipts');
    file_put_contents($marker,"invalid\n");rtcheck(v2_top500_price_native_request($native,null,$marker)==='legacy','invalid marker rejected');
    unlink($marker);symlink('/dev/null',$marker);
    rtcheck(v2_top500_price_native_request($native,null,$marker)==='legacy','symlink rejected');
}finally{if(is_link($marker)||is_file($marker))unlink($marker);rmdir($dir);}
$collector=file_get_contents(__DIR__.'/../v2/data/top500-daily-collector-v1.php');
$timer=file_get_contents(__DIR__.'/../v2/data/hotel-price-timer-v1.php');
rtcheck(str_contains($collector,"top500_daily_arg(\$argv,'price-plan')")&&str_contains($collector,'v2_top500_price_native_request')&&str_contains($collector,'v2_top500_price_runtime_prepare'),'collector has explicit opt-in');
rtcheck(!str_contains($timer,'--price-plan=adaptive'),'native timer untouched');
echo "PRICE_RUNTIME_FIXTURE_OK opt_in, private native marker, rollback, exact receipts, raw fail-open, unknown scopes, bounded budget\n";
