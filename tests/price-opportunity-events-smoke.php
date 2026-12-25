<?php
declare(strict_types=1);
require_once __DIR__.'/../v2/data/price-opportunity-events-v1.php';
function pecheck(bool $ok,string $label):void{if(!$ok)throw new RuntimeException($label);}
$r=fn($d,$p,$n=2,$actual=[])=>['price_date'=>$d,'min_price'=>$p,'independent_search_count'=>$n,'search_min_prices'=>$actual];
$base=[$r('2026-12-22',100000),$r('2026-12-23',105000),$r('2026-12-24',999999)];
$drop=v2_price_event_segment([...$base,$r('2026-12-25',90000,2,[1=>90000,2=>91000])],'2026-12-25');
pecheck($drop['baseline']===105000.0&&$drop['drop_flag']&&$drop['confirm_candidate']&&!$drop['cached_price_is_final'],'median ignores old maximum and excludes current');
$flat=v2_price_event_segment([...$base,$r('2026-12-25',105000)],'2026-12-25');
pecheck(!$flat['drop_flag'],'old outlier cannot label ordinary price a drop');
pecheck(v2_price_event_segment([$r('2026-12-24',100000),$r('2026-12-25',80000)],'2026-12-25')===null,'one prior day insufficient');
pecheck(v2_price_event_segment([...$base,$r('2026-12-25',90000,1)],'2026-12-25')['confirm_candidate']===false,'single search only watch');
pecheck(v2_price_event_segment([...$base,$r('2026-12-25',90000,2,[1=>90000,2=>105000])],'2026-12-25')['confirm_candidate']===false,'two searches but only one low must not confirm');
pecheck(v2_price_event_segment([...$base,$r('2026-12-25',90000,2)],'2026-12-25')['confirm_candidate']===false,'daily aggregate cannot establish two low searches');
pecheck(v2_price_event_segment($base,'2026-12-25')===null,'stale series not latest');
pecheck(v2_price_event_route([.7,.8,.82,1,1])['verified_flight']===false,'multi-hotel signal not flight proof');
pecheck(v2_price_event_route([.7,.8,.82,1,1,1])===null,'control prevents weak cluster');
pecheck(v2_price_event_hotel([.7,.8,.82],[4])['cause']==='ambiguous_single_operator','one operator not verified hotel promotion');
pecheck(v2_price_event_hotel([.7,.8,.82],[4,7])['publishable_cause']===false,'even cross-operator candidate not proven promotion');
echo "PRICE_OPPORTUNITY_FIXTURE_OK historical median, stale/current guards, operator/date and hotel hypotheses only\n";

$now=200000;$fp=str_repeat('a',64);
$event=['segment_fingerprint'=>$fp,'confirm_candidate'=>true,'baseline'=>140000,'price_basis'=>'raw_package_price'];
$quote=['segment_fingerprint'=>$fp,'checked_epoch'=>$now-120,'valid_until_epoch'=>$now+300,'total_rub'=>117000,
    'available'=>true,'total_verified'=>true,'receipt_id'=>'source-receipt','price_basis'=>'verified_total_rub'];
$gate=v2_price_event_review_gate($event,$quote,$now);
pecheck($gate['state']==='review_ready'&&!$gate['discount_claim']&&!$gate['publish']&&!$gate['send'],'valid total for review only, different price basis no crossed-out claim');
pecheck(v2_price_event_review_gate(array_replace($event,['price_basis'=>'verified_total_rub']),$quote,$now)['discount_claim'],'exact comparable total verified discount');
pecheck(v2_price_event_review_gate($event,array_replace($quote,['segment_fingerprint'=>str_repeat('b',64)]),$now)['state']==='watch_only','mismatched product never reviewed');
pecheck(v2_price_event_review_gate($event,array_replace($quote,['checked_epoch'=>$now-1201]),$now)['state']==='watch_only','stale quote never reviewed');
pecheck(v2_price_event_review_gate($event,array_replace($quote,['available'=>false]),$now)['state']==='watch_only','availability required');
pecheck(v2_price_event_review_gate(array_replace($event,['confirm_candidate'=>false]),$quote,$now)['state']==='watch_only','one search remains watch');
$offer=['hotel_id'=>954,'departure_id'=>1,'adults'=>2,'children_count'=>0,'child_ages_signature'=>'','meal_id'=>7,'departure_date'=>'2027-02-03','nights'=>7];
$request=['active'=>true,'conversation_id'=>'active-private-case','hotel_id'=>954,'departure_id'=>1,'adults'=>2,'children_count'=>0,'child_ages_signature'=>'','meal_id'=>7,'date_from'=>'2027-02-01','date_to'=>'2027-02-07','nights_from'=>7,'nights_to'=>9,'budget_rub'=>120000];
pecheck(v2_price_event_manager_match($gate,$offer,$request,$now),'active exact customer request within budget');
pecheck(!v2_price_event_manager_match($gate,$offer,array_replace($request,['hotel_id'=>955]),$now),'unrelated hotel not manager idea');
pecheck(!v2_price_event_manager_match($gate,$offer,array_replace($request,['adults'=>3]),$now),'party must match');
pecheck(!v2_price_event_manager_match($gate,$offer,array_replace($request,['date_to'=>'2027-02-02']),$now),'dates must match');
pecheck(!v2_price_event_manager_match($gate,$offer,array_replace($request,['budget_rub'=>110000]),$now),'budget cap preserved');
pecheck(!v2_price_event_manager_match($gate,$offer,array_replace($request,['active'=>false]),$now),'no stale customer outreach');
pecheck(v2_price_event_review_due($gate,null,$now),'first episode due');
pecheck(!v2_price_event_review_due(array_replace($gate,['receipt_id'=>'other-receipt']),$gate,$now),'receipt replay does not spam');
pecheck(v2_price_event_review_due(array_replace($gate,['checked_total_rub'=>100000]),$gate,$now),'further material drop permits review');
echo "PRICE_REVIEW_CONTRACT_OK exact fresh total, no unproved crossed-out amount, customer match, dedupe, no send\n";
