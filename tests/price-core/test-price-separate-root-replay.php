<?php
declare(strict_types=1);
// Create a fixture export for the actual pinned 1000-row roster, and compare
// the standalone CLI in a separate process without access to the MAX tree.
if(PHP_SAPI!=='cli'||count($argv)!==4)throw new RuntimeException('fixture_arguments');
[$self,$package,$ops,$data]=$argv;
$core=$package.'/observation';
require_once $core.'/monitor-price-observation-core.php';
$source=file_get_contents($ops.'/test-price-core-extracted.php');
$a=strpos($source,'const FIXTURE_NOW=');$b=strpos($source,'function reader_fixture(',$a);
if($a===false||$b===false||$b<=$a)throw new RuntimeException('fixture_source_changed');
eval(substr($source,$a,$b-$a));
$rows=json_decode(gzdecode(file_get_contents($core.'/roster.json.gz')),true,64,JSON_THROW_ON_ERROR)['rows'];
$responses=[];
$reader=static function(string $url)use(&$responses):string{
    return $responses[$url]=json_encode(fixture_payload($url,24),JSON_THROW_ON_ERROR);
};
$expected=price_core_scan($rows,$reader,FIXTURE_NOW);
check_core(count($expected['fresh'])===1000&&count($responses)===40,'real roster identity, synthetic export');
if(!mkdir($data,0700)||realpath($data)!==$data)throw new RuntimeException('fixture_data_root');
$export=$data.'/export.json';$journal=$data.'/journal.jsonl';
file_put_contents($export,json_encode(['format'=>'anytour-price-saved-export-replay-v1','as_of'=>FIXTURE_NOW,'responses'=>$responses],JSON_THROW_ON_ERROR));
file_put_contents($journal,"{\"fixture\":\"unchanged\",\"pending\":null}\n");
$before=hash_file('sha256',$journal);$inode=fileinode($journal);$sha=hash_file('sha256',$export);
$deny='curl_init,curl_exec,curl_multi_init,fsockopen,pfsockopen,stream_socket_client,exec,system,shell_exec,proc_open,popen,passthru,file_put_contents,fopen,unlink,rename,copy,mkdir,rmdir,chmod,touch';
function run_replay(string $core,string $data,string $path,string $digest,string $deny):array {
    $cmd=[PHP_BINARY,'-d','allow_url_fopen=0','-d','disable_functions='.$deny,'-d','open_basedir='.$core.PATH_SEPARATOR.$data,
        $core.'/price-observation-cli-v1.php','--replay',$path,$digest];
    $p=proc_open($cmd,[['pipe','r'],['pipe','w'],['pipe','w']],$pipes,$data,null,['bypass_shell'=>true]);
    fclose($pipes[0]);$out=stream_get_contents($pipes[1]);fclose($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[2]);return [proc_close($p),$out,$err];
}
[$exit,$out,$err]=run_replay($core,$data,$export,$sha,$deny);
if($exit!==0)throw new RuntimeException('standalone replay failed: '.$err);
$actual=json_decode($out,true,64,JSON_THROW_ON_ERROR);
check_core($actual['fresh']===$expected['fresh']&&$actual['deferred']===$expected['deferred']&&$actual['scanned']===1000,
    'independent package reproduces every roster result');
check_core($actual['saved_export_reads']===40&&$actual['publication_authorized']===false&&$actual['post_writes']===0&&$actual['feed_writes']===0,
    'no writer authority or extra reads');
[$exit,$out,$err]=run_replay($core,$data,$export,str_repeat('0',64),$deny);
check_core($exit===2&&$out===''&&str_contains($err,'saved_export_digest_changed'),'modified export rejected');
symlink($export,$data.'/alias.json');
[$exit,$out,$err]=run_replay($core,$data,$data.'/alias.json',$sha,$deny);
check_core($exit===2&&$out===''&&str_contains($err,'noncanonical_input'),'symlink rejected');
check_core(hash_file('sha256',$journal)===$before&&fileinode($journal)===$inode&&hash_file('sha256',$export)===$sha,'shared data and journal untouched');
echo 'PRICE_SEPARATE_ROOT_REPLAY_OK checks='.$checks.' roster=1000 saved_export_reads=40 provider_calls=0 production_writes=0'.PHP_EOL;
