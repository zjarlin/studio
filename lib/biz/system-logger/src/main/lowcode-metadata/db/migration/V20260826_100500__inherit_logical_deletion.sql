-- 日志实体复用通用逻辑删除能力，不再重复声明 deleted 字段。
WITH target(model_code) AS (
    VALUES
        ('apiAccessLog'),
        ('apiErrorLog'),
        ('loginLog'),
        ('operateLog')
)
UPDATE lowcode_model model
SET entity_config = JSONB_SET(
        COALESCE(model.entity_config, '{}'::JSONB),
        '{baseModels}',
        CASE
            WHEN COALESCE(model.entity_config -> 'baseModels', '[]'::JSONB) = '[]'::JSONB
                THEN '["BASE_ENTITY", "DELETED"]'::JSONB
            ELSE ((model.entity_config -> 'baseModels') - 'DELETED'::TEXT) || '["DELETED"]'::JSONB
        END,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-26 10:05:00',
    version = version + 1
FROM target
WHERE model.model_code = target.model_code;

WITH target(model_code) AS (
    VALUES
        ('apiAccessLog'),
        ('apiErrorLog'),
        ('loginLog'),
        ('operateLog')
)
DELETE FROM lowcode_field field
USING lowcode_model model, target
WHERE field.model_id = model.id
  AND model.model_code = target.model_code
  AND field.field_code = 'deleted';
