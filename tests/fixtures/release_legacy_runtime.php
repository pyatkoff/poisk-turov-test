<?php
declare(strict_types=1);

namespace AnyTour\ReleaseAdmissionFixture;

use RuntimeException;

// These read-only functions are copied from immutable application source for replay.
// PRICE 71c9211f8438e8b023fb9050be59e0c4483f8aba, CONTENT 32bf2773407eb912785eecd0cc85d3596d85d73e.
// The native logical checkout is mapped to the temporary Git working directory.
// git subprocesses still read the real local fixture checkout and its real files.
const LOGICAL_APP = '/var/www/anytoour/data/www/app.anytoour.ru';

function realpath(string $path): string|false
{
    return $path === LOGICAL_APP ? LOGICAL_APP : \realpath($path);
}

function getcwd(): string
{
    return LOGICAL_APP;
}

function monitor_price_require(bool $ok,string $reason):void {
    if(!$ok)throw new RuntimeException($reason);
}

function hook_need(bool $ok,string $why):void{monitor_price_require($ok,$why);}
/** Git failures must never look like an empty, clean status. */
function hook_git(array $args,string $error):string {
    $lines=[];$status=0;
    exec('GIT_OPTIONAL_LOCKS=0 git -c core.fsmonitor=false -c core.untrackedCache=false '.implode(' ',array_map('escapeshellarg',$args)).' 2>/dev/null',$lines,$status);
    hook_need($status===0,$error);return implode("\n",$lines);
}
function hook_runtime():string {
    $head=hook_git(['rev-parse','HEAD'],'hook_runtime_git_failed');
    hook_need(preg_match('/\A[a-f0-9]{40}\z/D',$head)===1
        &&hook_git(['status','--porcelain','--untracked-files=no'],'hook_runtime_git_failed')==='','hook_runtime_changed');
    hook_git(['merge-base','--is-ancestor',HOOK_ACCEPTED_BASE,'HEAD'],'hook_runtime_not_accepted_descendant');
    $pins=json_decode(base64_decode(HOOK_RUNTIME_PINS_B64,true),true,32,JSON_THROW_ON_ERROR);
    hook_need(is_array($pins)&&count($pins)===23,'hook_publishing_surface_changed');
    $hashes=explode("\n",hook_git(array_merge(['hash-object','--'],array_keys($pins)),'hook_publishing_surface_changed'));
    hook_need($hashes===array_values($pins),'hook_publishing_surface_changed');
    return $head;
}

function requirePost(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function transferRuntime(string $root, string $applicationSha): void
{
    requirePost(PHP_SAPI === 'cli' && $root === '/var/www/anytoour/data/www/app.anytoour.ru'
        && realpath($root) === $root && getcwd() === $root
        && preg_match('/\A[a-f0-9]{40}\z/D', $applicationSha) === 1, 'transfer_runtime_identity_changed');
    foreach ([
        'GIT_OPTIONAL_LOCKS=0 git -c core.fsmonitor=false rev-parse HEAD' => $applicationSha,
        'GIT_OPTIONAL_LOCKS=0 git -c core.fsmonitor=false status --porcelain --untracked-files=no' => '',
    ] as $command => $expected) {
        $lines = []; exec($command.' 2>/dev/null', $lines, $status);
        requirePost($status === 0 && implode("\n", $lines) === $expected, 'transfer_installed_application_changed');
    }
}

try {
    switch ($argv[1]) {
        case 'PRICE':
            define('HOOK_ACCEPTED_BASE', $argv[2]);
            define('HOOK_RUNTIME_PINS_B64', $argv[3]);
            hook_runtime();
            break;
        case 'CONTENT':
            transferRuntime(LOGICAL_APP, $argv[2]);
            break;
        default:
            throw new \LogicException('unexpected fixture lane');
    }
    echo json_encode(['reason' => 'eligible'], JSON_THROW_ON_ERROR);
} catch (RuntimeException $error) {
    echo json_encode(['reason' => $error->getMessage()], JSON_THROW_ON_ERROR);
}
