<?php declare(strict_types=1);
/** Offline candidate: exact 190 additions to an independently verified legacy feed. */
final class Max190FeedSupplement {
    private const SHA='f51fbfc3fd31cbd488498927b65a49e9fcfae09e4886863b134553097b351827';
    private const ROUTES='ebebb21eaf5b2662f02a0f48e8ac57c71e9cb6ca9b1a67fbd9ff64b09318c1a5';
    private const ADMISSION_SHA=''; // intentionally OFF until actual runtime and receiving-side acceptance
    private static function need(bool $ok,string $why):void {if(!$ok)throw new RuntimeException('max190_'.$why);}
    public static function enabled():bool {
        if(self::ADMISSION_SHA==='')return false;
        $p=__DIR__.'/max190-feed-admission.json';self::need(realpath($p)===$p&&!is_link($p)&&is_file($p)&&hash_file('sha256',$p)===self::ADMISSION_SHA,'admission');return true;
    }
    private static function rows(array $legacy,array $excluded):array {
        $p=__DIR__.'/max190-feed-supplement.json';self::need(realpath($p)===$p&&!is_link($p)&&is_file($p),'path');$raw=file_get_contents($p,false,null,0,262145);
        self::need(is_string($raw)&&strlen($raw)<=262144&&hash('sha256',$raw)===self::SHA,'content_pin');$d=json_decode($raw,true,16,JSON_THROW_ON_ERROR);
        self::need(($d['kind']??null)==='max190_feed_supplement_candidate_not_published'&&($d['canonical_binding_sha256']??null)==='43dd34639f81d6adf4d820268de1f0f6f202cc6abf0308c793218a989a31c044'&&($d['route_sha256']??null)===self::ROUTES&&is_array($d['rows']??null)&&count($d['rows'])===190,'scope');
        $out=$routes=$pubs=[];
        foreach($d['rows'] as $r){
            $id=$r['tourvisor_id']??null;$offer=$r['offer_id']??null;$pub=$r['publication_id']??null;$post=$r['source_post']??null;
            self::need(is_string($id)&&preg_match('~^[1-9][0-9]{0,8}$~D',$id)===1&&$offer==='max_'.$id&&!isset($legacy[$offer])&&!isset($out[$offer])&&!in_array((int)$id,$excluded,true)&&is_string($pub)&&preg_match('~^[1-9][0-9]{0,8}$~D',$pub)===1&&!isset($pubs[$pub])&&is_string($post)&&preg_match('~^https://max\.ru/channel_anytour/[A-Za-z0-9_-]{11}$~D',$post)===1,'identity');
            $alias='h1_'.substr(hash('sha256','anytour|'.$offer.'|'.$post),0,32);self::need(($r['alias']??null)===$alias,'alias');
            $ctx=rtrim(strtr(base64_encode(json_encode(['post_id'=>$alias,'offer_id'=>$offer],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR)),'+/','-_'),'=');$url='https://max.ru/id9704048781_2_bot?startapp={yclid}_region_{region_id}_campaign_{campaign_id}_ctx1_'.$ctx;
            self::need(($r['url']??null)===$url&&($r['custom_label_0']??null)==='max'&&is_string($r['categoryId']??null)&&preg_match('~^[1-9][0-9]*$~D',$r['categoryId'])===1&&is_string($r['picture']??null)&&str_starts_with($r['picture'],'https://raw.githubusercontent.com/pyatkoff/max-search-bot/'),'route');
            foreach(['name','description','custom_label_1'] as $key)self::need(is_string($r[$key]??null)&&trim($r[$key])!==''&&preg_match('~💰|₽|Цена найдена мониторингом|Вылет из Москвы|Стоимость и наличие могут измениться~u',$r[$key])===0,'content');
            $out[$offer]=$r;$routes[$offer]=$url;$pubs[$pub]=true;
        }
        ksort($routes,SORT_STRING);$bytes='';foreach($routes as $offer=>$url)$bytes.="$offer\t$url\n";self::need(hash('sha256',$bytes)===self::ROUTES&&count($out)===190,'routes_pin');return $out;
    }
    public static function blocks(array $legacy,array $prices,array $excluded):string {
        $out='';$escape=static fn(string $v):string=>htmlspecialchars($v,ENT_XML1|ENT_QUOTES,'UTF-8');
        foreach(self::rows($legacy,$excluded) as $offer=>$r){
            $id=(int)$r['tourvisor_id'];self::need(isset($prices[$id]),'price_identity');[$price,$terms]=$prices[$id];
            $out.="\n      <offer id=\"$offer\">\n        <url>".$escape($r['url']).'</url>'.$price."\n        <description>".$escape($r['description']).$terms.'</description>';
            foreach(['categoryId','picture','name','custom_label_0','custom_label_1'] as $tag)$out.="\n        <$tag>".$escape($r[$tag])."</$tag>";
            $out.="\n      </offer>";
        }return $out;
    }
    public static function revision(array $snapshot,array $excluded):string {
        $rows=self::rows([],$excluded);$items=[];foreach($snapshot['items'] as $item){$id=$item['tourvisorHotelId'];if(isset($rows['max_'.$id]))$items[]=[$id,$item['offers'][0]['recordId']??null];}
        self::need(count($items)===190,'revision_scope');return hash('sha256',json_encode([$snapshot['scope']['dateFrom'],$snapshot['scope']['dateTo'],$items],JSON_THROW_ON_ERROR));
    }
}
