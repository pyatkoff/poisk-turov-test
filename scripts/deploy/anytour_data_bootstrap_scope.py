"""Select file delivery or the existing schema bootstrap from a pinned Git diff.

This helper reads Git metadata only. It never contacts a server or a database.
Unknown paths keep the previous schema behavior; incomplete evidence stops delivery.
"""
from __future__ import annotations

import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys


FILES_ONLY_PATHS = frozenset({
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'app/integrations/anex-search-mapping-registry.php',
    'v2/data/top500-anex-priority-v1.php',
    'v2/data/top-hotels-v1.php',
})


READER = 'v2/data/hotel-monitor-prices-v1.php'
READER_TEST = 'tests/hotel-monitor-prices-smoke.php'
READER_CONTROL = {
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/collect_anytour_shared_helpers.sh',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'tests/local_tv_capture_workflow_test.py',
    'tests/monitor_price_hook_workflow_test.py',
}

OFFERS_FILES = {
    'v2/data/hotel-offers-v1.php',
    'v2/data/hotel-offers-core-v1.php',
    'v2/data/hotel-offers-ids-v1.json',
}
OFFERS_TOOLS = {
    'scripts/deploy/install_hotel_offers.php',
    'scripts/deploy/deliver_hotel_offers.py',
    'tests/hotel_offers_delivery_test.py',
    'tests/hotel-offers-smoke.php',
}
OFFERS_RELEASE = OFFERS_FILES | OFFERS_TOOLS | {
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
}


CORE_TOOLS = {'scripts/deploy/switch_hotel_offers.php', 'tests/hotel_offers_switch_test.py'}
CORE_RELEASE = CORE_TOOLS | {
    'scripts/deploy/install_hotel_offers.php',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/deliver_hotel_offers.py',
    'v2/data/hotel-offers-core-v1.php',
    'tests/hotel-offers-smoke.php',
}
CORE_MODES = ('hotel-offers-core-update', 'hotel-offers-core-rollback')


MONITOR_FILES = {
    'v2/data/top500-monthly-plan-v1.php', 'v2/data/published-hotels-monitor-v1.php',
    'scripts/deploy/install_hotel_monitor.php', 'tests/hotel_monitor_release_test.py',
}
MONITOR_RELEASE = MONITOR_FILES | {
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/deliver_hotel_offers.py',
    'tests/published-expansion20-monitor-smoke.php',
    'tests/published-expansion32-monitor-smoke.php',
    'tests/published-expansion217-monitor-smoke.php',
    'tests/published-expansion123-monitor-smoke.php',
}


PRICE_FILES = {'v2/data/hotel-price-timer-v1.php', 'v2/data/top500-daily-collector-v1.php'}
PRICE_RELEASE = PRICE_FILES | {
    '.github/workflows/bootstrap-anytour-data.yml',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/install_price_collector.php',
    'tests/top500-monthly-execution-smoke.php',
    'tests/hotel-price-timer-smoke.php',
    'tests/monitor_price_hook_workflow_test.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}


WINDOW_AUDIT = 'hotel-offers-coverage-audit'
WINDOW_RELEASE = {
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/deliver_hotel_offers.py',
    'scripts/deploy/read_hotel_window.php',
    'tests/hotel_coverage_release_test.py',
}
COVERAGE_LOCAL_PINS = {
    'scripts/deploy/switch_hotel_coverage.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/hotel_coverage_release_test.py',
}
# The scheduled jobs deliver the media migration from MAIN and the two
# writers from their pinned checkout. A push must never bootstrap the DB.
HOTEL_MEDIA_MIGRATION = 'v2/data/migrate-hotel-media-v1.php'
HOTEL_MEDIA_DELIVERY = COVERAGE_LOCAL_PINS | {
    HOTEL_MEDIA_MIGRATION,
    '.github/workflows/collect-anytour-tours.yml',
    '.github/workflows/collect-hotel-details.yml',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'tests/local_tv_capture_workflow_test.py',
    'tests/monitor_price_hook_workflow_test.py',
}
COVERAGE_TOOLS = {
    'scripts/deploy/switch_hotel_coverage.php',
    'tests/hotel_coverage_release_test.py',
    'tests/hotel-coverage-smoke.php',
}
COVERAGE_RELEASE = COVERAGE_TOOLS | {
    'scripts/deploy/read_hotel_window.php',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/deliver_hotel_offers.py',
    'tests/monitor_price_hook_workflow_test.py',
    'v2/data/top500-daily-collector-v1.php',
}
# Never promote a combined source/collector change on push. Two ordered,
# SHA-bound switches keep the old collector usable during the transition.
TELEGRAM_RELEASE = COVERAGE_RELEASE | (CORE_RELEASE - {
    'scripts/deploy/install_hotel_offers.php', '.github/workflows/bootstrap-anytour-data.yml',
})
COVERAGE_MODES = ('hotel-offers-coverage-update', 'hotel-offers-coverage-rollback')


ADAPTIVE_MODES = ('hotel-offers-adaptive-install', 'hotel-offers-adaptive-rollback')
ADAPTIVE_BUNDLE = '54e200a3edb6a8efc9c8f532ef573c63dd649d0a52c12852093e5963c549f78f'
ADAPTIVE_RELEASE = {
    'v2/data/top500-price21-plan-v1.php',
    'v2/data/top500-price-adaptive-v1.php',
    'v2/data/top500-price-raw-rank-v1.php',
    'v2/data/top500-price-runtime-v1.php',
    'v2/data/top500-monthly-plan-v1.php',
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-monthly-execution-smoke.php',
    'tests/top500-monthly-plan-smoke.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/top500-price-raw-rank-smoke.php',
    'tests/top500-price-runtime-smoke.php',
    'tests/top500-price21-plan-smoke.php',
    'scripts/deploy/switch_price_adaptive.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/hotel-coverage-smoke.php',
    'tests/fixtures/price-coverage-legacy/top500-daily-collector-v1.php.txt',
    'tests/fixtures/price-coverage-legacy/top500-monthly-plan-v1.php.txt',
    'tests/hotel_coverage_release_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'scripts/deploy/deliver_hotel_offers.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'tests/monitor_price_hook_workflow_test.py',
}
OWNER_EXCLUSION_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-owner-exclusion-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_preexpiry_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_owner_exclusion.php',
    'tests/price_owner_exclusion_delivery_test.py',
}
OWNER_EXCLUSION5_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'v2/data/hotel-offers-ready-single-v1.php',
    'tests/top500-owner-exclusion-smoke.php',
    'tests/hotel_offers_ready_single_test.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_owner_exclusion_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/switch_price_owner_exclusion5.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}
OWNER_EXCLUSION47_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-owner-exclusion-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'scripts/deploy/switch_price_owner_exclusion.php',
    'tests/price_owner_exclusion_delivery_test.py',
}
PREEXPIRY_SINGLE_FALLBACK_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-preexpiry-rank-smoke.php',
    'tests/price_owner_exclusion_delivery_test.py',
    'tests/price_adaptive_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'scripts/deploy/switch_price_preexpiry_single_fallback.php',
}
PERSISTENCE_LOCK_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-persistence-lock-mysql-test.php',
    '.github/workflows/price-persistence-lock-mysql-test.yml',
    'tests/price_owner_exclusion_delivery_test.py',
    'tests/price_adaptive_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'scripts/deploy/switch_price_persistence_lock.php',
}
PREEXPIRY_LEAD90_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-preexpiry-rank-smoke.php',
    'tests/price_owner_exclusion_delivery_test.py',
    'tests/price_adaptive_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'scripts/deploy/switch_price_preexpiry_lead90.php',
}
PREEXPIRY_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-preexpiry-rank-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_focus_adjacent_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_preexpiry.php',
    'tests/price_preexpiry_delivery_test.py',
}
FOCUS_ADJACENT_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-focus-adjacent-restore-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_gap_hint_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_focus_adjacent.php',
    'tests/price_focus_adjacent_delivery_test.py',
}
GAP_HINT_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-gap-hint-priority-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_focus_shadow_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_gap_hint.php',
    'tests/price_gap_hint_delivery_test.py',
}
FOCUS_SHADOW_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'v2/data/top500-price-annual-focus-shadow-v1.php',
    'tests/top500-focus-admission-shadow-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_focus_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_focus_shadow.php',
    'tests/price_focus_shadow_delivery_test.py',
}
FOCUS_SWEEP_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'v2/data/top500-price-annual-focus-v1.php',
    'tests/top500-annual-focus-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_reference_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_focus.php',
    'tests/price_focus_delivery_test.py',
}
REFERENCE_SWEEP_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_scout_pilot_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_reference.php',
    'tests/price_reference_delivery_test.py',
    'scripts/deploy/price-reference-cohorts-20261227.json',
}
SCOUT_PILOT_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_single_yield_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_scout_pilot.php',
    'tests/price_scout_pilot_delivery_test.py',
    'scripts/deploy/price-scout-pilot-plan-20261227.json',
}
SINGLE_YIELD_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_single_recovery_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_single_yield.php',
    'tests/price_single_yield_delivery_test.py',
}
SINGLE_RECOVERY_RELEASE = {
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    'tests/price_rank_successor_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_single_recovery.php',
    'tests/price_single_recovery_delivery_test.py',
}
RANK_SUCCESSOR_RELEASE = {
    'v2/data/top500-price-adaptive-v1.php',
    'v2/data/top500-daily-collector-v1.php',
    'tests/top500-price-adaptive-smoke.php',
    'tests/price_adaptive_delivery_test.py',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    '.github/workflows/bootstrap-anytour-data.yml',
    'scripts/deploy/switch_price_rank_successor.php',
    'tests/price_rank_successor_delivery_test.py',
}
ADAPTIVE_UNIQUE = {
    'v2/data/top500-price21-plan-v1.php',
    'v2/data/top500-price-adaptive-v1.php',
    'v2/data/top500-price-raw-rank-v1.php',
    'v2/data/top500-price-runtime-v1.php',
    'scripts/deploy/switch_price_adaptive.php',
    'tests/price_adaptive_delivery_test.py',
}


# The separate minima vitrine never piggybacks on a broad data bootstrap.
# Push validates only; a reviewed shadow installer must be admitted explicitly.
VITRINE_FILES = {
    'v2/data/hotel-price-minima-query-v2.php',
    'v2/data/hotel-price-minima-schema-v2.sql',
    'v2/data/hotel-price-minima-store-v2.php',
    'v2/data/hotel-price-minima-roster-v2.json',
    'v2/data/hotel-price-minima-shadow-v2.php',
    'tests/hotel-price-minima-store-v2-test.php',
    'tests/hotel-price-minima-receipt-bound-test.py',
    'tests/hotel-price-minima-mysql-v2-test.php',
    'tests/hotel-price-minima-db-proof.py',
    '.github/workflows/price-minima-vitrine-v2-test.yml',
    'scripts/deploy/install_price_minima_vitrine.php',
}
VITRINE_RELEASE = VITRINE_FILES | {
    '.github/workflows/bootstrap-anytour-data.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}



# These paths are separate reviewed read-only/timer releases. A push can
# validate them, never invoke schema bootstrap or the legacy broad installer.
INDEPENDENT_TIMER_RELEASE = {
    'v2/data/hotel-price-timer-v1.php',
    '.github/workflows/price-native-observer-2115.yml',
    '.github/workflows/collect-anytour-tours.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'tests/price_timer_independence.php',
}
READY_FEED_FILES = {
    'v2/data/hotel-offers-ready-v2.php',
    'v2/data/hotel-offers-ready-v2-read.php',
    'scripts/deploy/hotel-offers-ready-shadow.php',
    'tests/hotel_offers_ready_projection_test.php',
    '.github/workflows/hotel-offers-ready-projection.yml',
}
READY_FEED_CONTROL = {
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}

READY_READER_SPLIT_RELEASE = {
    'v2/data/hotel-price-minima-reader-v2.php',
    'v2/data/hotel-offers-ready-v2.php',
    'tests/hotel-price-minima-mysql-v2-test.php',
    '.github/workflows/price-minima-vitrine-v2-test.yml',
} | READY_FEED_CONTROL

READY_SINGLE_READER_FILES = {
    'v2/data/hotel-offers-ready-single-v1.php',
    'v2/data/hotel-offers-ready-single-read-v1.php',
    'tests/hotel_offers_ready_single_test.php',
    '.github/workflows/hotel-offers-ready-single.yml',
}
READY_SINGLE_READER_RELEASE = READY_SINGLE_READER_FILES | READY_FEED_CONTROL
# Narrow roster-only successor. It can validate source, never install or
# trigger generic bootstrap; exact reviewed single-reader installation remains separate.
READY_SINGLE_ROSTER_RELEASE = {
    'v2/data/hotel-offers-ready-single-v1.php',
    'tests/hotel_offers_ready_single_test.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}

# Expiry frontier source may validate as one exact cohort only. No generic
# data bootstrap, schema changes or producer activation is authorized by push.
PRICE_EXPIRY_FRONTIER_RELEASE = {
    '.github/workflows/price-minima-vitrine-v2-test.yml',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
    'tests/hotel-price-minima-expiry-builder-test.php',
    'tests/hotel-price-minima-expiry-frontier-test.php',
    'tests/hotel-price-minima-expiry-reader-test.php',
    'v2/data/hotel-offers-ready-single-v1.php',
    'v2/data/hotel-offers-ready-v2.php',
    'v2/data/hotel-price-expiry-builder.php',
    'v2/data/hotel-price-expiry-projector.php',
    'v2/data/hotel-price-minima-store-v2.php',
    'v2/data/price-frontier-query.php',
}
PRICE_FRONTIER_BOUNDARY_RELEASE = {
    'v2/data/hotel-price-expiry-builder.php',
    'v2/data/hotel-price-minima-store-v2.php',
    'tests/hotel-price-minima-expiry-builder-test.php',
    'tests/hotel-price-minima-mysql-v2-test.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}

PRICE_EXPIRY_FRONTIER_NEW_FILES = {
    'v2/data/hotel-price-expiry-projector.php',
    'v2/data/hotel-price-expiry-builder.php',
    'v2/data/price-frontier-query.php',
    'tests/hotel-price-minima-expiry-frontier-test.php',
    'tests/hotel-price-minima-expiry-builder-test.php',
    'tests/hotel-price-minima-expiry-reader-test.php',
}

RETIRE_AUTOMATIC_WRITERS_RELEASE = {
    '.github/workflows/collect-anytour-tours.yml',
    '.github/workflows/price-ready-independent.yml',
    'tests/monitor_price_hook_workflow_test.py',
    'tests/test_price_ready_relay.py',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}

# PRICE 2315 exact paired pins remain validate-only, no publisher installation via bootstrap.
# PRICE 2316 exact paired pins remain validate-only; no publisher installation via bootstrap.
# PRICE 2319 exact paired pins remain validate-only; no publisher installation via bootstrap.
# PRICE 2317 exact paired pins remain validate-only; no publisher installation via bootstrap.
# Telegram route compatibility uses the existing exact publisher transition.
# PRICE 2323 exact paired pins remain validate-only; no publisher installation via bootstrap.
# Telegram repeat offers and terminal room punctuation use this same validated scope.
# MAX expansion, priced-only XML and Telegram delivery prioritization for verified destinations use the same validate-only release scope.
SCOPED_PUBLISHER_PIN_RELEASE = {
    '.github/workflows/price-ready-independent.yml',
    '.github/workflows/collect-anytour-tours.yml',
    '.github/workflows/price-native-observer-2115.yml',
    'scripts/deploy/price_publisher_relay.py',
    'scripts/deploy/price_publication.sh',
    'scripts/deploy/price_ready_relay.py',
    'scripts/deploy/native_ready_writer.py',
    'scripts/deploy/test_native_ready_writer.py',
    'tests/monitor_price_hook_workflow_test.py',
    'tests/published-expansion32-monitor-smoke.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}
STABLE_PUBLISHER_PIN_RELEASE = {
    '.github/workflows/price-ready-independent.yml',
    '.github/workflows/collect-anytour-tours.yml',
    '.github/workflows/price-native-observer-2115.yml',
    'scripts/deploy/price_publisher_relay.py',
    'scripts/deploy/price_publication.sh',
    'scripts/deploy/price_ready_relay.py',
    'scripts/deploy/native_ready_writer.py',
    'tests/monitor_price_hook_workflow_test.py',
    'tests/published-expansion32-monitor-smoke.php',
    'scripts/deploy/anytour_data_bootstrap_scope.py',
    'tests/anytour_data_bootstrap_delivery_test.py',
}

class ScopeError(ValueError):
    pass


def need(condition, reason):
    if not condition:
        raise ScopeError(reason)


def checked_sha(value):
    need(isinstance(value, str) and re.fullmatch('[0-9a-f]{40}', value)
         and value != '0' * 40, 'invalid_commit_sha')
    return value


def checked_paths(paths):
    need(isinstance(paths, (list, tuple)), 'invalid_changed_paths')
    for path in paths:
        need(isinstance(path, str) and bool(path) and not path.startswith('/')
             and str(PurePosixPath(path)) == path and '..' not in PurePosixPath(path).parts
             and '\\' not in path and not any(ord(char) < 32 or ord(char) == 127 for char in path),
             'invalid_changed_path')
    need(len(set(paths)) == len(paths), 'duplicate_changed_path')
    return set(paths)


def parse_paths(raw, *, allow_empty=False):
    need(isinstance(raw, bytes), 'invalid_diff_output')
    if not raw:
        need(allow_empty, 'empty_change_set')
        return []
    need(raw.endswith(b'\0'), 'invalid_diff_framing')
    try:
        paths = [part.decode('utf-8', errors='strict') for part in raw[:-1].split(b'\0')]
    except UnicodeDecodeError:
        raise ScopeError('invalid_diff_utf8') from None
    checked_paths(paths)
    return paths


def choose_scope(event_name, changed_paths=(), deleted_paths=()):
    if event_name == 'workflow_dispatch':
        return {'mode': 'schema', 'reason': 'manual_bootstrap', 'changed_paths': 0, 'deleted_paths': 0}
    need(event_name == 'push', 'unsupported_event')
    changed = checked_paths(changed_paths)
    deleted = checked_paths(deleted_paths)
    need(bool(changed), 'empty_change_set')
    need(deleted <= changed, 'inconsistent_deleted_paths')
    if HOTEL_MEDIA_MIGRATION in changed:
        need(changed == HOTEL_MEDIA_DELIVERY and not deleted, 'mixed_hotel_media_delivery')
        return {'mode': 'validate-only', 'reason': 'scheduled_hotel_media_delivery',
                'changed_paths': len(changed), 'deleted_paths': 0}
    if changed == READY_FEED_CONTROL | {'scripts/deploy/install_hotel_monitor.php','tests/hotel_monitor_release_test.py','scripts/deploy/switch_hotel_coverage.php','scripts/deploy/switch_price_adaptive.php'} and not deleted:
        return {'mode':'validate-only','reason':'reviewed_timer_dependency_compatibility',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == INDEPENDENT_TIMER_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'independent_timer_requires_reviewed_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == PERSISTENCE_LOCK_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'persistence_lock_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_persistence_lock.php','tests/top500-persistence-lock-mysql-test.php','.github/workflows/price-persistence-lock-mysql-test.yml'}:
        raise ScopeError('mixed_persistence_lock_release')
    if changed == PREEXPIRY_LEAD90_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'preexpiry_lead90_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if 'scripts/deploy/switch_price_preexpiry_lead90.php' in changed:
        raise ScopeError('mixed_preexpiry_lead90_release')
    if changed == PREEXPIRY_SINGLE_FALLBACK_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'preexpiry_single_fallback_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if 'scripts/deploy/switch_price_preexpiry_single_fallback.php' in changed:
        raise ScopeError('mixed_preexpiry_single_fallback_release')
    if changed == OWNER_EXCLUSION5_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'owner_exclusion5_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed == OWNER_EXCLUSION47_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'owner_exclusion_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed == OWNER_EXCLUSION_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'owner_exclusion_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_owner_exclusion5.php','scripts/deploy/switch_price_owner_exclusion.php','tests/price_owner_exclusion_delivery_test.py','tests/top500-owner-exclusion-smoke.php'}:
        raise ScopeError('mixed_owner_exclusion_release')
    if changed == PREEXPIRY_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'preexpiry_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_preexpiry.php','tests/price_preexpiry_delivery_test.py','tests/top500-preexpiry-rank-smoke.php'}:
        raise ScopeError('mixed_preexpiry_release')
    if changed == FOCUS_ADJACENT_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'focus_adjacent_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_focus_adjacent.php','tests/price_focus_adjacent_delivery_test.py','tests/top500-focus-adjacent-restore-smoke.php'}:
        raise ScopeError('mixed_focus_adjacent_release')
    if changed == GAP_HINT_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'gap_hint_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_gap_hint.php','tests/price_gap_hint_delivery_test.py','tests/top500-gap-hint-priority-smoke.php'}:
        raise ScopeError('mixed_gap_hint_release')
    if changed == FOCUS_SHADOW_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'focus_shadow_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_focus_shadow.php','tests/price_focus_shadow_delivery_test.py','v2/data/top500-price-annual-focus-shadow-v1.php'}:
        raise ScopeError('mixed_focus_shadow_release')
    if changed == FOCUS_SWEEP_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'focus_sweep_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_focus.php','tests/price_focus_delivery_test.py','v2/data/top500-price-annual-focus-v1.php'}:
        raise ScopeError('mixed_focus_release')
    if changed == REFERENCE_SWEEP_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'reference_sweep_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_reference.php','tests/price_reference_delivery_test.py','scripts/deploy/price-reference-cohorts-20261227.json'}:
        raise ScopeError('mixed_reference_release')
    # Exact paired owner-exclusion publisher transition uses this same scope.
    # Mixed reader preparation uses the same exact validate-only scope.
    # Compact activation remains validate-only until separate owner authorization and mixed-tail installer.
    # Read-only verification checkpoint batching uses the same exact validate-only scope.
    # READY renderer admission recovery uses the same exact validate-only scope.
    # Telegram delivery counters and the compact journal share this exact paired release.
    # Both XML readers must stay paired with the READY publisher during pin rotation.
    # This includes a change in the precise set of visible Telegram destinations.
    # The expiry frontier publisher pins the same reader-first optional helper;
    # this remains an exact scoped installer, not a generic bootstrap.
    if changed == SCOPED_PUBLISHER_PIN_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'scoped_publisher_requires_exact_atomic_install','changed_paths':len(changed),'deleted_paths':0}
    if changed == STABLE_PUBLISHER_PIN_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'stable_publisher_requires_exact_atomic_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == RETIRE_AUTOMATIC_WRITERS_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'retire_automatic_price_writers_only',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed & {'.github/workflows/price-ready-independent.yml','tests/test_price_ready_relay.py'} and changed & {'.github/workflows/collect-anytour-tours.yml','scripts/deploy/anytour_data_bootstrap_scope.py'}:
        raise ScopeError('mixed_retirement_release')
    if changed == PRICE_FRONTIER_BOUNDARY_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'frontier_boundary_requires_reviewed_builder_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == PRICE_EXPIRY_FRONTIER_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'expiry_frontier_requires_reviewed_reader_first_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed & PRICE_EXPIRY_FRONTIER_NEW_FILES:
        raise ScopeError('mixed_expiry_frontier_release')
    if changed == READY_SINGLE_ROSTER_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'single_ready_roster_requires_exact_reviewed_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == READY_SINGLE_READER_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'single_ready_reader_requires_reviewed_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed & READY_SINGLE_READER_FILES:
        raise ScopeError('mixed_single_ready_reader_release')
    if changed == READY_READER_SPLIT_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'stable_ready_reader_requires_reviewed_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if 'v2/data/hotel-price-minima-reader-v2.php' in changed:
        raise ScopeError('mixed_ready_reader_release')
    if changed & READY_FEED_FILES:
        need(changed <= READY_FEED_FILES | READY_FEED_CONTROL and READY_FEED_FILES <= changed
             and not deleted, 'mixed_ready_feed_release')
        return {'mode':'validate-only','reason':'ready_feed_requires_reviewed_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed & VITRINE_FILES:
        need(changed <= VITRINE_RELEASE and not deleted, 'mixed_vitrine_release')
        return {'mode':'validate-only','reason':'vitrine_requires_reviewed_shadow_install',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == SCOUT_PILOT_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'scout_pilot_requires_exact_reviewed_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_scout_pilot.php','tests/price_scout_pilot_delivery_test.py','scripts/deploy/price-scout-pilot-plan-20261227.json'}:
        raise ScopeError('mixed_scout_pilot_release')
    if changed == SINGLE_YIELD_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'single_yield_requires_exact_reviewed_one_file_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_single_yield.php','tests/price_single_yield_delivery_test.py'}:
        raise ScopeError('mixed_single_yield_release')
    if changed == SINGLE_RECOVERY_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'single_recovery_requires_exact_reviewed_one_file_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_single_recovery.php','tests/price_single_recovery_delivery_test.py'}:
        raise ScopeError('mixed_single_recovery_release')
    if changed == RANK_SUCCESSOR_RELEASE and not deleted:
        return {'mode':'validate-only','reason':'rank_successor_requires_exact_reviewed_two_file_install','changed_paths':len(changed),'deleted_paths':0}
    if changed & {'scripts/deploy/switch_price_rank_successor.php','tests/price_rank_successor_delivery_test.py'}:
        raise ScopeError('mixed_rank_successor_release')
    if changed & ADAPTIVE_UNIQUE:
        need(changed==ADAPTIVE_RELEASE and not deleted, 'mixed_adaptive_release')
        return {'mode':'validate-only','reason':'adaptive_requires_exact_reviewed_dispatch',
                'changed_paths':len(changed),'deleted_paths':0}
    if changed == TELEGRAM_RELEASE and not deleted:
        return {'mode':'validate-only', 'reason':'telegram_requires_two_reviewed_switches',
                'changed_paths':len(changed), 'deleted_paths':0}
    if 'scripts/deploy/read_hotel_window.php' in changed and changed!=COVERAGE_RELEASE:
        need(changed==WINDOW_RELEASE and not deleted, 'mixed_window_reader')
        return {'mode':'validate-only', 'reason':'window_read_requires_reviewed_dispatch',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed == COVERAGE_LOCAL_PINS and not deleted:
        return {'mode':'validate-only', 'reason':'review_installed_local_dependencies',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed & COVERAGE_TOOLS or (
        'v2/data/top500-daily-collector-v1.php' in changed and changed != PRICE_RELEASE
    ):
        need(changed == COVERAGE_RELEASE and not deleted, 'mixed_coverage_release')
        return {'mode':'validate-only', 'reason':'coverage_requires_reviewed_dispatch',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed & CORE_TOOLS:
        need(changed == CORE_RELEASE and not deleted, 'mixed_core_release')
        return {'mode':'validate-only', 'reason':'core_requires_reviewed_dispatch',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed & MONITOR_FILES:
        need(changed == MONITOR_RELEASE and not deleted, 'mixed_monitor_release')
        return {'mode':'validate-only', 'reason':'monitor_requires_reviewed_dispatch',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed & OFFERS_TOOLS or any(path.startswith('v2/data/hotel-offers') for path in changed):
        need(changed == OFFERS_RELEASE and not deleted, 'mixed_offers_release')
        return {'mode':'hotel-offers-install', 'reason':'offers_initial_release',
                'changed_paths':len(changed), 'deleted_paths':0}
    if changed == PRICE_RELEASE and not deleted:
        return {'mode':'price-collector', 'reason':'price_timer_transition',
                'changed_paths':len(changed), 'deleted_paths':0}
    need('v2/data/hotel-price-timer-v1.php' not in changed, 'unreviewed_timer_transition')
    if READER in changed:
        need(not deleted and changed <= {READER, READER_TEST}, 'mixed_monitor_transition')
        return {'mode':'validate-only', 'reason':'price_reader_owned',
                'changed_paths':len(changed), 'deleted_paths':0}
    if not deleted and changed <= READER_CONTROL:
        return {'mode':'validate-only', 'reason':'delivery_logic_only',
                'changed_paths':len(changed), 'deleted_paths':0}
    # Publisher runtime pins are not generic data/schema inputs. Only the exact
    # reviewed release sets above may admit them; a partial pin rotation must
    # not escape to the default schema initializer (even without ready-independent).
    if changed & {
        'scripts/deploy/price_publisher_relay.py',
        'scripts/deploy/price_publication.sh',
        'scripts/deploy/price_ready_relay.py',
        'scripts/deploy/native_ready_writer.py',
    }:
        raise ScopeError('unreviewed_publisher_runtime_pins')
    files_only = not deleted and changed <= FILES_ONLY_PATHS
    return {'mode': 'files-only' if files_only else 'schema',
            'reason': 'delivery_inputs_only' if files_only else 'schema_or_unknown_input',
            'changed_paths': len(changed), 'deleted_paths': len(deleted)}


def git_read(repo, args, reason):
    try:
        result = subprocess.run(['git', *args], cwd=repo, capture_output=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        raise ScopeError(reason) from None
    need(result.returncode == 0, reason)
    return result.stdout


def inspect_scope(event_name, event, source_sha, repo=Path('.')):
    source_sha = checked_sha(source_sha)
    head = git_read(repo, ['rev-parse', '--verify', 'HEAD'], 'checkout_unavailable').strip()
    need(head == source_sha.encode('ascii'), 'checkout_sha_mismatch')
    if event_name == 'workflow_dispatch':
        inputs = event.get('inputs', {}) if isinstance(event, dict) else None
        need(isinstance(inputs, dict), 'invalid_dispatch')
        action = inputs.get('operation','bootstrap')
        if action in ('price-vitrine-shadow-install','price-vitrine-shadow-update','price-vitrine-shadow-schedule','price-vitrine-shadow-expand'):
            pin=inputs.get('core_sha256')
            need(isinstance(pin,str) and re.fullmatch('[a-f0-9]{64}',pin)
                 and checked_sha(inputs.get('reviewed_sha'))==source_sha, 'unreviewed_vitrine_release')
            return {'mode':action,'reason':'operator_action','changed_paths':0,'deleted_paths':0}
        if action in ADAPTIVE_MODES:
            need(inputs.get('core_sha256')==ADAPTIVE_BUNDLE
                 and checked_sha(inputs.get('reviewed_sha'))==source_sha, 'unreviewed_adaptive_release')
            return {'mode':action,'reason':'operator_action','changed_paths':0,'deleted_paths':0}
        if action in COVERAGE_MODES or action == WINDOW_AUDIT:
            pin = inputs.get('core_sha256')
            need(isinstance(pin, str) and re.fullmatch('[a-f0-9]{64}',pin)
                 and checked_sha(inputs.get('reviewed_sha'))==source_sha, 'unreviewed_coverage_release')
            return {'mode':action, 'reason':'operator_action','changed_paths':0,'deleted_paths':0}
        if action in CORE_MODES or (inputs.get('core_sha256') and action in ('hotel-offers-install','hotel-offers-disable')):
            pin = inputs.get('core_sha256')
            need(isinstance(pin, str) and re.fullmatch('[a-f0-9]{64}',pin)
                 and checked_sha(inputs.get('reviewed_sha'))==source_sha, 'unreviewed_core_release')
            return {'mode':action, 'reason':'operator_action','changed_paths':0,'deleted_paths':0}
        need(not inputs.get('core_sha256'), 'unexpected_core_pin')
        if action in ('hotel-offers-install', 'hotel-offers-disable','hotel-offers-monitor','hotel-offers-hold'):
            need(checked_sha(inputs.get('reviewed_sha'))==source_sha, 'unreviewed_offers_sha')
            return {'mode':action, 'reason':'operator_action','changed_paths':0,'deleted_paths':0}
        need(action=='bootstrap' and not inputs.get('reviewed_sha'), 'invalid_dispatch')
        return choose_scope(event_name)
    need(event_name == 'push' and isinstance(event, dict), 'unsupported_event')
    before = checked_sha(event.get('before'))
    after = checked_sha(event.get('after'))
    need(after == source_sha, 'event_after_mismatch')
    git_read(repo, ['cat-file', '-e', before + '^{commit}'], 'push_base_unavailable')
    git_read(repo, ['merge-base', '--is-ancestor', before, after], 'push_base_not_ancestor')
    diff = ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '--no-renames', '-z']
    changed = parse_paths(git_read(repo, [*diff, before, after, '--'], 'push_diff_unavailable'))
    deleted = parse_paths(git_read(repo, [*diff, '--diff-filter=D', before, after, '--'],
                                   'push_deletion_diff_unavailable'), allow_empty=True)
    return choose_scope(event_name, changed, deleted)


def main():
    try:
        event = json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
        output = os.environ['GITHUB_OUTPUT']
        need(bool(output), 'missing_scope_output')
        result = inspect_scope(os.environ.get('GITHUB_EVENT_NAME'), event,
                               os.environ.get('GITHUB_SHA'))
        with Path(output).open('a') as stream:
            stream.write('mode=' + result['mode'] + '\n')
        print('ANYTOUR_DATA_SCOPE ' + json.dumps(result, sort_keys=True))
    except ScopeError as error:
        print('ANYTOUR_DATA_SCOPE_ERROR: ' + str(error), file=sys.stderr)
        return 1
    except (KeyError, OSError, json.JSONDecodeError):
        print('ANYTOUR_DATA_SCOPE_ERROR: event_or_output_unavailable', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())


