<?php
declare(strict_types=1);
/** Read only a digest-named, private original collection receipt.
 * It remains valid only under the existing native receipt and permit checks.
 * No latest-file fallback is permitted if an archive entry exists but is invalid.
 */
function monitor_price_read_archived_receipt(string $dir,string $expectedSha): string {
    if (!preg_match('/\\A[a-f0-9]{64}\\z/D',$expectedSha)
        || realpath($dir)!==$dir || (fileperms($dir)&077)!==0)
        throw new RuntimeException('receipt_archive_bad_root');
    $archive=$dir.'/collection-receipts-v1';
    if (realpath($archive)!==$archive || !is_dir($archive) || is_link($archive)
        || (fileperms($archive)&077)!==0)
        throw new RuntimeException('receipt_archive_bad_directory');
    $path=$archive.'/'.$expectedSha.'.json';
    clearstatcache(true,$path);
    if (!is_file($path)||is_link($path)||realpath($path)!==$path||(fileperms($path)&077)!==0)
        throw new RuntimeException('receipt_archive_bad_path');
    $handle=fopen($path,'rb');
    if (!is_resource($handle)) throw new RuntimeException('receipt_archive_read_failed');
    try {
        $before=fstat($handle);
        $raw=stream_get_contents($handle,262145);
        clearstatcache(true,$path);
        $after=fstat($handle); $named=lstat($path);
        if (!is_array($before)||!is_array($after)||!is_array($named)||is_link($path))
            throw new RuntimeException('receipt_archive_changed');
        foreach (['dev','ino','size','mtime','ctime','uid'] as $property)
            if ($before[$property]!==$after[$property]||$before[$property]!==$named[$property])
                throw new RuntimeException('receipt_archive_changed');
        if (!is_string($raw)||strlen($raw)>262144||strlen($raw)!==$before['size']
            ||!str_ends_with($raw,"\n")||!hash_equals($expectedSha,hash('sha256',$raw)))
            throw new RuntimeException('receipt_archive_digest_mismatch');
        return $raw;
    }finally{fclose($handle);}
}
