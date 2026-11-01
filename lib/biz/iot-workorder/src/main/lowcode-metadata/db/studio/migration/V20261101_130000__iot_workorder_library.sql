-- 运维工单独立 contributor 的自有登记：单独安装本 contributor（例如只跑
-- iot-workorder 模块的元数据命令）时，库与贡献者行仍必须存在。
-- 两个应用共用的归属纠正写在 iot 的 V20261101_120000，这里只做幂等兜底，
-- 不改动任何功能目录归属，避免与 iot 侧迁移相互覆盖。
INSERT INTO ${studioSchema}.metadata_contributor (id, format_version, migration_location)
VALUES ('iot-workorder', 1, 'classpath:db/studio/metadata/iot-workorder')
ON CONFLICT (id) DO UPDATE SET
    format_version = EXCLUDED.format_version,
    migration_location = EXCLUDED.migration_location;

INSERT INTO ${studioSchema}.lowcode_definition (id, code, display_name, version, status, definition_type, update_time)
VALUES (-202611011200001, 'iot-workorder', '运维工单', 1, 1, 'LIBRARY', CURRENT_TIMESTAMP)
ON CONFLICT (code) DO NOTHING;

INSERT INTO ${studioSchema}.library_definition (id, spec)
SELECT -202611011200001, spec FROM (
    SELECT $library$ {"schemaVersion":3,"description":"保养、维修、巡检与故障上报。","dependency":"//studio/lib/biz/iot-workorder","scanPackage":"site.addzero.biz.iot","packagePrefix":"site.addzero.biz.iot","kind":"BUSINESS","runtimeDependencies":[],"supportedIdentityModes":["LOCAL"],"applicationSelectable":true,"dataScope":{"menuPathPrefixes":["/iot"],"dictionaryTypePrefixes":["iot_"]},"contributorId":"iot-workorder"}$library$::JSONB AS spec
) merged
WHERE NOT EXISTS (
    SELECT 1 FROM ${studioSchema}.library_definition existing
    WHERE existing.id = -202611011200001
);
