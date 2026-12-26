<?php
/** Opt-in PRICE experiment. Pure planning; no provider, publication or DB writes. */
declare(strict_types=1);
require_once __DIR__.'/top500-monthly-plan-v1.php';

/** Dates and route membership are inherited from the verified legacy roster.
 * Coverage is tracked by exact hotel, departure, country and day, not the
 * mutable group key. A completed empty search is coverage, not an offer. */
function v2_top500_price21_plan(array $legacy, array $attempts, array $history, int $now, int $freshHours=24,bool $legacyRollback=false,bool $receiptReadUncertain=false): array
{
    if ($freshHours<1 || $freshHours>72) throw new InvalidArgumentException('invalid price21 freshness');
    $begin=new DateTimeImmutable($legacy['date_from']);
    $end=new DateTimeImmutable($legacy['date_to']);
    $days=[]; $dates=[];
    for ($d=$begin;$d<=$end;$d=$d->modify('+1 day')) {
        $date=$d->format('Y-m-d'); $days[$date]=count($dates); $dates[]=$date;
    }
    if (!$dates || count($dates)>550) throw new InvalidArgumentException('invalid price21 horizon');
    $length=count($dates); $roster=[]; $mask=[]; $age=[];
    foreach ($legacy['targets'] as $target) {
        if ($target['criterion']!=='hotel_batch') continue;
        $city=(int)$target['departure_id']; $country=(int)$target['country_id'];
        $scope="$city:$country";
        foreach ($target['hotel_ids'] as $id) {
            $id=(int)$id;
            $roster[$scope][$id]=true;
        }
    }
    foreach ($roster as $scope=>$ids) {
        foreach ($ids as $id=>$_) $mask[$scope][$id]=str_repeat('0',$length);
    }

    $latest=[];$completed=[];
    foreach ($attempts as $a) {
        $key=(string)($a['target_key']??'');
        if (!str_starts_with($key,'monthly:') || ($a['criterion']??'')!=='hotel_batch'
            || (int)($a['nights_from']??0)!==5 || (int)($a['nights_to']??0)!==14) continue;
        if ((int)($a['id']??0)>(int)($latest[$key]['id']??0)) $latest[$key]=$a;
        if(in_array($a['status']??'',['success','empty'],true)&&(int)($a['id']??0)>(int)($completed[$key]['id']??0))$completed[$key]=$a;
    }
    // Keep an earlier successful exact receipt even when the latest refresh
    // failed or is incomplete. Only the latest row can resume a provider ID.
    $records=[];foreach($latest as $key=>$a){
        $records[]=[$key,$a];
        if(isset($completed[$key])&&(int)$completed[$key]['id']!==(int)$a['id'])$records[]=[$key,$completed[$key]];
    }
    $retained=[]; $blocked=0;
    foreach ($records as [$key,$a]) {
        $city=(int)$a['departure_id']; $country=(int)$a['country_id']; $scope="$city:$country";
        if (!isset($roster[$scope])) continue;
        $rawIds=json_decode((string)($a['hotel_ids_json']??''),true);
        if (!is_array($rawIds) || !$rawIds) continue;
        // Never reconstruct a changed physical search scope from untrusted data.
        $ids=array_values(array_unique(array_filter($rawIds,static fn($id)=>is_int($id)&&$id>0)));
        if (count($ids)!==count($rawIds) || count($ids)>30) continue;
        $from=(string)($a['date_from']??'');$to=(string)($a['date_to']??'');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$from) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D',$to)) continue;
        $df=DateTimeImmutable::createFromFormat('!Y-m-d',$from);
        $dt=DateTimeImmutable::createFromFormat('!Y-m-d',$to);
        if (!$df || !$dt || $df->format('Y-m-d')!==$from || $dt->format('Y-m-d')!==$to || $to<$from || $df->diff($dt)->days>20) continue;
        $f=max($from,$legacy['date_from']);$t=min($to,$legacy['date_to']);
        if ($f>$t || !isset($days[$f],$days[$t])) continue;
        $lo=$days[$f];$hi=$days[$t]; $status=(string)$a['status'];
        $started=(int)($a['started_epoch']??0);$finished=(int)($a['finished_epoch']??0);
        if ($started>$now || $finished>$now) continue;
        $covered=in_array($status,['success','empty'],true)&&$finished>0&&$finished>=$now-$freshHours*3600;
        $knownId=(int)($a['search_id']??0);
        $resume=v2_top500_search_can_resume($a,$now);
        $cooldown=($status==='failure'&&$finished>$now-900)||($status==='started'&&$knownId<=0&&$started>$now-3600);
        // If a prior completed-receipt lookup failed, don't repeat a possibly
        // fresh exact scope after a later failed/expired refresh. Other cells
        // remain available and no uncertain scope is labelled complete.
        if($receiptReadUncertain&&!$covered&&!$resume&&in_array($status,['failure','timeout','started'],true)
            &&max($started,$finished)>$now-$freshHours*3600)$cooldown=true;
        // Keep the entire persisted original key, hotel set and exact dates for a
        // retained request. If roster changed, protect its overlapping cells but
        // do not resume an unapproved hotel set.
        if ($resume && !$cooldown && !array_diff_key(array_fill_keys($ids,true),$roster[$scope])) {
            $retained[]=['criterion'=>'hotel_batch','target_key'=>$key,'month'=>substr($from,0,7),
                'departure_id'=>$city,'country_id'=>$country,'region_id'=>null,'hotel_ids'=>$ids,
                'date_from'=>$from,'date_to'=>$to,'resume_search_id'=>$knownId,'resume_attempt_id'=>(int)$a['id'],
                '_age'=>$started,'_order'=>count($retained),'_published'=>true,'priority'=>true];
        }
        foreach ($ids as $id) {
            if (!isset($mask[$scope][$id])) continue;
            for ($w=intdiv($lo,21);$w<=intdiv($hi,21);++$w) {
                $age[$scope][$id][$w]=max($age[$scope][$id][$w]??0,$started);
            }
            if ($covered || $resume || $cooldown) {
                // Coverage / in-flight protection is idempotent and only affects
                // the observed intersecting dates; it never suppresses a new tail.
                for ($i=$lo;$i<=$hi;++$i) {
                    if ($covered) $mask[$scope][$id][$i]='1';
                    elseif ($mask[$scope][$id][$i]==='0') $mask[$scope][$id][$i]='2';
                }
            }
        }
        if ($cooldown || ($resume && array_diff_key(array_fill_keys($ids,true),$roster[$scope]))) ++$blocked;
    }


    // Preserve the established weekly target counters for downstream timer
    // consumers, but measure completion using the exact cell mask regardless
    // of the physical grouping that produced a receipt.
    $legacyFresh=0;$legacyPending=0;$legacyMonths=[];
    foreach($legacy['targets'] as $target){
        if($target['criterion']!=='hotel_batch')continue;
        $scope=$target['departure_id'].':'.$target['country_id'];
        $lo=$days[$target['date_from']];$hi=$days[$target['date_to']];$len=$hi-$lo+1;
        $period=$target['month'];$full=true;
        $legacyMonths[$period]??=['total'=>0,'fresh'=>0,'pending'=>0];
        ++$legacyMonths[$period]['total'];
        foreach($target['hotel_ids'] as $id){
            if(strspn($mask[$scope][$id],'1',$lo,$len)!==$len){$full=false;break;}
        }
        if($full){++$legacyFresh;++$legacyMonths[$period]['fresh'];}
        else{++$legacyPending;++$legacyMonths[$period]['pending'];}
    }
    $legacySummary=['legacy_fresh'=>$legacyFresh,'legacy_pending'=>$legacyPending,'legacy_months'=>$legacyMonths];
    usort($retained,static fn($a,$b)=>[$a['_age'],$a['resume_attempt_id']]<=>[$b['_age'],$b['resume_attempt_id']]);
    if ($legacyRollback) {
        // Return to the *actual* month-bounded weekly targets. A full due target
        // keeps the original key; only an uncovered subset gets a distinct key.
        // Old and pilot receipts remain authoritative at the same cell granularity.
        $weekly=[];$seen=[];
        foreach ($legacy['targets'] as $target) {
            if ($target['criterion']!=='hotel_batch') continue;
            $scope=$target['departure_id'].':'.$target['country_id'];
            $lo=$days[$target['date_from']];$hi=$days[$target['date_to']];
            $runs=[];
            foreach ($target['hotel_ids'] as $id) {
                for ($i=$lo;$i<=$hi;) {
                    if ($mask[$scope][$id][$i]!=='0') {++$i;continue;}
                    $j=$i;while($j<$hi&&$mask[$scope][$id][$j+1]==='0') ++$j;
                    $runs[$i.':'.$j][]=$id;
                    for($cell=$i;$cell<=$j;++$cell) {
                        if(!isset($seen[$scope][$id])) $seen[$scope][$id]=str_repeat('0',$length);
                        if($seen[$scope][$id][$cell]!=='0') throw new RuntimeException('overlapping_legacy_cell');
                        $seen[$scope][$id][$cell]='1';
                    }
                    $i=$j+1;
                }
            }
            foreach($runs as $key=>$ids) {
                [$i,$j]=array_map('intval',explode(':',$key));
                $from=$dates[$i];$to=$dates[$j];$sorted=$ids;sort($sorted,SORT_NUMERIC);
                $full=$i===$lo&&$j===$hi&&$ids===$target['hotel_ids'];
                $digest=substr(hash('sha256',implode(',',$sorted)),0,16);
                $weekly[]=array_replace($target,['target_key'=>$full?$target['target_key']:
                    "monthly:rollback7:$from:$to:$scope:$digest",
                    'hotel_ids'=>$ids,'date_from'=>$from,'date_to'=>$to,
                    'resume_search_id'=>null,'resume_attempt_id'=>null,
                    '_age'=>min(array_map(fn($id)=>$age[$scope][$id][intdiv($i,21)]??0,$ids)),
                    '_order'=>count($weekly),'_published'=>true,'_price21_band'=>'rollback']);
            }
        }
        usort($weekly,static fn($a,$b)=>[$a['_age'],$a['_order']]<=>[$b['_age'],$b['_order']]);
        $covered=0;$protected=0;
        foreach($mask as $ids)foreach($ids as $row){$covered+=substr_count($row,'1');$protected+=substr_count($row,'2');}
        return ['targets'=>array_merge($retained,$weekly),'fresh_cells'=>$covered,'protected_cells'=>$protected,
            'fresh'=>null,'pending'=>count($retained)+count($weekly)+$blocked,'deferred'=>$blocked,'months'=>[],
            'retained'=>count($retained),'new_targets'=>count($weekly),'window_days'=>7]+$legacySummary;
    }

    // Create contiguous *uncovered* runs within each nominal 21-day window.
    // Known price cohorts and missing-history cohorts must never be repacked.
    $targets=[];$coveredCells=0;$protectedCells=0;
    foreach ($mask as $scope=>$ids) {
        [$city,$country]=array_map('intval',explode(':',$scope));
        foreach ($ids as $id=>$row) { $coveredCells+=substr_count($row,'1');$protectedCells+=substr_count($row,'2'); }
        for ($offset=0;$offset<$length;$offset+=21) {
            $limit=min($length,$offset+21);$window=intdiv($offset,21);$runs=[];
            foreach ($ids as $id=>$row) {
                for ($i=$offset;$i<$limit;) {
                    if ($row[$i]!=='0') {++$i;continue;}
                    $j=$i;while ($j+1<$limit&&$row[$j+1]==='0') ++$j;
                    // Rank on the identical remaining departure span, not
                    // a cheap date outside the physical request's scope.
                    $prices=[];
                    for($k=$i;$k<=$j;++$k){
                        $value=$history[$city][$id][$dates[$k]]??null;
                        if(is_numeric($value)&&is_finite((float)$value)&&(float)$value>0)$prices[]=(float)$value;
                    }
                    $price=$prices?min($prices):null;
                    $type=$price===null?'unknown':'known';
                    $runs[$i.':'.$j.':'.$type][]=['id'=>$id,'price'=>$price,'age'=>$age[$scope][$id][$window]??0];
                    $i=$j+1;
                }
            }
            foreach ($runs as $key=>$members) {
                [$i,$j,$type]=explode(':',$key);$i=(int)$i;$j=(int)$j;
                usort($members,static fn($a,$b)=>[$a['price']??0,$a['id']]<=>[$b['price']??0,$b['id']]);
                // A fixed count alone can mix a budget hotel with a luxury
                // outlier, which biases supplier result limits. Keep sorted
                // known bands within a conservative 1.5x price spread and
                // at most 30; no-history members retain independent chunks.
                $cohorts=[];$current=[];$floor=null;
                foreach($members as $member){
                    if($current&&(count($current)>=30||($type==='known'&&$member['price']>$floor*1.5))){
                        $cohorts[]=$current;$current=[];$floor=null;
                    }
                    if(!$current)$floor=$member['price'];
                    $current[]=$member;
                }
                if($current)$cohorts[]=$current;
                foreach ($cohorts as $index=>$group) {
                    $hotelIds=array_column($group,'id');
                    $sorted=$hotelIds; sort($sorted,SORT_NUMERIC);
                    $digest=substr(hash('sha256',implode(',',$sorted)),0,16);
                    $from=$dates[$i];$to=$dates[$j];
                    $targetKey="monthly:price21:$from:$to:$city:$country:$digest";
                    $targets[]=['criterion'=>'hotel_batch','target_key'=>$targetKey,'month'=>substr($from,0,7),
                        'departure_id'=>$city,'country_id'=>$country,'region_id'=>null,'hotel_ids'=>$hotelIds,
                        'date_from'=>$from,'date_to'=>$to,'resume_search_id'=>null,'resume_attempt_id'=>null,
                        '_age'=>min(array_column($group,'age')),'_order'=>0,'_published'=>true,'priority'=>true,
                        '_price21_band'=>$type.':'.$index,'_price21_window'=>$window,'_price21_rank'=>$index,
                        '_price21_known'=>$type==='known'];
                }
            }
        }
    }
    // A prior attempt must not push the priority +1..21 / +22..42 windows
    // behind unvisited distant months. Within each window interleave countries
    // (one group per route per round); a route retains chronological runs and
    // ascending price cohorts for the identical uncovered span. Unknown stays
    // separate. Age is a tiebreaker, never a reason to invert price rank.
    $byWindow=[];
    foreach($targets as $t)$byWindow[$t['_price21_window']][$t['country_id'].':'.$t['departure_id']][]=$t;
    ksort($byWindow,SORT_NUMERIC);$targets=[];
    foreach($byWindow as $routeGroups){
        uksort($routeGroups,static fn($a,$b)=>array_map('intval',explode(':',$a))<=>array_map('intval',explode(':',$b)));
        foreach($routeGroups as &$group)usort($group,static fn($a,$b)=>[$a['date_from'],$a['date_to'],!$a['_price21_known'],$a['_price21_rank'],$a['_age'],$a['target_key']]
            <=>[$b['date_from'],$b['date_to'],!$b['_price21_known'],$b['_price21_rank'],$b['_age'],$b['target_key']]);
        unset($group);
        $max=max(array_map('count',$routeGroups));
        for($i=0;$i<$max;++$i)foreach($routeGroups as $group)if(isset($group[$i]))$targets[]=$group[$i];
    }
    $all=array_merge($retained,$targets);
    foreach ($all as $i=>&$target) $target['_order']=$i;
    unset($target);
    return ['targets'=>$all,'fresh_cells'=>$coveredCells,'protected_cells'=>$protectedCells,
        'fresh'=>null,'pending'=>count($all)+$blocked,'deferred'=>$blocked,'months'=>[],
        'retained'=>count($retained),'new_targets'=>count($targets),'window_days'=>21]+$legacySummary;
}


/** Retained searches use the existing exact-scope packer. New price/rollback
 * cohorts are already physically sized and never repacked across boundaries. */
function v2_top500_price21_execution_targets(array $targets): array
{
    $retained=[];$new=[];$seen=[];
    foreach($targets as $target) {
        $key=$target['target_key'];
        if(isset($seen[$key])) throw new InvalidArgumentException('duplicate price21 target');
        $seen[$key]=true;
        if($target['resume_search_id']!==null) $retained[]=$target;
        else {
            v2_top500_target_search_params($target);
            $new[]=array_replace($target,['_logical_targets'=>[$target]]);
        }
    }
    return array_merge(v2_top500_execution_targets($retained),$new);
}
