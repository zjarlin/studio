-- 变更历史补内容摘要：把该次写入的资产内容摘要（规范化 JSON 的 SHA-256 前 16 位）一起存下来，
-- 历史因此可以两两对比「内容是否真的变过」，而不只是看修订号。
ALTER TABLE iot_scada_asset_change ADD COLUMN digest VARCHAR(32);
-- 变更的内容大小，便于辨认「大改动 / 小改动」，不存原文（原文仍以资产当前版本为准）。
ALTER TABLE iot_scada_asset_change ADD COLUMN content_bytes INTEGER;
