<?php
/** One-off matched PRICE21 comparison. Provider reads only; no observation,
 * attempt, feed, or message writes. The caller must reserve one native slot. */
declare(strict_types=1);

function price21_pilot_segments(array $target):array {
    $from=new DateTimeImmutable($target['date_from']);$to=new DateTimeImmutable($target['date_to']);
    if($to<$from||$from->diff($to)->days!==20||count($target['hotel_ids'])<1||count($target['hotel_ids'])>30)
        throw new InvalidArgumentException('pilot_scope');
    $parts=[];
    for($d=$from;$d<=$to;$d=$end->modify('+1 day')){
        $remaining=6-(((int)$d->format('j')-1)%7);
        $end=min($d->modify('+'.$remaining.' days'),$d->modify('last day of this month'),$to);
        $parts[]=array_replace($target,['date_from'=>$d->format('Y-m-d'),'date_to'=>$end->format('Y-m-d')]);
    }
    return $parts;
}

/** Round-robin route/band groups from the real candidate. Same hotel set and
 * exact 21-day horizon in both arms. Restrict upcoming pilot to the two
 * priority windows; alternate route/window/band buckets, no distant leakage.
 * No resumed or overlapping route/hotels. */
function price21_pilot_select(array $targets,int $budget=100,int $maxWindow=1,array $missingByWindow=[]):array {
    if($budget<4||$budget>100||$maxWindow<0||$maxWindow>1)throw new InvalidArgumentException('pilot_budget_or_horizon');
    $buckets=[];
    foreach($targets as $t){
        if(($t['criterion']??null)!=='hotel_batch'||($t['resume_search_id']??null)!==null
            ||!array_key_exists('_price21_known',$t)||!isset($t['_price21_window'])
            ||$t['_price21_window']<0||$t['_price21_window']>$maxWindow||count($t['hotel_ids']??[])<1)continue;
        $from=new DateTimeImmutable($t['date_from']);$to=new DateTimeImmutable($t['date_to']);
        if($to<$from||$from->diff($to)->days!==20)continue;
        $band=!$t['_price21_known']?'unknown':((int)$t['_price21_rank']===0?'known_low':'known_higher');
        $key=$t['_price21_window'].':'.$t['departure_id'].':'.$t['country_id'].':'.$band;
        $baseline=$missingByWindow[$t['_price21_window']]??[];
        $buckets[$key][]=$t+['_pilot_band'=>$band,'_pilot_missing'=>count(array_intersect_key(array_fill_keys($t['hotel_ids'],true),$baseline))];
    }
    foreach($buckets as &$rows)usort($rows,static fn($a,$b)=>[-$a['_pilot_missing'],$a['_price21_rank'],($a['target_key']??'')]<=>[-$b['_pilot_missing'],$b['_price21_rank'],($b['target_key']??'')]);unset($rows);
    // Buckets containing a baseline gap get early consideration, not a mixed
    // price cohort. Retain the distinct route/window/band round-robin.
    uasort($buckets,static fn($a,$b)=>$b[0]['_pilot_missing']<=>$a[0]['_pilot_missing']);
    // One turn per window/price stratum, then rotate routes inside. Without
    // this, a missing-first route order can exhaust the entire budget on
    // unknown history, leaving sorted price cohorts untested.
    $bandIndex=['known_low'=>0,'known_higher'=>1,'unknown'=>2];$strata=[];
    foreach($buckets as $rows){$t=$rows[0];$key=(int)$t['_price21_window']*3+$bandIndex[$t['_pilot_band']];$strata[$key][]=$rows;}
    ksort($strata,SORT_NUMERIC);$queue=[];
    foreach($strata as $key=>$groups){
        $m=max(array_map('count',$groups));
        for($i=0;$i<$m;++$i)foreach($groups as $rows)if(isset($rows[$i]))$queue[$key][]=$rows[$i];
    }
    $used=[];$out=[];$cost=0;$cursor=array_fill_keys(array_keys($queue),0);
    do {
        $added=false;
        foreach($queue as $key=>$rows){
            for($i=$cursor[$key];$i<count($rows);$i++){
                $cursor[$key]=$i+1;$t=$rows[$i];
                $scope=(int)$t['departure_id'].':';
                $ids=array_map('intval',$t['hotel_ids']);
                if(count($ids)!==count(array_unique($ids))||min($ids)<=0)continue;
                $eligible=true;foreach($ids as $id)if(isset($used[$scope.$id])){$eligible=false;break;}
                if(!$eligible)continue;
                $segments=price21_pilot_segments($t);
                $n=count($segments)+1;if($cost+$n>$budget)continue;
                foreach($ids as $id)$used[$scope.$id]=true;
                $out[]=['candidate'=>$t,'weekly'=>$segments,'band'=>$t['_pilot_band'],'start_cost'=>$n];
                $cost+=$n;$added=true;break;
            }
        }
    }while($added&&$cost+4<=$budget);
    return ['blocks'=>$out,'start_cost'=>$cost,'unique_route_hotels'=>count($used)];
}

/** Check the same product fields required by the existing fresh-price reader.
 * A returned hotel without an eligible tour is not a usable-price hit. */
function price21_pilot_eligible(array $rows,array $t):array {
    $ids=array_fill_keys($t['hotel_ids'],true);$returned=[];$days=[];$minima=[];$products=0;
    foreach($rows as $hotel){
        if(!is_array($hotel))continue;
        $id=v2_price_observer_id($hotel['id']??null);
        $country=v2_price_observer_id($hotel['country']??null)??(int)$t['country_id'];
        if($id===null||!isset($ids[$id])||$country!==(int)$t['country_id'])continue;
        $returned[$id]=true;
        foreach(is_array($hotel['tours']??null)?$hotel['tours']:[] as $tour){
            if(!is_array($tour))continue;
            $date=v2_price_observer_date($tour['date']??null);$nights=(int)($tour['nights']??0);
            $price=$tour['price']??null;
            $meal=v2_price_observer_id($tour['meal']??null);
            $currency=strtoupper(v2_price_observer_text($tour['currency']??'RUB',8))?:'RUB';
            $room=trim(v2_price_observer_text($tour['roomType']??'',255));
            $tourId=trim(v2_price_observer_text($tour['id']??$tour['tourId']??'',220));
            if(!$date||$nights<5||$nights>14||!is_numeric($price)||!is_finite((float)$price)||(float)$price<=0
                ||!in_array($meal,[2,3,4,5,7,9],true)||$currency!=='RUB'||$room===''||$tourId==='')continue;
            $d=$date->format('Y-m-d');if($d<$t['date_from']||$d>$t['date_to'])continue;
            $days[$id.':'.$d]=true;$minima[$id]=min($minima[$id]??INF,(float)$price);++$products;
        }
    }
    return ['returned'=>array_keys($returned),'minima'=>$minima,'days'=>array_keys($days),'products'=>$products];
}

function price21_pilot_merge(array $results):array {
    $returned=[];$minima=[];$days=[];$products=0;$complete=true;$requests=0;
    foreach($results as $r){
        $requests++;$complete=$complete&&$r['complete'];
        foreach($r['eligible']['returned'] as $id)$returned[$id]=true;
        foreach($r['eligible']['minima'] as $id=>$p)$minima[$id]=min($minima[$id]??INF,$p);
        foreach($r['eligible']['days'] as $d)$days[$d]=true;
        $products+=$r['eligible']['products'];
    }
    return ['requests'=>$requests,'complete'=>$complete,'returned'=>array_keys($returned),'minima'=>$minima,'days'=>array_keys($days),'products'=>$products];
}

/** No automatic retry of starts; even a timeout consumes one of the slots.
 * The caller counts attempts before HTTP and aborts on ambiguous start,
 * auth or throttle. Status and result reads are separately metered. */
function price21_pilot_http(string $path,array $params,float $deadline,array &$meter):array {
    if(!preg_match('~^/tours/search(?:/[1-9][0-9]*(?:/status)?)?$~D',$path))throw new RuntimeException('unexpected_provider_path');
    $left=$deadline-microtime(true);
    if($left<3)throw new RuntimeException('pilot_deadline');
    $delay=1.1-(microtime(true)-($meter['last']??0));if($delay>0)usleep((int)ceil($delay*1000000));
    $left=$deadline-microtime(true);if($left<2)throw new RuntimeException('pilot_deadline');
    $token=v2_data_tourvisor_token();if($token==='')throw new RuntimeException('provider_auth_missing');
    $url='https://api.tourvisor.ru/search/api/v1'.$path;
    $query=v2_data_query_string($params);if($query!=='')$url.='?'.$query;
    $ch=curl_init($url);
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>5,
        CURLOPT_TIMEOUT=>max(1,min(15,(int)$left)),CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$token,'Accept: application/json'],
        CURLOPT_FOLLOWLOCATION=>false]);
    $meter['last']=microtime(true);
    $kind=$path==='/tours/search'?'starts':(str_ends_with($path,'/status')?'status_reads':'result_reads');
    if($kind==='starts'&&($meter['starts']??0)>=100)throw new RuntimeException('pilot_budget_exhausted');
    $meter[$kind]=($meter[$kind]??0)+1;
    $body=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_HTTP_CODE);$err=curl_errno($ch);curl_close($ch);
    if($err!==0)throw new RuntimeException($kind==='starts'?'ambiguous_start':'provider_read_failed');
    if(in_array($status,[401,403,429],true))throw new RuntimeException('provider_stop_'.$status);
    if($status<200||$status>=300)throw new RuntimeException($kind==='starts'?'start_http_'.$status:'read_http_'.$status);
    $decoded=json_decode((string)$body,true);
    if(!is_array($decoded))throw new RuntimeException($kind==='starts'?'ambiguous_start':'invalid_provider_response');
    return $decoded;
}

function price21_pilot_request(array $t,float $deadline,array &$meter):array {
    $start=microtime(true);
    $sid=top500_daily_search_id(price21_pilot_http('/tours/search',v2_top500_target_search_params($t),$deadline,$meter));
    if($sid===null)throw new RuntimeException('ambiguous_start');
    $complete=false;
    for($i=0;$i<20&&$deadline-microtime(true)>18;$i++){
        sleep(2);
        if(top500_daily_complete(price21_pilot_http('/tours/search/'.$sid.'/status',['operatorStatus'=>false],$deadline,$meter))){$complete=true;break;}
    }
    $rows=top500_daily_rows(price21_pilot_http('/tours/search/'.$sid,['limit'=>100],$deadline,$meter));
    return ['complete'=>$complete,'elapsed'=>round(microtime(true)-$start,3),'eligible'=>price21_pilot_eligible($rows,$t)];
}

function price21_pilot_compare_live(array $plan,array $missing,float $deadline):array {
    $meter=['starts'=>0,'status_reads'=>0,'result_reads'=>0];$reports=[];$stop='';$discarded=0;
    foreach($plan['blocks'] as $i=>$b){
        if($deadline-microtime(true)<70){$stop='deadline_before_block';break;}
        $candidate=[];$weekly=[];$started=microtime(true);
        try {
            // Alternation reduces timing bias. The complete same-horizon
            // block is the unit of comparison; interrupted blocks are excluded.
            if($i%2===0)$candidate[]=price21_pilot_request($b['candidate'],$deadline,$meter);
            foreach($b['weekly'] as $part)$weekly[]=price21_pilot_request($part,$deadline,$meter);
            if($i%2!==0)$candidate[]=price21_pilot_request($b['candidate'],$deadline,$meter);
        }catch(Throwable $e){
            $stop=$e->getMessage();if(!preg_match('/\A[a-z0-9_]{1,80}\z/D',$stop))$stop='request_failed';
            $discarded++;break; // no retry and no more starts after an uncertain block
        }
        $c=price21_pilot_merge($candidate);$w=price21_pilot_merge($weekly);
        $baseline=$missing[$b['candidate']['_price21_window']]??[];
        $cMissing=count(array_intersect_key($c['minima'],$baseline));$wMissing=count(array_intersect_key($w['minima'],$baseline));
        $shared=array_intersect_key($c['minima'],$w['minima']);$priceCmp=['candidate_lower'=>0,'weekly_lower'=>0,'equal'=>0];
        foreach($shared as $id=>$p){$q=$w['minima'][$id];++$priceCmp[$p<$q?'candidate_lower':($p>$q?'weekly_lower':'equal')];}
        $r=['block'=>$i,'country'=>$b['candidate']['country_id'],'band'=>$b['band'],
            'date_from'=>$b['candidate']['date_from'],'date_to'=>$b['candidate']['date_to'],
            'hotel_count'=>count($b['candidate']['hotel_ids']),'window'=>$b['candidate']['_price21_window'],
            'baseline_missing_hotels'=>count(array_intersect_key(array_fill_keys($b['candidate']['hotel_ids'],true),$baseline)),'seconds'=>round(microtime(true)-$started,3),
            'candidate'=>['starts'=>1,'complete'=>$c['complete'],'returned'=>count($c['returned']),'usable_hotels'=>count($c['minima']),'usable_hotel_days'=>count($c['days']),'missing_filled'=>$cMissing,'products'=>$c['products']],
            'weekly'=>['starts'=>count($weekly),'complete'=>$w['complete'],'returned'=>count($w['returned']),'usable_hotels'=>count($w['minima']),'usable_hotel_days'=>count($w['days']),'missing_filled'=>$wMissing,'products'=>$w['products']],
            'common_price_comparison'=>$priceCmp];
        $reports[]=$r;echo 'TOP500_PRICE21_PILOT_BLOCK ',json_encode($r,JSON_THROW_ON_ERROR),"\n";
    }
    unset($meter['last']);
    return ['expected_blocks'=>count($plan['blocks']),'planned_starts'=>$plan['start_cost'],
        'attempted_starts'=>$meter['starts'],'status_reads'=>$meter['status_reads'],'result_reads'=>$meter['result_reads'],
        'paired_blocks'=>count($reports),'discarded_blocks'=>$discarded,'stop'=>$stop,'blocks'=>$reports];
}
