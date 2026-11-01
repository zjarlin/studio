-- 运维工单（保养、维修、巡检、故障上报）从 iot 库拆到独立 contributor iot-workorder：
-- 代码已搬到 //studio/lib/biz/iot-workorder，元数据归属必须一并纠正，否则 iot 的
-- 源码生成仍会按 //studio/lib/biz/iot 期望这些脚手架，而水处理这类不依赖工单库的
-- 应用会因「缺少可编辑的低代码脚手架」直接构建失败。
--
-- 本迁移放在 iot（两个应用都有）而不是 iot-workorder（只有 iot-platform 有），
-- 这样水处理与 iot-platform 的 code_studio 会得到一致的归属；
-- 贡献者行在这里登记，满足 lowcode_definition.code -> metadata_contributor 的外键，
-- 使没有该 contributor 源码的应用也能安全跳过它的生成。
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

-- 十个功能目录改挂到新库；模型/DTO/契约/约定文件都按 feature_id 跟随，无需逐个搬运。
UPDATE ${studioSchema}.library_feature feature
SET library_id = -202611011200001,
    update_time = CURRENT_TIMESTAMP
WHERE feature.feature_code IN (
        'workorder',
        'maintenance',
        'maintenance.task',
        'inspection',
        'inspection.plan',
        'inspection.point',
        'inspection.route',
        'inspection.task',
        'repair',
        'repair.task'
    )
  AND feature.library_id = -202608211700005;

UPDATE ${studioSchema}.library_feature child
SET parent_id = NULL,
    update_time = CURRENT_TIMESTAMP
WHERE child.parent_id IN (
        SELECT feature.id
        FROM ${studioSchema}.library_feature feature
        WHERE feature.library_id = -202611011200001
    )
  AND child.library_id <> -202611011200001;

UPDATE ${studioSchema}.lowcode_definition definition
SET update_time = CURRENT_TIMESTAMP,
    version = definition.version + 1
WHERE definition.code IN ('iot', 'iot-workorder')
  AND definition.definition_type = 'LIBRARY';
