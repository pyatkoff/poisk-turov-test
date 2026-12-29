<?php declare(strict_types=1);
/** Optional private metadata on one selected READY row, using exact source
 * high-water/epoch. No provider, no consumer lock, no changed public schema. */
require_once __DIR__.'/hotel-price-expiry-projector.php';
require_once __DIR__.'/price-frontier-query.php';
function hpf_near_expiry(array $entry,int $epoch):bool {
 $s=$entry['snapshot']??null;if(!is_array($s))return false;$o=$s['item']['offers'][0]??null;if(!is_array($o))return false;
 try{$age=$o['ageSecondsAtExport']??null;$e=hpf_epoch($o['expiresAt']??null);return is_int($age)&&$age>129600-900&&$e<$epoch+900;}catch(Throwable $x){return false;}
}
function hpf_frontier_read(PDO $db,array $scope,int $epoch,int $highest):array {
 $version=(string)$db->query('SELECT VERSION()')->fetchColumn();$maria=stripos($version,'MariaDB')!==false;$key=$maria?'max_statement_time':'max_execution_time';$prior=$db->query('SELECT @@SESSION.'.$key)->fetchColumn();hpf_need(is_numeric($prior)&&(float)$prior>=0&&is_finite((float)$prior));$limit=$maria?6.0:6000;$short=(float)$prior>0?min((float)$prior,$limit):$limit;$fmt=static fn($x)=>$maria?number_format((float)$x,6,'.',''):(string)(int)$x;$db->exec('SET SESSION '.$key.'='.$fmt($short));
 try{$q=$db->prepare(price_frontier_sql(count($scope['tourvisorHotelIds'])));$q->execute(price_frontier_args($scope,$epoch,$highest));$r=$q->fetchAll(PDO::FETCH_ASSOC);hpf_need(count($r)<=count($scope['tourvisorHotelIds'])*901);return $r;}finally{$db->exec('SET SESSION '.$key.'='.$fmt((float)$prior));}
}
/** Assemble a complete ordered prefix from the exact source's expiry frontier.
 * Do not change the existing primary record or its original expiry. */
function hpf_attach_candidates(array $entry,array $payload,array $item,int $id,int $epoch,int $highest,int $now):array {
 try{
  $primary=$entry['snapshot'];$p=hpf_validate($primary,$id,$highest,$epoch,$now);$list=$item['offers']??null;hpf_need(is_array($list)&&array_is_list($list));$seen=false;$prev=$p;$alts=[];
  foreach($list as $o){hpf_need(is_array($o));if(($o['recordId']??null)===$p['record']){$seen=true;continue;}if(!$seen)continue;
   $expiry=min(hpf_epoch($o['expiresAt']??null),$epoch+900);if($expiry<=$prev['expires'])break; // cannot issue a later alternative beyond valid read horizon
   $o['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$expiry);$one=$item;$one['offers']=[$o];unset($one['coverage'],$one['diagnostic']);$s=$payload+['item'=>$one];$v=hpf_validate($s,$id,$highest,$epoch,$now);hpf_need($v['price']>=$prev['price']&&$v['record']!==$prev['record']&&$v['expires']>$prev['expires']&&$v['scope']['dateFrom']===$p['scope']['dateFrom']&&$v['scope']['dateTo']===$p['scope']['dateTo']);$alts[]=$s;$prev=$v;if(count($alts)===32||$v['expires']===$epoch+900)break;
  }
  if($seen&&$alts)$entry['snapshot']['expiryFrontier']=['version'=>1,'candidates'=>$alts];
 }catch(Throwable $x){/* do not alter primary or invent an absence */}
 return $entry;
}
/** Exact same immutable source query, but at the first saved expiry.
 * The lower bound moves to the boundary; upper epoch and high-water NEVER move.
 * No global setting, no newly observed rows, no new supplier request. */
function hpf_boundary_args(array $scope,int $epoch,int $highest,int $boundary,array $seen):array {
 hpf_need(count($scope['tourvisorHotelIds'])===1&&$boundary>$epoch&&$boundary<$epoch+900);
 $args=hpm2_receipt_offer_args($scope,$epoch,$highest);
 hpf_need(count($args)===7&&$args[4]===$epoch&&$args[5]===$epoch&&$args[6]===$highest);
 $args[4]=$boundary;
 hpf_need(array_is_list($seen)&&count($seen)>=1&&count($seen)<=32&&count(array_unique($seen))===count($seen));
 foreach($seen as $obs){hpf_need(is_string($obs)&&preg_match('/\A[1-9][0-9]{0,18}\z/D',$obs)===1&&(string)(int)$obs===$obs&&(int)$obs<=$highest);}
 return [...$args,...$seen];
}
function hpf_boundary_sql(int $count):string {
 hpf_need($count>=1&&$count<=32);$s=hpm2_receipt_offer_sql(1);$needle='FROM exact_rows e WHERE e.exact_rank=1';
 hpf_need(substr_count($s,$needle)===1);return str_replace($needle,$needle.' AND e.id NOT IN ('.implode(',',array_fill(0,$count,'?')).')',$s);
}
function hpf_boundary_read(PDO $db,array $scope,int $epoch,int $highest,int $boundary,array $seen,int $deadlineNs):array {
 $version=(string)$db->query('SELECT VERSION()')->fetchColumn();$maria=stripos($version,'MariaDB')!==false;$key=$maria?'max_statement_time':'max_execution_time';
 $prior=$db->query('SELECT @@SESSION.'.$key)->fetchColumn();hpf_need(is_numeric($prior)&&(float)$prior>=0&&is_finite((float)$prior));
 $left=($deadlineNs-hrtime(true))/1e9;hpf_need($left>=0.25);$limit=min(6.0,$left);if(!$maria)$limit=floor($limit*1000);
 $short=(float)$prior>0?min((float)$prior,$limit):$limit;$fmt=static fn($x)=>$maria?number_format($x,6,'.',''):(string)(int)$x;
 hpf_need($short>0&&($maria||$short>=1));$db->exec('SET SESSION '.$key.'='.$fmt($short));
 try {$q=$db->prepare(hpf_boundary_sql(count($seen)));$q->execute(hpf_boundary_args($scope,$epoch,$highest,$boundary,$seen));$rows=$q->fetchAll(PDO::FETCH_ASSOC);hpf_need(count($rows)<=3);return $rows;}
 finally {$db->exec('SET SESSION '.$key.'='.$fmt((float)$prior));}
}
/** Read one cheapest alternative for one hotel at its next exact boundary.
 * Failure in this hotel cannot discard valid results for its neighbours. */
function hpf_boundary_snapshot(PDO $db,array $entry,int $id,int $epoch,int $highest,int $boundary,array $seen,int $deadlineNs):?array {
 $scope0=$entry['snapshot']['scope'];$query=['tourvisorHotelIds'=>[$id],'departureId'=>1,'dateFrom'=>$scope0['dateFrom'],'dateTo'=>$scope0['dateTo']];
 $dbNow=(string)$db->query('SELECT NOW()')->fetchColumn();$scope=v2_hmp_request($query,substr($dbNow,0,10));$start=time();
 $rows=hpf_boundary_read($db,$scope,$epoch,$highest,$boundary,$seen,$deadlineNs);$payload=hpm2_statement_payload($scope,$rows,$dbNow,$start,time());
 $item=$payload['items'][0]??null;hpf_need(is_array($item)&&($item['tourvisorHotelId']??null)===$id);
 if(($item['state']??null)==='no_fresh_observation'){hpf_need(($item['offers']??null)===[]);return null;}
 hpf_need(($item['state']??null)==='observed'&&is_array($item['offers']??null)&&isset($item['offers'][0]));
 $one=$item;$one['offers']=[$item['offers'][0]];unset($one['coverage'],$one['diagnostic'],$payload['items'],$payload['ok']);
 $payload['sourceUrl']='https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?'.http_build_query($query,'','&',PHP_QUERY_RFC3986);
 return $payload+['item'=>$one];
}
/** One exact next boundary. Previously proven candidates stay immutable.
 * Return the next expiry for prioritization, or null when done. A bad result
 * fails closed and leaves the already verified prefix intact. */
function hpf_boundary_step(array $entry,int $id,int $epoch,int $highest,int $deadlineNs,callable $read):array {
 $primary=$entry['snapshot'];$p=hpf_validate($primary,$id,$highest,$epoch,time());$prev=$p;$alts=$primary['expiryFrontier']['candidates']??[];
 hpf_need(is_array($alts)&&array_is_list($alts)&&count($alts)<32);
 $seen=[$p['record']=>true];$seenObs=[$p['observation']];
 $validate=static function(array $s)use($id,$epoch,$highest,$p,&$prev,&$seen,&$seenObs):array{
  hpf_need(!array_key_exists('expiryFrontier',$s));$v=hpf_validate($s,$id,$highest,$epoch,time());
  hpf_need($v['price']>=$prev['price']&&$v['expires']>$prev['expires']&&!isset($seen[$v['record']])&&!in_array($v['observation'],$seenObs,true)&&$v['scope']['dateFrom']===$p['scope']['dateFrom']&&$v['scope']['dateTo']===$p['scope']['dateTo']);
  $seen[$v['record']]=true;$seenObs[]=$v['observation'];$prev=$v;return $v;
 };
 foreach($alts as $s){hpf_need(is_array($s));$validate($s);}
 if($prev['expires']>=$epoch+900)return [$entry,null];
 $s=$read($entry,$id,$epoch,$highest,$prev['expires'],$seenObs,$deadlineNs);
 if($s===null)return [$entry,null];
 hpf_need(is_array($s));$o=$s['item']['offers'][0]??null;hpf_need(is_array($o));
 $expiry=min(hpf_epoch($o['expiresAt']??null),$epoch+900);$s['item']['offers'][0]['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$expiry);
 $v=$validate($s);$alts[]=$s;$entry['snapshot']['expiryFrontier']=['version'=>1,'candidates'=>$alts];
 return [$entry,$v['expires']<$epoch+900&&count($alts)<32?$v['expires']:null];
}
/** Global original 24-hotel/24-second budget; at most 24 independent saved
 * SQL reads. Earliest expiry wins, including subsequent boundaries, so one
 * complicated hotel's chain cannot block a neighbour expiring sooner.
 * The internal injected reader/clock permit isolated fault/clock tests. */
function hpf_attach_budgeted(array $entries,int $epoch,int $highest,array &$metrics,callable $read,callable $clock):array {
 $risk=[];foreach($entries as $id=>$v)if(hpf_near_expiry($v,$epoch))$risk[(int)$id]=hpf_epoch($v['snapshot']['item']['offers'][0]['expiresAt']);asort($risk,SORT_NUMERIC);
 $metrics=['risk'=>count($risk),'attempted'=>0,'with_alternative'=>0,'failed'=>0,'reads'=>0,'timeout_failures'=>0,'budget_limited'=>0];$until=$clock()+24000000000;
 $queue=array_slice($risk,0,24,true);$attempted=[];
 while($queue&&$metrics['reads']<24&&$until-$clock()>=250000000){
  asort($queue,SORT_NUMERIC);$id=array_key_first($queue);unset($queue[$id]);$attempted[$id]=true;$metrics['reads']++;
  try{[$entry,$next]=hpf_boundary_step($entries[$id],$id,$epoch,$highest,$until,$read);$entries[$id]=$entry;if($next!==null)$queue[$id]=$next;}
  catch(Throwable $e){$metrics['failed']++;if($e instanceof PDOException&&in_array((int)($e->errorInfo[1]??0),[1969,3024],true))$metrics['timeout_failures']++;}
 }
 $metrics['attempted']=count($attempted);$metrics['budget_limited']=count($queue)+max(0,count($risk)-24);
 foreach(array_keys($attempted) as $id)if(isset($entries[$id]['snapshot']['expiryFrontier']))$metrics['with_alternative']++;
 return $entries;
}
function hpf_attach_bounded(PDO $db,array $entries,int $epoch,int $highest,array &$metrics):array {
 $read=static fn($entry,$id,$epoch,$highest,$boundary,$seen,$deadline)=>hpf_boundary_snapshot($db,$entry,$id,$epoch,$highest,$boundary,$seen,$deadline);
 return hpf_attach_budgeted($entries,$epoch,$highest,$metrics,$read,static fn()=>hrtime(true));
}
