<?php
declare(strict_types=1);
require __DIR__.'/annual-signal-worker.php';
function test(bool $x,string $why):void{if(!$x)throw new RuntimeException($why);}
function bad(callable $fn):void{try{$fn();}catch(Throwable $e){return;}throw new RuntimeException('unexpected_acceptance');}
$root=sys_get_temp_dir().'/annual-signal-test-'.bin2hex(random_bytes(6));mkdir($root,0700);
try{
 $a=['id'=>1,'finished'=>1798378000,'started'=>1798377900,'search_id'=>'123','status'=>'success','country_id'=>1,'departure_id'=>1,'criterion'=>'hotel_batch','nights_from'=>7,'nights_to'=>7,'hotel_ids_json'=>'[11]','date_from'=>'2027-01-01','date_to'=>'2027-01-21'];
 $cell='1|2027-01-01|2027-01-21';$path=annual_cache_cell_path($root,$cell);$roll=['schema'=>1,'plan_sha256'=>ANNUAL_PLAN_SHA,'cell'=>$cell,'attempt_id'=>1,'finished_epoch'=>1798378000,'search_id'=>'123','status'=>'success','rows'=>[['hotel_id'=>11,'attempt_id'=>1,'observed_epoch'=>1798378000,'country_id'=>1,'departure_date'=>'2027-01-03']]];
 test(annual_cache_read($path,4096)===null,'missing');annual_cache_write($path,$roll,4096);
 test(annual_cache_cell_valid(annual_cache_read($path,4096),$a,$cell,ANNUAL_PLAN_SHA),'exact');
 $other=$a;$other['id']=2;test(!annual_cache_cell_valid($roll,$other,$cell,ANNUAL_PLAN_SHA),'changed_attempt');
 $bad=$roll;$bad['rows'][0]['hotel_id']=12;test(!annual_cache_cell_valid($bad,$a,$cell,ANNUAL_PLAN_SHA),'wrong_hotel');
 $bad=$roll;$bad['rows'][0]['departure_date']='2027-02-01';test(!annual_cache_cell_valid($bad,$a,$cell,ANNUAL_PLAN_SHA),'wrong_date');
 $bad=$roll;$bad['rows'][0]['observed_epoch']=1;test(!annual_cache_cell_valid($bad,$a,$cell,ANNUAL_PLAN_SHA),'wrong_epoch');
 bad(fn()=>annual_cache_cell_path($root,'../x'));bad(fn()=>annual_cache_read($path,1));
 symlink($path,$root.'/link.json');bad(fn()=>annual_cache_read($root.'/link.json',4096));bad(fn()=>annual_cache_write($root.'/link.json',$roll,4096));
 $scope=['country'=>1,'from'=>'2027-01-01','to'=>'2027-01-21','ids'=>[11]];
 test(annual_worker_attempt_valid($a,$scope,1798378001),'actual_scope');
 $bad=$a;$bad['nights_from']=5;test(!annual_worker_attempt_valid($bad,$scope,1798378001),'wrong_duration');
 $bad=$a;$bad['status']='partial';test(!annual_worker_attempt_valid($bad,$scope,1798378001),'partial_neutral');
 echo "annual signal cache and receipt scope: 13 checks passed\n";
}finally{foreach(glob($root.'/*')?:[] as $p)unlink($p);rmdir($root);}
