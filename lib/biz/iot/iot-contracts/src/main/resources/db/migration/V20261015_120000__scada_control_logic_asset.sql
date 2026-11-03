-- FBD 与 SFC 控制逻辑沿用同一组态资产表。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN', 'VARIABLE', 'FUNCTION', 'DASHBOARD', 'FLOW', 'SCRIPT', 'SYMBOL', 'CONTROL_LOGIC'));
