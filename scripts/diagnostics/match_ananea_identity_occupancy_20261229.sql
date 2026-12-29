-- MATCH owner review only: AnyTour 7300 / LOCAL TV 151010.
-- Use the existing identity-registry connection and retain the result privately.
-- A successful read supplies evidence only. Review eligibility and write approval separately.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY;

WITH
scope AS (
    SELECT 7300 AS own_id, 151010 AS tv_id, '151010' AS legacy_key
),
bridge AS (
    SELECT l.old_local_id, l.tv_id
    FROM local_tv_legacy_links l JOIN scope s ON l.old_local_id = s.own_id
    UNION
    SELECT l.old_local_id, l.tv_id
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
evidence AS (
    SELECT 'scope' AS record_type, NULL AS key_sha256, s.own_id,
           s.tv_id, 'expected' AS record_state, NULL AS revision
    FROM scope s
    UNION ALL
    SELECT 'anytour_profile', NULL, p.id, NULL,
           CASE WHEN p.is_active = 1 THEN 'active' ELSE 'inactive' END, p.revision
    FROM anytour_hotels p JOIN scope s ON p.id = s.own_id
    UNION ALL
    SELECT 'local_tv', NULL, NULL, h.id, h.state, h.revision
    FROM local_tv_hotels h JOIN targets t ON h.id = t.tv_id
    UNION ALL
    SELECT 'legacy_bridge', NULL, b.old_local_id, b.tv_id,
           CASE WHEN h.id IS NOT NULL AND h.state <> 'excluded' THEN 'resolves' ELSE 'inactive' END, h.revision
    FROM bridge b LEFT JOIN local_tv_hotels h ON h.id = b.tv_id
    UNION ALL
    SELECT CONCAT('anytour_source:', a.namespace), SHA2(a.external_key, 256),
           a.anytour_hotel_id, NULL, 'present', NULL
    FROM anytour_hotel_sources a JOIN scope s ON a.external_key = s.legacy_key
    WHERE a.namespace IN ('legacy_catalog', 'anytour_local_id')
    UNION ALL
    SELECT CONCAT('anytour_reverse_source:', a.namespace), SHA2(a.external_key, 256),
           a.anytour_hotel_id, NULL, 'present', NULL
    FROM anytour_hotel_sources a JOIN scope s ON a.anytour_hotel_id = s.own_id
    WHERE a.namespace IN ('legacy_catalog', 'anytour_local_id')
    UNION ALL
    SELECT 'supplier_identity', SHA2(CONCAT(i.supplier_namespace, ':', i.external_hotel_id), 256),
           NULL, i.local_hotel_id, i.decision_status, NULL
    FROM andromeda_hotel_identities i
    JOIN supplier_keys k ON i.supplier_namespace = k.supplier_namespace
                        AND i.external_hotel_id = k.external_hotel_id
    UNION ALL
    SELECT 'anex_mapping', SHA2(CAST(m.anex_hotel_id AS CHAR), 256), NULL, m.catalog_hotel_id,
           CASE WHEN m.enabled = 1 THEN 'enabled' ELSE 'disabled' END, NULL
    FROM anex_hotel_search_mappings m JOIN anex_keys k ON m.anex_hotel_id = k.anex_hotel_id
    UNION ALL
    SELECT 'anex_manual_decision', SHA2(CAST(d.anex_hotel_id AS CHAR), 256),
           NULL, d.catalog_hotel_id, d.decision_status, NULL
    FROM anex_hotel_decisions d JOIN anex_keys k ON d.anex_hotel_id = k.anex_hotel_id
    UNION ALL
    SELECT 'anex_exclusion', SHA2(CAST(e.anex_hotel_id AS CHAR), 256),
           NULL, e.catalog_hotel_id, 'excluded', NULL
    FROM anex_review_pair_exclusions e JOIN anex_keys k ON e.anex_hotel_id = k.anex_hotel_id
)
SELECT UTC_TIMESTAMP() AS observed_at_utc, record_type, key_sha256, own_id, tv_id, record_state, revision
FROM evidence
ORDER BY record_type, key_sha256, own_id, tv_id, record_state, revision
LIMIT 129;

-- Treat 129 rows as overflow. An incomplete result cannot establish an absent link.
ROLLBACK;
