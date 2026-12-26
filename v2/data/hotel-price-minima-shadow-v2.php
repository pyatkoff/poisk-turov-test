<?php
/** Independent private materializer. Explicit shadow invocation only; not a cron, not a publisher. */
declare(strict_types=1);
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/hotel-price-minima-store-v2.php';
function hpm2_scoped_roster(string $path,string $scope):array{
    hpm2_need(in_array($scope,['base','base+feed55','all'],true)
        &&realpath($path)===$path&&!is_link($path)&&is_file($path),'invalid_roster_scope');
    $raw=file_get_contents($path,false,null,0,50001);
    hpm2_need(is_string($raw)&&strlen($raw)<=50000
        &&hash_equals('62e200142dec6418bcbe665d6255c44e90019d2d7bdf13ab441742bbed143b4a',hash('sha256',$raw)),
        'roster_digest_changed');
    $data=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    hpm2_need(is_array($data)&&array_keys($data)===['base','feed55','all']&&count($data['base'])===1000
        &&count($data['feed55'])===43&&count($data['all'])===1589
        &&!array_diff(array_merge($data['base'],$data['feed55']),$data['all']),'roster_bad_count');
    return hpm2_roster($scope==='all'?$data['all']:($scope==='base'?$data['base']:array_merge($data['base'],$data['feed55'])));
}
function hpm2_shadow_main(array $argv):int{
    $root='/var/www/anytoour/data/hotel-price-minima-v2';
    hpm2_need(__DIR__===$root&&realpath(__FILE__)===$root.'/hotel-price-minima-shadow-v2.php','unexpected_shadow_location');
    hpm2_need(count($argv)===3&&$argv[1]==='--shadow'
        &&in_array($argv[2],['base','base+feed55','all'],true),'shadow_args');
    $marker=$root.'/.installed.json';
    hpm2_need(realpath($marker)===$marker&&!is_link($marker)&&is_file($marker),'shadow_install_marker_missing');
    $meta=json_decode(file_get_contents($marker),true,8,JSON_THROW_ON_ERROR);
    $expected=['hotel-price-minima-query-v2.php','hotel-price-minima-roster-v2.json','hotel-price-minima-schema-v2.sql','hotel-price-minima-shadow-v2.php','hotel-price-minima-store-v2.php'];
    hpm2_need(($meta['state']??null)==='installed_shadow_only'&&array_keys($meta['files']??[])===$expected
        &&hash_equals($meta['bundle'],hash('sha256',implode(' ',array_values($meta['files'])))),'shadow_install_marker_changed');
    foreach($meta['files'] as $name=>$sha){
        $path=$root.'/'.$name;
        hpm2_need(realpath($path)===$path&&!is_link($path)&&is_file($path)&&hash_file('sha256',$path)===$sha,'shadow_installed_file_changed');
    }
    // No implicit migration, cron, provider request or publisher invocation.
    $ids=hpm2_scoped_roster($root.'/hotel-price-minima-roster-v2.json',$argv[2]);
    $dbFile='/var/www/anytoour/data/www/anytoour.ru/data/db-v1.php';
    hpm2_need(realpath($dbFile)===$dbFile&&!is_link($dbFile)&&is_file($dbFile),'shadow_db_path');
    require_once $dbFile;
    $data=v2_data_db();
    $result=hpm2_materialize_current($data,$data,$ids);
    echo 'PRICE_MINIMA_VITRINE_SHADOW '.json_encode($result,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES),"\n";
    return 0;
}
if(realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__){
    try{exit(hpm2_shadow_main($argv));}catch(Throwable $e){fwrite(STDERR,"PRICE_MINIMA_VITRINE_SHADOW_REFUSED\n");exit(2);}
}
