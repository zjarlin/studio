-- 分类只承担命名分组；关系图类型统一由 BaseNode.nodeType 表达。
UPDATE lowcode_model
SET entity_config = (COALESCE(entity_config, '{}'::JSONB) - 'superTypes' - 'inheritedRelationCodes') ||
        JSONB_BUILD_OBJECT(
            'baseMode', 'INHERITED',
            'baseModels', JSONB_BUILD_ARRAY('NODE')
        ),
    route_config = (COALESCE(route_config, '{}'::JSONB) - 'tree') || JSONB_BUILD_OBJECT(
        'fetchPaths', '[]'::JSONB,
        'properties', '[]'::JSONB,
        'queryFields', '[]'::JSONB,
        'enabledOperations', COALESCE(
            (
                SELECT JSONB_AGG(operation.value ORDER BY operation.ordinality)
                FROM JSONB_ARRAY_ELEMENTS(COALESCE(route_config -> 'enabledOperations', '[]'::JSONB))
                    WITH ORDINALITY AS operation(value, ordinality)
                WHERE operation.value <> '"TREE"'::JSONB
            ),
            '[]'::JSONB
        )
    ),
    update_time = TIMESTAMP '2026-08-26 09:15:00',
    version = version + 1
WHERE model_code IN ('iotDeviceCategory', 'iotProductCategory');

DELETE FROM lowcode_query_condition condition
USING lowcode_query query, lowcode_model model
WHERE condition.query_id = query.id
  AND query.model_id = model.id
  AND model.model_code IN ('iotDeviceCategory', 'iotProductCategory');

DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code IN ('iotDeviceCategory', 'iotProductCategory');

DELETE FROM lowcode_relation relation
USING lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code IN ('iotDeviceCategory', 'iotProductCategory');

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code IN ('iotDeviceCategory', 'iotProductCategory');

WITH normalized_contract AS (
    SELECT contract.id,
           COALESCE(JSONB_AGG(operation.value ORDER BY operation.ordinality), '[]'::JSONB) AS operations
    FROM lowcode_api_contract contract
    CROSS JOIN LATERAL JSONB_ARRAY_ELEMENTS(contract.operations)
        WITH ORDINALITY AS operation(value, ordinality)
    WHERE contract.contract_code = 'iotCatalogQuery'
      AND operation.value ->> 'operationCode' NOT IN (
          'findProductTree',
          'findDeviceCategoryTree',
          'findPowerTopologyCategories'
      )
    GROUP BY contract.id
)
UPDATE lowcode_api_contract contract
SET operations = normalized.operations,
    update_time = TIMESTAMP '2026-08-26 09:15:00',
    version = contract.version + 1
FROM normalized_contract normalized
WHERE contract.id = normalized.id
  AND contract.operations IS DISTINCT FROM normalized.operations;

WITH normalized_dto AS (
    SELECT dto.id,
           JSONB_AGG(
               CASE field.value ->> 'name'
                   WHEN 'code' THEN JSONB_SET(
                       field.value,
                       '{schema,description}', TO_JSONB('节点类型编码。'::TEXT), TRUE
                   )
                   WHEN 'desc' THEN JSONB_SET(
                       field.value,
                       '{schema,description}', TO_JSONB('节点类型名称。'::TEXT), TRUE
                   )
                   ELSE field.value
               END
               ORDER BY field.ordinality
           ) AS fields
    FROM lowcode_dto dto
    CROSS JOIN LATERAL JSONB_ARRAY_ELEMENTS(dto.fields)
        WITH ORDINALITY AS field(value, ordinality)
    WHERE dto.dto_code = 'deviceNodeTypeTreeOutput'
      AND field.value ->> 'name' <> 'categoryId'
    GROUP BY dto.id
)
UPDATE lowcode_dto dto
SET fields = normalized.fields,
    description = '设备供电拓扑节点类型树输出。',
    update_time = TIMESTAMP '2026-08-26 09:15:00',
    version = dto.version + 1
FROM normalized_dto normalized
WHERE dto.id = normalized.id
  AND dto.fields IS DISTINCT FROM normalized.fields;
