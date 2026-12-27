<?php
declare(strict_types=1);
/*
 * Independent calendar-only process. This source is not installed yet.
 * Provider availability is a priority hint, never a proof of absence.
 */
function annual_calendar_need(bool $ok,string $why):void {if(!$ok)throw new RuntimeException($why);}
function annual_calendar_windows(array $dates,string $anchor,string $end):array {
 $first=new DateTimeImmutable($anchor);$last=new DateTimeImmutable($end);
 annual_calendar_need($first->diff($last)->days===364&&$first<=$last,'window_bound');
 annual_calendar_need(array_is_list($dates)&&count($dates)<=1000,'response_shape');
 $set=[];foreach($dates as $v){annual_calendar_need(is_string($v)&&preg_match('/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/D',$v)===1,'date_shape');$dt=DateTimeImmutable::createFromFormat('!Y-m-d',$v);annual_calendar_need($dt!==false&&$dt->format('Y-m-d')===$v,'date_invalid');if($dt>=$first&&$dt<=$last)$set[$v]=true;}
 $counts=array_fill(0,18,0);foreach($set as $v=>$_)++$counts[intdiv($first->diff(new DateTimeImmutable($v))->days,21)];return $counts;
}
function annual_calendar_refresh(array $cfg,callable $read,int $started,float $deadline):array {
 $anchor=$cfg['anchor'];$end=$cfg['end'];$routes=array_column($cfg['countries'],'id');sort($routes,SORT_NUMERIC);annual_calendar_need(count($routes)===15&&count(array_unique($routes))===15,'countries_bound');
 $out=[];$states=[];$calls=0;
 foreach($routes as $country){if(microtime(true)>$deadline){$states[$country]='not_attempted';continue;}
 try{++$calls;$dates=$read($country);$counts=annual_calendar_windows($dates,$anchor,$end);$out[(string)$country]=$counts;$states[$country]=array_sum($counts)>0?'hint':'empty_hint';}
 catch(Throwable $e){$states[$country]='unknown';break;} // stop on upstream failure, preserve usable results and leave other routes unknown
 usleep(1100000);
 }
 $finish=time();return ['schema'=>1,'config_sha256'=>'0112631aa1b0438a0294122ea8a44e319be843d781faf7bb574d7835ff791585','adapter_sha256'=>'f669434c2b0bf6af0a68684d02eea964173f2d3c0408e49b94db9606e8273a17','as_of'=>gmdate('c',$started),'finished_at'=>gmdate('c',$finish),'expires_at'=>gmdate('c',$started+21600),'departure_id'=>1,'anchor'=>$anchor,'end'=>$end,'window_days'=>21,'windows'=>$out,'states'=>$states,'metadata_calls'=>$calls,'search_starts'=>0,'continuations'=>0,'actualizations'=>0];
}
function annual_calendar_private_write(string $path,array $snapshot):void {
 $parent=dirname($path);$d=lstat($parent);annual_calendar_need($d&&realpath($parent)===$parent&&($d['mode']&0177777)===0040700,'private_dir');
 $bytes=json_encode($snapshot,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";annual_calendar_need(strlen($bytes)<=8192,'snapshot_size');
 $tmp=tempnam($parent,'.annual-calendar-');annual_calendar_need(is_string($tmp)&&dirname($tmp)===$parent,'temp_path');
 try {annual_calendar_need(chmod($tmp,0600)&&file_put_contents($tmp,$bytes,LOCK_EX)===strlen($bytes),'snapshot_write');$st=lstat($tmp);annual_calendar_need($st&&$st['uid']===$d['uid']&&$st['nlink']===1&&($st['mode']&0177777)===0100600,'temp_owner');if(file_exists($path)||is_link($path)){$old=lstat($path);annual_calendar_need($old&&realpath($path)===$path&&!is_link($path)&&$old['uid']===$d['uid']&&$old['nlink']===1&&($old['mode']&0177777)===0100600,'old_identity');}annual_calendar_need(rename($tmp,$path),'snapshot_replace');}
 finally{if(is_file($tmp))unlink($tmp);}
}
