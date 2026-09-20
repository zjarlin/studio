WITH base_model(model_code, base_models) AS (
    VALUES
      ('siteBanner', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('sitePartner', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('companyProfile', ARRAY['BASE_ENTITY']),
      ('companyHistory', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('companyCertificate', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('siteJob', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('contactLead', ARRAY['BASE_ENTITY']),
      ('demoBooking', ARRAY['BASE_ENTITY']),
      ('siteConfig', ARRAY['BASE_ENTITY']),
      ('siteNews', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('siteIndustryInformation', ARRAY['BASE_ENTITY', 'DELETED_TIME']),
      ('richContent', ARRAY['BASE_ENTITY', 'DELETED_TIME'])
)
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        jsonb_set(
            jsonb_set(
                jsonb_set(
                    COALESCE(model.entity_config, '{}'::JSONB),
                    '{baseMode}',
                    '"INHERITED"'::JSONB,
                    TRUE
                ),
                '{baseModels}',
                to_jsonb(base_model.base_models),
                TRUE
            ),
            '{superTypes}',
            '[]'::JSONB,
            TRUE
        ),
        '{inheritedProperties}',
        '[]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-21 15:20:00',
    version = model.version + 1
FROM base_model
WHERE model.model_code = base_model.model_code
  AND model.target_module = ':lib:biz:offcial';

WITH inherited_property AS (
    SELECT
        model.id,
        COALESCE(
            jsonb_agg(
                CASE
                    WHEN property.value ->> 'name' = 'deletedAt' THEN
                        property.value || jsonb_build_object(
                            'name', 'deletedTime',
                            'dbColumn', 'deleted_time',
                            'description', '删除时间'
                        )
                    ELSE property.value
                END
                ORDER BY property.ordinality
            ),
            '[]'::JSONB
        ) AS properties
    FROM lowcode_model model
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(model.entity_config -> 'inheritedProperties', '[]'::JSONB)
    ) WITH ORDINALITY property(value, ordinality)
    WHERE model.model_code IN ('siteProduct', 'siteSolution')
      AND model.target_module = ':lib:biz:offcial'
    GROUP BY model.id
)
UPDATE lowcode_model model
SET entity_config = jsonb_set(model.entity_config, '{inheritedProperties}', inherited_property.properties, TRUE),
    update_time = TIMESTAMP '2026-08-21 15:20:00',
    version = model.version + 1
FROM inherited_property
WHERE model.id = inherited_property.id;

WITH rewritten AS (
    SELECT
        application.application_id,
        jsonb_agg(
            CASE
                WHEN feature.value ->> 'targetModule' = ':lib:biz:offcial' THEN
                    jsonb_set(
                        feature.value,
                        '{modelCodes}',
                        COALESCE(
                            (
                                SELECT jsonb_agg(model_code ORDER BY model_code)
                                FROM jsonb_array_elements_text(
                                    COALESCE(feature.value -> 'modelCodes', '[]'::JSONB)
                                ) model_code
                                WHERE model_code NOT IN ('siteRecord', 'softDeletableSiteRecord')
                            ),
                            '[]'::JSONB
                        ),
                        TRUE
                    )
                ELSE feature.value
            END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) WITH ORDINALITY feature(value, ordinality)
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', rewritten.features, TRUE),
    update_time = TIMESTAMP '2026-08-21 15:20:00',
    version = application.version + 1
FROM rewritten
WHERE application.application_id = rewritten.application_id;

UPDATE lowcode_dto
SET source_model_id = NULL,
    update_time = TIMESTAMP '2026-08-21 15:20:00',
    version = version + 1
WHERE source_model_id IN (
    SELECT id
    FROM lowcode_model
    WHERE model_code IN ('siteRecord', 'softDeletableSiteRecord')
);

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code IN ('siteRecord', 'softDeletableSiteRecord');

DELETE FROM lowcode_relation relation
USING lowcode_model model
WHERE (relation.model_id = model.id OR relation.target_model_id = model.id)
  AND model.model_code IN ('siteRecord', 'softDeletableSiteRecord');

DELETE FROM lowcode_query_condition condition
USING lowcode_query query, lowcode_model model
WHERE condition.query_id = query.id
  AND query.model_id = model.id
  AND model.model_code IN ('siteRecord', 'softDeletableSiteRecord');

DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code IN ('siteRecord', 'softDeletableSiteRecord');

UPDATE lowcode_dictionary dictionary
SET owner_model_id = NULL,
    update_time = TIMESTAMP '2026-08-21 15:20:00'
WHERE owner_model_id IN (
    SELECT id
    FROM lowcode_model
    WHERE model_code IN ('siteRecord', 'softDeletableSiteRecord')
);

DELETE FROM lowcode_model
WHERE model_code IN ('siteRecord', 'softDeletableSiteRecord');
