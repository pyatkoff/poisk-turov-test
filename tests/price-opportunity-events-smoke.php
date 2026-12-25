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
