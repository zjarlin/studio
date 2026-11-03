-- 后续资产变更保存完整内容，允许按历史版本恢复；旧记录无快照，保持不可恢复状态。
ALTER TABLE iot_scada_asset_change ADD COLUMN content_snapshot TEXT;
