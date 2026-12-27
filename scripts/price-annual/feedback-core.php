<?php
declare(strict_types=1);
/** All feedback is exact comparable terms and one vote per hotel.
 * A negative observation only deprioritizes special focus temporarily. */
function annual_focus_feedback_median(array $v):?float{
 if(!$v)return null;sort($v,SORT_NUMERIC);$n=count($v);return $n%2?(float)$v[intdiv($n,2)]:((float)$v[$n/2-1]+(float)$v[$n/2])/2;
}
function annual_focus_feedback_terms(array $r):?string{
 foreach(['hotel_id','nights','meal_id','operator_id','room_id','room_type','departure_date','p'] as $k)if(!array_key_exists($k,$r))return null;
 if((int)$r['hotel_id']<=0||(int)$r['nights']<5||(int)$r['nights']>14||!in_array((int)$r['meal_id'],[2,3,4,5,7,9],true)||(int)$r['operator_id']<=0||!is_string($r['room_type'])||$r['room_type']===''||!is_string($r['departure_date'])||!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$r['departure_date'])||!is_numeric($r['p'])||!is_finite((float)$r['p'])||(float)$r['p']<=0)return null;
 return json_encode([(int)$r['hotel_id'],(int)$r['nights'],(int)$r['meal_id'],(int)$r['operator_id'],(int)$r['room_id'],$r['room_type']],JSON_THROW_ON_ERROR);
}
function annual_focus_feedback_metrics(array $current,array $prior,string $date):array{
 $historic=[];$now=[];foreach($prior as $r){$k=annual_focus_feedback_terms($r);if($k===null)continue;$d=$r['departure_date'];$historic[$k][$d]=min($historic[$k][$d]??INF,(float)$r['p']);}
 foreach($current as $r){$k=annual_focus_feedback_terms($r);if($k===null||$r['departure_date']!==$date)continue;if(!isset($now[$k])||(float)$r['p']<$now[$k]['p'])$now[$k]=['hotel'=>(int)$r['hotel_id'],'p'=>(float)$r['p']];}
 $same=[];$near=[];$new=[];$match=[];$any=[];
 foreach($now as $k=>$r){$id=$r['hotel'];$p=$r['p'];$any[$id]=true;$old=$historic[$k]??[];if(isset($old[$date])){$same[$id][]=$p/$old[$date];$match[$id]=true;}else $new[$id]=true;unset($old[$date]);if(count($old)>=3){$m=annual_focus_feedback_median(array_values($old));if($m>0)$near[$id][]=$p/$m;}}
 $summ=static function(array $v):array{$per=array_map('annual_focus_feedback_median',$v);$n=count($per);return ['hotels'=>$n,'median_index'=>$n?annual_focus_feedback_median(array_values($per)):null,'share_below_95'=>$n?count(array_filter($per,static fn($r)=>$r<=.95))/$n:null];};
 return ['exact_same_date'=>$summ($same),'nearby_21day_relative'=>$summ($near),'returned_hotels'=>count($any),'hotels_with_no_exact_prior_terms'=>count(array_diff_key($new,$match))];
}
function annual_focus_feedback_classify(array $m):string{
 $near=$m['nearby_21day_relative']??[];$same=$m['exact_same_date']??[];
 foreach([$near,$same] as $v)if(!is_int($v['hotels']??null)||$v['hotels']<10||!is_numeric($v['median_index']??null)||!is_finite((float)$v['median_index'])||$v['median_index']<=0||!is_numeric($v['share_below_95']??null)||$v['share_below_95']<0||$v['share_below_95']>1)return 'neutral';
 if($near['median_index']>=1.0&&$same['median_index']>=.98&&$near['share_below_95']<.2&&$same['share_below_95']<.2)return 'defer';
 if($near['median_index']<=.95&&$near['share_below_95']>=.6)return 'promising';
 return 'neutral';
}
/** Most recent exact route/date evidence wins; don't combine overlapping cohorts
 * or extrapolate a region result to the whole country. A positive or neutral
 * fresh later observation cancels the previous deferral. No hard exclusion
 * of any routine collection. */
function annual_focus_feedback_apply(array $candidates,array $feedback,int $now):array{
 $by=[];foreach($feedback as $f){if(!is_int($f['country_id']??null)||!array_key_exists('region_id',$f)||($f['region_id']!==null&&!is_int($f['region_id']))||!is_string($f['date']??null)||!is_int($f['finished']??null)||$f['finished']>$now||$f['finished']+21600<=$now||!is_array($f['metrics']??null)||!is_int($f['attempt_id']??null))continue;$k=json_encode([$f['country_id'],$f['region_id'],$f['date']]);if(!isset($by[$k])||[$f['finished'],$f['attempt_id']]>[$by[$k]['finished'],$by[$k]['attempt_id']])$by[$k]=$f;}
 $active=[];$deferred=[];$promising=[];
 foreach($candidates as $c){$k=json_encode([$c['country_id'],$c['region_id'],$c['date']]);$f=$by[$k]??null;$class=$f?annual_focus_feedback_classify($f['metrics']):'neutral';
 // Preserve genuinely supported existing heldout evidence; a single shadow
 // observation is weaker than a matched paired controlled search.
 if($class==='defer'&&empty($c['heldout_confirmed'])){$deferred[]=['candidate'=>$c,'attempt_id'=>$f['attempt_id'],'metrics'=>$f['metrics'],'expires_at'=>gmdate('c',$f['finished']+21600)];continue;}
 if($class==='promising')$promising[]=$c;else $active[]=$c;
 }
 return ['candidates'=>array_merge($promising,$active),'deferred'=>$deferred,'promising'=>count($promising)];
}
