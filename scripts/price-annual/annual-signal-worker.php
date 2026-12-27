<?php
declare(strict_types=1);
/** Independent materialization of reference-date evidence, using only
 * committed observations. No supplier, publisher, or collector lock. */
require_once __DIR__.'/annual-signal-core.php';
require_once __DIR__.'/annual-signal-cache.php';
require_once __DIR__.'/feedback-io.php';
const ANNUAL_PLAN_SHA='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585';
const ANNUAL_ROSTER_SHA='62e200142dec6418bcbe665d6255c44e90019d2d7bdf13ab441742bbed143b4a';
function annual_worker_scope(array $cfg,array $map):array {
 $expected=[];$cohorts=[];$pre='monthly:scout7:annual-reference-20261227-v1:';$pilot='monthly:scout7:annual-country-20261227-v1:';$anchor=new DateTimeImmutable($cfg['anchor']);$end=new DateTimeImmutable($cfg['end']);
 foreach($cfg['countries'] as $g){$country=$g['id'];$ids=$g['reference_ids']?:array_map('intval',array_keys($map[$country]??[]));sort($ids,SORT_NUMERIC);annual_cache_need(count($ids)<=30&&count($ids)>0&&count(array_unique($ids))===count($ids)&&!array_diff_key(array_fill_keys($ids,true),$map[$country]??[]),'cohort');$cohorts[$country]=$ids;$digest=substr(hash('sha256',implode(',',$ids)),0,16);for($at=$anchor;$at<=$end;$at=$at->modify('+21 days')){$to=min($end,$at->modify('+20 days'));$a=$at->format('Y-m-d');$b=$to->format('Y-m-d');$expected[$pre.$country.':'.$a.':'.$b.':'.$digest]=['country'=>$country,'from'=>$a,'to'=>$b,'ids'=>$ids];$expected[$pilot.$country.':'.$a.':'.$b.':cheap30']=$expected[$pre.$country.':'.$a.':'.$b.':'.$digest];}}
 return [$expected,$cohorts];
}
function annual_worker_attempt_valid(array $a,array $g,int $now):bool{
 $ids=json_decode((string)($a['hotel_ids_json']??''),true);if(!is_array($ids))return false;$ids=array_map('intval',$ids);sort($ids,SORT_NUMERIC);$start=(int)($a['started']??0);$finish=(int)($a['finished']??0);
 return (int)$a['departure_id']===1&&(int)$a['country_id']===$g['country']&&(int)$a['nights_from']===7&&(int)$a['nights_to']===7&&$a['criterion']==='hotel_batch'&&$ids===$g['ids']&&$a['date_from']>=$g['from']&&$a['date_from']<=$g['to']&&$a['date_to']===$g['to']&&$start>0&&$finish>=$start&&$finish<=$now&&ctype_digit((string)$a['search_id'])&&in_array($a['status'],['success','empty'],true);
}
function annual_worker_rows(PDO $db,array $a,array $g):array{
 if($a['status']==='empty')return [];
 $i=implode(',',array_fill(0,count($g['ids']),'?'));
 $q=$db->prepare("SELECT hotel_id,region_id,meal_id,operator_id,room_id,room_type,departure_date,MIN(price) price FROM tour_price_observations FORCE INDEX(idx_price_segment) WHERE hotel_id IN ($i) AND search_id=? AND country_id=? AND departure_id=1 AND observed_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?) AND departure_date BETWEEN ? AND ? AND nights=7 AND adults=2 AND children_count=0 AND COALESCE(child_ages_signature,'')='' AND currency='RUB' AND price>0 AND source='scheduled_monitor' AND meal_id IN (2,3,4,5,7,9) AND operator_id IS NOT NULL AND room_type<>'' AND tour_id IS NOT NULL AND tour_id<>'' GROUP BY hotel_id,region_id,meal_id,operator_id,room_id,room_type,departure_date LIMIT 12001");
 $q->execute([...$g['ids'],(string)$a['search_id'],$g['country'],(int)$a['started'],(int)$a['finished'],$a['date_from'],$a['date_to']]);$result=$q->fetchAll(PDO::FETCH_ASSOC);annual_cache_need(count($result)<=12000,'row_bound');$out=[];
 foreach($result as $r){$out[]=array_replace($r,['hotel_id'=>(int)$r['hotel_id'],'region_id'=>(int)$r['region_id'],'meal_id'=>(int)$r['meal_id'],'operator_id'=>(int)$r['operator_id'],'room_id'=>(int)$r['room_id'],'observed_epoch'=>(int)$a['finished'],'attempt_id'=>(int)$a['id'],'status'=>'success','country_id'=>$g['country'],'departure_id'=>1,'nights'=>7,'adults'=>2,'children_count'=>0,'currency'=>'RUB']);}return $out;
}
/** Matched control evidence is not reference training data. Cache each exact
 * one-shot arm, compare only the same hotel/operator/meal/room, one vote/hotel. */
function annual_worker_holdout(PDO $db,array $cfg,string $cache,int $now,float $deadline):array{
 $out=[];$reads=0;$errors=0;
 foreach($cfg['heldout']??[] as $g){$country=$g['country_id'];$ids=$g['scope'];sort($ids,SORT_NUMERIC);$digest=substr(hash('sha256',implode(',',$ids)),0,16);$arms=[];
  foreach(['fav'=>$g['favorable_date'],'control'=>$g['same_weekday_control']] as $arm=>$date){
   $key='monthly:scout7:annual-heldout-20261227-v1:'.$country.':'.$arm.':'.$date.':'.$digest;
   try{$q=$db->prepare("SELECT id,target_key,criterion,departure_id,country_id,date_from,date_to,nights_from,nights_to,hotel_ids_json,search_id,status,UNIX_TIMESTAMP(started_at) started,UNIX_TIMESTAMP(finished_at) finished FROM tour_matrix_collection_attempts WHERE target_key=? AND finished_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?) AND status IN ('success','empty') ORDER BY id DESC LIMIT 1");$q->execute([$key,$now-86400,$now]);$a=$q->fetch(PDO::FETCH_ASSOC);$scope=['country'=>$country,'from'=>$date,'to'=>$date,'ids'=>$ids];if(!$a||!annual_worker_attempt_valid($a,$scope,$now))continue;
    $cell=$country.'|'.$date.'|'.$date;$path=$cache.'/holdout-'.hash('sha256',$key).'.json';$entry=annual_cache_read($path,4194304);
    if(!annual_cache_cell_valid($entry,$a,$cell,ANNUAL_PLAN_SHA)){if(microtime(true)>$deadline)continue;if($a['status']==='success')++$reads;$rr=annual_worker_rows($db,$a,$scope);$entry=['schema'=>1,'plan_sha256'=>ANNUAL_PLAN_SHA,'cell'=>$cell,'attempt_id'=>(int)$a['id'],'finished_epoch'=>(int)$a['finished'],'search_id'=>(string)$a['search_id'],'status'=>$a['status'],'rows'=>$rr];annual_cache_write($path,$entry,4194304);}
    $terms=[];foreach($entry['rows'] as $r){$k=json_encode([$r['hotel_id'],$r['meal_id'],$r['operator_id'],$r['room_id'],$r['room_type']],JSON_THROW_ON_ERROR);$terms[$k]=min($terms[$k]??INF,(float)$r['price']);}$arms[$arm]=['terms'=>$terms,'finished'=>$entry['finished_epoch']];
   }catch(Throwable $e){++$errors;}
  }
  $fav=$arms['fav']['terms']??[];$control=$arms['control']['terms']??[];$byHotel=[];foreach(array_intersect_key($fav,$control) as $k=>$v){if($v<=0||$control[$k]<=0)continue;[$hotel]=json_decode($k,true,8,JSON_THROW_ON_ERROR);$byHotel[$hotel][]=$v/$control[$k];}$per=array_map('annual_signal_median',$byHotel);$complete=count($arms)===2;$n=count($per);$expiry=$complete?min($arms['fav']['finished'],$arms['control']['finished'])+86400:0;
  $out[$country]=['favorable_date'=>$g['favorable_date'],'control'=>$g['same_weekday_control'],'complete'=>$complete,'matched_hotels'=>$n,'median_index'=>$complete&&$n>=5?annual_signal_median(array_values($per)):null,'share_below_95'=>$complete&&$n>=5?count(array_filter($per,static fn($v)=>$v<=.95))/$n:null,'evidence_expiry'=>$expiry];
 }
 return ['comparisons'=>$out,'reads'=>$reads,'errors'=>$errors];
}
function annual_worker_main():void{
 $base='/var/www/anytoour/data';$dir=$base.'/hotel-price-monitor';$cache=$dir.'/annual-signal-cells-v1';$data=$base.'/www/anytoour.ru/data';annual_cache_dir($dir);annual_cache_dir($cache);
 // Lock only the signal cache writer, never raw collector or publisher.
 $lockPath=$dir.'/.annual-signal.lock';$ls=lstat($lockPath);annual_cache_need($ls&&realpath($lockPath)===$lockPath&&!is_link($lockPath)&&($ls['mode']&0177777)===0100600&&$ls['nlink']===1&&$ls['uid']===annual_cache_dir($dir)['uid'],'signal_lock');
 $lock=fopen($lockPath,'rb');annual_cache_need(is_resource($lock),'signal_lock');if(!flock($lock,LOCK_EX|LOCK_NB)){fclose($lock);echo "PRICE_ANNUAL_SIGNAL_SKIP busy\n";return;}
 try{
  $cfgPath=$dir.'/annual-reference-cohorts-v1.json';annual_cache_need(realpath($cfgPath)===$cfgPath&&!is_link($cfgPath)&&hash_file('sha256',$cfgPath)===ANNUAL_PLAN_SHA,'plan_pin');$cfg=json_decode(file_get_contents($cfgPath),true,16,JSON_THROW_ON_ERROR);
  $roster=$base.'/hotel-price-minima-v2/hotel-price-minima-roster-v2.json';annual_cache_need(realpath($roster)===$roster&&!is_link($roster)&&hash_file('sha256',$roster)===ANNUAL_ROSTER_SHA,'roster_pin');$ids=json_decode(file_get_contents($roster),true,8,JSON_THROW_ON_ERROR)['all'];annual_cache_need(count($ids)===1589,'scope');
  require_once $data.'/db-v1.php';$db=v2_data_db();$db->exec('SET TRANSACTION READ ONLY');$db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');$version=(string)$db->query('SELECT VERSION()')->fetchColumn();$key=stripos($version,'MariaDB')!==false?'max_statement_time':'max_execution_time';$db->exec('SET SESSION '.$key.'='.($key==='max_statement_time'?'4':'4000'));
  $map=[];foreach(array_chunk($ids,100) as $chunk){$q=$db->prepare('SELECT id,country_id,region_id FROM catalog_hotels WHERE is_active=1 AND id IN ('.implode(',',array_fill(0,count($chunk),'?')).')');$q->execute($chunk);foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r)$map[(int)$r['country_id']][(int)$r['id']]=(int)$r['region_id'];}annual_cache_need(array_sum(array_map('count',$map))===1589,'active_scope');[$expected,$cohorts]=annual_worker_scope($cfg,$map);
  $now=time();$deadline=microtime(true)+95;
  // Bounded ledger: latest complete status per exact key; newest canonical
  // cell (pilot or durable) wins. Never use held-out rows as reference.
  $q=$db->prepare("SELECT a.id,a.target_key,a.criterion,a.departure_id,a.country_id,a.date_from,a.date_to,a.nights_from,a.nights_to,a.hotel_ids_json,a.search_id,a.status,UNIX_TIMESTAMP(a.started_at) started,UNIX_TIMESTAMP(a.finished_at) finished FROM tour_matrix_collection_attempts a JOIN (SELECT target_key,MAX(id) id FROM tour_matrix_collection_attempts WHERE (target_key LIKE ? OR target_key LIKE ?) AND finished_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?) AND status IN ('success','empty') GROUP BY target_key) recent ON recent.id=a.id ORDER BY a.id DESC LIMIT 301");
  $q->execute(['monthly:scout7:annual-reference-20261227-v1:%','monthly:scout7:annual-country-20261227-v1:%:cheap30',$now-86400,$now]);$attempts=$q->fetchAll(PDO::FETCH_ASSOC);annual_cache_need(count($attempts)<=300,'ledger_bound');
  $seen=[];$rows=[];$cells=[];$missing=[];$refused=0;$readErrors=0;$cacheHits=0;$reads=0;$refresh=0;
  foreach($attempts as $a){$g=$expected[$a['target_key']]??null;if(!$g||!annual_worker_attempt_valid($a,$g,$now)){++$refused;if($g)$missing[$g['country']]=true;continue;}$country=$g['country'];$cell=$country.'|'.$g['from'].'|'.$g['to'];if(isset($seen[$cell]))continue;$seen[$cell]=true;$path=annual_cache_cell_path($cache,$cell);
   try{$entry=annual_cache_read($path,4194304);if(annual_cache_cell_valid($entry,$a,$cell,ANNUAL_PLAN_SHA)){++$cacheHits;}
    else{if($refresh>=24||microtime(true)>$deadline){$missing[$country]=true;continue;}++$refresh;if($a['status']==='success')++$reads;$rr=annual_worker_rows($db,$a,$g);$entry=['schema'=>1,'plan_sha256'=>ANNUAL_PLAN_SHA,'cell'=>$cell,'attempt_id'=>(int)$a['id'],'finished_epoch'=>(int)$a['finished'],'search_id'=>(string)$a['search_id'],'status'=>$a['status'],'rows'=>$rr];annual_cache_write($path,$entry,4194304);}
    if(count($rows[$country]??[])+count($entry['rows'])>250000){$missing[$country]=true;continue;}
    $rows[$country]=array_merge($rows[$country]??[],$entry['rows']);$cells[$country][$a['status']]=($cells[$country][$a['status']]??0)+1;
   }catch(Throwable $e){++$readErrors;$missing[$country]=true;}
  }
  $heldout=annual_worker_holdout($db,$cfg,$cache,$now,$deadline);
  $feedback=['feedback'=>[],'reads'=>0,'cache_hits'=>0,'errors'=>0,'refused'=>0];if(microtime(true)<$deadline)try{$feedback=annual_focus_feedback_read($db,$map,$cohorts,$cache,$now,$deadline,ANNUAL_PLAN_SHA);}catch(Throwable $e){++$feedback['errors'];}
  $db->rollBack();$candidates=[];$countries=[];
  foreach($cohorts as $country=>$scope){$complete=!isset($missing[$country]);$x=annual_signal_rank($rows[$country]??[],$country,$cfg['anchor'],$cfg['end'],$now);$countries[]=['country_id'=>$country,'source_complete'=>$complete,'reference_cells'=>$cells[$country]??[],'observed_hotels'=>$x['observed_hotels'],'observed_dates'=>$x['observed_dates'],'accepted_rows'=>$x['accepted_rows']];if(!$complete||empty($rows[$country]))continue;
   $oldest=min(array_column($rows[$country],'observed_epoch'));$evidenceExpires=min($now+21600,$oldest+86400);if($evidenceExpires<=$now)continue;
   foreach($x['ranked_scopes'] as $s){if(!in_array($s['kind'],['country','region'],true))continue;foreach($s['dates'] as $r)if($r['priority_candidate']){
     $h=$heldout['comparisons'][$country]??null;$tested=is_array($h)&&$h['complete']&&$h['matched_hotels']>=5&&$h['evidence_expiry']>$now;
     $confirmed=$tested&&$r['date']===$h['favorable_date']&&$h['median_index']<=.95&&$h['share_below_95']>=.60;
     $contradicted=$tested&&(($r['date']===$h['favorable_date']&&$h['median_index']>1.0)||($r['date']===$h['control']&&$h['median_index']<=.95&&$h['share_below_95']>=.60));
     $candidateExpiry=($confirmed||$contradicted)?min($evidenceExpires,$h['evidence_expiry']):$evidenceExpires;
     $candidates[]=['country_id'=>$country,'region_id'=>$s['kind']==='region'?$s['scope_id']:null,'date'=>$r['date'],'hotels'=>$r['hotels'],'median_index'=>$r['median_index'],'share_below_95'=>$r['share_below_95'],'heldout_confirmed'=>$confirmed,'heldout_contradicted'=>$contradicted,'evidence_expires_at'=>gmdate('c',$candidateExpiry)];}}
  }
  // Prefer evidence at resort level; retain country candidates only if no
  // qualified resort on the same route/date (prevents duplicate focus scopes).
  $regional=[];foreach($candidates as $c)if($c['region_id']!==null)$regional[$c['country_id'].'|'.$c['date']]=true;
  $candidates=array_values(array_filter($candidates,static fn($c)=>$c['region_id']!==null||!isset($regional[$c['country_id'].'|'.$c['date']])));
  usort($candidates,static fn($a,$b)=>$a['median_index']<=>$b['median_index']?:$b['hotels']<=>$a['hotels']?:strcmp($a['date'],$b['date']));
  $applied=annual_focus_feedback_apply($candidates,$feedback['feedback'],$now);$candidates=$applied['candidates'];
  $snapshot=['schema'=>1,'plan_sha256'=>ANNUAL_PLAN_SHA,'roster_sha256'=>ANNUAL_ROSTER_SHA,'departure_id'=>1,'as_of'=>gmdate('c',$now),'expires_at'=>gmdate('c',$now+21600),'complete'=>true,'source_complete'=>!$missing,'reference_cells'=>count($seen),'countries'=>$countries,'candidates'=>array_slice($candidates,0,1000),'evidence'=>'reference_date_relative_not_promotion','heldout'=>$heldout['comparisons'],'focus_feedback'=>['deferred'=>$applied['deferred'],'promising'=>$applied['promising'],'scope'=>'exact route and date; optional 6h deferral of focus only']];
  annual_cache_write($dir.'/annual-focus-signals-v1.json',$snapshot,524288);
  echo 'PRICE_ANNUAL_SIGNAL_READY '.json_encode(['at'=>gmdate('c'),'cells'=>count($seen),'cache_hits'=>$cacheHits,'refreshed'=>$refresh,'reads'=>$reads,'read_errors'=>$readErrors,'heldout_reads'=>$heldout['reads'],'heldout_errors'=>$heldout['errors'],'refused'=>$refused,'focus_feedback_reads'=>$feedback['reads'],'focus_feedback_hits'=>$feedback['cache_hits'],'focus_feedback_errors'=>$feedback['errors'],'focus_feedback_refused'=>$feedback['refused'],'focus_feedback_deferred'=>count($applied['deferred']),'focus_feedback_promising'=>$applied['promising'],'countries_incomplete'=>array_keys($missing),'candidates'=>count($snapshot['candidates']),'snapshot_sha256'=>hash_file('sha256',$dir.'/annual-focus-signals-v1.json'),'supplier_calls'=>0,'posts'=>0,'db_writes'=>0],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
if(realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__&&PHP_SAPI==='cli'){
 try{annual_worker_main();}catch(Throwable $e){fwrite(STDERR,"PRICE_ANNUAL_SIGNAL_REFUSED\n");exit(2);}
}
