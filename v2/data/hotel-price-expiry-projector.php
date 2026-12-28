<?php declare(strict_types=1);
/** Internal optional READY metadata; one public minimum, no database writes/reads.
 * Raw immutable generation digest is verified before calling this function.
 * No offer lifetime is renewed; malformed candidates never authorize a skip. */
function hpf_need(bool $ok):void {if(!$ok)throw new RuntimeException('frontier_invalid');}
function hpf_epoch(mixed $v):int {
 hpf_need(is_string($v)&&strlen($v)===20);$t=strtotime($v);hpf_need($t!==false&&gmdate('Y-m-d\TH:i:s\Z',$t)===$v);return $t;
}
function hpf_validate(array $s,int $id,int $high,int $sourceEpoch,int $asOf):array {
 hpf_need(($s['format']??null)==='anytour-hotel-monitor-prices-v1'&&($s['identityNamespace']??null)==='tourvisor'&&($s['source']??null)==='scheduled_monitor'&&($s['observationWindowHours']??null)===36&&($s['writes']??null)===0&&($s['supplierRequests']??null)===0&&($s['timeBasis']??null)==='database-relative; stored observation timezone is not asserted');
 $scope=$s['scope']??null;$item=$s['item']??null;hpf_need(is_array($scope)&&is_array($item)&&($item['tourvisorHotelId']??null)===$id&&($item['state']??null)==='observed'&&is_array($item['offers']??null)&&array_keys($item['offers'])===[0]);
 foreach(['departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB','nightsFrom'=>5,'nightsTo'=>14] as $k=>$v)hpf_need(($scope[$k]??null)===$v);
 hpf_need(in_array($id,$scope['tourvisorHotelIds']??[],true));$url=parse_url((string)($s['sourceUrl']??''));hpf_need(is_array($url)&&($url['scheme']??null)==='https'&&($url['host']??null)==='anytoour.ru'&&($url['path']??null)==='/data/hotel-monitor-prices-read-v1.php'&&!isset($url['user'])&&!isset($url['pass'])&&!isset($url['port'])&&!isset($url['fragment']));
 $o=$item['offers'][0];hpf_need(is_array($o));$g=hpf_epoch($s['generatedAt']??null);$e=hpf_epoch($o['expiresAt']??null);$age=$o['ageSecondsAtExport']??null;
 hpf_need($g>=$sourceEpoch&&$g<=$asOf&&$g<$sourceEpoch+900&&is_int($age)&&$age>=0&&$age<129600&&$e>$g&&$e-$g<=min(900,129600-$age));
 $obs=$o['observationId']??null;hpf_need(is_string($obs)&&preg_match('/\A[1-9][0-9]{0,18}\z/D',$obs)===1&&(string)(int)$obs===$obs&&(int)$obs<=$high);
 $p=$o['price']??null;hpf_need((is_float($p)||is_int($p))&&is_finite((float)$p)&&$p>0&&abs($p*100-round($p*100))<0.00001);
 foreach(['tourvisorHotelId'=>$id,'departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB','source'=>'scheduled_monitor','priceKind'=>'listing_observation','currentPriceVerified'=>false,'fullPackagePriceVerified'=>false,'fuelIncluded'=>null,'availabilityVerified'=>false] as $k=>$v)hpf_need(array_key_exists($k,$o)&&$o[$k]===$v);
 $day=$o['departureDate']??null;hpf_need(is_string($day)&&preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$day)===1&&checkdate((int)substr($day,5,2),(int)substr($day,8,2),(int)substr($day,0,4))&&is_string($scope['dateFrom']??null)&&is_string($scope['dateTo']??null)&&$day>=$scope['dateFrom']&&$day<=$scope['dateTo']&&is_int($o['nights']??null)&&$o['nights']>=5&&$o['nights']<=14&&in_array($o['mealId']??null,[2,3,4,5,7,9],true)&&is_string($o['roomType']??null)&&trim($o['roomType'])!==''&&is_string($o['tourId']??null)&&trim($o['tourId'])!=='');
 $identity=[];foreach(['tourvisorHotelId','tourId','searchId','observationId','departureId','countryId','departureDate','nights','adults','childrenCount','mealId','roomId','roomType','operatorId','price','fuelCharge','currency','observedAtRaw','source','priceKind'] as $k){hpf_need(array_key_exists($k,$o));$identity[$k]=$o[$k];}
 $digest=hash('sha256',json_encode($identity,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));hpf_need(($o['recordId']??null)===$digest);return ['expires'=>$e,'generated'=>$g,'age'=>$age,'price'=>$p,'observation'=>$obs,'record'=>$digest,'scope'=>$scope];
}
function hpf_row(array $row,int $id,int $high,int $sourceEpoch,int $asOf):array {
 if(($row[0]??null)!=='offer'||!is_string($row[4]??null))return $row;
 try{$snap=json_decode($row[4],true,64,JSON_THROW_ON_ERROR);if(!is_array($snap)||!array_key_exists('expiryFrontier',$snap))return $row;}catch(Throwable $e){return $row;}
 $frontier=$snap['expiryFrontier'];unset($snap['expiryFrontier']);$clean=$row;$clean[4]=json_encode($snap,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
 try{
  $a=hpf_validate($snap,$id,$high,$sourceEpoch,$asOf);hpf_need($a['observation']===$row[1]&&$a['record']===$row[2]&&number_format((float)$a['price'],2,'.','')===$row[3]);
  if($a['expires']>$asOf)return $clean; // never choose a higher price early
  // Do not change the result merely because transport/generation TTL elapsed.
  hpf_need($asOf<$sourceEpoch+900&&$a['age']>129600-900&&$a['expires']<$sourceEpoch+900);
  hpf_need(is_array($frontier)&&array_keys($frontier)===['version','candidates']&&$frontier['version']===1&&is_array($frontier['candidates'])&&array_is_list($frontier['candidates'])&&count($frontier['candidates'])<=32);
  $prev=$a;$seen=[$a['record']=>true];
  foreach($frontier['candidates'] as $b){hpf_need(is_array($b)&&!array_key_exists('expiryFrontier',$b));$v=hpf_validate($b,$id,$high,$sourceEpoch,$asOf);
   hpf_need($v['price']>=$prev['price']&&$v['expires']>$prev['expires']&&!isset($seen[$v['record']])&&$v['expires']<=$sourceEpoch+900&&$v['scope']['dateFrom']===$a['scope']['dateFrom']&&$v['scope']['dateTo']===$a['scope']['dateTo']);$seen[$v['record']]=true;$prev=$v;
   if($v['expires']>$asOf)return ['offer',$v['observation'],$v['record'],number_format((float)$v['price'],2,'.',''),json_encode($b,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)];
  }
 }catch(Throwable $e){/* primary remains unchanged; existing consumer will mark expired/invalid unread */}
 return $clean;
}
/** Project only optional private risk metadata. Keep legacy raw rows byte
 * identical after their immutable digest has been checked by caller. */
function hpf_rows(array $rows,array $head,int $now):array {
 $high=$head['source_high_water']??null;$epoch=$head['source_epoch']??null;
 if(!is_numeric($high)||(int)$high<1||!is_numeric($epoch)||(int)$epoch<1)return $rows;
 foreach($rows as $id=>$row){if(($row[0]??null)==='offer'&&is_string($row[4]??null)&&str_contains($row[4],'"expiryFrontier"'))$rows[$id]=hpf_row($row,(int)$id,(int)$high,(int)$epoch,$now);}
 return $rows;
}
