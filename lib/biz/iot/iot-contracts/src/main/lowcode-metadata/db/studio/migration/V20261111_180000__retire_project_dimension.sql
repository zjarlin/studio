-- 退役「业务项目」维度：租户成为唯一的数据隔离维度。
--
-- 存量的设备/产品/巡检/组态资产都以 project_id 归属，但项目表本身没有租户，
-- 跨租户代访问时无法判权；产品上也没有「一个租户多个项目」的需求。
-- 数据库侧已由 iot-contracts 的 V20261111_180000 把 project_id 删掉、数据归入租户，
-- 这里同步清掉元数据里所有项目相关的模型、关系、查询与页面接线。

-- 1. 五个模型上的 `project` 关联（指向 iotProject）。
DELETE FROM ${studioSchema}.lowcode_relation
WHERE relation_code = 'project';

-- 2. 只服务项目筛选的查询条件与查询本身。
DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT id FROM ${studioSchema}.lowcode_query
    WHERE query_code = 'projectId' OR model_id IN (
        SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProject'
    )
);
DELETE FROM ${studioSchema}.lowcode_query
WHERE query_code = 'projectId' OR model_id IN (
    SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProject'
);

-- 3. 项目模型的字段、模型、页面功能与库定义。
DELETE FROM ${studioSchema}.lowcode_field
WHERE model_id IN (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProject');

DELETE FROM ${studioSchema}.library_feature
WHERE feature_code = 'project'
  AND library_id IN (
      SELECT id FROM ${studioSchema}.lowcode_definition WHERE code = 'biz-project' AND definition_type = 'LIBRARY'
  );

-- 模型挂在 library_feature 上（ON DELETE CASCADE），所以上面的删除也会带走 iotProject。
DELETE FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotProject';

DELETE FROM ${studioSchema}.library_definition
WHERE id IN (SELECT id FROM ${studioSchema}.lowcode_definition WHERE code = 'biz-project');
DELETE FROM ${studioSchema}.lowcode_definition WHERE code = 'biz-project';

-- 4. 设备/产品/巡检计划改由租户隔离：继承 TENANT 基模型。
UPDATE ${studioSchema}.lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        COALESCE(entity_config -> 'baseModels', '[]'::JSONB) || '["TENANT"]'::JSONB
    ),
    update_time = TIMESTAMP '2026-11-11 18:00:00',
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct', 'iotPatrolPlan')
  AND NOT (COALESCE(entity_config -> 'baseModels', '[]'::JSONB) ? 'TENANT');

-- 巡检工单继承 iotWorkOrder（已含 TENANT），不需要重复追加。

-- 5. 设备树此前把「项目」当作树上的节点类型来切数据源，现在直接按租户取数。
UPDATE ${studioSchema}.lowcode_model
SET route_config = (route_config #- '{treeTable,nodeTypeDisplayValues}')
        #- '{treeTable,queryParameterByNodeType,PROJECT}',
    update_time = TIMESTAMP '2026-11-11 18:00:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config #> '{treeTable}' IS NOT NULL;

-- 6. 元数据供体（contributor）随 biz-project 模块一起下线。
DELETE FROM ${studioSchema}.metadata_contributor WHERE id = 'biz-project';
