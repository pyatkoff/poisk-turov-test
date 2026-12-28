<?php declare(strict_types=1);
require __DIR__.'/../v2/data/hotel-price-expiry-projector.php';
function yes(bool $ok,string $label):void{if(!$ok)throw new RuntimeException($label);}
$t=1798460000;$id=106;$gen=$t+5;$high=200;
function makeSnap(int $id,int $obs,int $price,int $g,int $e,int $age):array {
 $o=['tourvisorHotelId'=>$id,'tourId'=>'t'.$obs,'searchId'=>'s','observationId'=>(string)$obs,'departureId'=>1,'countryId'=>2,'departureDate'=>'2027-01-15','nights'=>7,'adults'=>2,'childrenCount'=>0,'mealId'=>3,'roomId'=>1,'roomType'=>'standard','operatorId'=>2,'price'=>$price,'fuelCharge'=>null,'currency'=>'RUB','observedAtRaw'=>gmdate('Y-m-d H:i:s',$g-$age),'source'=>'scheduled_monitor','priceKind'=>'listing_observation'];$o['recordId']=hash('sha256',json_encode($o,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));$o['ageSecondsAtExport']=$age;$o['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$e);$o['currentPriceVerified']=false;$o['fullPackagePriceVerified']=false;$o['fuelIncluded']=null;$o['availabilityVerified']=false;
 return ['format'=>'anytour-hotel-monitor-prices-v1','identityNamespace'=>'tourvisor','source'=>'scheduled_monitor','observationWindowHours'=>36,'writes'=>0,'supplierRequests'=>0,'timeBasis'=>'database-relative; stored observation timezone is not asserted','sourceUrl'=>'https://anytoour.ru/data/hotel-monitor-prices-read-v1.php?ids=106','generatedAt'=>gmdate('Y-m-d\TH:i:s\Z',$g),'scope'=>['tourvisorHotelIds'=>[$id],'departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB','nightsFrom'=>5,'nightsTo'=>14,'dateFrom'=>'2026-12-29','dateTo'=>'2027-11-30'],'item'=>['tourvisorHotelId'=>$id,'state'=>'observed','offers'=>[$o]]];
}
function rr(array $s):array{$o=$s['item']['offers'][0];return ['offer',$o['observationId'],$o['recordId'],number_format($o['price'],2,'.',''),json_encode($s,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)];}
$a=makeSnap($id,100,100000,$gen,$t+50,129550);$b=makeSnap($id,101,103000,$gen,$t+100,129500);$c=makeSnap($id,102,105000,$gen,$t+900,1000);
$a['expiryFrontier']=['version'=>1,'candidates'=>[$b,$c]];$r=rr($a);$pick=fn(array $r,int $now,int $h=200)=>hpf_row($r,$id,$h,$t,$now);
function obs(array $r):string{return $r[1];}
yes(obs($pick($r,$t+49))==='100','primary still fresh');yes(obs($pick($r,$t+50))==='101','boundary selects second');yes(obs($pick($r,$t+100))==='102','third after second expires');yes(obs($pick($r,$t+900))==='100','generation expires');yes(!isset(json_decode($pick($r,$t+20)[4],true)['expiryFrontier']),'private metadata stripped');yes(!isset(json_decode($pick($r,$t+60)[4],true)['expiryFrontier']),'private metadata stripped on fallback');
$bad=$a;$bad['expiryFrontier']['candidates'][0]['item']['offers'][0]['price']=1;yes(obs($pick(rr($bad),$t+50))==='100','invalid first skipped forbidden');yes(obs($pick(rr($bad),$t+49))==='100','valid primary unaffected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]=makeSnap(107,101,103000,$gen,$t+100,129500);yes(obs($pick(rr($bad),$t+50))==='100','wrong hotel rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]=makeSnap($id,101,99000,$gen,$t+100,129500);yes(obs($pick(rr($bad),$t+50))==='100','descending price rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]=makeSnap($id,201,110000,$gen,$t+100,129500);yes(obs($pick(rr($bad),$t+50))==='100','high-water rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]['item']['offers'][0]['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$t+500);yes(obs($pick(rr($bad),$t+50))==='100','expiry extension rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]=makeSnap($id,101,103000,$gen,$t+49,129500);yes(obs($pick(rr($bad),$t+50))==='100','descending expiry rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]['scope']['dateTo']='2027-02-01';yes(obs($pick(rr($bad),$t+50))==='100','different scope rejected');
$bad=$a;$bad['expiryFrontier']['candidates'][0]['sourceUrl']='https://evil@anytoour.ru/data/hotel-monitor-prices-read-v1.php';yes(obs($pick(rr($bad),$t+50))==='100','userinfo rejected');
$bad=$a;$bad['item']['offers'][0]['roomType']='';yes(obs($pick(rr($bad),$t+50))==='100','invalid primary cannot permit skip');
$old=$a;unset($old['expiryFrontier']);yes($pick(rr($old),$t+50)===rr($old),'legacy bytes unchanged');
yes($pick(['unread',null,null,null,null],$t+50)===['unread',null,null,null,null],'unknown unchanged');
echo "PRICE_EXPIRY_PROJECTOR_TEST_OK 18 checks\n";
