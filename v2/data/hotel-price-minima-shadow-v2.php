<?php
/** Independent private materializer. Explicit shadow invocation only; not a cron, not a publisher. */
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/hotel-price-minima-store-v2.php';
require_once __DIR__.'/hotel-price-minima-receipt-v2.php';
function hpm2_scoped_roster(string $path,string $scope):array{
    hpm2_need(in_array($scope,['base','base+feed55'],true)
        &&realpath($path)===$path&&!is_link($path)&&is_file($path),'invalid_roster_scope');
    $raw=file_get_contents($path,false,null,0,50001);
    hpm2_need(is_string($raw)&&strlen($raw)<=50000
        &&hash_equals('e00223c003c02f00ff3cc7c0fcd11865d79de8bd78c6cc6092aea398cde61585',hash('sha256',$raw)),
        'roster_digest_changed');
    $data=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    hpm2_need(is_array($data)&&array_keys($data)===['base','feed55']&&count($data['base'])===1000
        &&count($data['feed55'])===43,'roster_bad_count');
    return hpm2_roster($scope==='base'?$data['base']:array_merge($data['base'],$data['feed55']));
}
function hpm2_shadow_main(array $argv):int{
    $root='/var/www/anytoour/data/www/anytoour.ru/data';
    hpm2_need(__DIR__===$root&&realpath(__FILE__)===$root.'/hotel-price-minima-shadow-v2.php','unexpected_shadow_location');
    hpm2_need(count($argv)===4&&$argv[1]==='--shadow'
        &&hpm2_digest($argv[2])&&in_array($argv[3],['base','base+feed55'],true),'shadow_args');
    // No implicit migration, cron, provider request or publisher invocation.
    // The operator must explicitly authorize the private schema and exact scope.
    $ids=hpm2_scoped_roster($root.'/hotel-price-minima-roster-v2.json',$argv[3]);
    $raw=monitor_price_read_archived_receipt('/var/www/anytoour/data/hotel-price-monitor',$argv[2]);
    require_once $root.'/db-v1.php';
    $result=hpm2_materialize_verified(v2_data_db(),$argv[2],$raw,$ids,time());
    echo 'PRICE_MINIMA_VITRINE_SHADOW '.json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES),"\n";
    return 0;
}
if(realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__){
    try{exit(hpm2_shadow_main($argv));}catch(Throwable $e){fwrite(STDERR,"PRICE_MINIMA_VITRINE_SHADOW_REFUSED\n");exit(2);}
}
