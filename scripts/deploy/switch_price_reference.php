<?php
/** Exact annual reference successor; ordinary collector coverage unchanged. */
const HPRF_NEW=['top500-daily-collector-v1.php'=>'6f5fbebd6be5607d56fec2899869a674c2c080beaf63745ed0e82bba67e1b208'];
const HPRF_BUNDLE='3c554d99456f9eb2f8576757852944a20b90488f44d1ccdcc9c62744c60af8bb';
function hprf_tuple(bool $successor):array{return $successor?array_replace(hpsc_tuple(true),HPRF_NEW):hpsc_tuple(true);}
function hprf_dependencies(string $data,string $private,int $uid,bool $successor):void{
 foreach(HM_DEPS+HCOV_DEPS as $name=>$digest){if(isset(HPA_OLD[$name]))continue;hm_check(hm_dependency_matches($name,$digest,hm_hash($data.'/'.$name)),'rank_dependency_changed');}
 hm_check(hm_hash(dirname($data).'/app/integrations/anex-search-mapping-registry.php')===HM_MATCH,'registry_changed');
 foreach(hprf_tuple($successor) as $name=>$digest)hpa_safe_file($data.'/'.$name,$digest,$uid);
 $active=hash('sha256',HPA_NEW['top500-monthly-plan-v1.php'].' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
 $s=hpa_safe_file($private.'/monitor-active-v1',hash('sha256',$active),$uid);hm_check($s[2]===0600,'rank_monitor_marker');
}
function reference_switch(string $mode,array $files,string $referencePlan):void{
 umask(0077);hm_check(PHP_SAPI==='cli'&&in_array($mode,['reference-install','reference-rollback'],true),'rank_scope');
 $install=$mode==='reference-install';$expect=$install?HPRF_NEW:array_intersect_key(HPSC_NEW,HPRF_NEW);
 hm_check(array_keys($files)===array_keys(HPRF_NEW),'single_payload_scope');
 $data=HM_HOME.'/www/anytoour.ru/data';$private=HM_HOME.'/anytour-hotel-offers-v1';$timerDir=HM_HOME.'/hotel-price-monitor';$marker=$timerDir.'/price-plan-mode-v1';
 hm_check(realpath($data)===$data&&realpath($private)===$private&&realpath($timerDir)===$timerDir&&is_writable($data)
   &&is_dir($data)&&!(fileperms($data)&0002)&&is_dir($private)&&(fileperms($private)&07777)===0700
   &&is_dir($timerDir)&&(fileperms($timerDir)&07777)===0700&&fileowner($private)===fileowner(dirname($data))&&fileowner($timerDir)===fileowner($private)&&stat($private)['dev']===stat($data)['dev'],'rank_paths');
 $planPath=$timerDir.'/annual-reference-cohorts-v1.json';$planBody=base64_decode($referencePlan,true);hm_check(is_string($planBody)&&hash('sha256',$planBody)==='364e1c82fefcbfadd1a80598cd119d05bdc6042c62c195daa1c1fdf8aedca743','reference_plan_pin');
 $uid=fileowner($private);$guard=fopen($data,'rb');hm_check($guard&&flock($guard,LOCK_EX|LOCK_NB)&&fstat($guard)['ino']===fileinode($data),'parallel_delivery');
 hprf_dependencies($data,$private,$uid,!$install);hpa_marker($marker,$uid,'adaptive');
 $timerPath=$data.'/hotel-price-timer-v1.php';$timerPin='0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a';hm_check(hm_hash($timerPath)===$timerPin,'rank_timer_changed');
 require_once $data.'/db-v1.php';$db=v2_data_db();hm_check(hcov_idle_window(time()),'tick_boundary');
 $timer=hm_lock($timerDir.'/timer.lock');hm_check((int)$db->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
 // The publisher's journal and warm locks are intentionally not acquired.
 // Rank selection uses only the collector's existing exclusive timer/SQL locks.
 $backup=$private.'/rank-'.substr(HPRF_BUNDLE,0,12).'-'.bin2hex(random_bytes(12));hm_check(mkdir($backup,0700),'rank_backup');$entries=[];
 foreach(HPRF_NEW as $name=>$pin){$target=$install?$pin:HPSC_NEW[$name];hm_check(array_keys($files[$name])===[0,1]&&$files[$name][0]===$target,'single_input_pin');$body=base64_decode($files[$name][1],true);hm_check(is_string($body)&&hash('sha256',$body)===$target,'rank_encoding');
   $before=$install?HPSC_NEW[$name]:$pin;$info=hpa_safe_file($data.'/'.$name,$before,$uid);$entries[$name]=['live'=>$data.'/'.$name,'before'=>$before,'after'=>$target,'bytes'=>$body,'mode'=>$info[2],'lint'=>true];}
 $planCreated=false;
 try{
 if($install) {hm_check(!file_exists($planPath)&&!is_link($planPath),'reference_plan_exists');$pf=fopen($planPath,'xb');hm_check(is_resource($pf),'reference_plan_create');$n=fwrite($pf,$planBody);fclose($pf);$planCreated=true;hm_check($n===strlen($planBody)&&chmod($planPath,0600)&&hash_file('sha256',$planPath)===hash('sha256',$planBody),'reference_plan_write');}
 hpa_transaction($entries,$backup,$uid,
  static function()use($data,$private,$uid,$install,$marker,$db,$timerPath,$timerPin){hprf_dependencies($data,$private,$uid,!$install);hpa_marker($marker,$uid,'adaptive');hm_check(hm_hash($timerPath)===$timerPin&&hcov_idle_window(time())&&(int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'rank_lost_lock');},
  static function()use($data,$private,$uid,$install,$marker,$db,$timerPath,$timerPin){hprf_dependencies($data,$private,$uid,$install);hpa_marker($marker,$uid,'adaptive');hm_check(hm_hash($timerPath)===$timerPin&&(int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'rank_lost_lock');
   $code="require \$argv[1];require_once \$argv[2];if(!function_exists('v2_top500_price_runtime_prepare')||!function_exists('top500_coverage_review'))exit(2);";
   $p=proc_open(['/usr/bin/timeout','15','/usr/bin/php','-d','opcache.enable_cli=0','-d','display_errors=0','-r',$code,$data.'/top500-daily-collector-v1.php',$data.'/top500-price-runtime-v1.php'],[0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);hm_check(is_resource($p)&&proc_close($p)===0,'rank_runtime_include');});
 echo 'PRICE_ANNUAL_REFERENCE_INSTALL_OK '.json_encode(['mode'=>$mode,'tuple_sha256'=>hash('sha256',implode(' ',hprf_tuple($install))),'changed_files'=>1,'pilot_marker_sha256'=>hash('sha256',$planBody),'timer_changed'=>false,'publisher_journal_read'=>false,'supplier_calls'=>0,'post_writes'=>0,'feed_writes'=>0],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";
 }catch(Throwable $e){if($planCreated&&is_file($planPath)&&!is_link($planPath)&&hash_file('sha256',$planPath)===hash('sha256',$planBody))unlink($planPath);throw $e;}finally{$db->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");flock($timer,LOCK_UN);fclose($timer);flock($guard,LOCK_UN);fclose($guard);}
}
