<?php
/** CLI-only extension of install_hotel_offers.php. No warm-up or schema changes. */
const HC_CORE = 'hotel-offers-core-v1.php';
const HC_OLD = '79b06bd6d2249f36e6219f0ff342ed3f4a27c3da3a7e570346a92d908ff4bddf';
const HC_NEW = '26db3ea3ba956265087877fdbd3595033dfdeea991908fc2002b491c8101a88e';
const HC_IDS = '5b84ee86e689d780af568b99b3ae4caa88af9f5346b37498c68d351b2adabae4';
const HC_API = '796515eaa05158cd2aea08152e0963335eef29c93be29d928e6eb8a9a8f62ced';

function hc_file(string $path, int $uid, int $mode): array {
    clearstatcache(true,$path);
    offers_need(realpath($path)===$path && is_file($path),'unsafe_path');
    $s=stat($path);
    offers_need($s['uid']===$uid && $s['nlink']===1 && ($s['mode']&07777)===$mode,'unsafe_owner');
    return $s;
}

function hc_installed(string $data, int $uid, string $pin): array {
    $proof=offers_dependencies($data);
    foreach ([OFFERS_FILES[0]=>HC_IDS,OFFERS_FILES[2]=>HC_API,HC_CORE=>$pin] as $name=>$sha) {
        $path=$data.'/'.$name;
        $s=hc_file($path,$uid,0644);
        offers_verify($path,$sha);
        $proof[]=[$s['dev'],$s['ino'],$s['mtime'],$s['ctime']];
    }
    return $proof;
}

function hc_table(): void {
    // In addition to the two exact covering indexes verified in offers_preflight.
    $db=v2_data_db();
    $db->exec('START TRANSACTION READ ONLY');
    try {
        $columns=$db->query("SELECT COLUMN_NAME, LOWER(COLUMN_TYPE)
            FROM information_schema.COLUMNS c JOIN information_schema.TABLES t
                ON c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME
            WHERE c.TABLE_SCHEMA=DATABASE() AND c.TABLE_NAME='tour_price_observations'
            AND t.TABLE_TYPE='BASE TABLE' AND t.ENGINE='InnoDB' AND c.IS_NULLABLE='NO'
            AND (c.COLUMN_NAME IN ('observed_at','price') OR (c.COLUMN_NAME='id' AND c.EXTRA='auto_increment'))")
            ->fetchAll(PDO::FETCH_KEY_PAIR);
        offers_need(count($columns)===3 && preg_match('/^bigint(?:\\(20\\))? unsigned$/D',$columns['id']??'')
            && ($columns['observed_at']??null)==='datetime' && ($columns['price']??null)==='decimal(12,2)','column_types');
        $primary=$db->query("SELECT COLUMN_NAME FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='tour_price_observations'
            AND INDEX_NAME='PRIMARY' AND NON_UNIQUE=0 AND INDEX_TYPE='BTREE'
            ORDER BY SEQ_IN_INDEX")->fetchAll(PDO::FETCH_COLUMN);
        offers_need($primary===['id'],'primary_key');
    } finally {
        $db->exec('ROLLBACK');
    }
}

function hc_projection(string $cache, string $data, int $uid): void {
    // The previous reader may leave either a base-only or an extended projection in place.
    $file=$cache.'/projection-v1';
    $s=hc_file($file,$uid,0600);
    offers_need($s['size']>64 && $s['size']<=16777216,'projection_size');
    $raw=file_get_contents($file);
    $bytes=substr($raw,64);
    offers_need(hash_equals(substr($raw,0,64),hash('sha256',$bytes)),'projection_checksum');
    $state=json_decode($bytes,true,12,JSON_THROW_ON_ERROR);
    $ids=json_decode(file_get_contents($data.'/'.OFFERS_FILES[0]),true,4,JSON_THROW_ON_ERROR);
    $keys=['after','clock','from','to','head','tail','rows','deadline','revision'];
    $names=array_keys($state);
    offers_need(!array_diff($keys,$names) && !array_diff($names,[...$keys,'rankedUntil','telegram'])
        && is_int($state['after']) && is_int($state['head']) && $state['after']>=0 && $state['head']>=$state['after']
        && is_int($state['clock']) && is_int($state['deadline']) && is_array($state['tail'])
        && count($ids)===1330 && is_array($state['rows']) && array_keys($state['rows'])===$ids,'projection_format');
    if (array_key_exists('rankedUntil',$state) && $state['rankedUntil']!==false) {
        $at=$state['rankedUntil'];
        $date=is_string($at)?DateTimeImmutable::createFromFormat('!Y-m-d H:i:s',$at):false;
        offers_need($date && $date->format('Y-m-d H:i:s')===$at,'projection_clock');
    }
    $today=(new DateTimeImmutable('@'.$state['clock']))->setTimezone(new DateTimeZone('Europe/Moscow'));
    $midnight=$today->modify('tomorrow');
    $deadline=$midnight->getTimestamp();
    offers_need($state['from']===$midnight->format('Y-m-d')
        && $state['to']===$today->modify('first day of this month')->modify('+12 months -1 day')->format('Y-m-d'),'projection_scope');
    $keys=hc_projection_keys($state,$state,$deadline);
    hc_projection_revision($state,$state,$keys,$deadline);
    if (!array_key_exists('telegram',$state)) return;

    $telegram=$state['telegram'];
    offers_need(is_array($telegram) && array_keys($telegram)===['rows','tail','deadline','revision']
        && is_array($telegram['rows']) && is_array($telegram['tail'])
        && count($telegram['rows'])===259 && !array_intersect_key($state['rows'],$telegram['rows'])
        && hash('sha256',implode(',',array_keys($telegram['rows'])))==='d8f9f28e627cfa798397afb0c5cfdbec550b8ffc27913d0bc8d0f81517dd7b6e',
        'projection_telegram');
    offers_need(!array_intersect_key($state['tail'],$telegram['tail']),'projection_tail');
    // Keep the earlier deadline across both sections. The two revisions share one database clock.
    $keys+=hc_projection_keys($state,$telegram,$deadline);
    ksort($keys,SORT_NUMERIC);
    offers_need(count($keys)===1589
        && hash('sha256',implode(',',array_keys($keys)))==='b05b6fdbbc37c365e8f2ea0d03d2036a5447130410b1a94cda9965c85cc63c99',
        'projection_telegram');
    hc_projection_revision($state,$telegram,$keys,$deadline);
}

function hc_projection_keys(array $state, array $part, int &$deadline): array {
    foreach ($part['tail'] as $k=>$id) {
        offers_need(is_int($k) && $k>$state['after'] && $k<=$state['head'] && is_int($id) && isset($part['rows'][$id]),'projection_tail');
    }
    $keys=[];
    foreach ($part['rows'] as $id=>$list) {
        offers_need(is_array($list) && array_is_list($list) && count($list)<=3,'projection_rows');
        foreach ($list as $pair) {
            offers_need(is_array($pair) && array_keys($pair)===[0,1] && is_int($pair[0]) && is_array($pair[1]),'projection_pair');
            [$seen,$offer]=$pair;
            $deadline=min($deadline,$seen+129600);
            $record=$offer['recordId']??'';
            unset($offer['recordId'],$offer['currentPriceVerified'],$offer['fullPackagePriceVerified'],
                  $offer['fuelIncluded'],$offer['availabilityVerified']);
            offers_need(($offer['tourvisorHotelId']??null)===$id && ($offer['source']??null)==='scheduled_monitor'
                && ($offer['price']??0)>0 && $record===hash('sha256',json_encode($offer,
                    JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES)),'projection_offer');
        }
        $keys[$id]=[$id,$list[0][1]['recordId']??null];
    }
    return $keys;
}

function hc_projection_revision(array $state, array $part, array $keys, int $deadline): void {
    offers_need($part['deadline']===$deadline && $part['revision']===hash('sha256',
        json_encode([$state['from'],$state['to'],array_values($keys)],JSON_THROW_ON_ERROR)),'projection_revision');
}

/** Use the same Linux atomic exchange as monitor delivery. Retain any unrecognized bytes. */
function hc_exchange(string $stage, string $live, string $from, string $to): void {
    $code=<<<'PYTHON'
import ctypes, hashlib, os, stat, sys
src,dst,old,new=sys.argv[1:]
def inspect(path,pin):
    info=os.lstat(path)
    if info.st_uid!=os.geteuid() or info.st_nlink!=1 or info.st_mode!=stat.S_IFREG|0o644: raise ValueError()
    with open(path,'rb') as f:
        if not os.path.samestat(info,os.fstat(f.fileno())) or hashlib.sha256(f.read()).hexdigest()!=pin: raise ValueError()
    return info
def swap():
    if ctypes.CDLL(None,use_errno=True).renameat2(-100,os.fsencode(src),-100,os.fsencode(dst),2): raise OSError()
a,b=inspect(src,new),inspect(dst,old)
swap()
try:
    if not os.path.samestat(b,inspect(src,old)) or not os.path.samestat(a,inspect(dst,new)): raise ValueError()
except Exception:
    if os.path.samestat(a,inspect(dst,new)): swap()
    raise
PYTHON;
    $proc=proc_open(['/usr/bin/python3','-I','-B','-c',$code,$stage,$live,$from,$to],
        [0=>['file','/dev/null','r'],1=>['file','/dev/null','w'],2=>['file','/dev/null','w']],$pipes);
    offers_need(is_resource($proc) && proc_close($proc)===0,'exchange_verify_before_retry');
}

function offers_switch(string $mode, array $files): void {
    umask(0077);
    offers_need(PHP_SAPI==='cli' && in_array($mode,['core-update','core-rollback'],true)
        && array_keys($files)===[HC_CORE] && array_keys($files[HC_CORE])===[0,1],'scope');
    [$from,$to]=$mode==='core-update'?[HC_OLD,HC_NEW]:[HC_NEW,HC_OLD];
    [$pin,$encoded]=$files[HC_CORE];
    $bytes=base64_decode($encoded,true);
    offers_need($pin===$to && $bytes!==false && strlen($bytes)<=524288 && hash('sha256',$bytes)===$to,'payload');
    $base=OFFERS_DATA;
    $data=$base.'/www/anytoour.ru/data';
    $cache=$base.'/anytour-hotel-offers-v1';
    $live=$data.'/'.HC_CORE;
    offers_need(realpath($base)===$base && realpath($data)===$data && realpath($cache)===$cache
        && is_dir($data) && is_writable($data) && !(fileperms($data)&0002)
        && is_dir($cache) && is_writable($cache) && (fileperms($cache)&07777)===0700
        && fileowner($cache)===fileowner(dirname($data)) && stat($cache)['dev']===stat($data)['dev']
        && disk_free_space($cache)>=64*1024*1024,'target');
    $uid=fileowner($cache);
    $guard=fopen($data,'rb');
    offers_need($guard && flock($guard,LOCK_EX|LOCK_NB) && fstat($guard)['ino']===fileinode($data),'busy');
    $proof=hc_installed($data,$uid,$from);
    offers_preflight($data);
    hc_table();
    $stage=tempnam($cache,'core-');
    offers_need($stage && dirname($stage)===$cache,'stage');
    $swapped=false;
    try {
        hc_file($stage,$uid,0600);
        offers_need(file_put_contents($stage,$bytes)===strlen($bytes) && chmod($stage,0644),'write');
        offers_verify($stage,$to);
        exec('/usr/bin/php -l '.escapeshellarg($stage).' 2>/dev/null',$out,$rc);
        offers_need($rc===0,'lint');
        // Pin the cache only during the short local exchange. Existing readers may continue.
        $path=$cache.'/refresh.lock';
        $s=hc_file($path,$uid,0600);
        $lock=fopen($path,'rb');
        offers_need($lock && flock($lock,LOCK_SH|LOCK_NB) && fstat($lock)['ino']===$s['ino'],'refresh_busy');
        hc_projection($cache,$data,$uid);
        offers_need(hc_installed($data,$uid,$from)===$proof && hc_file($path,$uid,0600)['ino']===$s['ino'],'concurrent_delivery');
        hc_exchange($stage,$live,$from,$to);
        $swapped=true;
        try {
            $after=hc_installed($data,$uid,$to);
            offers_need(array_slice($proof,0,-1)===array_slice($after,0,-1),'concurrent_delivery');
            offers_verify($stage,$from);
        } catch (Throwable $e) {
            hc_exchange($stage,$live,$to,$from);
            $swapped=false;
            offers_verify($live,$from);
            throw $e;
        }
        echo "HOTEL_OFFERS_CORE_OK $mode $from $to\n";
    } finally {
        if (isset($lock) && is_resource($lock)) fclose($lock);
        // Never unlink an unexpected file, especially after an interrupted exchange.
        clearstatcache(true,$stage);
        if (realpath($stage)===$stage && is_file($stage) && stat($stage)['nlink']===1
            && hash_file('sha256',$stage)===($swapped?$from:$to)) unlink($stage);
    }
}
