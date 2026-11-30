<?php
declare(strict_types=1);
// Independent observation-only CLI. No APP bootstrap, DB, editor, writer or journal.
// A successful run never authorizes a post update or a feed write.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
require_once __DIR__.'/monitor-price-observation-core.php';
function price_replay_need(bool $ok,string $reason):void {if(!$ok)throw new RuntimeException($reason);}
function price_replay_file(string $path,int $limit):string {
    price_replay_need($path!==''&&$path[0]==='/'&&!is_link($path)&&realpath($path)===$path&&is_file($path),'noncanonical_input');
    $size=filesize($path);price_replay_need(is_int($size)&&$size>0&&$size<=$limit,'input_size');
    $raw=file_get_contents($path,false,null,0,$limit+1);
    price_replay_need(is_string($raw)&&strlen($raw)===$size,'input_changed');return $raw;
}
function price_saved_export_url(string $url):bool {
    $p=parse_url($url);
    return is_array($p)&&($p['scheme']??null)==='https'&&($p['host']??null)==='anytoour.ru'
        &&($p['path']??null)==='/data/hotel-monitor-prices-read-v1.php'
        &&isset($p['query'])&&!isset($p['user'],$p['pass'])&&!isset($p['user'])&&!isset($p['pass'])
        &&!isset($p['port'])&&!isset($p['fragment']);
}
function price_saved_export_get(string $url):string {
    price_replay_need(price_saved_export_url($url),'saved_export_url_invalid');
    $raw='';$c=curl_init($url);price_replay_need($c!==false,'hook_http_read_failed');
    curl_setopt_array($c,[CURLOPT_HTTPGET=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT=>10,CURLOPT_TIMEOUT=>40,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_HTTPHEADER=>['Cache-Control: no-cache'],CURLOPT_WRITEFUNCTION=>static function($c,string $chunk)use(&$raw):int{
            if(strlen($raw)+strlen($chunk)>4000000)return 0;$raw.=$chunk;return strlen($chunk);}]);
    $ok=curl_exec($c);$http=curl_getinfo($c,CURLINFO_HTTP_CODE);curl_close($c);
    price_replay_need($ok===true&&$http===200,'hook_http_read_failed');return $raw;
}
function price_observation_cli(array $argv):array {
    $rows=json_decode(gzdecode(price_replay_file(__DIR__.'/roster.json.gz',4000000)),true,64,JSON_THROW_ON_ERROR)['rows'];
    price_replay_need(count($rows)===1000,'roster_scope_changed');
    $reads=0;$mode=$argv[1]??'';
    if($mode==='--replay'&&count($argv)===4){
        $bytes=price_replay_file($argv[2],64000000);
        price_replay_need(preg_match('/\A[a-f0-9]{64}\z/D',$argv[3])===1&&hash_equals($argv[3],hash('sha256',$bytes)),'saved_export_digest_changed');
        $input=json_decode($bytes,true,64,JSON_THROW_ON_ERROR);
        price_replay_need(($input['format']??null)==='anytour-price-saved-export-replay-v1'
            &&is_int($input['as_of']??null)&&$input['as_of']>0&&is_array($input['responses']??null),'saved_export_format');
        $now=$input['as_of'];$responses=$input['responses'];
        $reader=static function(string $url)use($responses,&$reads):string{
            $reads++;price_replay_need(price_saved_export_url($url)&&array_key_exists($url,$responses),'fixture_response_missing');
            $raw=$responses[$url];price_replay_need(is_string($raw)&&strlen($raw)<=4000000,'fixture_response_invalid');return $raw;
        };
    }elseif($mode==='--live-read-only'&&count($argv)===2){
        // Explicit opt-in only; this mode is not used in CI or scheduled here.
        $now=time();$reader=static function(string $url)use(&$reads):string{$reads++;return price_saved_export_get($url);};
    }else throw new RuntimeException('explicit_read_only_mode_required');
    $out=price_core_scan($rows,$reader,$now);
    $out['input_mode']=$mode==='--replay'?'archived_export':'saved_export_get';
    $out['saved_export_reads']=$reads;$out['publication_authorized']=false;
    $out['supplier_requests']=0;$out['post_writes']=0;$out['feed_writes']=0;
    foreach(get_included_files() as $f)price_replay_need(str_starts_with(realpath($f)?:'',__DIR__.'/'),'foreign_runtime_loaded');
    return $out;
}
try{echo json_encode(price_observation_cli($argv),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES).PHP_EOL;}
catch(Throwable $e){$reason=$e->getMessage();fwrite(STDERR,'PRICE_OBSERVATION_FAILED '.(preg_match('/\A[a-z0-9_]+\z/D',$reason)?$reason:'invalid_input').PHP_EOL);exit(2);}
