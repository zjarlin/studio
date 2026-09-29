WITH thing_feature AS (
    SELECT feature.id
    FROM library_feature feature
    INNER JOIN library_definition library ON library.id = feature.library_id
    WHERE library.spec ->> 'dependency' = '//lib/biz/iot'
      AND feature.feature_code = 'thing'
), dto_data(id, dto_code, name, class_name, description) AS (
    VALUES
      (-202608221230001, 'iotThingPropertySpec', '物模型属性配置', 'IotThingPropertySpec', 'IoT 物模型属性配置。'),
      (-202608221230002, 'iotThingEventSpec', '物模型事件配置', 'IotThingEventSpec', 'IoT 物模型事件配置。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types,
    feature_id, status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, dto_data.class_name,
       'STRUCTURE', 'PUBLIC', NULL, 'EXPLICIT', '[]'::JSONB, '[]'::JSONB,
       '[]'::JSONB, '[]'::JSONB, thing_feature.id, 1, 1, dto_data.description,
       TIMESTAMP '2026-08-22 12:30:00', TIMESTAMP '2026-08-22 12:30:00'
FROM dto_data
CROSS JOIN thing_feature
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    annotations = EXCLUDED.annotations,
    super_types = EXCLUDED.super_types,
    feature_id = EXCLUDED.feature_id,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_field field
SET kotlin_type = CASE field.field_code
        WHEN 'propertySpec' THEN 'site.addzero.biz.iot.thing.generated.dto.IotThingPropertySpec'
        WHEN 'eventSpec' THEN 'site.addzero.biz.iot.thing.generated.dto.IotThingEventSpec'
        ELSE field.kotlin_type
    END,
    update_time = TIMESTAMP '2026-08-22 12:30:00'
FROM lowcode_model model
WHERE model.id = field.model_id
  AND model.model_code = 'iotThingModel'
  AND field.field_code IN ('propertySpec', 'eventSpec');
