UPDATE ${studioSchema}.library_definition AS library
SET spec = jsonb_set(
    library.spec,
    '{runtimeDependencies}',
    '["//studio/lib/iot/impl-iot-modbus", "//studio/lib/iot/impl-iot-s7", "//studio/lib/iot/impl-iot-sixin", "//studio/lib/iot/impl-iot-xunrao"]'::JSONB
)
FROM ${studioSchema}.lowcode_definition AS definition
WHERE definition.id = library.id
  AND definition.code = '${contributorId}';
