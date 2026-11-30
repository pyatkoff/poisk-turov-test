<?php
declare(strict_types=1);
// Actual extracted editor loop, real native normalization and link helpers,
// recording registry and transport only. Never load the editor's main.
if(PHP_SAPI!=='cli'||count($argv)!==4||function_exists('curl_init')||ini_get('allow_url_fopen')!=='0')
    throw new RuntimeException('fixture_only');
[$self,$original,$ops,$app]=$argv;
$source=file_get_contents($original);
if(!is_string($source)||sha1('blob '.strlen($source)."\0".$source)!=='3aeac9c161d7add29a7a1c488b6dab1c7cfa5b56')
    throw new RuntimeException('reference_editor_changed');
require_once $ops.'/monitor-price-hook-contract.php';
require_once $app.'/services/ChannelPostButtonTransport.php';
function section(string $source,string $begin,string $end):string {
    $a=strpos($source,$begin);$b=$a===false?false:strpos($source,$end,$a);
    if($a===false||$b===false||$b<=$a)throw new RuntimeException('source_boundary_missing');
    return substr($source,$a,$b-$a);
}
eval(section($source,'function need(', 'function tg('));
eval(section($source,'function photoSignature(', '/** Independently re-read'));
require_once $ops.'/monitor-price-editor-write-v1.php';
define('APPROVED_UPDATE_TOURVISOR_ID',12345);
const LABEL='✈️ Узнать стоимость тура';
$checks=0;
function check_write(bool $ok,string $name):void {
    global $checks;if(!$ok)throw new RuntimeException('FAIL '.$name);
    $checks++;echo 'PASS '.$name.PHP_EOL;
}
// No real DB classes are loaded here. Native shared-registry behavior has
// its own companion #1812. These doubles record exact boundary arguments.
final class ChannelPostRegistryService {
    public array $posts=[];
    public array $calls=[];
    public function publication(int $id):?array{return $this->posts[$id]??null;}
    public function registerPublication(string $project,string $platform,string $bot,string $channel,string $mid,array $snap):?array {
        foreach($this->posts as $id=>$p)if($p['project_key']===$project&&$p['platform']===$platform&&$p['bot_key']===$bot
            &&$p['channel_id']===$channel&&$p['external_message_id']===$mid){
            $this->calls[]=['register',$id];
            $p['version_id']+=100;$p['snapshot']=$snap;$p['state']='pending';return $this->posts[$id]=$p;
        }
        return null;
    }
    public function registerProviderObservation(...$args):?array {throw new RuntimeException('unexpected_provider_observation');}
}
final class ChannelPostAutomationService {
    public function __construct(private ChannelPostRegistryService $registry){}
    public function processPublication(string $project,string $platform,string $bot,int $id,int $version):array {
        $p=$this->registry->publication($id);
        need($p['project_key']===$project&&$p['platform']===$platform&&$p['bot_key']===$bot&&$p['version_id']===$version,'unexpected_worker_identity');
        need(ChannelPostIncomingAdapter::containsOnlyButton($p['snapshot'],ChannelPostButtonTransport::buttonUrl($p),LABEL),'unexpected_worker_button');
        $this->registry->calls[]=['confirm',$id];
        $this->registry->posts[$id]['state']='sent';return ['state'=>'sent'];
    }
}
$now=time();$day=gmdate('Y-m-d',$now+86400);
$offer=['recordId'=>hash('sha256','fixture-caption-record'),'tourvisorHotelId'=>APPROVED_UPDATE_TOURVISOR_ID,
    'departureId'=>1,'adults'=>2,'childrenCount'=>0,'currency'=>'RUB','nights'=>7,'tourId'=>'fixture',
    'roomType'=>'Standard','mealId'=>3,'departureDate'=>$day,'price'=>90000,
    'currentPriceVerified'=>false,'fullPackagePriceVerified'=>false,'availabilityVerified'=>false,'fuelIncluded'=>null,
    'source'=>'scheduled_monitor','priceKind'=>'listing_observation','ageSecondsAtExport'=>3600,'expiresAt'=>gmdate('c',$now+600)];
$snapshot=['format'=>'anytour-hotel-monitor-prices-v1','identityNamespace'=>'tourvisor','source'=>'scheduled_monitor',
    'observationWindowHours'=>24,'supplierRequests'=>0,'writes'=>0,
    'timeBasis'=>'database-relative; stored observation timezone is not asserted','generatedAt'=>gmdate('c',$now),
    'scope'=>['tourvisorHotelIds'=>[APPROVED_UPDATE_TOURVISOR_ID],'departureId'=>1,'adults'=>2,'childrenCount'=>0,
        'currency'=>'RUB','nightsFrom'=>5,'nightsTo'=>14,'dateFrom'=>$day,'dateTo'=>$day],
    'item'=>['tourvisorHotelId'=>APPROVED_UPDATE_TOURVISOR_ID,'state'=>'observed','offers'=>[$offer]],
    'sourceUrl'=>'https://anytoour.ru/data/hotel-monitor-prices-read-v1.php'];
$price=monitor_price_observation($snapshot,APPROVED_UPDATE_TOURVISOR_ID,$now);
$template="✈️ Туры в Fixture Hotel\n\n💰 [Минимальная актуальная цена тура — подтвердить перед выпуском]\n[Город вылета · даты · ночи · состав туристов · номер · питание · время проверки]\n\n✈️ Узнать стоимость тура";
$text=monitor_hook_draft($template,$price);
$payload=['operation'=>monitor_price_operation($price),'button_text'=>LABEL,'monitor_snapshot'=>$snapshot];
$originalLoop=section($source,'    foreach($plans as $key=>$plan){',"    \$out['ok']=true;\$out['new_posts_created']");
$expected=$originalLoop;
$expected=str_replace("MaxTransport::request('https://platform-api2.max.ru',MAX_SEARCH_TOKEN,'PUT','/messages',['message_id'=>\$plan['message_id']],['text'=>\$html,'format'=>'html'],null)","\$maxWrite(\$plan['message_id'],\$html)",$expected,$maxCount);
$expected=str_replace('$response=tg($method,$body)','$response=$telegramWrite($method,$body)',$expected,$tgCount);
$expected=str_replace("readMax(\$plan['message_id'])","\$maxRead(\$plan['message_id'])",$expected,$readCount);
$expected=str_replace('ChannelPostEntryService::resolve($platform,$plan[\'token\'],$registry)','$resolveEntry($platform,$plan[\'token\'],$registry)',$expected,$entryCount);
$boundary=file_get_contents($ops.'/monitor-price-editor-write-v1.php');
check_write($maxCount===1&&$tgCount===1&&$readCount===3&&$entryCount===1&&str_ends_with($boundary,$expected."}\n"),
    'only four explicit IO bindings changed; entire original loop retained');
$priorGate=section($source,'    foreach($state[\'configs\'] as $r)',"\n    \$registry=new ChannelPostRegistryService");
function exercise(string $mode,string $platform):array {
    global $price,$payload,$text,$priorGate;
    $registry=new ChannelPostRegistryService();$automation=new ChannelPostAutomationService($registry);
    $bot=$platform==='max'?'id9704048781_1_bot':'anyru_bot';$channel=$platform==='max'?'-98765432101':'-100987654321';
    $mid=$platform==='max'?'PriceFixtureMid':'99999';$url=($platform==='max'?'https://max.ru/c/'.$channel.'/':'https://t.me/any_toour/').$mid;
    $base=($platform==='max'?'https://max.ru/':'https://t.me/').$bot;
    $token='p_'.str_repeat('a',24);$link=$base.'?start='.$token;$id=77;$version=11;
    $c=['bot_url'=>$base,'config_version'=>2,'button_text'=>LABEL];
    $native=$platform==='max'?['recipient'=>['chat_id'=>$channel,'chat_type'=>'channel'],'timestamp'=>time()*1000,'url'=>$url,
        'body'=>['mid'=>$mid,'text'=>'old fixture caption','markup'=>[],'attachments'=>[
            ['type'=>'image','payload'=>['photo_id'=>'901','token'=>'fixture-only']],
            ['type'=>'inline_keyboard','payload'=>['buttons'=>[[['type'=>'link','text'=>LABEL,'url'=>$link]]]]]]]]
        :['message_id'=>(int)$mid,'date'=>time()-100,'chat'=>['id'=>$channel,'type'=>'channel','username'=>'any_toour'],
            'caption'=>'old fixture caption','photo'=>[['file_id'=>'fixture','file_unique_id'=>'stable','width'=>800,'height'=>600]],
            'reply_markup'=>['inline_keyboard'=>[[['text'=>LABEL,'url'=>$link]]]]];
    $normalize=static fn(array $m)=>$platform==='max'?ChannelPostIncomingAdapter::maxSnapshot($m):ChannelPostIncomingAdapter::telegramSnapshot($m);
    $snap=$normalize($native);need(is_array($snap),'fixture_snapshot_invalid');
    $p=['publication_id'=>$id,'version_id'=>$version,'project_key'=>'anytour','platform'=>$platform,'channel_id'=>$channel,
        'bot_key'=>$bot,'external_message_id'=>$mid,'start_payload'=>$token,'source_key'=>'fixture-source','state'=>'sent','channel'=>$c,'snapshot'=>$snap];
    $registry->posts[$id]=$p;
    $plan=['platform'=>$platform,'key'=>'fixture','logical_id'=>'fixture','message_id'=>$mid,'publication_id'=>$id,
        'old_version_id'=>$version,'token'=>$token,'post_url'=>$url,'photo_signature'=>photoSignature($snap),
        'text'=>$text,'update_text'=>true,'monitor_price'=>$price,'price_link'=>monitorEditorPriceLink($text,$platform,$link)];
    $planKey=$platform.':fixture';$plans=[$planKey=>$plan];$targets=[$platform=>['bot'=>$bot,'channel'=>$channel,'source'=>'fixture-source']];
    $channels=[$platform=>$c];$localPayload=$payload;
    if($mode==='expired')$localPayload['monitor_snapshot']['item']['offers'][0]['expiresAt']=gmdate('c',time()-1);
    if($mode==='changed_version')$registry->posts[$id]['version_id']++;
    $lock=tmpfile();need(is_resource($lock)&&flock($lock,LOCK_EX|LOCK_NB),'fixture_lock_failed');
    $state=['configs'=>[],'posts'=>[]];$out=['posts'=>[],'content_edit_attempts'=>0,'post_write_attempts'=>0,
        'button_only_edit_attempts'=>0,'price_block_updates'=>0];
    $writes=0;$reads=0;$journalChecked=false;
    $checkJournal=static function()use($lock,$planKey,&$journalChecked):void{
        rewind($lock);$lines=explode("\n",rtrim(stream_get_contents($lock),"\n"));$last=json_decode(end($lines),true,64,JSON_THROW_ON_ERROR);
        need(($last['posts'][$planKey]['state']??null)==='edit_started','write_without_durable_intent');
        $journalChecked=true;
    };
    $maxWrite=static function(string $actualMid,string $html)use($platform,$mid,$plan,$mode,$checkJournal,&$writes,&$native):array|bool{
        need($platform==='max'&&$actualMid===$mid&&$html===$plan['price_link']['max_html'],'wrong_max_caption_request');
        $checkJournal();$writes++;
        $native['body']['text']=$plan['text'];$l=$plan['price_link'];
        $native['body']['markup']=[['type'=>'link','from'=>$l['offset'],'length'=>$l['length'],'url'=>$l['url']]];
        if($mode==='bad_link')$native['body']['markup'][0]['url']='https://example.invalid';
        if($mode==='bad_photo')$native['body']['attachments'][0]['payload']['photo_id']='902';
        return $mode==='lost' ? false : ['success'=>true];
    };
    $tgWrite=static function(string $method,array $body)use($platform,$mid,$channel,$plan,$mode,$checkJournal,&$writes,&$native):array{
        need($platform==='telegram'&&$method==='editMessageCaption'&&$body['message_id']===$mid&&$body['chat_id']===$channel
            &&$body['caption']===$plan['text']&&json_decode($body['caption_entities'],true)===$plan['price_link']['telegram_entities'],
            'wrong_tg_caption_request');
        $checkJournal();$writes++;
        if($mode==='lost')return ['http'=>0,'data'=>[]];
        $native['caption']=$plan['text'];$native['caption_entities']=json_decode($body['caption_entities'],true);
        $native['reply_markup']=json_decode($body['reply_markup'],true);$native['edit_date']=time();
        if($mode==='bad_link')$native['caption_entities'][0]['url']='https://example.invalid';
        if($mode==='bad_photo')$native['photo'][0]['file_unique_id']='different-photo';
        return ['http'=>200,'data'=>['ok'=>true,'result'=>$native]];
    };
    $maxRead=static function(string $actualMid)use($platform,$mid,&$native,&$reads):array{
        need($platform==='max'&&$mid===$actualMid,'wrong_max_readback_identity');$reads++;return $native;
    };
    $resolve=static function(string $p,string $t,ChannelPostRegistryService $r)use($platform,$token,$id,$mode):?array{
        need($p===$platform&&$t===$token,'wrong_resolver_identity');
        return $mode==='wrong_entry'?null:$r->publication($id);
    };
    $call=static function()use($plans,$targets,$channels,$localPayload,$price,$registry,$automation,$lock,&$state,&$out,$tgWrite,$maxWrite,$maxRead,$resolve):void{
        monitor_price_editor_write_v1($plans,$targets,$channels,$localPayload,true,$price,$registry,$automation,$lock,$state,$out,
            $tgWrite,$maxWrite,$maxRead,$resolve);
    };
    $error=null;ob_start();try{$call();}catch(Throwable $e){$error=$e->getMessage();}finally{ob_end_clean();}
    $replayError=null;
    if($error!==null&&$writes>0){
        // Execute the real original caller's journal gate before considering a
        // retry, just as the original editor does. Never call the inner loop.
        try{eval($priorGate);}catch(Throwable $e){$replayError=$e->getMessage();}
    }
    $result=['error'=>$error,'writes'=>$writes,'reads'=>$reads,'intent'=>$journalChecked,'replay_error'=>$replayError,
        'state'=>$state['posts'][$planKey]['state']??null,'receipt'=>$state['posts'][$planKey]['receipt']??null,
        'registry_calls'=>$registry->calls,'current'=>$registry->posts[$id]];
    flock($lock,LOCK_UN);fclose($lock);return $result;
}
foreach(['max','telegram'] as $platform){
    $r=exercise('normal',$platform);
    check_write($r['error']===null&&$r['writes']===1&&$r['intent']&&$r['state']==='confirmed'
        &&$r['receipt']['price_link_verified']===true&&$r['receipt']['existing_message_reused']===true
        &&$r['receipt']['body_photo_button_verified']===true&&$r['current']['version_id']===111
        &&$r['receipt']['photo_signature']===($platform==='max'?'max:901':'telegram:stable')
        &&$r['current']['snapshot']['metadata']['monitor_price_record_id']===$price['record_id'],
        $platform.' actual caption request and confirmed receipt');
    foreach(['changed_version'=>'target_changed_before_edit','expired'=>'monitor_price_expired'] as $mode=>$error){
        $r=exercise($mode,$platform);
        check_write($r['error']===$error&&$r['writes']===0&&$r['state']===null,$platform.' rejects '.$mode.' before edit');
    }
    foreach(['bad_link','bad_photo','wrong_entry'] as $mode){
        $r=exercise($mode,$platform);
        check_write($r['error']!==null&&$r['writes']===1&&$r['intent']&&$r['state']!=='confirmed'
            &&$r['replay_error']==='prior_edit_outcome_unresolved',$platform.' blocks '.$mode.' and repeat edit');
    }
    $r=exercise('lost',$platform);
    if($platform==='max')check_write($r['error']===null&&$r['writes']===1&&$r['reads']>=2&&$r['state']==='confirmed',
        'MAX lost response confirmed only by native readback');
    else check_write($r['error']==='telegram_edit_not_confirmed_no_retry'&&$r['writes']===1&&$r['state']==='provider_response_recorded'
        &&$r['replay_error']==='prior_edit_outcome_unresolved','Telegram lost response remains unresolved');
}
echo 'PRICE_EDITOR_WRITE_BOUNDARY_OK checks='.$checks.' provider_network_calls=0 writes=0'.PHP_EOL;
