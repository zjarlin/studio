UPDATE library_definition
SET spec = jsonb_set(
    spec,
    '{runtimeDependencies}',
    '["//lib/provider/iot-beilai","//studio/lib/iot/impl-iot-modbus","//studio/lib/iot/impl-iot-s7","//studio/lib/iot/impl-iot-sixin","//studio/lib/iot/impl-iot-xunrao"]'::jsonb,
    true
)
WHERE spec ->> 'dependency' = '//lib/biz/iot';
