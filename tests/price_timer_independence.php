<?php
// Offline test: the collector command must run when a separate writer holds a journal.
$root=sys_get_temp_dir().'/price-timer-test-'.bin2hex(random_bytes(6));
mkdir($root,0700);mkdir($root.'/hotel-price-monitor',0700);mkdir($root.'/channel-post-operations',0700);mkdir($root.'/data',0700);
$journal=fopen($root.'/channel-post-operations/monitor-price-after-collection-v1.jsonl','c+');flock($journal,LOCK_EX|LOCK_NB);
$now=time();file_put_contents($root.'/hotel-price-monitor/last-collection.json',json_encode(['started_at'=>gmdate('c',$now-7200),'finished_at'=>gmdate('c',$now-7000),'state'=>'collected']));
$src=file_get_contents($argv[1]);
$src=str_replace("\$data = '/var/www/anytoour/data/www/anytoour.ru/data';",'\$data = '.var_export($root.'/data',true).';',$src);
$src=str_replace('\\$data = ', '$data = ', $src);
$src=preg_replace('/    if \(__DIR__!==\$data.*unexpected_location.*\n/','',$src);
$src=str_replace('dirname($data,3)', 'dirname($data)', $src);
$src=str_replace('function hotel_price_timer_command(array $command): array','function hotel_price_timer_disabled_command(array $command): array',$src);
$src=preg_replace('/if \(realpath\(\$_SERVER\[.SCRIPT_FILENAME.\].*$/s','',$src);
$called=0;
function hotel_price_timer_command(array $command):array{global $called;++$called;if(!in_array('--budget=100',$command,true))throw new RuntimeException('budget');return [0,'TOP500_MONTHLY_DONE '.json_encode(['processed'=>100,'logical_processed'=>100,'observations_written'=>100,'failed'=>0,'partial'=>0,'fresh_targets'=>1,'pending_targets'=>0])."\n"];}
try{eval(substr($src,5));$rc=hotel_price_timer_main(['script','--tick']);$out=json_decode(file_get_contents($root.'/hotel-price-monitor/last-check.json'),true);if($rc!==0||$called!==1||$out['state']!=='collected')throw new RuntimeException('independence failed');echo "Due collector progressed with writer journal exclusively locked; exact original supplier budget preserved.\n";}finally{fclose($journal);foreach(glob($root.'/*/*') as $f)unlink($f);foreach(glob($root.'/*') as $d)rmdir($d);rmdir($root);}
