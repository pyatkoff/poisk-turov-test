<?php
/** Exact reviewed one-file PRICE five owner exclusions successor; existing private focus module is read-only. */
const HPO5_OLD=['top500-daily-collector-v1.php'=>'d4e06f442d4b3af2720f37eb3367aa81744e8b36855d3a449199e3ce492c45fb'];
const HPO5_NEW=['top500-daily-collector-v1.php'=>'754d444f1300ba613e3ca0753e0ded4916113c21572da65c3b5dc10f292ab82f'];
const HPO5_BUNDLE='9e74c7e43b5869a0a60c7d2887cd8fac98657378631be980a5def699cd3984ce';
function hpo5_tuple(bool $successor):array{return $successor?array_replace(hplr_tuple(true),HPO5_NEW):array_replace(hplr_tuple(true),HPO5_OLD);}
function hpo5_dependencies(string $data,string $private,int $uid,bool $successor):void{
 foreach(HM_DEPS+HCOV_DEPS as $name=>$digest){if(isset(HPA_OLD[$name]))continue;hm_check(hm_dependency_matches($name,$digest,hm_hash($data.'/'.$name)),'rank_dependency_changed');}
 hm_check(hm_hash(dirname($data).'/app/integrations/anex-search-mapping-registry.php')===HM_MATCH,'registry_changed');
 foreach(hpo5_tuple($successor) as $name=>$digest)hpa_safe_file($data.'/'.$name,$digest,$uid);
 $module=hpa_safe_file(HM_HOME.'/hotel-price-monitor/top500-price-annual-focus-shadow-v1.php','eedaea38455af6c9af262253536a6b722fed0538a42ef1c400d78a0654799efb',$uid);hm_check($module[2]===0600,'focus_module_mode');
 $active=hash('sha256',HPA_NEW['top500-monthly-plan-v1.php'].' '.HCOV_DEPS['published-hotels-monitor-v1.php']);
 $s=hpa_safe_file($private.'/monitor-active-v1',hash('sha256',$active),$uid);hm_check($s[2]===0600,'rank_monitor_marker');
}
function owner_exclusion5_switch(string $mode,array $files):void{
 umask(0077);hm_check(PHP_SAPI==='cli'&&in_array($mode,['owner-exclusion5-install','owner-exclusion5-rollback'],true),'rank_scope');
 $install=$mode==='owner-exclusion5-install';$expect=$install?HPO5_NEW:HPO5_OLD;
 hm_check(array_keys($files)===array_keys(HPO5_NEW),'single_payload_scope');
 $data=HM_HOME.'/www/anytoour.ru/data';$private=HM_HOME.'/anytour-hotel-offers-v1';$timerDir=HM_HOME.'/hotel-price-monitor';$marker=$timerDir.'/price-plan-mode-v1';
 hm_check(realpath($data)===$data&&realpath($private)===$private&&realpath($timerDir)===$timerDir&&is_writable($data)
   &&is_dir($data)&&!(fileperms($data)&0002)&&is_dir($private)&&(fileperms($private)&07777)===0700
   &&is_dir($timerDir)&&(fileperms($timerDir)&07777)===0700&&fileowner($private)===fileowner(dirname($data))&&fileowner($timerDir)===fileowner($private)&&stat($private)['dev']===stat($data)['dev'],'rank_paths');
 $planPath=$timerDir.'/annual-reference-cohorts-v1.json';$modulePath=$timerDir.'/top500-price-annual-focus-shadow-v1.php';
 $uid=fileowner($private);$guard=fopen($data,'rb');hm_check($guard&&flock($guard,LOCK_EX|LOCK_NB)&&fstat($guard)['ino']===fileinode($data),'parallel_delivery');
 hpo5_dependencies($data,$private,$uid,!$install);hpa_marker($marker,$uid,'adaptive');
 $timerPath=$data.'/hotel-price-timer-v1.php';$timerPin='0c37ae4ef5bc816923b9a09f4cbf990118427c1c3ec62d18f7e6a0689dd55e3a';hm_check(hm_hash($timerPath)===$timerPin,'rank_timer_changed');
 require_once $data.'/db-v1.php';$db=v2_data_db();hm_check(hcov_idle_window(time()),'tick_boundary');
 $timer=hm_lock($timerDir.'/timer.lock');hm_check((int)$db->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
 // The publisher's journal and warm locks are intentionally not acquired.
 // Rank selection uses only the collector's existing exclusive timer/SQL locks.
 $backup=$private.'/rank-'.substr(HPO5_BUNDLE,0,12).'-'.bin2hex(random_bytes(12));hm_check(mkdir($backup,0700),'rank_backup');$entries=[];
 foreach(HPO5_NEW as $name=>$pin){$target=$install?$pin:HPO5_OLD[$name];hm_check(array_keys($files[$name])===[0,1]&&$files[$name][0]===$target,'single_input_pin');$body=base64_decode($files[$name][1],true);hm_check(is_string($body)&&hash('sha256',$body)===$target,'rank_encoding');
   $before=$install?HPO5_OLD[$name]:$pin;$info=hpa_safe_file($data.'/'.$name,$before,$uid);$entries[$name]=['live'=>$data.'/'.$name,'before'=>$before,'after'=>$target,'bytes'=>$body,'mode'=>$info[2],'lint'=>true];}
 try{
 $checkPlan=hpa_safe_file($planPath,'0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585',$uid);hm_check($checkPlan[2]===0600,'reference_plan_mode');
 $checkModule=hpa_safe_file($modulePath,'eedaea38455af6c9af262253536a6b722fed0538a42ef1c400d78a0654799efb',$uid);hm_check($checkModule[2]===0600,'focus_module_mode');
 $modLint=proc_open(['/usr/bin/php','-l',$modulePath],[0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);hm_check(is_resource($modLint)&&proc_close($modLint)===0,'focus_module_lint');
 hpa_transaction($entries,$backup,$uid,
  static function()use($data,$private,$uid,$install,$marker,$db,$timerPath,$timerPin){hpo5_dependencies($data,$private,$uid,!$install);hpa_marker($marker,$uid,'adaptive');hm_check(hm_hash($timerPath)===$timerPin&&hcov_idle_window(time())&&(int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'rank_lost_lock');},
  static function()use($data,$private,$uid,$install,$marker,$db,$timerPath,$timerPin){hpo5_dependencies($data,$private,$uid,$install);hpa_marker($marker,$uid,'adaptive');hm_check(hm_hash($timerPath)===$timerPin&&(int)$db->query("SELECT IS_USED_LOCK('anytour_top500_monthly_v1')=CONNECTION_ID()")->fetchColumn()===1,'rank_lost_lock');
   $code="require \$argv[1];require_once \$argv[2];if(!function_exists('v2_top500_price_runtime_prepare')||!function_exists('top500_coverage_review'))exit(2);";if($install)$code.="if(!function_exists('top500_preexpiry_single_candidates') || !defined('TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS') || TOP500_PREEXPIRY_SINGLE_LEAD_SECONDS!==5400 || !function_exists('top500_preexpiry_advisory_witness') || (new ReflectionFunction('top500_daily_persist'))->getNumberOfParameters()!==4 || count(top500_excluded_ids())!==293 || hash('sha256',json_encode(top500_excluded_ids()))!=='e47ec1cfe45bbb902a52eb2d0540137dbaa8f55072399db3bcfe24132f3034cb')exit(2);";
   $p=proc_open(['/usr/bin/timeout','15','/usr/bin/php','-d','opcache.enable_cli=0','-d','display_errors=0','-r',$code,$data.'/top500-daily-collector-v1.php',$data.'/top500-price-runtime-v1.php'],[0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);hm_check(is_resource($p)&&proc_close($p)===0,'rank_runtime_include');});
 echo 'PRICE_OWNER_EXCLUSION5_INSTALL_OK '.json_encode(['mode'=>$mode,'tuple_sha256'=>hash('sha256',implode(' ',hpo5_tuple($install))),'changed_files'=>1,'focus_module_sha256'=>hash_file('sha256',$modulePath),'timer_changed'=>false,'publisher_journal_read'=>false,'supplier_calls'=>0,'post_writes'=>0,'feed_writes'=>0],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";
 }finally{$db->query("SELECT RELEASE_LOCK('anytour_top500_monthly_v1')");flock($timer,LOCK_UN);fclose($timer);flock($guard,LOCK_UN);fclose($guard);}
}
