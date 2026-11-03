-- 产品分类复用通用树节点，面包屑和叶子标记不再作为业务字段持久化。
UPDATE lowcode_model
SET entity_config = COALESCE(entity_config, '{}'::JSONB) || JSONB_BUILD_OBJECT(
        'baseMode', 'INHERITED',
        'baseModels', JSONB_BUILD_ARRAY('BASE_ENTITY'),
        'superTypes', JSONB_BUILD_ARRAY(
            'site.addzero.platform.persistence.model.BaseTreeNode<site.addzero.biz.iot.product.generated.entity.IotProductCategory>'
        ),
        'inheritedRelationCodes', JSONB_BUILD_ARRAY('parent', 'children')
    ),
    update_time = TIMESTAMP '2026-08-24 14:53:00',
    version = version + 1
WHERE model_code = 'iotProductCategory';

DELETE FROM lowcode_query_condition condition
USING lowcode_query query, lowcode_model model
WHERE condition.query_id = query.id
  AND query.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND condition.field_code IN ('breadcrumbIds', 'breadcrumbs', 'leafFlag');

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND field.field_code IN ('breadcrumbIds', 'breadcrumbs', 'leafFlag');

UPDATE lowcode_field field
SET default_value = '0'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND field.field_code = 'deleted';
