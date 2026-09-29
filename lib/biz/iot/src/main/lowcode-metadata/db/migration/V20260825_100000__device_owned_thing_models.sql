UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        COALESCE(
            (
                SELECT JSONB_AGG(base_model.value ORDER BY base_model.ordinality)
                FROM JSONB_ARRAY_ELEMENTS_TEXT(
                    COALESCE(entity_config -> 'baseModels', '[]'::JSONB)
                ) WITH ORDINALITY AS base_model(value, ordinality)
                WHERE base_model.value <> 'TENANT'
            ),
            '[]'::JSONB
        )
    ),
    update_time = TIMESTAMP '2026-08-25 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotDevice'
  AND field.field_code = 'tenantId';

WITH relation_data(
    id, model_code, order_no, relation_code, label, relation_type,
    target_model_code, join_column, mapped_by
) AS (
    VALUES
        (-20260825100001, 'iotDevice', 106, 'thingModels', '设备自有物模型', 'ONE_TO_MANY', 'iotThingModel', NULL, 'device'),
        (-20260825100002, 'iotThingModel', 101, 'device', '所属设备', 'MANY_TO_ONE', 'iotDevice', 'device_id', NULL)
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label,
    relation_type, target_model_id, join_column, mapped_by, required,
    list_visible, form_visible
)
SELECT
    relation_data.id,
    TIMESTAMP '2026-08-25 10:00:00',
    TIMESTAMP '2026-08-25 10:00:00',
    source.id,
    relation_data.order_no,
    relation_data.relation_code,
    relation_data.label,
    relation_data.relation_type,
    target.id,
    relation_data.join_column,
    relation_data.mapped_by,
    FALSE,
    TRUE,
    TRUE
FROM relation_data
JOIN lowcode_model source ON source.model_code = relation_data.model_code
JOIN lowcode_model target ON target.model_code = relation_data.target_model_code
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND (
      (model.model_code = 'iotDevice' AND field.field_code IN ('thingModels', 'thingModelIds'))
      OR (model.model_code = 'iotThingModel' AND field.field_code IN ('device', 'deviceId'))
  );

UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT JSONB_AGG(property.value ORDER BY property.ordinality)
                FROM JSONB_ARRAY_ELEMENTS(
                    COALESCE(entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' NOT IN ('productThingModels', 'allThingModels')
            ),
            '[]'::JSONB
        )
    ),
    update_time = TIMESTAMP '2026-08-25 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{formulaProperties}',
        COALESCE(
            (
                SELECT JSONB_AGG(property.value ORDER BY property.ordinality)
                FROM JSONB_ARRAY_ELEMENTS(
                    COALESCE(entity_config -> 'formulaProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' <> 'allThingModels'
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"allThingModels",
            "label":"全部有效物模型",
            "kotlinType":"List<site.addzero.biz.iot.thing.generated.entity.IotThingModel>",
            "kind":"KOTLIN",
            "expression":"site.addzero.biz.iot.thing.mergeThingModels(product?.thingModels.orEmpty(), thingModels)",
            "dependencies":[
              "product.thingModels.identifier",
              "product.thingModels.type",
              "thingModels.identifier",
              "thingModels.type"
            ],
            "nullable":false,
            "description":"产品物模型与设备自有物模型的有效合并结果，设备定义覆盖产品同类型同标识定义。"
          }
        ]$json$::JSONB
    ),
    update_time = TIMESTAMP '2026-08-25 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        (
            SELECT COALESCE(JSONB_AGG(path ORDER BY path), '[]'::JSONB)
            FROM (
                SELECT DISTINCT existing.path
                FROM JSONB_ARRAY_ELEMENTS_TEXT(
                    COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB)
                ) AS existing(path)
                WHERE existing.path <> 'productThingModels'
                UNION
                SELECT desired.path
                FROM (VALUES
                    ('allThingModels'),
                    ('product.thingModels.*'),
                    ('thingModels.*')
                ) AS desired(path)
            ) paths
        )
    ),
    update_time = TIMESTAMP '2026-08-25 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        (
            SELECT COALESCE(JSONB_AGG(path ORDER BY path), '[]'::JSONB)
            FROM (
                SELECT DISTINCT existing.path
                FROM JSONB_ARRAY_ELEMENTS_TEXT(
                    COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB)
                ) AS existing(path)
                UNION
                SELECT desired.path
                FROM (VALUES ('device.id'), ('device.name')) AS desired(path)
            ) paths
        )
    ),
    update_time = TIMESTAMP '2026-08-25 10:00:00',
    version = version + 1
WHERE model_code = 'iotThingModel';
