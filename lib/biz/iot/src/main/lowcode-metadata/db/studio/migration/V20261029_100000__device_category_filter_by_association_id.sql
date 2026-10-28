-- 设备列表的「设备分类」筛选原来指向瞬态属性 categoryBreadcrumbs：
-- 瞬态属性只在内存里算，不能下推到 SQL，查询时 Jimmer 建表达式直接报
-- `Cannot create prop expression for transient property`；而控制器侧把它忽略时又会
-- 让整条过滤条件静默失效，返回全部设备。
--
-- 设备分类是多对多关联 categories，查询侧应使用关联编号别名 categoryIds（走 exists），
-- 参数名仍保持 categoryId，前端只关心「按分类收窄」这一件事。
DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT query.id
    FROM ${studioSchema}.lowcode_query query
    JOIN ${studioSchema}.lowcode_model model ON model.id = query.model_id
    WHERE model.model_code = 'iotDevice'
      AND query.query_code = 'categoryBreadcrumbs'
);

DELETE FROM ${studioSchema}.lowcode_query
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotDevice')
  AND query_code = 'categoryBreadcrumbs';

WITH target AS (
    SELECT model.id AS model_id
    FROM ${studioSchema}.lowcode_model model
    WHERE model.model_code = 'iotDevice'
), upserted AS (
    INSERT INTO ${studioSchema}.lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT -20261029100001, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, target.model_id,
           3, 'categoryId', '设备分类', 'AND'
    FROM target
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        order_no = EXCLUDED.order_no,
        label = EXCLUDED.label,
        query_logic = EXCLUDED.query_logic
    RETURNING id
)
INSERT INTO ${studioSchema}.lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT -20261029100002, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, upserted.id, 1, 'categoryIds',
       'EQ', 'SINGLE', 'categoryId'
FROM upserted
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

UPDATE ${studioSchema}.lowcode_model
SET version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE model_code = 'iotDevice';
