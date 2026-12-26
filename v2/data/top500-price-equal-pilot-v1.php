<?php
/** Equal-budget pilot. No persistence and no provider calls during planning.
 * The existing one-slot authority wrapper must admit the live request loop. */
declare(strict_types=1);
require_once __DIR__.'/top500-price-raw-rank-v1.php';
require_once __DIR__.'/top500-price-adaptive-v1.php';
require_once __DIR__.'/top500-price21-live-pilot-v1.php';

function price21_equal_strong(array $signal,string $route,string $date):bool {
    $s=$signal[$route][$date]??null;
    return $s!==null&&$s['relative_index']<=.95&&$s['hotels']>=max(20,(int)ceil($s['comparable_hotels']*.25));
}

/** The same admitted roster, current attempts and provider contract feed both
 * policies. The ordinary baseline uses the existing packer, gap priority and
 * rotating singles, not the simplified weekly-compatible rehearsal. */
function price21_equal_snapshot(PDO $pdo,int $budget=50):array {
    if($budget!==50)throw new InvalidArgumentException('pilot_exact_budget');
    $deadline=microtime(true)+120;
    $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    try {
        if(!$pdo->inTransaction())throw new RuntimeException('read_only_transaction_missing');
        [$legacy,,$catalogue]=top500_calendar($pdo,12,1,true);
        if(count($catalogue)<1500||count($catalogue)>1800)throw new RuntimeException('unexpected_catalogue_size');
        $attempts=top500_monthly_attempts($pdo);
        $now=(int)$pdo->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
        $rank=v2_price_raw_recent_read($pdo,$legacy,$deadline,72);
        if($rank['failures']||$rank['queried_route_hotels']!==$rank['total_route_hotels'])throw new RuntimeException('raw_rank_incomplete');
        $roster=[];foreach($legacy['targets'] as $t)if($t['criterion']==='hotel_batch')foreach($t['hotel_ids'] as $id)
            $roster[$t['departure_id'].':'.$t['country_id']][(int)$id]=true;
        $queue=v2_top500_monthly_queue($legacy['targets'],$attempts,$now,24,top500_priorities($catalogue));
        $due=v2_top500_execution_targets($queue['targets']);
        $idsByDeparture=[];foreach($due as $t)foreach($t['hotel_ids']??[] as $id)$idsByDeparture[$t['departure_id']][$id]=true;
        $idsByDeparture[1]=($idsByDeparture[1]??[])+array_fill_keys($catalogue,true);
        $missing=array_intersect_key(top500_missing_prices($pdo,$idsByDeparture,$legacy,true)[1]??[],array_flip($catalogue));
        try{$hints=top500_departure_hints($pdo,$missing,$legacy);}catch(PDOException $e){$hints=[];}
        try{$recovery=$missing?top500_expired_windows($pdo,$attempts,$now):[];}catch(PDOException $e){$recovery=[];}
        $old=top500_coverage_pass($due,[],$budget,0,'',0,$missing,$hints,$recovery);
        $adaptive=v2_top500_adaptive_dual_plan($legacy,$attempts,$rank['history'],$rank['signal'],$now,$budget);
        $new=v2_top500_price21_execution_targets($adaptive['targets']);
        $old=top500_with_singles($old,top500_single_targets($legacy,$catalogue,$missing,$hints,$attempts,$old,$now,$budget),$budget);
        $new=top500_with_singles($new,top500_single_targets($legacy,$catalogue,$missing,$hints,$attempts,$new,$now,$budget),$budget);
        if(microtime(true)>=$deadline)throw new RuntimeException('pilot_plan_deadline');
        foreach([$old,$new] as $arm){
            if(count($arm)!==$budget)throw new RuntimeException('pilot_budget_not_full');
            foreach($arm as $t){
                // Do not steal a retained search or issue a replacement for it.
                $route=$t['departure_id'].':'.$t['country_id'];
                if($t['criterion']!=='hotel_batch'||$t['resume_search_id']!==null||!$t['hotel_ids']
                    ||array_diff_key(array_fill_keys($t['hotel_ids'],true),$roster[$route]??[])
                    ||$t['date_from']<$legacy['date_from']||$t['date_to']>$legacy['date_to'])
                    throw new RuntimeException('pilot_scope_not_admitted');
                v2_top500_target_search_params($t);
            }
        }
        return ['ordinary'=>$old,'adaptive'=>$new,'rank'=>$rank,'missing'=>$missing,'budget_each'=>$budget,
            'catalogue'=>count($catalogue),'snapshot_at'=>$now,'roster_sha256'=>hash('sha256',json_encode($roster,JSON_THROW_ON_ERROR)),
            'attempts_sha256'=>hash('sha256',json_encode($attempts,JSON_THROW_ON_ERROR))];
    }finally{$pdo->exec('ROLLBACK');}
}

/** Compare exact product segments separately from all usable date cells.
 * A cheap signal is historical targeting information, not a live quote. */
function price21_equal_evidence(array $rows,array $t,array $signal,array $missing,string $nearFrom,string $nearTo):array {
    $allowed=array_fill_keys($t['hotel_ids'],true);$route=$t['departure_id'].':'.$t['country_id'];
    $hotels=[];$days=[];$near=[];$cheap=[];$missingHits=[];$segments=[];$products=0;
    foreach($rows as $h){
        if(!is_array($h))continue;
        $id=v2_price_observer_id($h['id']??null);$country=v2_price_observer_id($h['country']??null)??(int)$t['country_id'];
        if(!$id||!isset($allowed[$id])||$country!==(int)$t['country_id'])continue;
        foreach(is_array($h['tours']??null)?$h['tours']:[] as $q){
            if(!is_array($q))continue;
            $d=v2_price_observer_date($q['date']??null)?->format('Y-m-d');$n=filter_var($q['nights']??null,FILTER_VALIDATE_INT);
            $m=v2_price_observer_id($q['meal']??null);$p=$q['price']??null;
            $cur=strtoupper(v2_price_observer_text($q['currency']??'RUB',8))?:'RUB';
            $room=trim(v2_price_observer_text($q['roomType']??'',255));
            $tour=trim(v2_price_observer_text($q['id']??$q['tourId']??'',220));
            if(!$d||$d<$t['date_from']||$d>$t['date_to']||$n<5||$n>14||!in_array($m,[2,3,4,5,7,9],true)
                ||filter_var($q['adults']??2,FILTER_VALIDATE_INT)!==2||!in_array($q['childs']??0,[0,'0',[]],true)
                ||$cur!=='RUB'||!is_numeric($p)||!is_finite((float)$p)||(float)$p<=0||$tour===''||$room==='')continue;
            $hkey=$route.':'.$id;$key=$hkey.':'.$d;$hotels[$hkey]=true;$days[$key]=true;++$products;
            if($d>=$nearFrom&&$d<=$nearTo)$near[$key]=true;
            if(price21_equal_strong($signal,$route,$d))$cheap[$key]=true;
            if((int)$t['departure_id']===1&&isset($missing[$id]))$missingHits[$hkey]=true;
            $operator=v2_price_observer_id($q['operator']??null);$roomId=v2_price_observer_id($q['room']??$q['roomId']??null);
            if($n===7&&$operator){
                $segment=hash('sha256',json_encode([$key,$m,$operator,$roomId,$room],JSON_THROW_ON_ERROR));
                $segments[$segment]=min($segments[$segment]??INF,(float)$p);
            }
        }
    }
    return compact('hotels','days','near','cheap','missingHits','segments','products');
}
function price21_equal_merge(array &$dst,array $src):void{
    foreach(['hotels','days','near','cheap','missingHits'] as $k)$dst[$k]=($dst[$k]??[])+$src[$k];
    foreach($src['segments'] as $k=>$p)$dst['segments'][$k]=min($dst['segments'][$k]??INF,$p);
    $dst['segments']??=[];$dst['products']=($dst['products']??0)+$src['products'];
}
function price21_equal_summary(array $dst):array{
    $out=[];foreach(['hotels','days','near','cheap','missingHits','segments'] as $k)$out[$k]=count($dst[$k]??[]);
    return $out+['products'=>$dst['products']??0];
}
function price21_equal_request(array $t,array $plan,float $deadline,array &$meter):array{
    $start=microtime(true);
    $sid=top500_daily_search_id(price21_pilot_http('/tours/search',v2_top500_target_search_params($t),$deadline,$meter));
    if($sid===null)throw new RuntimeException('ambiguous_start');
    $complete=false;
    for($i=0;$i<20&&$deadline-microtime(true)>18;$i++){
        sleep(2);
        if(top500_daily_complete(price21_pilot_http('/tours/search/'.$sid.'/status',['operatorStatus'=>false],$deadline,$meter))){$complete=true;break;}
    }
    $rows=top500_daily_rows(price21_pilot_http('/tours/search/'.$sid,['limit'=>100],$deadline,$meter));
    $r=$plan['rank'];
    return ['complete'=>$complete,'elapsed'=>round(microtime(true)-$start,3),
        'evidence'=>price21_equal_evidence($rows,$t,$r['signal'],$plan['missing'],$r['from'],$r['to'])];
}

/** Three observations: equal attempted pairs, complete statuses, and actual
 * price hit yield. Partial/interrupted pairs are never called full acceptance. */
function price21_equal_live(array $plan,float $deadline):array{
    if($plan['budget_each']!==50||count($plan['ordinary'])!==50||count($plan['adaptive'])!==50)throw new RuntimeException('pilot_budget_invalid');
    $meter=['starts'=>0,'status_reads'=>0,'result_reads'=>0];$totals=['ordinary'=>[],'adaptive'=>[]];$partial=['ordinary'=>0,'adaptive'=>0];
    $attempts=['ordinary'=>0,'adaptive'=>0];$paired=0;$stop='';
    for($i=0;$i<50;++$i){
        if($deadline-microtime(true)<55){$stop='deadline_before_pair';break;}
        $pair=[];
        try{
            foreach(($i%2===0?['ordinary','adaptive']:['adaptive','ordinary']) as $arm){
                ++$attempts[$arm];$pair[$arm]=price21_equal_request($plan[$arm][$i],$plan,$deadline,$meter);
            }
        }catch(Throwable $e){$stop=$e->getMessage();if(!preg_match('/\A[a-z0-9_]{1,80}\z/D',$stop))$stop='request_failed';break;}
        foreach($pair as $arm=>$r){price21_equal_merge($totals[$arm],$r['evidence']);if(!$r['complete'])++$partial[$arm];}
        ++$paired;
    }
    $match=['ordinary_lower'=>0,'adaptive_lower'=>0,'equal'=>0];
    foreach($totals['ordinary']['segments']??[] as $key=>$p)if(isset($totals['adaptive']['segments'][$key])){
        $q=$totals['adaptive']['segments'][$key];++$match[$p<$q?'ordinary_lower':($p>$q?'adaptive_lower':'equal')];
    }
    unset($meter['last']);
    return ['planned_starts'=>100,'attempts'=>$attempts,'provider_meter'=>$meter,'paired'=> $paired,'partial'=>$partial,'stop'=>$stop,
        'ordinary'=>price21_equal_summary($totals['ordinary']),'adaptive'=>price21_equal_summary($totals['adaptive']),
        'exact_same_product_comparison'=>$match,'accepted_equal_budget'=>$paired===50&&$meter['starts']===100&&!array_sum($partial)&&$stop===''];
}
