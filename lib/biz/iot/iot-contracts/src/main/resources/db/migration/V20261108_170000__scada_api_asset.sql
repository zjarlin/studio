-- 接口资产：Postman 式的「方法 + URL + 头 + 体」配方，事件 HTTP_REQUEST 可直接引用。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN', 'VARIABLE', 'FUNCTION', 'DASHBOARD', 'FLOW', 'SCRIPT', 'SYMBOL', 'CONTROL_LOGIC', 'API'));
