<?php declare(strict_types=1);
function need(bool $ok,string $why):void{if(!$ok)throw new RuntimeException($why);}
try {
 $app='/var/www/anytoour/data/www/app.anytoour.ru';need(realpath($app)===$app&&!is_link($app)&&chdir($app),'app_path');
 $out=[];$code=0;exec('GIT_OPTIONAL_LOCKS=0 git -c core.fsmonitor=false rev-parse HEAD 2>/dev/null',$out,$code);need($code===0&&implode("\n",$out)==='91e5739ca2d3cbd11612d6b99eb42352556184ca','app_head');
 $old=$app.'/services/HotelOfferFeed.php';need(realpath($old)===$old&&!is_link($old)&&hash_file('sha256',$old)==='13ec20b700077849adc46306d0ab38dbe3bb7a590354908699f5cdf31da39c00','old_renderer');require $old;
 $candidate=base64_decode('@RENDERER@',true);$helper=base64_decode('@HELPER@',true);$data=base64_decode('@DATA@',true);
 need(hash('sha256',$candidate)==='06eea0eb2d2951af3c11225832a6d2c37402fd251b59d1b418ee64245b2d4402'&&hash('sha256',$helper)==='7853678bf43c688cd39805f37d7d847eec86c2e656d0ac311d088fe3a9e2a517'&&hash('sha256',$data)==='f51fbfc3fd31cbd488498927b65a49e9fcfae09e4886863b134553097b351827','candidate_pin');
 // In-memory shadow only: rename class, omit redundant require (class already loaded), and replace only data I/O with the identical pinned bytes.
 $candidate=str_replace('final class HotelOfferFeed','final class ShadowHotelOfferFeed',$candidate,$n);need($n===1,'class_pin');$candidate=str_replace("require_once __DIR__.'/Max190FeedSupplement.php';",'',$candidate,$n);need($n===3,'helper_include');
 $p='        $p=__DIR__.\'/max190-feed-supplement.json\';self::need(realpath($p)===$p&&!is_link($p)&&is_file($p),\'path\');$raw=file_get_contents($p,false,null,0,262145);';
 $helper=str_replace($p,'        $raw=SHADOW_SUPPLEMENT_DATA;',$helper,$n);need($n===1,'data_io');
 define('SHADOW_SUPPLEMENT_DATA',$data);eval(substr($helper,5));eval(substr($candidate,5));need(!ShadowHotelOfferFeed::expandedEnabled(),'feature_off');
 $pins=['hotel-posts-telegram.xml'=>'59dda176feea4b2a0369d2d2dbb9788969f8221467193a208e7bc6bf9c116fc8','hotel-posts-max.xml'=>'276e6b5e73a791ee7278c24a260e2d5a3c36144ae3513eebb0d84282a3386f32','hotel-posts-all.xml'=>'f93a886c03b4c3988a7eff969de59bc1d35916cbbd9ce89b111214fa41473c2f'];
 $tg=HotelOfferFeed::snapshot(10,true);$mx=HotelOfferFeed::snapshot(10,false);need($tg['readyGeneration']===$mx['readyGeneration']&&$tg['maxRevision']===$mx['revision'],'snapshot_drift');$now=time();
 $rows=json_decode($data,true,16,JSON_THROW_ON_ERROR)['rows'];$extra=[];$removed=[738,4369,9228,13841,22771,33311,43537,47466,65249,66558,66561,103130,103222,109849,110555,112751,113788,126102,126756,128156];foreach($rows as $r)if(!in_array((int)$r['tourvisor_id'],$removed,true))$extra[$r['offer_id']]=$r;need(count($extra)===170,'expected_active_scope');$items=[];foreach($tg['items'] as $x)$items['max_'.$x['tourvisorHotelId']]=$x;
 function mapOffers(string $xml):array {$doc=new DOMDocument();need($doc->loadXML($xml,LIBXML_NONET|LIBXML_NOERROR|LIBXML_NOWARNING),'xml');$out=[];foreach($doc->getElementsByTagName('offer') as $n){$id=$n->getAttribute('id');need(!isset($out[$id]),'duplicate');$c=[];foreach($n->childNodes as $f)if($f instanceof DOMElement){if($f->tagName==='param'){$k='param:'.$f->getAttribute('name').'|'.$f->getAttribute('unit');$c[$k][]=$f->textContent;}else{$c[$f->tagName]=$f->textContent;}}$out[$id]=$c;}return $out;}
 // Separate public URL acceptance, not inferred from template rendering.
 function publicXml(string $file):string{
  $raw='';$ch=curl_init('https://app.anytoour.ru/feed/'.$file);need($ch!==false,'public_curl');
  curl_setopt_array($ch,[CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>8,CURLOPT_TIMEOUT=>18,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_HTTPHEADER=>['Cache-Control: no-cache'],CURLOPT_WRITEFUNCTION=>static function($ch,string $chunk)use(&$raw):int{if(strlen($raw)+strlen($chunk)>4000000)return 0;$raw.=$chunk;return strlen($chunk);}]);
  $ok=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_HTTP_CODE);curl_close($ch);need($ok!==false&&$status===200&&strlen($raw)>100,'public_read');return $raw;
 }
 $publicRouteProof=[];
 foreach(['hotel-posts-telegram.xml','hotel-posts-all.xml'] as $file){
  $pub=mapOffers(publicXml($file));$n=0;
  foreach(HotelOfferFeed::TELEGRAM_ORIGINALS as $tv=>[$copy,$original]){
   need(($pub['tg_'.$tv]['url']??null)==='https://t.me/any_toour/'.$original,'public_telegram_original');++$n;
  }
  $publicRouteProof[$file]=['original_links_exact'=>$n,'offers'=>count($pub)];
 }
 $verified=[];
 foreach($pins as $file=>$pin){$path=$app.'/feed/'.$file;need(realpath($path)===$path&&!is_link($path)&&hash_file('sha256',$path)===$pin,'template');$xml=file_get_contents($path);$source=$file==='hotel-posts-max.xml'?$mx:$tg;
  $before=HotelOfferFeed::render($xml,$file,$source,$now);$off=ShadowHotelOfferFeed::render($xml,$file,$source,$now);need($before===$off,'old_output');$candidate=ShadowHotelOfferFeed::renderExpanded($xml,$file,$tg,$now);need(ShadowHotelOfferFeed::verifyExpanded($xml,$candidate,$file,$tg,$now),'expanded_verify');$a=mapOffers($before);$b=mapOffers($candidate);foreach($a as $k=>$v)need(isset($b[$k])&&$b[$k]===$v,'legacy_drift');if($file!=='hotel-posts-max.xml'){foreach(HotelOfferFeed::TELEGRAM_ORIGINALS as $tv=>[$copy,$original])need(($a['tg_'.$tv]['url']??null)==='https://t.me/any_toour/'.$original&&($b['tg_'.$tv]['url']??null)==='https://t.me/any_toour/'.$original,'telegram_original_drift');}$new=array_diff_key($b,$a);$count=$file==='hotel-posts-telegram.xml'?0:170;need(count($new)===$count,'addition_count');if($count>0){need(!array_diff_key($extra,$new)&&!array_diff_key($new,$extra),'exact_active_additions');foreach($removed as $id)need(!isset($b['max_'.$id]),'archived_scope');}$priced=$missing=$unread=0;
  foreach($new as $id=>$row){need(isset($extra[$id],$items[$id])&&$row['url']===$extra[$id]['url']&&$row['picture']===$extra[$id]['picture']&&$row['name']===$extra[$id]['name'],'new_identity');$item=$items[$id];if($item['state']==='observed'){$expected=rtrim(rtrim(number_format($item['offers'][0]['price'],2,'.',''),'0'),'.');need(($row['price']??null)===$expected,'price_mismatch');$priced++;}else{need(!isset($row['price']),'stale_price');if($item['state']==='unread')$unread++;else $missing++;}}
  $verified[$file]=['old'=>count($a),'new'=>count($b),'added'=>count($new),'added_priced'=>$priced,'added_no_fresh'=>$missing,'added_unread'=>$unread,'old_offers_exact'=>true,'telegram_originals_exact'=>$file==='hotel-posts-max.xml'?0:6,'bytes'=>strlen($candidate)];
 }
 need($verified['hotel-posts-max.xml']['old']===1131&&$verified['hotel-posts-max.xml']['new']===1301&&$verified['hotel-posts-all.xml']['old']===2428&&$verified['hotel-posts-all.xml']['new']===2598&&$verified['hotel-posts-telegram.xml']['new']===1297,'final_counts');
 echo 'MAX170_FEED_SHADOW '.json_encode(['generation'=>$tg['readyGeneration'],'legacy_max_revision'=>$tg['maxRevision'],'supplement_revision'=>ShadowHotelOfferFeed::max190Revision($tg),'feeds'=>$verified,'public_route_readback'=>$publicRouteProof,'public_writes'=>0,'server_file_writes'=>0,'provider_calls'=>0,'messages'=>0,'feature_off'=>true,'active_additions'=>170,'excluded_additions'=>20],JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)."\n";
} catch(Throwable $e){fwrite(STDERR,'MAX190_FEED_SHADOW_REFUSED '.(preg_match('/\A[a-z0-9_]+\z/D',$e->getMessage())?$e->getMessage():'shadow_refused')."\n");exit(2);}
