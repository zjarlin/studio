-- 变更历史补内容摘要（SQLite 版本，与 PostgreSQL 迁移 V20261013_180000 语义一致）。
ALTER TABLE iot_scada_asset_change ADD COLUMN digest VARCHAR(32);
ALTER TABLE iot_scada_asset_change ADD COLUMN content_bytes INTEGER;
