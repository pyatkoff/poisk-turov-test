<?php
declare(strict_types=1);
// Lexical audit only: input is source text, never executed or included.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$source=stream_get_contents(STDIN);
if(!is_string($source)||strlen($source)>4000000)throw new RuntimeException('source_size_invalid');
$tokens=token_get_all($source);$out=[];
foreach($tokens as $i=>$token){
    if(!is_array($token)||!in_array($token[0],[T_REQUIRE,T_REQUIRE_ONCE,T_INCLUDE,T_INCLUDE_ONCE],true))continue;
    $expr='';
    for($j=$i+1,$n=count($tokens);$j<$n;$j++){
        $t=$tokens[$j];
        if($t===';'||is_array($t)&&$t[0]===T_CLOSE_TAG)break;
        if(is_array($t)&&in_array($t[0],[T_WHITESPACE,T_COMMENT,T_DOC_COMMENT],true))continue;
        $expr.=is_array($t)?$t[1]:$t;
        if(strlen($expr)>4096){$expr='';break;}
    }
    // Resolve only explicit file-relative literal paths. Include-path lookup,
    // variables, interpolation, function calls, ternaries etc remain unknown.
    $forms=[
        '/\A__DIR__\.(["\x27])(\/[A-Za-z0-9_\/.\-]+\.php)\1\z/D'=>'dir',
        '/\Adirname\(__DIR__\)\.(["\x27])(\/[A-Za-z0-9_\/.\-]+\.php)\1\z/D'=>'parent',
        '/\A\(__DIR__\.(["\x27])(\/[A-Za-z0-9_\/.\-]+\.php)\1\)\z/D'=>'dir',
    ];
    $edge=['line'=>$token[2],'kind'=>token_name($token[0]),'base'=>null,'suffix'=>null];
    foreach($forms as $pattern=>$base){
        if(preg_match($pattern,$expr,$match)===1){$edge['base']=$base;$edge['suffix']=$match[2];break;}
    }
    $out[]=$edge;
}
echo json_encode($out,JSON_THROW_ON_ERROR).PHP_EOL;
