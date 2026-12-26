-- Additive shadow schema. No changes to source observations or publication.
CREATE TABLE IF NOT EXISTS hotel_price_minima_versions_v2 (
  generation_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  source_epoch BIGINT UNSIGNED NOT NULL,
  source_high_water BIGINT UNSIGNED NOT NULL,
  roster_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expected_hotels INT UNSIGNED NOT NULL,
  payload_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state ENUM('building','ready') NOT NULL,
  offered INT UNSIGNED NOT NULL DEFAULT 0,
  no_fresh INT UNSIGNED NOT NULL DEFAULT 0,
  unread INT UNSIGNED NOT NULL DEFAULT 0,
  built_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hotel_price_minima_items_v2 (
  generation_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  tourvisor_hotel_id BIGINT UNSIGNED NOT NULL,
  state ENUM('offer','no_fresh_observation','unread') NOT NULL,
  observation_id BIGINT UNSIGNED NULL,
  record_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  price DECIMAL(14,2) NULL,
  snapshot_json MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  PRIMARY KEY(generation_sha256,tourvisor_hotel_id),
  CONSTRAINT fk_hpmi_v2_generation FOREIGN KEY(generation_sha256)
    REFERENCES hotel_price_minima_versions_v2(generation_sha256),
  CONSTRAINT ck_hpmi_v2_payload CHECK(
    (state='offer' AND observation_id IS NOT NULL AND record_id IS NOT NULL AND price>0 AND snapshot_json IS NOT NULL AND JSON_VALID(snapshot_json))
    OR (state IN ('no_fresh_observation','unread') AND observation_id IS NULL AND record_id IS NULL AND price IS NULL AND snapshot_json IS NULL)
  )
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hotel_price_minima_head_v2 (
  singleton TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  generation_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  CONSTRAINT ck_hpmh_v2_single CHECK(singleton=1),
  CONSTRAINT fk_hpmh_v2_generation FOREIGN KEY(generation_sha256)
    REFERENCES hotel_price_minima_versions_v2(generation_sha256)
) ENGINE=InnoDB;
INSERT IGNORE INTO hotel_price_minima_head_v2(singleton,generation_sha256) VALUES(1,NULL);
CREATE OR REPLACE VIEW hotel_price_minima_current_v2 AS
  SELECT i.tourvisor_hotel_id,i.state,i.observation_id,i.record_id,i.price,i.snapshot_json,
         i.generation_sha256,v.source_epoch,v.source_high_water
  FROM hotel_price_minima_head_v2 h
  JOIN hotel_price_minima_versions_v2 v ON h.generation_sha256=v.generation_sha256 AND v.state='ready'
  JOIN hotel_price_minima_items_v2 i ON i.generation_sha256=v.generation_sha256
  WHERE h.singleton=1;
