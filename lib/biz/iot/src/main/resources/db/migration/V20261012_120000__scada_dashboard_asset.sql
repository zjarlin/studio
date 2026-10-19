-- 大屏是项目内的展示编排资产，与画面、变量、函数共用项目修订、成员权限和归档语义。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN','VARIABLE','FUNCTION','DASHBOARD'));
