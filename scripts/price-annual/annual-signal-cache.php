<?php
declare(strict_types=1);
/** Fixed-schema private cache, atomic replacement. No DB or supplier access. */
function annual_cache_need(bool $ok,string $why):void {if(!$ok)throw new RuntimeException($why);}
function annual_cache_dir(string $dir):array {
 $st=lstat($dir);annual_cache_need($st&&realpath($dir)===$dir&&!is_link($dir)&&($st['mode']&0177777)===0040700,'cache_dir');return $st;
}
function annual_cache_read(string $path,int $limit):?array {
 $dir=annual_cache_dir(dirname($path));clearstatcache(true,$path);$st=@lstat($path);if(!$st)return null;
 annual_cache_need(realpath($path)===$path&&!is_link($path)&&$st['uid']===$dir['uid']&&$st['nlink']===1&&($st['mode']&0177777)===0100600&&$st['size']<=$limit,'cache_identity');
 $f=fopen($path,'rb');annual_cache_need(is_resource($f),'cache_open');
 try{$fs=fstat($f);annual_cache_need($fs&&$fs['ino']===$st['ino']&&$fs['dev']===$st['dev'],'cache_drift');$bytes=stream_get_contents($f,$limit+1);annual_cache_need(is_string($bytes)&&strlen($bytes)<=$limit,'cache_size');}
 finally{fclose($f);}
 $x=json_decode($bytes,true,32,JSON_THROW_ON_ERROR);annual_cache_need(is_array($x),'cache_shape');return $x;
}
function annual_cache_write(string $path,array $value,int $limit):void {
 $parent=dirname($path);$d=annual_cache_dir($parent);$raw=json_encode($value,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)."\n";annual_cache_need(strlen($raw)<=$limit,'cache_size');
 $prior=@lstat($path);if($prior)annual_cache_need(realpath($path)===$path&&!is_link($path)&&$prior['uid']===$d['uid']&&$prior['nlink']===1&&($prior['mode']&0177777)===0100600,'cache_old_identity');
 $tmp=tempnam($parent,'.annual-signal-');annual_cache_need(is_string($tmp)&&dirname($tmp)===$parent,'cache_temp');
 try{annual_cache_need(chmod($tmp,0600)&&file_put_contents($tmp,$raw,LOCK_EX)===strlen($raw),'cache_write');$st=lstat($tmp);annual_cache_need($st&&$st['uid']===$d['uid']&&$st['nlink']===1&&($st['mode']&0177777)===0100600,'cache_temp_identity');annual_cache_need(rename($tmp,$path),'cache_replace');}finally{if(is_file($tmp))unlink($tmp);}
}
function annual_cache_cell_path(string $dir,string $cell):string{
 annual_cache_need(preg_match('/\A[1-9][0-9]{0,3}\|[0-9]{4}-[0-9]{2}-[0-9]{2}\|[0-9]{4}-[0-9]{2}-[0-9]{2}\z/D',$cell)===1,'cell_key');return $dir.'/cell-'.hash('sha256',$cell).'.json';
}
function annual_cache_cell_valid(?array $x,array $attempt,string $cell,string $plan):bool{
 if(!$x||($x['schema']??null)!==1||($x['cell']??null)!==$cell||($x['plan_sha256']??null)!==$plan||($x['attempt_id']??null)!==(int)$attempt['id']||($x['finished_epoch']??null)!==(int)$attempt['finished']||($x['search_id']??null)!==(string)$attempt['search_id']||($x['status']??null)!==$attempt['status']||!is_array($x['rows']??null)||count($x['rows'])>12000)return false;
 if($attempt['status']==='empty')return $x['rows']===[];
 if($attempt['status']!=='success')return false;
 $ids=json_decode((string)($attempt['hotel_ids_json']??''),true);if(!is_array($ids))return false;$ids=array_fill_keys(array_map('intval',$ids),true);
 foreach($x['rows'] as $r)if(!is_array($r)||!isset($ids[$r['hotel_id']??0])||($r['attempt_id']??null)!==(int)$attempt['id']||($r['observed_epoch']??null)!==(int)$attempt['finished']||($r['country_id']??null)!==(int)$attempt['country_id']||!is_string($r['departure_date']??null)||$r['departure_date']<$attempt['date_from']||$r['departure_date']>$attempt['date_to'])return false;
 return true;
}
