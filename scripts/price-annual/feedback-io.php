<?php
declare(strict_types=1);
require_once __DIR__.'/feedback-core.php';
/** Optional bounded analysis of already committed focus observations. Cache
 * per attempt immutable receipt. No new supplier calls / database writes. */
function annual_focus_feedback_read(PDO $db,array $map,array $cohorts,string $cache,int $now,float $deadline,string $plan):array{
 $out=[];$reads=0;$hits=0;$errors=0;$refused=0;
 try{
 $q=$db->prepare("SELECT id,target_key,criterion,departure_id,country_id,region_id,date_from,date_to,nights_from,nights_to,hotel_ids_json,search_id,status,UNIX_TIMESTAMP(started_at) started,UNIX_TIMESTAMP(finished_at) finished FROM tour_matrix_collection_attempts WHERE target_key LIKE 'focus:annual-20261227-v1:%' AND finished_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?) AND status='success' ORDER BY id DESC LIMIT 33");
 $q->execute([$now-21600,$now]);$attempts=$q->fetchAll(PDO::FETCH_ASSOC);if(count($attempts)>32)return ['feedback'=>[],'reads'=>0,'cache_hits'=>0,'errors'=>1,'refused'=>0];
 foreach($attempts as $a){$country=(int)$a['country_id'];$region=$a['region_id']===null?null:(int)$a['region_id'];$date=$a['date_from'];$start=(int)$a['started'];$finish=(int)$a['finished'];$id=(int)$a['id'];$sid=(string)$a['search_id'];$h=json_decode($a['hotel_ids_json'],true,16,JSON_THROW_ON_ERROR);
  if(!is_array($h)||!array_is_list($h)||count($h)<1||count($h)>30){++$refused;continue;}$h=array_map('intval',$h);sort($h,SORT_NUMERIC);$scope=array_fill_keys($h,true);$key='focus:annual-20261227-v1:'.$country.':'.$date.':'.substr(hash('sha256',implode(',',$h)),0,16);
  if($id<=0||$start<=0||$finish<$start||$finish>$now||$finish+21600<=$now||!ctype_digit($sid)||$a['target_key']!==$key||$a['criterion']!=='hotel_batch'||(int)$a['departure_id']!==1||(int)$a['nights_from']!==5||(int)$a['nights_to']!==14||$date!==$a['date_to']||!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$date)||count($h)!==count($scope)||!isset($map[$country],$cohorts[$country])||array_diff_key($scope,$map[$country])||array_intersect_key($scope,array_fill_keys($cohorts[$country],true))){++$refused;continue;}
  try{
   // Use actual roster region map, not reference or arbitrary route.
   if($region!==null){$bad=false;foreach($h as $hotel)if($map[$country][$hotel]!==$region){$bad=true;break;}if($bad){++$refused;continue;}}
   $path=$cache.'/feedback-'.hash('sha256',$key.'|'.$id).'.json';
   $entry=annual_cache_read($path,8192);$identity=['schema'=>1,'plan_sha256'=>$plan,'attempt_id'=>$id,'search_id'=>$sid,'country_id'=>$country,'region_id'=>$region,'date'=>$date,'started'=>$start,'finished'=>$finish,'scope_sha256'=>hash('sha256',implode(',',$h))];
   if($entry&&array_intersect_key($entry,$identity)===$identity&&is_array($entry['metrics']??null)){++$hits;$out[]=$entry;continue;}
   if($reads>=16||microtime(true)>$deadline){++$errors;continue;}
   $i=implode(',',array_fill(0,count($h),'?'));$fields='hotel_id,departure_date,nights,meal_id,operator_id,room_id,room_type';
   $where="hotel_id IN ($i) AND country_id=? AND departure_id=1 AND observed_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?) AND departure_date BETWEEN ? AND ? AND nights BETWEEN 5 AND 14 AND adults=2 AND children_count=0 AND COALESCE(child_ages_signature,'')='' AND currency='RUB' AND price>0 AND source='scheduled_monitor' AND meal_id IN (2,3,4,5,7,9) AND operator_id IS NOT NULL AND room_type<>'' AND tour_id IS NOT NULL AND tour_id<>''";
   $q=$db->prepare("SELECT $fields,MIN(price) AS p FROM tour_price_observations FORCE INDEX(idx_price_segment) WHERE $where AND search_id=? GROUP BY $fields LIMIT 12001");++$reads;$q->execute([...$h,$country,$start,$finish,$date,$date,$sid]);$current=$q->fetchAll(PDO::FETCH_ASSOC);annual_cache_need(count($current)<=12000,'feedback_current_bound');
   $lo=(new DateTimeImmutable($date))->modify('-10 days')->format('Y-m-d');$hi=(new DateTimeImmutable($date))->modify('+10 days')->format('Y-m-d');
   $q=$db->prepare("SELECT $fields,MIN(price) AS p FROM tour_price_observations FORCE INDEX(idx_price_segment) WHERE $where GROUP BY $fields LIMIT 24001");++$reads;$q->execute([...$h,$country,$start-259200,$start-1,$lo,$hi]);$before=$q->fetchAll(PDO::FETCH_ASSOC);annual_cache_need(count($before)<=24000,'feedback_historic_bound');
   $entry=$identity+['metrics'=>annual_focus_feedback_metrics($current,$before,$date)];annual_cache_write($path,$entry,8192);$out[]=$entry;
  }catch(Throwable $e){++$errors;}
 }
 }catch(Throwable $e){++$errors;}
 return ['feedback'=>$errors||$refused?[]:$out,'reads'=>$reads,'cache_hits'=>$hits,'errors'=>$errors,'refused'=>$refused];
}
