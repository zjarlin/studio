-- 重新统一被后续迁移写回旧命名的审计字段元数据。
CREATE OR REPLACE FUNCTION pg_temp.normalize_audit_metadata(metadata JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $$
DECLARE
    normalized JSONB;
BEGIN
    IF metadata IS NULL THEN
        RETURN NULL;
    END IF;

    CASE jsonb_typeof(metadata)
        WHEN 'object' THEN
            SELECT COALESCE(
                jsonb_object_agg(
                    CASE item_key
                        WHEN 'createdAt' THEN 'createTime'
                        WHEN 'updatedAt' THEN 'updateTime'
                        ELSE item_key
                    END,
                    pg_temp.normalize_audit_metadata(item_value)
                ),
                '{}'::JSONB
            )
            INTO normalized
            FROM jsonb_each(metadata) AS item(item_key, item_value);
            RETURN normalized;
        WHEN 'array' THEN
            SELECT COALESCE(
                jsonb_agg(pg_temp.normalize_audit_metadata(item_value) ORDER BY ordinality),
                '[]'::JSONB
            )
            INTO normalized
            FROM jsonb_array_elements(metadata) WITH ORDINALITY AS item(item_value, ordinality);
            RETURN normalized;
        WHEN 'string' THEN
            RETURN CASE metadata #>> '{}'
                WHEN 'createdAt' THEN to_jsonb('createTime'::TEXT)
                WHEN 'updatedAt' THEN to_jsonb('updateTime'::TEXT)
                WHEN 'created_at' THEN to_jsonb('create_time'::TEXT)
                WHEN 'updated_at' THEN to_jsonb('update_time'::TEXT)
                ELSE metadata
            END;
        ELSE
            RETURN metadata;
    END CASE;
END $$;

WITH aligned_model AS (
    SELECT
        model.id,
        pg_temp.normalize_audit_metadata(model.entity_config) AS entity_config,
        pg_temp.normalize_audit_metadata(model.dto_definitions) AS dto_definitions
    FROM lowcode_model model
    WHERE model.target_module = ':lib:biz:offcial'
)
UPDATE lowcode_model model
SET entity_config = aligned.entity_config,
    dto_definitions = aligned.dto_definitions,
    update_time = TIMESTAMP '2026-08-17 08:50:00',
    version = model.version + 1
FROM aligned_model aligned
WHERE model.id = aligned.id
  AND (
      model.entity_config IS DISTINCT FROM aligned.entity_config
      OR model.dto_definitions IS DISTINCT FROM aligned.dto_definitions
  );

WITH aligned_contract AS (
    SELECT
        contract.id,
        pg_temp.normalize_audit_metadata(contract.operations) AS operations
    FROM lowcode_api_contract contract
    WHERE contract.target_module = ':lib:biz:offcial'
)
UPDATE lowcode_api_contract contract
SET operations = aligned.operations,
    update_time = TIMESTAMP '2026-08-17 08:50:00',
    version = contract.version + 1
FROM aligned_contract aligned
WHERE contract.id = aligned.id
  AND contract.operations IS DISTINCT FROM aligned.operations;

DROP FUNCTION pg_temp.normalize_audit_metadata(JSONB);
