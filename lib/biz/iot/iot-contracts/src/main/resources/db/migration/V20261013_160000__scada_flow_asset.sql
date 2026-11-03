-- 流程编排是项目内的自动化资产，与画面、大屏、变量、函数共用项目修订、成员权限和归档语义。
-- 不新建独立流程工程注册表：流程归属业务项目 iot_project，由后端 JVM 解释执行。
ALTER TABLE iot_scada_asset DROP CONSTRAINT IF EXISTS iot_scada_asset_kind_check;
ALTER TABLE iot_scada_asset ADD CONSTRAINT iot_scada_asset_kind_check
    CHECK (kind IN ('SCREEN','VARIABLE','FUNCTION','DASHBOARD','FLOW'));
