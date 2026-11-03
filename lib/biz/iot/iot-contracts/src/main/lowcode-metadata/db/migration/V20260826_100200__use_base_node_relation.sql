WITH relation_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'iotDeviceRelation'
), relation_queries AS (
    SELECT query.id
    FROM lowcode_query query
    JOIN relation_model model ON model.id = query.model_id
)
DELETE FROM lowcode_query_condition condition
USING relation_queries query
WHERE condition.query_id = query.id;

DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code = 'iotDeviceRelation';

DELETE FROM lowcode_relation relation
USING lowcode_model source
WHERE relation.model_id = source.id
  AND (
      source.model_code = 'iotDeviceRelation'
      OR (source.model_code = 'iotDevice' AND relation.relation_code IN ('parentRelations', 'childrenRelations'))
  );

DELETE FROM lowcode_relation relation
USING lowcode_model target
WHERE relation.target_model_id = target.id
  AND target.model_code = 'iotDeviceRelation';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotDeviceRelation';

UPDATE lowcode_dto dto
SET source_model_id = NULL,
    update_time = TIMESTAMP '2026-08-26 10:02:00',
    version = dto.version + 1
FROM lowcode_model model
WHERE dto.source_model_id = model.id
  AND model.model_code = 'iotDeviceRelation';

UPDATE lowcode_dictionary dictionary
SET owner_model_id = NULL,
    update_time = TIMESTAMP '2026-08-26 10:02:00'
FROM lowcode_model model
WHERE dictionary.owner_model_id = model.id
  AND model.model_code = 'iotDeviceRelation';

UPDATE library_feature feature
SET description = '设备、分类和拓扑服务。',
    update_time = TIMESTAMP '2026-08-26 10:02:00'
FROM lowcode_model model
WHERE feature.id = model.feature_id
  AND model.model_code = 'iotDevice';

DELETE FROM lowcode_model
WHERE model_code = 'iotDeviceRelation';

WITH relation_type AS (
    SELECT JSONB_BUILD_OBJECT(
        'qualifiedName', 'kotlin.collections.List',
        'arguments', JSONB_BUILD_ARRAY(JSONB_BUILD_OBJECT(
            'qualifiedName', 'site.addzero.platform.persistence.model.BaseNodeRelation',
            'arguments', '[]'::JSONB,
            'nullable', FALSE
        )),
        'nullable', FALSE
    ) AS value
), normalized AS (
    SELECT dto.id,
           JSONB_AGG(
               CASE WHEN field.value ->> 'name' = 'relations' THEN
                   JSONB_BUILD_OBJECT(
                       'name', 'relations',
                       'nullability', 'NON_NULL',
                       'kotlinType', relation_type.value,
                       'description', '拓扑关系。'
                   )
               ELSE field.value END
               ORDER BY field.ordinality
           ) AS fields
    FROM lowcode_dto dto
    CROSS JOIN relation_type
    CROSS JOIN LATERAL JSONB_ARRAY_ELEMENTS(dto.fields)
        WITH ORDINALITY AS field(value, ordinality)
    WHERE dto.dto_code IN ('iotDeviceTopologyGraphOutput', 'deviceTopologyTreeGraph')
    GROUP BY dto.id, relation_type.value
)
UPDATE lowcode_dto dto
SET fields = normalized.fields,
    update_time = TIMESTAMP '2026-08-26 10:02:00',
    version = dto.version + 1
FROM normalized
WHERE dto.id = normalized.id
  AND dto.fields IS DISTINCT FROM normalized.fields;
