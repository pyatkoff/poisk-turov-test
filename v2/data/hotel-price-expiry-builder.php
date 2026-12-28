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
/** Explicit per-cycle budget. Prioritize earliest expiring minima. Existing
 * final-build recovery and whole-generation write stay independent. */
function hpf_attach_bounded(PDO $db,array $entries,int $epoch,int $highest,array &$metrics):array {
 $risk=[];foreach($entries as $id=>$v)if(hpf_near_expiry($v,$epoch))$risk[(int)$id]=hpf_epoch($v['snapshot']['item']['offers'][0]['expiresAt']);asort($risk,SORT_NUMERIC);$metrics=['risk'=>count($risk),'attempted'=>0,'with_alternative'=>0,'failed'=>0];$until=microtime(true)+24.0;
 foreach(array_chunk(array_slice(array_keys($risk),0,24),6) as $group){if(microtime(true)>=$until)break;$metrics['attempted']+=count($group);try{
  $scope0=$entries[$group[0]]['snapshot']['scope'];$query=['tourvisorHotelIds'=>$group,'departureId'=>1,'dateFrom'=>$scope0['dateFrom'],'dateTo'=>$scope0['dateTo']];$dbNow=(string)$db->query('SELECT NOW()')->fetchColumn();$scope=v2_hmp_request($query,substr($dbNow,0,10));$start=time();$rows=hpf_frontier_read($db,$scope,$epoch,$highest);$payload=hpm2_statement_payload($scope,$rows,$dbNow,$start,time());$by=[];foreach($payload['items'] as $x)$by[$x['tourvisorHotelId']]=$x;unset($payload['items'],$payload['ok']);$payload['sourceUrl']='https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?'.http_build_query($query,'','&',PHP_QUERY_RFC3986);$now=time();foreach($group as $id){if(!isset($by[$id]))continue;$entries[$id]=hpf_attach_candidates($entries[$id],$payload,$by[$id],$id,$epoch,$highest,$now);if(isset($entries[$id]['snapshot']['expiryFrontier']))$metrics['with_alternative']++;}
 }catch(Throwable $x){$metrics['failed']+=count($group);}}
 return $entries;
}
