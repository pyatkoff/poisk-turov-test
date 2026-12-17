<?php
/** One transition only. Run over the existing bootstrap transport under the service account. */
declare(strict_types=1);

function price_require(bool $condition, string $reason): void {
    if (!$condition) throw new RuntimeException($reason);
}

function price_lock(string $path) {
    price_require(realpath($path)===$path && is_file($path),'missing_lock');
    $file=fopen($path,'rb');
    price_require($file && flock($file,LOCK_EX|LOCK_NB),'price_busy');
    clearstatcache(true,$path);
    price_require(fstat($file)['ino']===fileinode($path) && realpath($path)===$path,'lock_changed');
    return $file;
}

function price_idle($journal, string $receipt, int $now): void {
    $size=fstat($journal)['size'];
    $start=max(0,$size-4194304);
    price_require($size>0 && fseek($journal,$start)===0,'journal_size');
    $raw=stream_get_contents($journal,4194304);
    price_require(strlen($raw)===$size-$start && str_ends_with($raw,"\n"),'journal_incomplete');
    $offset=strrpos(substr($raw,0,-1),"\n");
    price_require(!$start || $offset!==false,'tail_missing');
    $state=json_decode(substr($raw,$offset===false?0:$offset+1),true,64,JSON_THROW_ON_ERROR);
    $cycle=$state['nightly_cycle']??[];
    $last=json_decode($receipt,true,32,JSON_THROW_ON_ERROR);
    $start=strtotime($last['started_at']??'');
    $finish=strtotime($last['finished_at']??'');
    $published=strtotime($cycle['finished_at']??'');
    price_require(($state['schema']??null)===1 && array_key_exists('pending',$state)
        && $state['pending']===null && ($state['feed_batch']??null)===null
        && in_array($cycle['state']??null,['completed','budget_exhausted'],true)
        && ($cycle['native_receipt_sha256']??null)===hash('sha256',$receipt)
        && $start && $finish>$start && $published>=$finish && $published<=$now
        && intdiv($now,900)===intdiv($start,900)+3 && $now%900>=300 && $now%900<720,
        'no_completed_price_window');
}

function price_install(array $files): void {
    umask(0077);
    $base='/var/www/anytoour/data';
    $data=$base.'/www/anytoour.ru/data';
    $dir=$base.'/hotel-price-monitor';
    $old=['top500-daily-collector-v1.php'=>'06ef459fd9fe4c5154bba9ebfe1449d4eb412728cde93dcde710303ecff96445',
          'hotel-price-timer-v1.php'=>'06ddac13158b3703d3c337b0fbba6d80facf75bf9f00d3d107ad25ddd3335d67'];
    price_require(array_keys($files)===array_keys($old),'unexpected_files');
    $timer=price_lock($dir.'/timer.lock');
    require_once $data.'/db-v1.php';
    $pdo=v2_data_db();
    price_require((int)$pdo->query("SELECT GET_LOCK('anytour_top500_monthly_v1',0)")->fetchColumn()===1,'collector_busy');
    $journal=price_lock($base.'/channel-post-operations/monitor-price-after-collection-v1.jsonl');
    price_idle($journal,file_get_contents($dir.'/last-collection.json'),time());
    price_require(hash_file('sha256',$data.'/monitor-price-hook.php')==='bed2899fc4443f226d335c257fb1ee9cd9a48f0cbc7576b4758dbcda390e8935','publisher_changed');
    price_require(realpath($dir)===$dir && (fileperms($dir)&077)===0,'private_dir_changed');
    $staged=[];
    try {
        foreach ($old as $name=>$expected) {
            $path=$data.'/'.$name;
            price_require(realpath($path)===$path && hash_file('sha256',$path)===$expected,'installed_version_changed');
            [$hash,$encoded]=$files[$name];
            $body=base64_decode($encoded,true);
            price_require($body!==false && hash('sha256',$body)===$hash,'invalid_payload');
            $temp=tempnam($dir,'stage-');
            price_require($temp && dirname($temp)===$dir,'stage_failed');
            $staged[$name]=$temp;
            price_require(file_put_contents($temp,$body)===strlen($body)
                && hash_file('sha256',$temp)===$hash && stat($temp)['dev']===stat($path)['dev'],'invalid_stage');
            exec('/usr/bin/php -l '.escapeshellarg($temp),$output,$code);
            price_require($code===0,'server_lint_failed');
        }
        require $staged['hotel-price-timer-v1.php'];
        $entry='*/15 * * * * /usr/bin/php '.$data.'/hotel-price-timer-v1.php --tick';
        $warm='2,17,32,47 * * * * /usr/bin/php '.$data.'/hotel-price-timer-v1.php --warm';
        $before=hotel_price_timer_crontab();
        price_require(hotel_price_timer_proposed_cron($before,$entry)===$before,'timer_not_registered');
        $after=hotel_price_timer_proposed_cron($before,$entry,$warm);
        price_require($before!==$after && hotel_price_timer_crontab()===$before,'unexpected_cron');
        price_idle($journal,file_get_contents($dir.'/last-collection.json'),time());
        // Retain both originals privately even if the SSH result is lost.
        // Never repeat a partially completed activation.
        $backup=$dir.'/before-'.hash('sha256',json_encode(array_column($files,0)));
        price_require(mkdir($backup,0700),'inspect_original_activation');
        foreach ($old as $name=>$digest) {
            price_require(copy($data.'/'.$name,$backup.'/'.$name)
                && hash_file('sha256',$backup.'/'.$name)===$digest,'backup_failed');
        }
        price_require(file_put_contents($backup.'/cron',$before)===strlen($before),'cron_backup_failed');
        foreach ($staged as $name=>$temp) {
            $path=$data.'/'.$name;
            price_require(hash_file('sha256',$path)===$old[$name] && rename($temp,$path)
                && hash_file('sha256',$path)===$files[$name][0],'activation_unverified');
        }
        hotel_price_timer_register($dir,$entry,$warm);
        price_require(hotel_price_timer_crontab()===$after,'registration_unverified');
        echo "PRICE_COLLECTOR_INSTALLED ",$files['top500-daily-collector-v1.php'][0]," ",$files['hotel-price-timer-v1.php'][0],"\n";
    } finally {
        foreach ($staged as $temp) if (is_file($temp)) unlink($temp);
    }
}
