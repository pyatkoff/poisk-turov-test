<?php
declare(strict_types=1);
require __DIR__.'/recover.php';

function hook_need(bool $condition, string $reason): void {
    if (!$condition) throw new RuntimeException($reason);
}
function expectFailure(callable $step, string $expected): void {
    try {
        $step();
    } catch (RuntimeException $e) {
        hook_need($e->getMessage() === $expected, 'test_wrong_refusal');
        return;
    }
    throw new RuntimeException('test_refusal_missing');
}
function test(): void {
    $state = [
        'schema'=>1, 'completed'=>array_fill(1, 846, ['operation'=>'retained']),
        'holds'=>[], 'pending'=>['tourvisor_hotel_id'=>61623, 'operation'=>ORIGINAL_OPERATION,
            'phase'=>'post_started', 'child_failure'=>['error'=>'max_read_failed','exit_code'=>2]],
        'nightly_cycle'=>['collector_run_id'=>ORIGINAL_RUN,'state'=>'started'],
    ];
    $nextOp = 'commercial-monitor-price-h61623-'.str_repeat('a',64);
    $result = recoveryTransition($state, $nextOp,'123456789',1796079600);
    $proof = $result['reconciled_interruptions']['run:'.ORIGINAL_RUN];
    hook_need($result['completed'] === $state['completed'] && $result['holds'] === $state['holds']
        && $result['pending']['operation'] === $nextOp && $result['nightly_cycle'] === null
        && $proof['original_pending'] === $state['pending'] && $proof['original_cycle'] === $state['nightly_cycle'],
        'test_original_evidence_not_retained');
    expectFailure(fn()=>recoveryTransition($state,ORIGINAL_OPERATION,'123456789',1796079600),'recovery_successor_changed');
    expectFailure(fn()=>recoveryTransition($result,$nextOp,'123456789',1796079600),'recovery_original_cycle_changed');
    expectFailure(fn()=>recoveryTransition($state,$nextOp,ORIGINAL_RUN,1796079600),'recovery_successor_changed');
    expectFailure(fn()=>recoveryEditor('wrong editor'),'recovery_native_editor_changed');
    $editor = file_get_contents($GLOBALS['argv'][1]);
    $patched = recoveryEditor($editor);
    hook_need(substr_count($patched,'recovery_original_max_preimage_changed') === 1
        && substr_count($patched,"MaxTransport::request(") === substr_count($editor,"MaxTransport::request("),
        'test_editor_transport_changed');
    file_put_contents($GLOBALS['argv'][2], $patched);
    echo "PRICE_RECOVERY_FIXTURES_OK\n";
}
test();
