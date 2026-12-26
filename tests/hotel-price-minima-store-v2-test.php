<?php
declare(strict_types=1);
require __DIR__.'/../v2/data/hotel-price-minima-shadow-v2.php';
function yes(bool $ok):void{if(!$ok)throw new RuntimeException('check failed');}
function bad(callable $fn):void{try{$fn();}catch(RuntimeException $e){return;}throw new RuntimeException('expected rejection');}
$id=106;$digest=str_repeat('a',64);
$offer=['tourvisorHotelId'=>$id,'recordId'=>$digest,'price'=>117000,'observationId'=>'90'];
$entry=['snapshot'=>['item'=>['tourvisorHotelId'=>$id,'offers'=>[$offer]]],
'minimum'=>['tourvisor_hotel_id'=>$id,'record_id'=>$digest,'price'=>117000]];
$ids=hpm2_roster([109,106]);yes($ids===[106,109]);bad(fn()=>hpm2_roster([106,106]));
$rows=hpm2_rows($ids,[106=>$entry,109=>['state'=>'no_fresh_observation']],100);
yes($rows[106][0]==='offer'&&$rows[106][1]==='90'&&$rows[106][3]==='117000.00');
yes($rows[109]===['no_fresh_observation',null,null,null,null]);
bad(fn()=>hpm2_rows($ids,[106=>$entry],100));
bad(fn()=>hpm2_rows($ids,[106=>$entry,109=>null],100));
bad(fn()=>hpm2_rows($ids,[106=>$entry,109=>['state'=>'unknown']],100));
bad(fn()=>hpm2_rows($ids,[106=>$entry,109=>['state'=>'no_fresh_observation']],89));
$two=$entry;$two['snapshot']['item']['offers'][]=$offer;bad(fn()=>hpm2_rows($ids,[106=>$two,109=>['state'=>'no_fresh_observation']],100));
$wrong=$entry;$wrong['minimum']['price']=1;bad(fn()=>hpm2_rows($ids,[106=>$wrong,109=>['state'=>'no_fresh_observation']],100));
$manifest=realpath(__DIR__.'/../v2/data/hotel-price-minima-roster-v2.json');
yes(count(hpm2_scoped_roster($manifest,'base'))===1000);
yes(count(hpm2_scoped_roster($manifest,'base+feed55'))===1043);
yes(count(hpm2_scoped_roster($manifest,'all'))===1589);
yes(!array_diff(hpm2_scoped_roster($manifest,'base+feed55'),hpm2_scoped_roster($manifest,'all')));
bad(fn()=>hpm2_scoped_roster($manifest,'other'));
echo "15 materialized-vitrine row and roster checks passed\n";
