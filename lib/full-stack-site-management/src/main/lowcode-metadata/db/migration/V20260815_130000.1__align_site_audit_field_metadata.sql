CREATE OR REPLACE FUNCTION pg_temp.rename_site_audit_metadata(metadata JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
AS $$
DECLARE
    renamed JSONB;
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
                    pg_temp.rename_site_audit_metadata(item_value)
                ),
                '{}'::JSONB
            )
            INTO renamed
            FROM jsonb_each(metadata) AS item(item_key, item_value);
            RETURN renamed;
        WHEN 'array' THEN
            SELECT COALESCE(
                jsonb_agg(pg_temp.rename_site_audit_metadata(item_value) ORDER BY ordinality),
                '[]'::JSONB
            )
            INTO renamed
            FROM jsonb_array_elements(metadata) WITH ORDINALITY AS item(item_value, ordinality);
            RETURN renamed;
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

WITH renamed_model AS (
    SELECT
        model.id,
        pg_temp.rename_site_audit_metadata(model.entity_config) AS entity_config
    FROM lowcode_model model
    WHERE model.target_module = ':lib:biz:offcial'
), audit_position AS (
    SELECT
        renamed_model.id,
        COALESCE(
            max(inherited.ordinality) FILTER (WHERE inherited.property ->> 'name' = 'updateTime'),
            3
        ) * 10 AS insert_after
    FROM renamed_model
    CROSS JOIN LATERAL jsonb_array_elements(
        renamed_model.entity_config -> 'inheritedProperties'
    ) WITH ORDINALITY AS inherited(property, ordinality)
    GROUP BY renamed_model.id
), ordered_property AS (
    SELECT
        renamed_model.id,
        inherited.property,
        inherited.ordinality * 10 AS order_no
    FROM renamed_model
    CROSS JOIN LATERAL jsonb_array_elements(
        renamed_model.entity_config -> 'inheritedProperties'
    ) WITH ORDINALITY AS inherited(property, ordinality)
    WHERE inherited.property ->> 'name' NOT IN ('updater', 'creator')

    UNION ALL

    SELECT
        audit_position.id,
        jsonb_build_object(
            'name', 'updater',
            'kotlinType', 'Long',
            'dbColumn', 'updater',
            'required', FALSE,
            'id', FALSE,
            'description', '更新人'
        ),
        audit_position.insert_after + 1
    FROM audit_position

    UNION ALL

    SELECT
        audit_position.id,
        jsonb_build_object(
            'name', 'creator',
            'kotlinType', 'Long',
            'dbColumn', 'creator',
            'required', FALSE,
            'id', FALSE,
            'description', '创建人'
        ),
        audit_position.insert_after + 2
    FROM audit_position
), inherited_property AS (
    SELECT
        ordered_property.id,
        jsonb_agg(ordered_property.property ORDER BY ordered_property.order_no) AS properties
    FROM ordered_property
    GROUP BY ordered_property.id
)
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        renamed_model.entity_config,
        '{inheritedProperties}',
        inherited_property.properties
    ),
    dto_definitions = pg_temp.rename_site_audit_metadata(model.dto_definitions),
    update_time = CURRENT_TIMESTAMP,
    version = model.version + 1
FROM renamed_model
JOIN inherited_property ON inherited_property.id = renamed_model.id
WHERE model.id = renamed_model.id;

UPDATE lowcode_api_contract
SET operations = pg_temp.rename_site_audit_metadata(operations),
    update_time = CURRENT_TIMESTAMP,
    version = version + 1
WHERE target_module = ':lib:biz:offcial';

DROP FUNCTION pg_temp.rename_site_audit_metadata(JSONB);
