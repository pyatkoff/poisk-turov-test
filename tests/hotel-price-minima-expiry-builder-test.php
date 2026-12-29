<?php declare(strict_types=1);
require __DIR__.'/hotel-price-minima-expiry-frontier-test.php';
require __DIR__.'/../v2/data/hotel-price-expiry-builder.php';
unset($a['expiryFrontier']);$entry=['snapshot'=>$a,'minimum'=>['price'=>100000]];$payload=$b;unset($payload['item']);$item=$b['item'];$item['offers']=[$a['item']['offers'][0],$b['item']['offers'][0],$c['item']['offers'][0]];
$make=fn(array $x)=>hpf_attach_candidates($entry,$payload,$x,$id,$t,$high,$t+20);
$res=$make($item);yes(count($res['snapshot']['expiryFrontier']['candidates']??[])===2,'two candidates retained');yes($res['snapshot']['item']===$a['item'],'one primary unchanged');yes($res['minimum']===$entry['minimum'],'minimum identity unchanged');yes(obs($pick(rr($res['snapshot']),$t+50))==='101','builder to reader second');yes(obs($pick(rr($res['snapshot']),$t+100))==='102','builder to reader third');
$wrong=$item;array_shift($wrong['offers']);yes($make($wrong)===$entry,'missing primary does not invent');$wrong=$item;$wrong['offers'][1]['price']=1;yes($make($wrong)===$entry,'bad candidate fails closed');
$wrong=$item;$wrong['offers'][2]['expiresAt']=gmdate('Y-m-d\TH:i:s\Z',$t+904);$res2=$make($wrong);yes(($res2['snapshot']['expiryFrontier']['candidates'][1]['item']['offers'][0]['expiresAt']??null)===gmdate('Y-m-d\TH:i:s\Z',$t+900),'bounded to generation expiry');
yes(hpf_near_expiry($entry,$t),'risk includes expiry');yes(!hpf_near_expiry(['snapshot'=>$c],$t),'ordinary long-lived offer not selected');
echo "PRICE_EXPIRY_BUILDER_TEST_OK 10 checks\n";

// Exact boundary successor: early expiry of one hotel must not lose neighbours.
// Old group frontier query timed out for five actual hotels. Test the internal
// independent read scheduler with a simulated timeout, real snapshot identities,
// the original selected price and the same 24-second/24-read limit.
$e2=['snapshot'=>makeSnap(107,110,110000,$gen,$t+60,129540),'minimum'=>['price'=>110000]];
$e3=['snapshot'=>makeSnap(108,120,120000,$gen,$t+70,129530),'minimum'=>['price'=>120000]];
$metrics=[];$calls=[];$n=1000000000;
$clock=static function()use(&$n):int{return $n;};
$read=static function($en,$hotel,$epoch,$high,$boundary,$seen,$deadline)use(&$calls,&$n,$b,$c,$id,$t,$gen):?array{
 $calls[]=[$hotel,$boundary,$seen,$deadline];$n+=1000000000;
 if($hotel===107){if(!class_exists('PDOException'))throw new RuntimeException('synthetic_failure');$e=new PDOException('synthetic statement timeout');$e->errorInfo=['HY000',3024,'timeout'];throw $e;}
 if($hotel===108)return makeSnap(108,121,125000,$gen,$t+900,1000);
 return count($seen)===1?$b:$c;
};
$got=hpf_attach_budgeted([$id=>$entry,107=>$e2,108=>$e3],$t,$high,$metrics,$read,$clock);
yes(array_column($calls,0)===[$id,107,108,$id],'next absolute expiry prioritized, no batch-wide failure');
yes($calls[0][1]===$t+50&&$calls[0][2]===['100']&&$calls[3][1]===$t+100&&$calls[3][2]===['100','101'],'only exact expired observations omitted');
yes($metrics['attempted']===3&&$metrics['reads']===4&&$metrics['failed']===1&&$metrics['timeout_failures']===(class_exists('PDOException')?1:0)&&$metrics['with_alternative']===2,'bounded independent read telemetry');
yes($got[107]===$e2&&$got[$id]['minimum']===$entry['minimum']&&$got[$id]['snapshot']['item']===$entry['snapshot']['item'],'failure isolated and primary immutable');
yes(obs($pick(rr($got[$id]['snapshot']),$t+50))==='101'&&obs($pick(rr($got[$id]['snapshot']),$t+100))==='102','same exact boundary selection');
$no=[];$n=1000000000;$metrics=[];
$got=hpf_attach_budgeted([$id=>$entry,107=>$e2],$t,$high,$metrics,static function($entry,$hotel,$epoch,$high,$boundary,$seen,$deadline)use(&$n,&$no,$b){$no[]=$hotel;$n+=24000000000;return $b;},$clock);
yes($no===[$id]&&$metrics['reads']===1&&$metrics['budget_limited']===2&&$got[107]===$e2,'wall deadline stops early and never extends old prices');
$many=[];foreach(range(201,230)as $h){$many[$h]=['snapshot'=>makeSnap($h,100,100000,$gen,$t+50,129550),'minimum'=>['price'=>100000]];}
$n=1000000000;$metrics=[];$got=hpf_attach_budgeted($many,$t,$high,$metrics,static fn()=>null,$clock);
yes($metrics['attempted']===24&&$metrics['reads']===24&&$metrics['budget_limited']===6&&$metrics['with_alternative']===0,'unchanged 24-hotel and 24-read cap');
$metrics=[];$n=1000000000;$got=hpf_attach_budgeted([$id=>$entry],$t,$high,$metrics,static fn()=>makeSnap(106,201,101000,$gen,$t+900,100),$clock);
yes($got[$id]===$entry&&$metrics['failed']===1,'newer-than-highwater candidate fails closed');
echo "PRICE_EXPIRY_BOUNDARY_SCHEDULER_OK 8 additional checks\n";
