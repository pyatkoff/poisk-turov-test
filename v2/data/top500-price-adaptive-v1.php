<?php
/** Draft adaptive selector. Pure: no provider, persistence or publication.
 * Consumes only due physical targets admitted by price21's exact cell mask.
 * Existing retained searches always precede new starts. */
declare(strict_types=1);
require_once __DIR__.'/top500-price21-plan-v1.php';

/** Select an actual 7-day window within a due span, using same-hotel normalized
 * price evidence. Sparse, unscored and non-near dates never get deep priority. */
function v2_top500_adaptive_depth(array $t,array $signal,array $history):?array {
    if(($t['_price21_window']??99)>1||!($t['_price21_known']??false))return null;
    $from=new DateTimeImmutable($t['date_from']);$to=new DateTimeImmutable($t['date_to']);
    if($from->diff($to)->days<6)return null;
    $route=$t['departure_id'].':'.$t['country_id'];$best=null;
    foreach($signal[$route]??[] as $day=>$s){
        if($day<$t['date_from']||$day>$t['date_to'])continue;
        $n=(int)($s['hotels']??0);$base=(int)($s['comparable_hotels']??0);
        $index=(float)($s['relative_index']??1);
        if($n<max(20,(int)ceil($base*.25))||!is_finite($index)||$index<=0||$index>.95)continue;
        $candidate=[$index,-$n,$day];
        if($best===null||$candidate<$best)$best=$candidate;
    }
    if($best===null)return null;
    $start=(new DateTimeImmutable($best[2]))->modify('-3 days');
    if($start<$from)$start=$from;
    if($start->modify('+6 days')>$to)$start=$to->modify('-6 days');
    $end=$start->modify('+6 days');$priced=[];
    foreach($t['hotel_ids'] as $id){
        $values=[];
        foreach($history[$t['departure_id']][$id]??[] as $d=>$p)
            if($d>=$start->format('Y-m-d')&&$d<=$end->format('Y-m-d')&&is_numeric($p)&&is_finite((float)$p)&&(float)$p>0)$values[]=(float)$p;
        if($values)$priced[]=['id'=>$id,'p'=>min($values)];
    }
    if(!$priced)return null;
    usort($priced,static fn($a,$b)=>[$a['p'],$a['id']]<=>[$b['p'],$b['id']]);
    // Re-rank on the actual narrowed span. Unknown or differently priced
    // members stay due rather than contaminating the cheapest group.
    $floor=$priced[0]['p'];
    $ranked=array_column(array_values(array_filter($priced,static fn($x)=>$x['p']<=$floor*1.5)),'id');
    $ranked=array_slice($ranked,0,30);$ids=$ranked;sort($ids,SORT_NUMERIC);
    $digest=substr(hash('sha256',implode(',',$ids)),0,16);
    return array_replace($t,['target_key'=>'monthly:adaptive7:'.$start->format('Y-m-d').':'.$end->format('Y-m-d').':'.$route.':'.$digest,
        'hotel_ids'=>$ranked,'date_from'=>$start->format('Y-m-d'),'date_to'=>$end->format('Y-m-d'),'month'=>$start->format('Y-m'),
        '_adaptive_lane'=>'depth','_adaptive_parent'=>$t['target_key'],'_adaptive_index'=>$best[0],'_adaptive_hotels'=>-$best[1]]);
}

/** 60/25/15 starting hypothesis, not a proven optimal allocation. Priority
 * follows admitted physical targets; no duplicate parent allocation or cells.
 * Depth only replaces a due parent for this pass; all other cells remain due
 * in the next exact-mask plan. Old/unknown monitoring is reserved explicitly. */
function v2_top500_adaptive_select(array $targets,array $signal,array $history,int $budget=100):array {
    if($budget<1||$budget>100)throw new InvalidArgumentException('adaptive_budget');
    $retained=[];$due=[];$seen=[];
    foreach($targets as $t){
        $key=$t['target_key'];
        if(isset($seen[$key]))throw new InvalidArgumentException('adaptive_duplicate_scope');
        $seen[$key]=true;
        if($t['resume_search_id']!==null)$retained[]=array_replace($t,['_adaptive_lane'=>'retained','_adaptive_parent'=>$key]);
        else $due[$key]=$t;
    }
    $retained=array_slice($retained,0,$budget);
    $remaining=$budget-count($retained);
    $quota=['depth'=>(int)floor($remaining*.25),'monitor'=>(int)floor($remaining*.15)];
    $quota['breadth']=$remaining-array_sum($quota);
    $selected=$retained;$used=[];$depth=[];
    foreach($due as $key=>$t)if(($candidate=v2_top500_adaptive_depth($t,$signal,$history))!==null)$depth[$t['departure_id'].':'.$t['country_id']][]=$candidate;
    foreach($depth as &$route)usort($route,static fn($a,$b)=>[$a['_adaptive_index'],-$a['_adaptive_hotels'],$a['_order']]<=>[$b['_adaptive_index'],-$b['_adaptive_hotels'],$b['_order']]);
    unset($route);
    // Interleave distinct routes so one destination cannot consume depth.
    $count=0;
    while($count<$quota['depth']&&$depth){
        foreach(array_keys($depth) as $route){
            if($count>=$quota['depth'])break;
            $t=array_shift($depth[$route]);if(!$depth[$route])unset($depth[$route]);
            $used[$t['_adaptive_parent']]=true;$selected[]=$t;++$count;
        }
    }
    // Reserve monitoring against far/unknown starvation. Oldest first,
    // preferring unknown and later windows on ties; a subsequent due pass
    // rotates because exact target attempts advance age independently.
    $monitor=array_values(array_filter($due,fn($t)=>!isset($used[$t['target_key']])&&(($t['_price21_window']??0)>1||!($t['_price21_known']??false))));
    usort($monitor,static fn($a,$b)=>[$a['_age'],($a['_price21_known']??false),-($a['_price21_window']??0),$a['_order']]
        <=>[$b['_age'],($b['_price21_known']??false),-($b['_price21_window']??0),$b['_order']]);
    $count=0;
    foreach($monitor as $t){if($count>=$quota['monitor'])break;
        $used[$t['target_key']]=true;$selected[]=array_replace($t,['_adaptive_lane'=>'monitor','_adaptive_parent'=>$t['target_key']]);++$count;}
    // Breadth inherits the chronological/price-cohort/route ordering; unused
    // allocations are borrowed rather than wasting quota.
    foreach($due as $key=>$t){if(count($selected)>=$budget)break;if(isset($used[$key]))continue;
        $used[$key]=true;$selected[]=array_replace($t,['_adaptive_lane'=>'breadth','_adaptive_parent'=>$key]);}
    $lanes=['retained'=>0,'depth'=>0,'monitor'=>0,'breadth'=>0];$cells=0;
    foreach($selected as $t){++$lanes[$t['_adaptive_lane']];$cells+=count($t['hotel_ids'])*((new DateTimeImmutable($t['date_from']))->diff(new DateTimeImmutable($t['date_to']))->days+1);}
    return ['targets'=>$selected,'lanes'=>$lanes,'quota'=>$quota,'requested_cells'=>$cells,'budget'=>$budget,
        'unselected_parents'=>count($due)-count($used),'policy'=>'adaptive_60_25_15_candidate'];
}
