-- 脚本资产：把「脚本语言」页的脚本从页面草稿变成项目资产，可保存、可版本化、可随工程包迁移。
-- kind 集合在流程迁移（V20261013_160000）基础上追加 SCRIPT，不减少任何既有类型。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN', 'VARIABLE', 'FUNCTION', 'DASHBOARD', 'FLOW', 'SCRIPT'));
