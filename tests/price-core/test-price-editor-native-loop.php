<?php
declare(strict_types=1);
// Actual extracted editor loop on native disposable MySQL and pinned APP code.
// Inject only provider transport; no production config, main or publisher loaded.
if(PHP_SAPI!=='cli'||count($argv)!==4||function_exists('curl_init')||ini_get('allow_url_fopen')!=='0')
    throw new RuntimeException('fixture_only');
[$self,$original,$ops,$app]=$argv;
$dsn=getenv('CHANNEL_POST_TEST_MYSQL_DSN');
if($dsn!=='mysql:host=127.0.0.1;port=3306;dbname=channel_post_registry_test;charset=utf8mb4'
    ||getenv('CHANNEL_POST_TEST_MYSQL_USER')!=='root'||getenv('CHANNEL_POST_TEST_MYSQL_PASSWORD')!=='post-context-test-only'
    ||realpath($app)!==$app||!is_file($app.'/services/ChannelPostRegistryService.php')
    ||ini_get('open_basedir')!==$app)throw new RuntimeException('isolated_native_editor_required');
foreach(['CONVERSATION_DB_HOST'=>'127.0.0.1','CONVERSATION_DB_NAME'=>'channel_post_registry_test',
    'CONVERSATION_DB_USER'=>'root','CONVERSATION_DB_PASS'=>'post-context-test-only'] as $key=>$value){
    if(defined($key))throw new RuntimeException('unexpected_configuration');
    define($key,$value);
}
$source=file_get_contents($original);
if(!is_string($source)||sha1('blob '.strlen($source)."\0".$source)!=='3aeac9c161d7add29a7a1c488b6dab1c7cfa5b56')
    throw new RuntimeException('reference_editor_changed');
require_once $ops.'/monitor-price-hook-contract.php';
foreach(['ChannelPostRuntime.php','ChannelPostAdminService.php','ChannelPostEntryService.php',
    'MaxTransport.php','ChannelPostButtonTransport.php'] as $file)require_once $app.'/services/'.$file;
$pdo=ConversationDb::connection();
if($pdo->query('SELECT DATABASE()')->fetchColumn()!=='channel_post_registry_test'
    ||(int)$pdo->query("SELECT COUNT(*) FROM projects WHERE (id=1 AND project_key='anytour') OR (id=95001 AND project_key='post_recovery_test')")->fetchColumn()!==2)
    throw new RuntimeException('native_fixture_missing');
$peerPdo=new PDO($dsn,'root','post-context-test-only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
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
$registry=new ChannelPostRegistryService($pdo);
$peer=new ChannelPostRegistryService($peerPdo);
$pdo->exec("INSERT INTO conversation_sources (id,project_id,source_key,display_name,channel,is_active,handling_mode) VALUES
    (95201,1,'price_caption_max','Caption fixture MAX','max',1,'manager'),
    (95202,1,'price_caption_tg','Caption fixture TG','telegram',1,'manager')");
$configs=[
    'max'=>['bot_key'=>'id9704048781_1_bot','channel_id'=>'-98765432102','source_key'=>'price_caption_max','bot_url'=>'https://max.ru/id9704048781_1_bot'],
    'telegram'=>['bot_key'=>'anyru_bot','channel_id'=>'-100987654322','source_key'=>'price_caption_tg','bot_url'=>'https://t.me/anyru_bot']
];
ProjectConfig::resetForTests(['id'=>'anytour','channel_posts'=>$configs]);
$nativeChannels=[];
foreach($configs as $platform=>$cfg){
    $config=['project_key'=>'anytour','platform'=>$platform,'display_name'=>'PRICE caption fixture','button_text'=>LABEL]+$cfg;
    $registry->configureChannel($config);
    $nativeChannels[$platform]=$registry->configureChannel($config+['is_enabled'=>true,'expected_version'=>1]);
    check_write((int)$nativeChannels[$platform]['config_version']===2&&ChannelPostRuntime::identity($platform)['bot_key']===$cfg['bot_key'],
        $platform.' isolated channel identity');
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
    global $price,$payload,$text,$priorGate,$registry,$peer,$configs,$nativeChannels,$app;
    static $serial=0;$serial++;
    $cfg=$configs[$platform];$bot=$cfg['bot_key'];$channel=$cfg['channel_id'];$c=$nativeChannels[$platform];
    $mid=$platform==='max'?'PriceCaptionFixture'.$serial:(string)(99300+$serial);
    $url=($platform==='max'?'https://max.ru/c/'.$channel.'/':'https://t.me/any_toour/').$mid;
    $native=$platform==='max'?['recipient'=>['chat_id'=>$channel,'chat_type'=>'channel'],'timestamp'=>(time()-100)*1000,'url'=>$url,
        'body'=>['mid'=>$mid,'text'=>'old fixture caption','markup'=>[],'attachments'=>[
            ['type'=>'image','payload'=>['photo_id'=>'901','token'=>'fixture-only']]]]]
        :['message_id'=>(int)$mid,'date'=>time()-100,'chat'=>['id'=>$channel,'type'=>'channel','username'=>'any_toour'],
            'caption'=>'old fixture caption','photo'=>[['file_id'=>'fixture','file_unique_id'=>'stable','width'=>800,'height'=>600]]];
    $normalize=static fn(array $m)=>$platform==='max'?ChannelPostIncomingAdapter::maxSnapshot($m):ChannelPostIncomingAdapter::telegramSnapshot($m);
    $snap=$normalize($native);need(is_array($snap),'fixture_snapshot_invalid');
    $snap['content_hash']=ChannelPostIncomingAdapter::contentFingerprint($snap,'',$cfg['bot_url']);
    $snap['metadata']['source_event_id']='caption-native-baseline-'.$platform.'-'.$serial;
    $snap['metadata']['source_revision_ms']=(string)((time()-100)*1000);
    $first=$registry->registerPublication('anytour',$platform,$bot,$channel,$mid,$snap);
    need(is_array($first),'fixture_registry_failed');
    $id=$first['publication_id'];$version=$first['version_id'];$token=$first['start_payload'];
    $link=ChannelPostButtonTransport::buttonUrl($first);$buttonWrites=0;$violations=0;
    // Actual worker/registry and CAS, provider replies only are synthetic.
    $buttonRequest=static function(string $p,string $method,string $path,array $query,?array $body)
        use($platform,$bot,$channel,$mid,$registry,$peer,$id,&$native,&$buttonWrites,&$violations):array{
        $bad=static function()use(&$violations):array{$violations++;return ['http'=>0,'transport_error'=>true];};
        if($p!==$platform)return $bad();
        if($p==='max'){
            $identity=['is_bot'=>true,'username'=>$bot,'user_id'=>7001];
            if($method==='GET'){
                if($path==='/me')$data=$identity;
                elseif($path==='/chats/'.$channel.'/members/me')$data=$identity+['is_admin'=>true,'permissions'=>['read_all_messages','edit']];
                elseif($path==='/messages/'.rawurlencode($mid))$data=$native;
                else return $bad();
                return ['http'=>200,'data'=>$data];
            }
            if($method!=='PUT'||$path!=='/messages'||($query['message_id']??null)!==$mid||!is_array($body['attachments']??null))return $bad();
        }else{
            if($method!=='POST')return $bad();
            $identity=['id'=>7002,'is_bot'=>true,'username'=>$bot];
            if($path==='getMe')$data=$identity;
            elseif($path==='getChatMember')$data=['user'=>$identity,'status'=>'administrator','can_edit_messages'=>true];
            elseif($path!=='editMessageReplyMarkup')return $bad();
            if($path!=='editMessageReplyMarkup')return ['http'=>200,'data'=>['ok'=>true,'result'=>$data]];
            if((string)($body['chat_id']??'')!==$channel||(string)($body['message_id']??'')!==$mid||!is_array($body['reply_markup']??null))return $bad();
        }
        $active=$registry->publication($id);
        if(!is_array($active)||$active['state']!=='write_started'||$active['write_attempts']!==1
            ||$peer->markExternalWriteStarted($id,$active['version_id'],(string)$active['claim_token']))return $bad();
        $buttonWrites++;
        if($p==='max'){
            $keyboard=end($body['attachments']);
            if(($keyboard['type']??null)!=='inline_keyboard')return $bad();
            $native['body']['attachments']=[$native['body']['attachments'][0],$keyboard];
            return ['http'=>200,'data'=>['success'=>true]];
        }
        $native['reply_markup']=$body['reply_markup'];$native['edit_date']=time()-100;
        return ['http'=>200,'data'=>['ok'=>true,'result'=>$native]];
    };
    $automation=new ChannelPostAutomationService($registry,new ChannelPostButtonTransport($buttonRequest));
    $initial=$automation->processPublication('anytour',$platform,$bot,$id,$version);
    $p=$registry->publication($id);
    need($initial['state']==='sent'&&$p['state']==='sent'&&$buttonWrites===1&&$violations===0
        &&ChannelPostIncomingAdapter::containsOnlyButton($normalize($native),$link,LABEL),'fixture_initial_native_confirmation_failed');
    $snap=$p['snapshot'];
    $plan=['platform'=>$platform,'key'=>'fixture','logical_id'=>'fixture','message_id'=>$mid,'publication_id'=>$id,
        'old_version_id'=>$version,'token'=>$token,'post_url'=>$url,'photo_signature'=>photoSignature($snap),
        'text'=>$text,'update_text'=>true,'monitor_price'=>$price,'price_link'=>monitorEditorPriceLink($text,$platform,$link)];
    $planKey=$platform.':fixture';$plans=[$planKey=>$plan];$targets=[$platform=>['bot'=>$bot,'channel'=>$channel,'source'=>$cfg['source_key']]];
    $channels=[$platform=>$c];$localPayload=$payload;
    if($mode==='expired')$localPayload['monitor_snapshot']['item']['offers'][0]['expiresAt']=gmdate('c',time()-1);
    if($mode==='changed_version'){
        $changed=$snap;$changed['text']='concurrent APP successor';
        $changed['metadata']['source_event_id']='caption-concurrent-'.$platform.'-'.$serial;
        $changed['metadata']['source_revision_ms']=(string)(time()*1000);
        $changed['content_hash']=ChannelPostIncomingAdapter::contentFingerprint($changed,'',$cfg['bot_url']);
        $successor=$peer->registerPublication('anytour',$platform,$bot,$channel,$mid,$changed);
        need(is_array($successor)&&$successor['version_id']!==$version,'fixture_concurrent_version_failed');
    }
    $journalPath=tempnam($app.'/tests/mysql','caption-journal-');
    need(is_string($journalPath)&&str_starts_with($journalPath,$app.'/tests/mysql/'),'fixture_temp_path');
    $lock=fopen($journalPath,'c+');need(is_resource($lock)&&flock($lock,LOCK_EX|LOCK_NB),'fixture_lock_failed');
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
        return ChannelPostEntryService::resolve($p,$mode==='wrong_entry'?'p_'.str_repeat('Z',24):$t,$r);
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
        'button_writes'=>$buttonWrites,'violations'=>$violations,'previous_version'=>$version,'current'=>$registry->publication($id),
        'peer_current'=>$peer->publication($id),'old'=>$registry->versionForPublication($id,$version)];
    flock($lock,LOCK_UN);fclose($lock);unlink($journalPath);return $result;
}
foreach(['max','telegram'] as $platform){
    $r=exercise('normal',$platform);
    check_write($r['error']===null&&$r['writes']===1&&$r['intent']&&$r['state']==='confirmed'
        &&$r['receipt']['price_link_verified']===true&&$r['receipt']['existing_message_reused']===true
        &&$r['receipt']['body_photo_button_verified']===true&&$r['current']['version_id']!==$r['previous_version']
        &&$r['current']['version_id']===$r['peer_current']['version_id']&&$r['old']['snapshot']['text']==='old fixture caption'
        &&$r['button_writes']===1&&$r['violations']===0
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
echo 'PRICE_NATIVE_EDITOR_LOOP_OK checks='.$checks.' provider_network_calls=0 production_writes=0'.PHP_EOL;
