<?php declare(strict_types=1);
/** Exact same immutable source query, now retaining only the cheapest prefix
 * and later-observed candidates which can become cheapest before the generation expires.
 * No raw query is introduced in feed or publisher readers. */
function price_frontier_sql(int $count): string {
 $sql=hpm2_receipt_offer_sql($count);
 $old='FROM hotel_rows h JOIN tour_price_observations o ON o.id=h.id';
 $gate='WHERE h.hotel_rank<=3 ORDER BY h.hotel_id,h.hotel_rank';
 if(substr_count($sql,$old)!==1||substr_count($sql,$gate)!==1)throw new RuntimeException('frontier_contract');
 $sql=str_replace($old,'FROM (SELECT r.*,MAX(r.observed_at) OVER (PARTITION BY r.hotel_id ORDER BY r.hotel_rank ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) prior_latest FROM hotel_rows r) h JOIN tour_price_observations o ON o.id=h.id',$sql);
 $sql=str_replace($gate,'WHERE h.prior_latest IS NULL OR (h.observed_at>h.prior_latest AND h.prior_latest<=DATE_ADD(DATE_SUB(FROM_UNIXTIME(?),INTERVAL 36 HOUR),INTERVAL 900 SECOND)) ORDER BY h.hotel_id,h.hotel_rank',$sql);
 return $sql;
}
function price_frontier_args(array $scope,int $epoch,int $highest):array {return [...hpm2_receipt_offer_args($scope,$epoch,$highest),$epoch];}
