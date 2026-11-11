-- 收尾：「业务项目」退役后，模型的 route_config 与 API 契约里仍留着 project 的痕迹。
--
-- 上一步 V20261111_180000 删掉了 iotProject 模型、`project` 关联、projectId 查询，
-- 并把设备树上的 PROJECT 节点类型摘掉。但 route_config 是整块 JSON 快照，
-- 里面的 properties / fetchPaths / queryFields / customOperations 各自还留着一份：
--
--   iotDevice     properties[project]、fetchPaths[project.id]
--   iotProduct    properties[project]、fetchPaths[project.id]
--   iotPatrolPlan properties[project|projectId]、fetchPaths[project.*|projectId]、
--                 queryFields[projectId]
--   iotPatrolTask 同上，外加 customOperations 统计接口的 projectId 参数
--
-- 这些残留会让实体/DTO 生成出 projectId 属性、让 SQLite 运行时契约里出现
-- 指向已删除列的字段（运行时直接报找不到属性），所以必须清干净。
--
-- 约定：
--   * 只删 project 相关条目，其余条目顺序与内容原样保留；
--   * 幂等：重复执行结果相同（没有可删项时 jsonb_agg 返回 NULL，用 COALESCE 兜成 '[]'）；
--   * 只在对应键是数组时改，缺失或类型异常时不动。

-- 1. properties：去掉 `project` / `projectId` 属性（含“所属项目”那种对象属性）。
UPDATE ${studioSchema}.lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{properties}',
        COALESCE((
            SELECT jsonb_agg(property ORDER BY ordinality)
            FROM jsonb_array_elements(route_config -> 'properties') WITH ORDINALITY AS item(property, ordinality)
            WHERE property ->> 'name' NOT IN ('project', 'projectId')
        ), '[]'::JSONB)
    ),
    update_time = TIMESTAMP '2026-11-11 19:30:00',
    version = version + 1
WHERE jsonb_typeof(route_config -> 'properties') = 'array'
  AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(route_config -> 'properties') AS property
      WHERE property ->> 'name' IN ('project', 'projectId')
  );

-- 2. fetchPaths：`project.*` / `project.id` / `projectId` 都是取数路径，一并摘掉。
UPDATE ${studioSchema}.lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{fetchPaths}',
        COALESCE((
            SELECT jsonb_agg(to_jsonb(fetch_path) ORDER BY ordinality)
            FROM jsonb_array_elements_text(route_config -> 'fetchPaths') WITH ORDINALITY AS item(fetch_path, ordinality)
            WHERE fetch_path NOT IN ('project.*', 'project.id', 'projectId')
        ), '[]'::JSONB)
    ),
    update_time = TIMESTAMP '2026-11-11 19:30:00',
    version = version + 1
WHERE jsonb_typeof(route_config -> 'fetchPaths') = 'array'
  AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(route_config -> 'fetchPaths') AS fetch_path
      WHERE fetch_path IN ('project.*', 'project.id', 'projectId')
  );

-- 3. queryFields：列表页的 projectId 筛选条件（属性已不存在，留着会下推成 SQL 报错）。
UPDATE ${studioSchema}.lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{queryFields}',
        COALESCE((
            SELECT jsonb_agg(query_field ORDER BY ordinality)
            FROM jsonb_array_elements(route_config -> 'queryFields') WITH ORDINALITY AS item(query_field, ordinality)
            WHERE query_field ->> 'propertyName' <> 'projectId'
              AND COALESCE(query_field ->> 'parameterName', '') <> 'projectId'
        ), '[]'::JSONB)
    ),
    update_time = TIMESTAMP '2026-11-11 19:30:00',
    version = version + 1
WHERE jsonb_typeof(route_config -> 'queryFields') = 'array'
  AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(route_config -> 'queryFields') AS query_field
      WHERE query_field ->> 'propertyName' = 'projectId'
         OR query_field ->> 'parameterName' = 'projectId'
  );

-- 4. customOperations 的参数：巡检任务统计接口此前按项目过滤。
UPDATE ${studioSchema}.lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                       CASE
                           WHEN jsonb_typeof(operation -> 'parameters') = 'array'
                               THEN jsonb_set(
                                   operation,
                                   '{parameters}',
                                   COALESCE((
                                       SELECT jsonb_agg(parameter ORDER BY parameter_ordinality)
                                       FROM jsonb_array_elements(operation -> 'parameters')
                                                WITH ORDINALITY AS parameter_item(parameter, parameter_ordinality)
                                       WHERE parameter ->> 'name' <> 'projectId'
                                   ), '[]'::JSONB)
                               )
                           ELSE operation
                       END
                       ORDER BY operation_ordinality
                   )
            FROM jsonb_array_elements(route_config -> 'customOperations')
                     WITH ORDINALITY AS operation_item(operation, operation_ordinality)
        )
    ),
    update_time = TIMESTAMP '2026-11-11 19:30:00',
    version = version + 1
WHERE jsonb_typeof(route_config -> 'customOperations') = 'array'
  AND (route_config -> 'customOperations')::TEXT ILIKE '%"projectId"%';

-- 5. API 契约的操作参数：`iotPatrolTaskApplication.statistics` 还挂着 projectId。
UPDATE ${studioSchema}.lowcode_api_contract
SET operations = (
        SELECT jsonb_agg(
                   CASE
                       WHEN jsonb_typeof(operation -> 'parameters') = 'array'
                           THEN jsonb_set(
                               operation,
                               '{parameters}',
                               COALESCE((
                                   SELECT jsonb_agg(parameter ORDER BY parameter_ordinality)
                                   FROM jsonb_array_elements(operation -> 'parameters')
                                            WITH ORDINALITY AS parameter_item(parameter, parameter_ordinality)
                                   WHERE parameter ->> 'name' <> 'projectId'
                               ), '[]'::JSONB)
                           )
                       ELSE operation
                   END
                   ORDER BY operation_ordinality
               )
        FROM jsonb_array_elements(operations) WITH ORDINALITY AS operation_item(operation, operation_ordinality)
    )
WHERE operations::TEXT ILIKE '%"projectId"%';
