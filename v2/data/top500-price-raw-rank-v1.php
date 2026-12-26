<?php
/** Optional recent raw ranking for PRICE; does not depend on daily materialization.
 * Positive observations are historical ranking evidence, never verified quotes. */
declare(strict_types=1);

function v2_price_raw_median(array $xs):?float {
    if(!$xs)return null;sort($xs,SORT_NUMERIC);$n=count($xs);
    return $n%2?(float)$xs[intdiv($n,2)]:((float)$xs[$n/2-1]+(float)$xs[$n/2])/2;
}

/** One vote per hotel and date, median-normalized within the same hotel+meal.
 * Group ranking separately uses actual cheapest eligible observed package for
 * that exact date (no proxy from another month/date). */
function v2_price_raw_rank(array $rowsByRoute,array $roster):array {
    $result=[];$signals=[];$coverage=[];
    foreach($roster as $route=>$ids){
        [$city,$country]=array_map('intval',explode(':',$route));
        $byHotel=[];$votes=[];$baselineHotels=0;$seen=0;
        foreach($rowsByRoute[$route]??[] as $r){
            $id=(int)($r['hotel_id']??0);$meal=(int)($r['meal_id']??0);$date=(string)($r['departure_date']??'');$p=(float)($r['historical_min']??0);
            if(!isset($ids[$id])||!in_array($meal,[2,3,4,5,7,9],true)||!preg_match('/\A\d{4}-\d{2}-\d{2}\z/D',$date)||!is_finite($p)||$p<=0)continue;
            $byHotel[$id][$meal][$date]=min($byHotel[$id][$meal][$date]??INF,$p);
            $result[$city][$id][$date]=min($result[$city][$id][$date]??INF,$p);++$seen;
        }
        foreach($byHotel as $id=>$meals){$byDate=[];
            foreach($meals as $prices){if(count($prices)<3)continue;
                $baseline=v2_price_raw_median(array_values($prices));if(!$baseline)continue;
                foreach($prices as $day=>$p)$byDate[$day][]=$p/$baseline;
            }
            if(!$byDate)continue;++$baselineHotels;
            foreach($byDate as $date=>$v)$votes[$date][]=v2_price_raw_median($v);
        }
        $min=max(5,(int)ceil($baselineHotels*.15));
        foreach($votes as $date=>$v){if(count($v)<$min)continue;
            $signals[$route][$date]=['relative_index'=>round(v2_price_raw_median($v),4),'hotels'=>count($v),'comparable_hotels'=>$baselineHotels,
                'below_own_median'=>count(array_filter($v,static fn($x)=>$x<1.0))];
        }
        $coverage[$route]=['catalogue'=>count($ids),'known'=>count($byHotel),'comparable'=>$baselineHotels,'days'=>count($signals[$route]??[]),'rows'=>$seen];
    }
    return ['history'=>$result,'signal'=>$signals,'coverage'=>$coverage];
}

/** Bounded indexed reads on the already admitted hotel roster. Partial
 * batches are explicitly counted and never interpreted as no supply. */
function v2_price_raw_recent_read(PDO $pdo,array $legacy,float $deadline,int $hours=72):array {
    if($hours<24||$hours>96)throw new InvalidArgumentException('raw_history_hours');
    $first=new DateTimeImmutable($legacy['date_from']);$last=min($first->modify('+41 days'),new DateTimeImmutable($legacy['date_to']));
    $routes=[];$rows=[];$fail=[];$queryCount=0;$scopeCount=0;
    foreach($legacy['targets'] as $t)if($t['criterion']==='hotel_batch')
        foreach($t['hotel_ids'] as $id)$routes[$t['departure_id'].':'.$t['country_id']][(int)$id]=true;
    foreach($routes as $route=>$ids){[$city,$country]=array_map('intval',explode(':',$route));
        foreach(array_chunk(array_keys($ids),10) as $chunk){
            if($deadline-microtime(true)<8){$fail[]=['route'=>$route,'scope_count'=>count($chunk),'reason'=>'deadline'];break 2;}
            $marks=implode(',',array_fill(0,count($chunk),'?'));
            try{
                $q=$pdo->prepare("SELECT hotel_id,departure_date,meal_id,MIN(price) AS historical_min
                    FROM tour_price_observations FORCE INDEX(idx_price_segment)
                    WHERE departure_id=? AND country_id=? AND hotel_id IN ($marks) AND nights=7 AND adults=2 AND children_count=0
                    AND child_ages_signature='' AND currency='RUB' AND meal_id IN (2,3,4,5,7,9) AND price>0
                    AND observed_at>=DATE_SUB(NOW(),INTERVAL $hours HOUR) AND observed_at<=NOW()
                    AND departure_date BETWEEN ? AND ? GROUP BY hotel_id,departure_date,meal_id");
                $q->execute([$city,$country,...$chunk,$first->format('Y-m-d'),$last->format('Y-m-d')]);
                $batch=$q->fetchAll(PDO::FETCH_ASSOC)?:[];
                foreach($batch as $row)$rows[$route][]=$row;
                ++$queryCount;$scopeCount+=count($chunk);
            }catch(PDOException $e){$fail[]=['route'=>$route,'scope_count'=>count($chunk),'reason'=>'query_failed','driver'=>(int)($e->errorInfo[1]??0)];}
        }
    }
    $rank=v2_price_raw_rank($rows,$routes);
    return $rank+['hours'=>$hours,'successful_queries'=>$queryCount,'queried_route_hotels'=>$scopeCount,
        'total_route_hotels'=>array_sum(array_map('count',$routes)),'failures'=>$fail,'from'=>$first->format('Y-m-d'),'to'=>$last->format('Y-m-d'),
        'source'=>'raw_observation_same_date_and_meal_7n_2adult_RUB_not_live_quote'];
}
