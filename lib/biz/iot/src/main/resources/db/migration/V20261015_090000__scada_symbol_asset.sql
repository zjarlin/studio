-- 项目图库图元沿用同一组态资产表，只扩展允许的资产种类。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN', 'VARIABLE', 'FUNCTION', 'DASHBOARD', 'FLOW', 'SCRIPT', 'SYMBOL'));
