<?php
declare(strict_types=1);
require __DIR__.'/calendar-refresh.php';
function yes(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
function bad(callable $fn):void{try{$fn();}catch(Throwable $e){return;}throw new RuntimeException('unexpected_acceptance');}
$anchor='2026-12-28';$end='2027-12-27';
$w=annual_calendar_windows([$anchor,'2027-01-17','2027-01-18',$end,$end,'2027-12-28'],$anchor,$end);
yes(count($w)===18&&$w[0]===2&&$w[1]===1&&$w[17]===1&&array_sum($w)===4,'exact_windows');
yes(annual_calendar_windows([],$anchor,$end)===array_fill(0,18,0),'empty_hint');
bad(fn()=>annual_calendar_windows(['2027-02-31'],$anchor,$end));bad(fn()=>annual_calendar_windows(['date'=>'2027-01-01'],$anchor,$end));
$root=sys_get_temp_dir().'/annual-calendar-test-'.bin2hex(random_bytes(6));mkdir($root,0700);
try{$path=$root.'/calendar.json';$data=['schema'=>1,'windows'=>['1'=>$w]];
 annual_calendar_private_write($path,$data);yes(json_decode(file_get_contents($path),true)===$data&&(fileperms($path)&0777)===0600,'atomic');
 symlink($path,$root.'/link.json');bad(fn()=>annual_calendar_private_write($root.'/link.json',$data));
 echo "annual calendar windows and atomic hint: 6 checks passed\n";
}finally{foreach(glob($root.'/*')?:[] as $p)unlink($p);rmdir($root);}
