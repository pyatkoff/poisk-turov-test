<?php
declare(strict_types=1);
require_once __DIR__.'/calendar-refresh.php';
/** Independent route metadata, no tour-search endpoint and no collector lock. */
function annual_calendar_main():void {
 $base='/var/www/anytoour/data';$dir=$base.'/hotel-price-monitor';$ds=lstat($dir);annual_calendar_need($ds&&realpath($dir)===$dir&&!is_link($dir)&&($ds['mode']&0177777)===0040700,'calendar_private');
 $lockPath=$dir.'/.annual-calendar.lock';$ls=lstat($lockPath);annual_calendar_need($ls&&realpath($lockPath)===$lockPath&&!is_link($lockPath)&&($ls['mode']&0177777)===0100600&&$ls['uid']===$ds['uid']&&$ls['nlink']===1,'calendar_lock');
 $lock=fopen($lockPath,'rb');annual_calendar_need(is_resource($lock),'calendar_lock');if(!flock($lock,LOCK_EX|LOCK_NB)){fclose($lock);echo "PRICE_ANNUAL_CALENDAR_SKIP busy\n";return;}
 try{
  $cfg=$dir.'/annual-reference-cohorts-v1.json';annual_calendar_need(realpath($cfg)===$cfg&&!is_link($cfg)&&hash_file('sha256',$cfg)==='0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585','calendar_config');
  $data=json_decode(file_get_contents($cfg),true,16,JSON_THROW_ON_ERROR);
  $adapter=$base.'/www/anytoour.ru/data/tourvisor-client-v1.php';annual_calendar_need(realpath($adapter)===$adapter&&!is_link($adapter)&&hash_file('sha256',$adapter)==='f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17','calendar_adapter');
  require_once $adapter;
  $start=time();$snapshot=annual_calendar_refresh($data,static fn($country)=>v2_data_tv_get('/tours/dates',['departureId'=>1,'countryId'=>$country]),$start,microtime(true)+37);
  annual_calendar_private_write($dir.'/annual-reference-calendar-v1.json',$snapshot);
  echo 'PRICE_ANNUAL_CALENDAR_READY '.json_encode(['at'=>gmdate('c'),'metadata_calls'=>$snapshot['metadata_calls'],'routes_with_hint'=>count($snapshot['windows']),'states'=>$snapshot['states'],'sha256'=>hash_file('sha256',$dir.'/annual-reference-calendar-v1.json'),'expires_at'=>$snapshot['expires_at'],'search_starts'=>0,'continuations'=>0,'actualizations'=>0],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
if(realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__&&PHP_SAPI==='cli'){try{annual_calendar_main();}catch(Throwable $e){fwrite(STDERR,"PRICE_ANNUAL_CALENDAR_REFUSED\n");exit(2);}}
