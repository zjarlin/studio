-- 驱动与协议实现原先在 //studio/lib/iot/*，现合并进 //studio/lib/biz/iot/*：业务聚合与协议
-- 驱动由同一宿主应用一起引入，拆成两棵树只有维护成本。已发布的迁移保留原路径作为
-- 历史（应用在旧版本里已执行过），这里按新路径覆写运行时依赖。
UPDATE ${studioSchema}.library_definition AS library
SET spec = jsonb_set(
    library.spec,
    '{runtimeDependencies}',
    '["//studio/lib/biz/iot/impl-iot-modbus", "//studio/lib/biz/iot/impl-iot-s7", "//studio/lib/biz/iot/impl-iot-sixin", "//studio/lib/biz/iot/impl-iot-xunrao"]'::JSONB
)
FROM ${studioSchema}.lowcode_definition AS definition
WHERE definition.id = library.id
  AND definition.code = '${contributorId}';
