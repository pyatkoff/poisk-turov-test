-- MATCH owner review only: AnyTour 7300 / LOCAL TV 151010.
-- Use a fresh, authorized registry connection. Retain all output privately.
-- This is raw occupancy evidence. Enabled is not effective resolver approval.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY;

WITH
scope AS (
    SELECT 7300 AS own_id, 151010 AS tv_id, '151010' AS legacy_key
),
-- #5739 run 52510205773 / artifact 18140995119 / result.json / cover3.data
-- Pin the sole accepted supplier identity and enabled ANEX mapping for this pair.
-- SHA256 of 'supplier:' + namespaceSha256 + ':' + keySha256 or 'anex:' + keySha256.
-- Compare AFTER indexed lookups. A missing pin may mean a move outside this scope.
prior_keys AS (
    SELECT 'supplier_identity' AS kind, 'accepted' AS expected_state,
           'c95a982080a2eaf31dd8ea365edc6f21f32eef6cf4af44c85585bbc0b8096bb7' AS pin
    UNION ALL
    SELECT 'anex_mapping', 'enabled',
           '4a048c8315e75d96a0f84ba236ae11472cebb8782bff892483952c7cfaf69054'
),
bridge AS (
    SELECT l.old_local_id, l.tv_id, l.snapshot_sha256 = SHA2(l.snapshot_json, 256) AS hash_ok
    FROM local_tv_legacy_links l JOIN scope s ON l.old_local_id = s.own_id
    UNION
    SELECT l.old_local_id, l.tv_id, l.snapshot_sha256 = SHA2(l.snapshot_json, 256)
    FROM local_tv_legacy_links l JOIN scope s ON l.tv_id = s.tv_id
),
targets AS (
    SELECT tv_id FROM scope
    UNION
    SELECT tv_id FROM bridge
),
supplier_keys AS (
    SELECT DISTINCT i.supplier_namespace, i.external_hotel_id
    FROM andromeda_hotel_identities i JOIN targets t ON i.local_hotel_id = t.tv_id
),
anex_keys AS (
    SELECT m.anex_hotel_id
    FROM anex_hotel_search_mappings m JOIN targets t ON m.catalog_hotel_id = t.tv_id
    UNION
    SELECT d.anex_hotel_id
    FROM anex_hotel_decisions d JOIN targets t ON d.catalog_hotel_id = t.tv_id
    UNION
    SELECT e.anex_hotel_id
    FROM anex_review_pair_exclusions e JOIN targets t ON e.catalog_hotel_id = t.tv_id
),
-- Keep namespace and key digests separate, as in the retained receipt.
occupied AS (
    SELECT 'supplier_identity' AS record_type, SHA2(i.supplier_namespace, 256) AS namespace_sha256,
           SHA2(i.external_hotel_id, 256) AS key_sha256, i.local_hotel_id AS tv_id,
           i.decision_status AS record_state
    FROM andromeda_hotel_identities i
    JOIN supplier_keys k ON i.supplier_namespace = k.supplier_namespace
                        AND i.external_hotel_id = k.external_hotel_id
    UNION ALL
    SELECT 'anex_mapping', NULL, SHA2(CAST(m.anex_hotel_id AS CHAR), 256), m.catalog_hotel_id,
           CASE WHEN m.enabled = 1 THEN 'enabled' ELSE 'disabled' END
    FROM anex_hotel_search_mappings m JOIN anex_keys k ON m.anex_hotel_id = k.anex_hotel_id
    UNION ALL
    SELECT 'anex_manual_decision', NULL, SHA2(CAST(d.anex_hotel_id AS CHAR), 256),
           d.catalog_hotel_id, d.decision_status
    FROM anex_hotel_decisions d JOIN anex_keys k ON d.anex_hotel_id = k.anex_hotel_id
    UNION ALL
    SELECT 'anex_exclusion', NULL, SHA2(CAST(e.anex_hotel_id AS CHAR), 256),
           e.catalog_hotel_id, 'excluded'
    FROM anex_review_pair_exclusions e JOIN anex_keys k ON e.anex_hotel_id = k.anex_hotel_id
),
prior_check AS (
    SELECT CONCAT('prior_', p.kind) AS record_type, s.tv_id,
           CASE WHEN COUNT(o.record_type) = 0 THEN 'missing_or_moved'
                WHEN COUNT(o.record_type) <> 1 THEN 'multiple_or_manual'
                WHEN MAX(o.record_type) = p.kind AND MAX(o.tv_id) = s.tv_id
                     AND MAX(o.record_state) = p.expected_state THEN 'observed_at_target'
                ELSE 'changed_or_manual' END AS record_state
    FROM prior_keys p CROSS JOIN scope s
    LEFT JOIN occupied o ON p.pin = CASE WHEN o.record_type = 'supplier_identity'
        THEN SHA2(CONCAT('supplier:', o.namespace_sha256, ':', o.key_sha256), 256)
        ELSE SHA2(CONCAT('anex:', o.key_sha256), 256) END
    GROUP BY p.kind, p.expected_state, s.tv_id
),
evidence AS (
    SELECT 'scope' AS record_type, NULL AS namespace_sha256, NULL AS key_sha256, s.own_id,
           s.tv_id, 'expected' AS record_state, NULL AS revision
    FROM scope s
    UNION ALL
    SELECT record_type, NULL, NULL, NULL, tv_id, record_state, NULL FROM prior_check
    UNION ALL
    SELECT record_type, namespace_sha256, key_sha256, NULL, tv_id, record_state, NULL FROM occupied
    UNION ALL
    SELECT 'anytour_profile', NULL, NULL, p.id, NULL,
           CASE WHEN p.profile_sha256 = SHA2(p.profile_json, 256)
                THEN CASE WHEN p.is_active = 1 THEN 'active' ELSE 'inactive' END
                ELSE 'unverified_hash' END, p.revision
    FROM anytour_hotels p JOIN scope s ON p.id = s.own_id
    UNION ALL
    SELECT 'catalog', NULL, NULL, NULL, h.id,
           CASE WHEN h.is_active = 1 THEN 'active' ELSE 'inactive' END, NULL
    FROM catalog_hotels h JOIN scope s ON h.id = s.tv_id
    UNION ALL
    SELECT 'local_tv', NULL, NULL, NULL, h.id, h.state, h.revision
    FROM local_tv_hotels h JOIN targets t ON h.id = t.tv_id
    UNION ALL
    SELECT 'local_manual', NULL, NULL, NULL, h.id,
           CASE WHEN h.manual_json = '{}' THEN 'empty'
                WHEN h.manual_json IS NULL THEN 'unknown' ELSE 'present' END, h.revision
    FROM local_tv_hotels h JOIN scope s ON h.id = s.tv_id
    UNION ALL
    SELECT 'legacy_bridge', NULL, NULL, b.old_local_id, b.tv_id,
           CASE WHEN COALESCE(b.hash_ok, 0) <> 1 THEN 'unverified_hash'
                WHEN h.id IS NOT NULL AND h.state <> 'excluded' THEN 'resolves'
                ELSE 'inactive' END, h.revision
    FROM bridge b LEFT JOIN local_tv_hotels h ON h.id = b.tv_id
    UNION ALL
    SELECT CONCAT('anytour_source:', a.namespace), NULL, SHA2(a.external_key, 256),
           a.anytour_hotel_id, NULL,
           CASE WHEN a.source_sha256 = SHA2(a.source_json, 256) THEN 'present' ELSE 'unverified_hash' END, NULL
    FROM anytour_hotel_sources a JOIN scope s ON a.external_key = s.legacy_key
    WHERE a.namespace IN ('legacy_catalog', 'anytour_local_id')
    UNION ALL
    SELECT CONCAT('anytour_reverse_source:', a.namespace), NULL, SHA2(a.external_key, 256),
           a.anytour_hotel_id, NULL,
           CASE WHEN a.source_sha256 = SHA2(a.source_json, 256) THEN 'present' ELSE 'unverified_hash' END, NULL
    FROM anytour_hotel_sources a JOIN scope s ON a.anytour_hotel_id = s.own_id
    WHERE a.namespace IN ('legacy_catalog', 'anytour_local_id')
)
SELECT UTC_TIMESTAMP() AS observed_at_utc, COUNT(*) OVER () AS total_rows,
       record_type, namespace_sha256, key_sha256, own_id, tv_id, record_state, revision
FROM evidence
ORDER BY record_type, namespace_sha256, key_sha256, own_id, tv_id, record_state, revision
LIMIT 129;

-- Require all total_rows and fewer than 129 rows. Require BOTH prior checks at target.
-- Missing / moved, unexpected owners, manual changes or bad hashes require owner review.
-- Never infer a free key or permission to write from this diagnostic.
ROLLBACK;
