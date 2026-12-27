<?php
declare(strict_types=1);
/** Optional private evidence file: malformed/stale is neutral, never global HOLD. */
function annual_optional_read(string $path,int $limit):?array {
 try{
  clearstatcache(true,$path);$parent=dirname($path);$dir=@lstat($parent);$before=@lstat($path);
  if(!$dir||!$before||realpath($parent)!==$parent||realpath($path)!==$path||($dir['mode']&0177777)!==0040700||($before['mode']&0177777)!==0100600||$before['uid']!==$dir['uid']||$before['nlink']!==1||$before['size']>$limit)return null;
  $f=@fopen($path,'rb');if(!$f)return null;try{$st=fstat($f);if(!$st||$st['ino']!==$before['ino']||$st['dev']!==$before['dev'])return null;$raw=stream_get_contents($f,$limit+1);}finally{fclose($f);}
  if(!is_string($raw)||strlen($raw)>$limit)return null;$decoded=json_decode($raw,true,32,JSON_THROW_ON_ERROR);return is_array($decoded)?$decoded:null;
 }catch(Throwable $e){return null;}
}
function annual_optional_calendar(array $config,?array $hint,int $now):array {
 if(!$hint||($hint['schema']??null)!==1||($hint['config_sha256']??null)!=='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585'||($hint['adapter_sha256']??null)!=='f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17'||($hint['departure_id']??null)!==1||($hint['anchor']??null)!==($config['anchor']??null)||($hint['end']??null)!==($config['end']??null)||($hint['window_days']??null)!==21)return $config;
 $start=strtotime((string)($hint['as_of']??''));$end=strtotime((string)($hint['expires_at']??''));$finished=strtotime((string)($hint['finished_at']??''));$old=strtotime((string)($config['calendar']['as_of']??''));
 if(!$start||!$end||!$finished||$start>$now||$finished<$start||$finished>$now||$end<=$now||$end-$start>21600||($old&&$start<$old)||!is_array($hint['windows']??null)||count($hint['windows'])>15)return $config;
 $known=array_fill_keys(array_column($config['countries'],'id'),true);$good=[];
 foreach($hint['windows'] as $country=>$counts){if(!isset($known[(int)$country])||!is_array($counts)||!array_is_list($counts)||count($counts)!==18)continue;$ok=true;foreach($counts as $i=>$n)if(!is_int($n)||$n<0||$n>($i===17?8:21)){$ok=false;break;}if($ok)$good[(string)$country]=$counts;}
 // Unknown routes remain neutral. An empty successful hint only reduces
 // priority and never eliminates the reserve for exploration.
 $config['calendar']=array_replace($hint,['windows'=>$good]);return $config;
}
function annual_optional_focus(?array $signal,int $now):?array{
 if(!$signal||($signal['schema']??null)!==1||($signal['plan_sha256']??null)!=='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585'||($signal['roster_sha256']??null)!=='62e200142dec6418bcbe665d6255c44e90019d2d7bdf13ab441742bbed143b4a'||($signal['departure_id']??null)!==1||($signal['complete']??null)!==true||($signal['evidence']??null)!=='reference_date_relative_not_promotion'||!is_array($signal['candidates']??null)||count($signal['candidates'])>1000)return null;
 $start=strtotime((string)($signal['as_of']??''));$end=strtotime((string)($signal['expires_at']??''));if(!$start||!$end||$start>$now||$end<=$now||$end-$start>21600)return null;return $signal;
}

/** Same selection algorithm used by actual and alternative shadow. */
function annual_focus_choose(array $candidates,int $capacity):array{
 $wanted=[];$used=[];$routeCount=[];$dates=[];$selectedCells=[];$postpone=[];foreach($candidates as $c){$t=$c['target'];$key=$t['target_key'];if(isset($used[$key]))continue;$used[$key]=true;$country=$t['country_id'];$date=$t['date_from'];$dateKey=$country.':'.$date;if(isset($dates[$dateKey])||($routeCount[$country]??0)>=2){$postpone[]=$t;continue;}$dates[$dateKey]=true;$selectedCells[$dateKey]=array_fill_keys($t['hotel_ids'],true);$routeCount[$country]=($routeCount[$country]??0)+1;$wanted[]=$t;if(count($wanted)>=$capacity)break;}
 if(count($wanted)<$capacity)foreach($postpone as $t){if(count($wanted)>=$capacity)break;$country=$t['country_id'];if(($routeCount[$country]??0)>=2)continue;$dateKey=$country.':'.$t['date_from'];$scope=array_fill_keys($t['hotel_ids'],true);if(array_intersect_key($scope,$selectedCells[$dateKey]??[]))continue;$selectedCells[$dateKey]=($selectedCells[$dateKey]??[])+$scope;$routeCount[$country]=($routeCount[$country]??0)+1;$wanted[]=$t;}
 return $wanted;
}
function annual_focus_telemetry(array $selected,array $wanted,array $shadow,array $breadth,array $candidates,int $budget,bool $tinyReserve):array{
 $by=[];foreach($candidates as $c){$k=$c['target']['target_key'];if(!isset($by[$k]))$by[$k]=$c;}
 $view=static function(array $t):array{return ['key'=>$t['target_key'],'criterion'=>$t['criterion']??null,'country'=>$t['country_id']??null,'region'=>$t['region_id']??null,'departure'=>$t['departure_id']??null,'from'=>$t['date_from']??null,'to'=>$t['date_to']??null,'ids'=>array_values(array_slice($t['hotel_ids']??[],0,30))];};
 $focusView=static function(array $t)use($by,$view):array{$c=$by[$t['target_key']];return $view($t)+['missing_fresh'=>$c['missing'],'heldout'=>$c['heldout'],'small_no_gap'=>count($t['hotel_ids'])<5&&$c['missing']===0&&!$c['heldout']];};
 $displaced=static function(array $ws)use($selected,$breadth,$budget,$view):array{$drop=max(0,count($selected)+count($ws)-$budget);$out=[];foreach(array_slice(array_reverse($breadth),0,$drop) as $i)$out[]=$view($selected[$i]);return $out;};
 return ['schema'=>1,'mode'=>'shadow_only','actual'=>array_map($focusView,$wanted),'displaced_ordinary'=>$displaced($wanted),'alternative'=>array_map($focusView,$shadow),'alternative_displaced_ordinary'=>$displaced($shadow),'rare_exploration'=>$tinyReserve,'not_actual_alternative_yield'=>true];
}

/** Pure annual signal → bounded ordinary tour search selector.
 * Separate target namespace from monthly coverage and seven-night reference.
 * Only unused capacity or replaceable breadth, never retained or a special lane.
 * Each focus uses exact nonreference IDs, 5–14 nights through ordinary params.
 */
function annual_focus_plan(array $selected,array $signals,array $routes,array $reference,array $attempts,int $now,string $tomorrow,string $end,int $budget=100,int $limit=8):array{
 if($budget!==100||$limit<1||$limit>8||count($selected)>$budget||!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$tomorrow)||$end<$tomorrow)return ['targets'=>$selected,'admitted'=>0,'reason'=>'scope'];
 // Missing, stale, future, or incomplete snapshot leaves normal adaptive work untouched.
 $asOf=strtotime((string)($signals['as_of']??''));$expires=strtotime((string)($signals['expires_at']??''));
 if(($signals['schema']??null)!==1||($signals['departure_id']??null)!==1||!$asOf||!$expires||$asOf>$now||$expires<=$now||$expires-$asOf>21600||($signals['complete']??false)!==true||count($signals['candidates']??[])>1000)return ['targets'=>$selected,'admitted'=>0,'reason'=>'neutral'];
 $breadth=[];$retained=[];foreach($selected as $i=>$t){if(($t['resume_search_id']??null)!==null)$retained[]=$t;elseif(($t['_adaptive_lane']??null)==='breadth')$breadth[]=$i;}
 $capacity=min($limit,count($breadth)+$budget-count($selected));if($capacity<=0)return ['targets'=>$selected,'admitted'=>0,'reason'=>'capacity'];
 $known=[];$recentScope=[];foreach($attempts as $a){$k=$a['target_key']??null;if(!is_string($k)||!str_starts_with($k,'focus:annual-20261227-v1:'))continue;$id=(int)($a['id']??0);if(!isset($known[$k])||(int)($known[$k]['id']??0)<$id)$known[$k]=$a;
  // Protect individual physical hotel-date cells even when sorting changes and
  // a new batch digest would otherwise evade duplicate-attempt detection.
  $started=(int)($a['started_epoch']??0);$finished=(int)($a['finished_epoch']??0);$cool=in_array($a['status']??null,['success','empty'],true)?($a['status']==='empty'?259200:604800):172800;$last=max($started,$finished);
  if(!$last||$last>$now||$now-$last<$cool){$hs=json_decode((string)($a['hotel_ids_json']??'[]'),true);if(is_array($hs))foreach($hs as $h)$recentScope[(int)($a['country_id']??0)][(string)($a['date_from']??'')][(int)$h]=true;}
 }
 $candidates=[];foreach($signals['candidates']??[] as $r){
  $country=$r['country_id']??null;$date=$r['date']??null;$region=$r['region_id']??null;$support=$r['hotels']??null;$evidenceExpiry=strtotime((string)($r['evidence_expires_at']??''));$index=$r['median_index']??null;$share=$r['share_below_95']??null;
  if(!is_int($country)||!isset($routes[$country],$reference[$country])||!is_string($date)||!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$date)||$date<$tomorrow||$date>$end||!$evidenceExpiry||$evidenceExpiry<=$now||$evidenceExpiry>$expires||!is_int($support)||$support<5||!is_numeric($index)||!is_finite((float)$index)||(float)$index<=0||(float)$index>0.95||!is_numeric($share)||!is_finite((float)$share)||(float)$share<0.6||(float)$share>1||($r['heldout_contradicted']??false)===true)continue;
  $dt=DateTimeImmutable::createFromFormat('!Y-m-d',$date);if(!$dt||$dt->format('Y-m-d')!==$date)continue;
  // Retained physical work is not repacked or interrupted.
  foreach($retained as $t)if(($t['country_id']??null)===$country&&$t['date_from']<=$date&&$t['date_to']>=$date)continue 2;
  $already=[];foreach($selected as $t)if(($t['country_id']??null)===$country&&($t['date_from']??'')<=$date&&($t['date_to']??'')>=$date)foreach($t['hotel_ids']??[] as $id)$already[$id]=true;
  $scope=[];foreach($routes[$country] as $hotel=>$facts){if(!is_int($hotel)||$hotel<1||isset($reference[$country][$hotel])||isset($recentScope[$country][$date][$hotel])||isset($already[$hotel]))continue;if($region!==null&&($facts['region_id']??null)!==$region)continue;$scope[$hotel]=$facts;}
  if(!$scope)continue;
  // Prefer known freshness gaps and least recently observed hotels, then
  // comparable price ranking; keep exact scope deterministic. If no comparable
  // price is known, do not assign an invented cheap ranking.
  // Preserve actual adaptive same-country/date hotel groups when available.
  // Never mix a known price band with unknown hotels to make a bigger batch.
  $bands=[];foreach($scope as $id=>$facts){$band=$facts['batch_hint'][$date]??'unranked';if(!is_string($band)||!preg_match('/\A[a-z0-9:-]{1,80}\z/D',$band))$band='unranked';$bands[$band][$id]=$facts;}
  $chunks=[];foreach($bands as $band=>$members){
     uasort($members,static fn($a,$b)=>(int)($b['missing_fresh']??false)<=>(int)($a['missing_fresh']??false)?:((int)($a['last_observed']??0)<=> (int)($b['last_observed']??0))?:((float)($a['comparable_price']??INF)<=>(float)($b['comparable_price']??INF)));
     foreach(array_chunk(array_keys($members),30) as $h)$chunks[]=[$band,$h];
  }
  foreach($chunks as [$band,$h]){sort($h,SORT_NUMERIC);$key='focus:annual-20261227-v1:'.$country.':'.$date.':'.substr(hash('sha256',implode(',',$h)),0,16);$a=$known[$key]??null;
   if($a!==null){$start=(int)($a['started_epoch']??0);$finish=(int)($a['finished_epoch']??0);if(!$start||$start>$now||$now-$start<86400||(!in_array($a['status']??null,['success','empty','failure','timeout'],true)&&$now-$start<172800))continue;if(in_array($a['status']??null,['success','empty'],true)&&(!$finish||$finish>$now||$now-$finish<($a['status']==='empty'?259200:604800)))continue;}
   $candidate=['criterion'=>'hotel_batch','target_key'=>$key,'month'=>substr($date,0,7),'departure_id'=>1,'country_id'=>$country,'region_id'=>$region,'hotel_ids'=>$h,'date_from'=>$date,'date_to'=>$date,'resume_search_id'=>null,'resume_attempt_id'=>null,'_adaptive_lane'=>'annual_focus','_focus_band'=>$band];
   $candidate['_logical_targets']=[$candidate];$candidates[]=['target'=>$candidate,'score'=>(float)$index,'support'=>$support,'heldout'=>($r['heldout_confirmed']??false)===true,'missing'=>count(array_filter($h,static fn($id)=>!empty($scope[$id]['missing_fresh'])))];
  }
 }
 // One candidate per date/route before second batches; diversify country where
 // possible; measured marginal yield dictates subsequent scope, not fixed routes.
 usort($candidates,static fn($a,$b)=>$b['heldout']<=>$a['heldout']?:$a['score']<=>$b['score']?:$b['missing']<=>$a['missing']?:$b['support']<=>$a['support']?:strcmp($a['target']['target_key'],$b['target']['target_key']));
 $wanted=annual_focus_choose($candidates,$capacity);
 $regular=array_values(array_filter($candidates,static fn($c)=>count($c['target']['hotel_ids'])>=5||$c['missing']>0||$c['heldout']));
 $shadow=annual_focus_choose($regular,$capacity);
 // Rare optional exploration would be allowed only after stronger candidates,
 // no extra budget; shadow telemetry never changes actual targets.
 $tinyReserve=false;if(count($shadow)<$capacity&&$now%14400<3600){
   $tiny=array_values(array_filter($candidates,static fn($c)=>count($c['target']['hotel_ids'])<5&&$c['missing']===0&&!$c['heldout']));
   foreach($tiny as $c){$trial=annual_focus_choose(array_merge($regular,[$c]),$capacity);if(count($trial)>count($shadow)){$shadow=$trial;$tinyReserve=true;break;}}
 }
 if(!$wanted)return ['targets'=>$selected,'admitted'=>0,'reason'=>'no_qualified_signal'];
 $drop=max(0,count($selected)+count($wanted)-$budget);$remove=array_fill_keys(array_slice(array_reverse($breadth),0,$drop),true);
 $result=[];foreach($selected as $i=>$t)if(!isset($remove[$i]))$result[]=$t;
 // Run after the last protected lane and before any remaining breadth tail.
 // Keep the entire relative order of established targets.
 $afterProtected=0;foreach($result as $i=>$t)if(($t['resume_search_id']??null)!==null||($t['_adaptive_lane']??null)!=='breadth')$afterProtected=$i+1;
 array_splice($result,$afterProtected,0,$wanted);
 if(count($result)>$budget||count(array_unique(array_column($result,'target_key')))!==count($result))throw new LogicException('focus_budget');
 return ['targets'=>$result,'admitted'=>count($wanted),'reason'=>'qualified_signal','allocation'=>annual_focus_telemetry($selected,$wanted,$shadow,$breadth,$candidates,$budget,$tinyReserve)];
}

/** Bounded optional use of independently prepared date evidence. Includes
 * ordinary 5–14-night exact targets only, no source/publisher dependency. */
function annual_focus_collector(PDO $pdo,array $selected,array $plan,array $catalogue,array $execution,array $gaps,array $cfg,int $now,int $budget):array{
 $signal=annual_optional_focus(annual_optional_read('/var/www/anytoour/data/hotel-price-monitor/annual-focus-signals-v1.json',524288),$now);
 if(!$signal||$budget!==100||count($catalogue)!==1589)return ['targets'=>$selected,'admitted'=>0,'reason'=>'neutral'];
 $wanted=[];foreach($signal['candidates'] as $c)if(is_int($c['country_id']??null)&&is_string($c['date']??null)&&empty($c['heldout_contradicted']))$wanted[$c['country_id']][$c['date']]=true;
 if(!$wanted)return ['targets'=>$selected,'admitted'=>0,'reason'=>'neutral'];
 // Cap metadata/ledger work. The snapshot can contain many future candidates;
 // priority order is supplied by its exact evidence ranking, not a hardcoded country.
 $countryDates=[];foreach($wanted as $country=>$dates)foreach($dates as $date=>$_){$countryDates[]=[$country,$date];if(count($countryDates)>=12)break 2;}
 $allowed=[];foreach($countryDates as [$country,$date])$allowed[$country][$date]=true;
 $signal['candidates']=array_values(array_filter($signal['candidates'],static fn($c)=>isset($allowed[$c['country_id']][$c['date']])));
 $known=array_fill_keys($catalogue,true);$byCountry=[];foreach($plan['targets'] as $t)if(($t['departure_id']??null)===1&&isset($allowed[$t['country_id']]))foreach($t['hotel_ids']??[] as $id)if(isset($known[$id]))$byCountry[$t['country_id']][$id]=true;
 $routes=[];$attempts=[];$reference=[];
 // The actual adaptive execution target group is an existing comparable
 // grouping hint; use it for the same date and exact nonreference subset.
 $bands=[];foreach($execution as $t){$country=$t['country_id']??null;if(!isset($allowed[$country])||($t['departure_id']??null)!==1||($t['criterion']??null)!=='hotel_batch'||!is_array($t['hotel_ids']??null)||count($t['hotel_ids'])>30)continue;$h=$t['hotel_ids'];sort($h,SORT_NUMERIC);$band='adaptive:'.substr(hash('sha256',implode(',',$h)),0,16);foreach($allowed[$country] as $date=>$_)if($t['date_from']<=$date&&$t['date_to']>=$date)foreach($h as $id)if(isset($byCountry[$country][$id])&&!isset($bands[$country][$id][$date]))$bands[$country][$id][$date]=$band;}
 foreach($cfg['countries'] as $g){$country=$g['id'];if(!isset($byCountry[$country]))continue;$ref=$g['reference_ids']?:array_keys($byCountry[$country]);$reference[$country]=array_fill_keys($ref,true);}
 try{
  // Restrict metadata to actual catalogue IDs on candidate routes; do not
  // read price vitrine, publisher journal or whole observation history.
  foreach($byCountry as $country=>$ids)foreach(array_chunk(array_keys($ids),100) as $chunk){$q=$pdo->prepare('SELECT id,country_id,region_id FROM catalog_hotels WHERE is_active=1 AND country_id=? AND id IN ('.implode(',',array_fill(0,count($chunk),'?')).')');$q->execute([$country,...$chunk]);foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){$id=(int)$r['id'];$routes[$country][$id]=['region_id'=>(int)$r['region_id'],'missing_fresh'=>isset($gaps[$id]),'batch_hint'=>$bands[$country][$id]??[]];}}
  foreach($countryDates as [$country,$date]){$q=$pdo->prepare("SELECT id,target_key,country_id,date_from,hotel_ids_json,search_id,status,UNIX_TIMESTAMP(started_at) started_epoch,UNIX_TIMESTAMP(finished_at) finished_epoch FROM tour_matrix_collection_attempts WHERE target_key LIKE 'focus:annual-20261227-v1:%' AND country_id=? AND date_from=? AND started_at>=DATE_SUB(NOW(),INTERVAL 7 DAY) ORDER BY id DESC LIMIT 257");$q->execute([$country,$date]);$r=$q->fetchAll(PDO::FETCH_ASSOC);if(count($r)>256){unset($allowed[$country][$date]);continue;}array_push($attempts,...$r);}
 }catch(Throwable $e){return ['targets'=>$selected,'admitted'=>0,'reason'=>'optional_read_unavailable'];}
 $signal['candidates']=array_values(array_filter($signal['candidates'],static fn($c)=>isset($allowed[$c['country_id']][$c['date']])));
 $tomorrow=(new DateTimeImmutable('@'.$now))->setTimezone(new DateTimeZone('Europe/Moscow'))->modify('+1 day')->format('Y-m-d');
 return annual_focus_plan($selected,$signal,$routes,$reference,$attempts,$now,$tomorrow,$cfg['end'],$budget,8);
}
