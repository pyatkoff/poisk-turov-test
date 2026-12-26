<?php
/** CLI-only first install for the isolated private PRICE minima shadow.
 * No general bootstrap, old files, supplier call, writer, cron, or rollback.
 * Any existing/partial schema is a stop, never an invitation to replay DDL.
 */
declare(strict_types=1);
function hpmInstallNeed(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
function hpmInstall(array $files,string $bundle):void{
    $base='/var/www/anytoour/data';
    $data=$base.'/www/anytoour.ru/data';
    $target=$base.'/hotel-price-minima-v2';
    $expected=['hotel-price-minima-query-v2.php','hotel-price-minima-schema-v2.sql','hotel-price-minima-shadow-v2.php','hotel-price-minima-store-v2.php','hotel-price-minima-roster-v2.json'];
    sort($expected,SORT_STRING);ksort($files,SORT_STRING);
    hpmInstallNeed(PHP_SAPI==='cli'&&array_keys($files)===$expected&&preg_match('/\A[a-f0-9]{64}\z/D',$bundle)===1,'scope');
    hpmInstallNeed(realpath($base)===$base&&realpath($data)===$data&&!is_link($target),'private_root');
    hpmInstallNeed(!file_exists($target),'existing_or_partial_vitrine_stop');
    $hashes=[];$decoded=[];
    foreach($files as $name=>$value){
        hpmInstallNeed(is_array($value)&&count($value)===2,'manifest');
        [$sha,$encoded]=$value;
        $bytes=base64_decode($encoded,true);
        hpmInstallNeed(is_string($bytes)&&strlen($bytes)<=262144&&hash_equals($sha,hash('sha256',$bytes)),'payload');
        $hashes[]=$sha;$decoded[$name]=$bytes;
    }
    hpmInstallNeed(hash_equals($bundle,hash('sha256',implode(' ',$hashes))),'bundle');
    $legacy=$data.'/hotel-monitor-prices-v1.php';$dbFile=$data.'/db-v1.php';
    hpmInstallNeed(realpath($legacy)===$legacy&&!is_link($legacy)&&is_file($legacy)
        &&hash_file('sha256',$legacy)==='d5d4734d997711ba0e98b530116aa8efee98efef8d9a21b963824f9f3702e9a9'
        &&realpath($dbFile)===$dbFile&&!is_link($dbFile)&&is_file($dbFile),'dependency');
    require_once $dbFile;
    $db=v2_data_db();
    hpmInstallNeed(is_string($db->query('SELECT DATABASE()')->fetchColumn()),'database');
    $engine=$db->query("SELECT ENGINE FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='tour_price_observations'")->fetchColumn();
    hpmInstallNeed($engine==='InnoDB','source_table');
    $names=['hotel_price_minima_versions_v2','hotel_price_minima_items_v2','hotel_price_minima_head_v2','hotel_price_minima_current_v2'];
    $query=$db->prepare("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN (?,?,?,?)");
    $query->execute($names);
    hpmInstallNeed((int)$query->fetchColumn()===0,'existing_or_partial_schema_stop');
    umask(0077);
    hpmInstallNeed(mkdir($target,0700)&&realpath($target)===$target&&!is_link($target)&&(fileperms($target)&077)===0,'mkdir');
    $staged=[];
    try{
        foreach($decoded as $name=>$bytes){
            $tmp=tempnam($target,'.stage-');
            hpmInstallNeed(is_string($tmp)&&dirname($tmp)===$target,'stage');
            $staged[$name]=$tmp;
            hpmInstallNeed(file_put_contents($tmp,$bytes)===strlen($bytes)&&chmod($tmp,0600)&&hash_file('sha256',$tmp)===hash('sha256',$bytes),'stage_hash');
            if(str_ends_with($name,'.php')){
                exec('/usr/bin/php -l '.escapeshellarg($tmp).' 2>/dev/null',$out,$rc);
                hpmInstallNeed($rc===0,'syntax');
            }
        }
        foreach($staged as $name=>$tmp){
            $dest=$target.'/'.$name;
            hpmInstallNeed(link($tmp,$dest)&&!is_link($dest)&&realpath($dest)===$dest&&hash_file('sha256',$dest)===hash('sha256',$decoded[$name]),'publish');
        }
        // Exactly the approved additive DDL; it never touches source tables.
        $schema=$decoded['hotel-price-minima-schema-v2.sql'];
        $statements=array_values(array_filter(array_map('trim',explode(';',$schema))));
        hpmInstallNeed(count($statements)===5,'schema_statement_count');
        foreach($statements as $statement)$db->exec($statement);
        $query->execute($names);hpmInstallNeed((int)$query->fetchColumn()===4,'schema_not_complete');
        $meta=['bundle'=>$bundle,'files'=>array_combine(array_keys($files),$hashes),'state'=>'installed_shadow_only'];
        $marker=$target.'/.installed.json';
        $fp=fopen($marker,'x');
        hpmInstallNeed(is_resource($fp),'marker');
        $raw=json_encode($meta,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
        hpmInstallNeed(fwrite($fp,$raw)===strlen($raw)&&fflush($fp),'marker_write');fclose($fp);
        echo 'PRICE_MINIMA_VITRINE_INSTALLED '.$bundle."\n";
    }finally{foreach($staged as $tmp)if(is_file($tmp))unlink($tmp);}
}

/** Repair exactly the existing, proven shadow release. No DDL, no other file
 * replacement, no publisher or schedule. First install operation stays strict. */
function hpmUpdate(array $files,string $bundle):void{
    $root='/var/www/anytoour/data/hotel-price-minima-v2';
    $marker=$root.'/.installed.json';$store='hotel-price-minima-store-v2.php';
    $prior='a8771abb23434d30369353a4937dd993dc3177434269eea39c0ab542268a2e70';
    $priorStore='c976a053d1ba18f80783660c23e8c484f28c5e94044797ec4e1784aeb7f886ed';
    hpmInstallNeed(PHP_SAPI==='cli'&&realpath($root)===$root&&!is_link($root)&&(fileperms($root)&077)===0
        &&realpath($marker)===$marker&&!is_link($marker)&&is_file($marker)&&(fileperms($marker)&077)===0,'repair_root');
    $raw=file_get_contents($marker,false,null,0,4097);
    hpmInstallNeed(is_string($raw)&&strlen($raw)<=4096,'repair_marker_read');
    $meta=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
    $names=['hotel-price-minima-query-v2.php','hotel-price-minima-roster-v2.json','hotel-price-minima-schema-v2.sql','hotel-price-minima-shadow-v2.php',$store];
    ksort($files,SORT_STRING);
    hpmInstallNeed(($meta['state']??null)==='installed_shadow_only'&&($meta['bundle']??null)===$prior
        &&array_keys($meta['files']??[])===$names&&array_keys($files)===$names&&($meta['files'][$store]??null)===$priorStore
        &&hash_equals($prior,hash('sha256',implode(' ',array_values($meta['files'])))),'repair_predecessor');
    $hashes=[];$newStore=null;
    foreach($files as $name=>$item){
        hpmInstallNeed(is_array($item)&&count($item)===2,'repair_manifest');
        [$sha,$encoded]=$item;$path=$root.'/'.$name;$bytes=base64_decode($encoded,true);
        hpmInstallNeed(is_string($bytes)&&strlen($bytes)<=262144&&hash_equals($sha,hash('sha256',$bytes))
            &&realpath($path)===$path&&!is_link($path)&&is_file($path)&&(fileperms($path)&077)===0
            &&hash_file('sha256',$path)===$meta['files'][$name],'repair_payload');
        if($name===$store){hpmInstallNeed($sha!==$priorStore,'repair_no_change');$newStore=$bytes;}
        else hpmInstallNeed($sha===$meta['files'][$name],'repair_extra_change');
        $hashes[$name]=$sha;
    }
    hpmInstallNeed(hash_equals($bundle,hash('sha256',implode(' ',array_values($hashes)))),'repair_bundle');
    $path=$root.'/'.$store;$old=file_get_contents($path);
    hpmInstallNeed(is_string($old)&&hash_equals($priorStore,hash('sha256',$old))&&is_string($newStore),'repair_store_read');
    $make=static function(string $bytes)use($root):string{
        $tmp=tempnam($root,'.repair-');
        hpmInstallNeed(is_string($tmp)&&dirname($tmp)===$root,'repair_stage');
        hpmInstallNeed(file_put_contents($tmp,$bytes)===strlen($bytes)&&chmod($tmp,0600)&&hash_file('sha256',$tmp)===hash('sha256',$bytes),'repair_stage_write');
        return $tmp;
    };
    $new=$make($newStore);$backup=$make($old);
    $newMarker=$make(json_encode(['bundle'=>$bundle,'files'=>$hashes,'state'=>'installed_shadow_only'],JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n");
    try{
        exec('/usr/bin/php -l '.escapeshellarg($new).' 2>/dev/null',$out,$rc);
        hpmInstallNeed($rc===0&&hash_file('sha256',$path)===$priorStore&&file_get_contents($marker)===$raw,'repair_preflight');
        hpmInstallNeed(rename($new,$path),'repair_store_replace');
        if(!rename($newMarker,$marker)){
            hpmInstallNeed(rename($backup,$path),'repair_rollback_failed');
            throw new RuntimeException('repair_marker_replace');
        }
        hpmInstallNeed(hash_file('sha256',$path)===$hashes[$store]&&json_decode(file_get_contents($marker),true,8,JSON_THROW_ON_ERROR)['bundle']===$bundle,'repair_readback');
        echo 'PRICE_MINIMA_VITRINE_UPDATED '.$bundle."\n";
    }finally{foreach([$new,$backup,$newMarker] as $tmp)if(is_file($tmp))unlink($tmp);}
}

/** Exact second transition: expand only the non-publishing roster and reader
 * to all 1,589 observed hotels. The source schema and eligibility query cannot change. */
function hpmExpand(array $files,string $bundle):void{
    $root='/var/www/anytoour/data/hotel-price-minima-v2';$marker=$root.'/.installed.json';
    $prior='68577e7e84282707266441bf3e18eb942b4b34cf5d9c54707472de92304a0923';
    $change=['hotel-price-minima-roster-v2.json','hotel-price-minima-shadow-v2.php','hotel-price-minima-store-v2.php'];
    hpmInstallNeed(PHP_SAPI==='cli'&&realpath($root)===$root&&!is_link($root)&&(fileperms($root)&077)===0
        &&realpath($marker)===$marker&&!is_link($marker)&&is_file($marker)&&(fileperms($marker)&077)===0,'expand_root');
    $raw=file_get_contents($marker,false,null,0,4097);hpmInstallNeed(is_string($raw)&&strlen($raw)<=4096,'expand_marker');
    $meta=json_decode($raw,true,8,JSON_THROW_ON_ERROR);ksort($files,SORT_STRING);
    hpmInstallNeed(($meta['state']??null)==='installed_shadow_only'&&($meta['bundle']??null)===$prior
        &&count($files)===5&&array_keys($files)===array_keys($meta['files']??[])
        &&hash_equals($prior,hash('sha256',implode(' ',array_values($meta['files'])))),'expand_predecessor');
    $hashes=$new=$old=[];
    foreach($files as $name=>$item){
        hpmInstallNeed(is_array($item)&&count($item)===2,'expand_manifest');
        [$sha,$encoded]=$item;$path=$root.'/'.$name;$bytes=base64_decode($encoded,true);
        hpmInstallNeed(is_string($bytes)&&strlen($bytes)<=262144&&hash_equals($sha,hash('sha256',$bytes))
            &&realpath($path)===$path&&!is_link($path)&&is_file($path)&&(fileperms($path)&077)===0
            &&hash_file('sha256',$path)===$meta['files'][$name],'expand_payload');
        $hashes[$name]=$sha;
        if(in_array($name,$change,true)){
            hpmInstallNeed($sha!==$meta['files'][$name],'expand_expected_change');$new[$name]=$bytes;
            $old[$name]=file_get_contents($path);hpmInstallNeed(is_string($old[$name])&&hash('sha256',$old[$name])===$meta['files'][$name],'expand_old_changed');
        }else hpmInstallNeed($sha===$meta['files'][$name],'expand_extra_change');
    }
    hpmInstallNeed(count($new)===3&&hash_equals($bundle,hash('sha256',implode(' ',array_values($hashes)))),'expand_bundle');
    $make=static function(string $bytes)use($root):string{
        $tmp=tempnam($root,'.expand-');hpmInstallNeed(is_string($tmp)&&dirname($tmp)===$root,'expand_stage');
        hpmInstallNeed(file_put_contents($tmp,$bytes)===strlen($bytes)&&chmod($tmp,0600)&&hash_file('sha256',$tmp)===hash('sha256',$bytes),'expand_stage_write');return $tmp;
    };
    $staged=$backups=$replaced=[];$markTmp=null;
    try{
        foreach($new as $name=>$bytes){$staged[$name]=$make($bytes);$backups[$name]=$make($old[$name]);
            if(str_ends_with($name,'.php')){exec('/usr/bin/php -l '.escapeshellarg($staged[$name]).' 2>/dev/null',$out,$rc);hpmInstallNeed($rc===0,'expand_syntax');}}
        $markTmp=$make(json_encode(['bundle'=>$bundle,'files'=>$hashes,'state'=>'installed_shadow_only'],JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n");
        hpmInstallNeed(file_get_contents($marker)===$raw,'expand_marker_changed');
        foreach($meta['files'] as $name=>$sha)hpmInstallNeed(hash_file('sha256',$root.'/'.$name)===$sha,'expand_source_changed');
        try{
            foreach($staged as $name=>$tmp){hpmInstallNeed(rename($tmp,$root.'/'.$name),'expand_replace');$replaced[]=$name;}
            hpmInstallNeed(rename($markTmp,$marker),'expand_marker_replace');
        }catch(Throwable $e){foreach(array_reverse($replaced) as $name)hpmInstallNeed(rename($backups[$name],$root.'/'.$name),'expand_rollback_failed');throw $e;}
        foreach($hashes as $name=>$sha)hpmInstallNeed(hash_file('sha256',$root.'/'.$name)===$sha,'expand_readback');
        echo 'PRICE_MINIMA_VITRINE_EXPANDED '.$bundle."\n";
    }finally{foreach(array_merge($staged,$backups,[$markTmp]) as $tmp)if(is_string($tmp)&&is_file($tmp))unlink($tmp);}
}

/** An independent minima timer, never a collector, publisher or verifier cron.
 * Preserve every existing crontab byte; reject duplicate/conflicting entries. */
function hpmSchedulePlan(string $before,string $entry):string{
    hpmInstallNeed(strlen($before)<=1048576&&!str_contains($before,"\r")&&!str_contains($before,"\0"),'schedule_invalid_crontab');
    $seen=0;
    foreach(explode("\n",$before) as $line){
        if(!str_contains($line,'hotel-price-minima-v2'))continue;
        hpmInstallNeed($line===$entry,'schedule_conflicting_vitrine_entry');$seen++;
    }
    hpmInstallNeed($seen<=1,'schedule_duplicate_entry');
    if($seen===1)return $before;
    return $before.($before!==''&&!str_ends_with($before,"\n")?"\n":'').$entry."\n";
}
function hpmCronRead():string{
    $p=proc_open(['/usr/bin/env','LC_ALL=C','crontab','-l'],[['file','/dev/null','r'],['pipe','w'],['pipe','w']],$pipes);
    hpmInstallNeed(is_resource($p),'schedule_cron_read');
    $out=stream_get_contents($pipes[1],1048577);$err=stream_get_contents($pipes[2],10000);
    fclose($pipes[1]);fclose($pipes[2]);$code=proc_close($p);
    if($code===1&&is_string($err)&&preg_match('/\Ano crontab for [^\r\n]+\s*\z/D',$err)===1)return '';
    hpmInstallNeed($code===0&&is_string($out)&&strlen($out)<=1048576,'schedule_cron_read');return $out;
}
function hpmSchedule(array $files,string $bundle):void{
    $root='/var/www/anytoour/data/hotel-price-minima-v2';$marker=$root.'/.installed.json';
    hpmInstallNeed(PHP_SAPI==='cli'&&realpath($root)===$root&&!is_link($root)&&(fileperms($root)&077)===0
        &&realpath($marker)===$marker&&!is_link($marker)&&is_file($marker)&&(fileperms($marker)&077)===0,'schedule_root');
    $meta=json_decode(file_get_contents($marker),true,8,JSON_THROW_ON_ERROR);
    ksort($files,SORT_STRING);
    hpmInstallNeed(($meta['state']??null)==='installed_shadow_only'&&($meta['bundle']??null)===$bundle
        &&array_keys($meta['files']??[])===array_keys($files)&&count($files)===5
        &&hash_equals($bundle,hash('sha256',implode(' ',array_values($meta['files'])))),'schedule_package');
    foreach($files as $name=>$item){
        hpmInstallNeed(is_array($item)&&count($item)===2&&$item[0]===$meta['files'][$name],'schedule_manifest');
        $file=$root.'/'.$name;
        hpmInstallNeed(realpath($file)===$file&&!is_link($file)&&is_file($file)&&(fileperms($file)&077)===0
            &&hash_file('sha256',$file)===$item[0],'schedule_installed_file');
    }
    $roster=json_decode(file_get_contents($root.'/hotel-price-minima-roster-v2.json'),true,8,JSON_THROW_ON_ERROR);
    hpmInstallNeed(count($roster['all']??[])===1589&&count(array_unique($roster['all']))===1589,'schedule_full_roster_required');
    $dbFile='/var/www/anytoour/data/www/anytoour.ru/data/db-v1.php';
    hpmInstallNeed(realpath($dbFile)===$dbFile&&!is_link($dbFile)&&is_file($dbFile),'schedule_db_path');require_once $dbFile;
    $db=v2_data_db();$ready=$db->query("SELECT v.expected_hotels,v.offered,v.state FROM hotel_price_minima_head_v2 h JOIN hotel_price_minima_versions_v2 v ON h.generation_sha256=v.generation_sha256 WHERE h.singleton=1")->fetch(PDO::FETCH_ASSOC);
    hpmInstallNeed(is_array($ready)&&$ready['state']==='ready'&&(int)$ready['expected_hotels']===1589&&(int)$ready['offered']>0
        &&(int)$db->query('SELECT COUNT(*) FROM hotel_price_minima_current_v2')->fetchColumn()===1589,'schedule_full_shadow_required');
    foreach(['/usr/bin/flock','/usr/bin/timeout','/usr/bin/php','/bin/sh'] as $exe)hpmInstallNeed(is_executable($exe),'schedule_executable');
    // Never call a second heavy calculation while a previous one runs. Redirect
    // only inside the lock, so a busy tick cannot erase the last receipt.
    $entry="*/5 * * * * umask 077; /usr/bin/flock -n -E 0 $root/.refresh.lock /bin/sh -c 'exec /usr/bin/timeout --kill-after=5 600 /usr/bin/php $root/hotel-price-minima-shadow-v2.php --shadow all >> $root/refresh.log 2>&1'";
    $before=hpmCronRead();$after=hpmSchedulePlan($before,$entry);
    if($before!==$after){
        umask(0077);$tmp=tempnam($root,'.cron-');hpmInstallNeed(is_string($tmp)&&dirname($tmp)===$root,'schedule_stage');
        try{
            hpmInstallNeed(file_put_contents($tmp,$after)===strlen($after)&&chmod($tmp,0600)&&hpmCronRead()===$before,'schedule_cron_changed');
            $process=proc_open(['crontab',$tmp],[['file','/dev/null','r'],['file','/dev/null','w'],['file','/dev/null','w']],$pipes);
            hpmInstallNeed(is_resource($process)&&proc_close($process)===0&&hpmCronRead()===$after,'schedule_install_unverified');
        }finally{if(is_file($tmp))unlink($tmp);}
    }
    echo 'PRICE_MINIMA_VITRINE_SCHEDULED '.$bundle."\n";
}
