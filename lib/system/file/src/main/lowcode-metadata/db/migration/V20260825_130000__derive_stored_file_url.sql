-- 文件访问地址由文件编号计算，不持久化部署环境相关信息。
WITH stored_file_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'storedFile'
)
DELETE FROM lowcode_query_condition condition
USING lowcode_query query, stored_file_model model
WHERE condition.query_id = query.id
  AND query.model_id = model.id
  AND (
      query.query_code = 'url'
      OR condition.field_code = 'url'
  );

WITH stored_file_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'storedFile'
)
DELETE FROM lowcode_query query
USING stored_file_model model
WHERE query.model_id = model.id
  AND query.query_code = 'url';

WITH stored_file_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'storedFile'
)
DELETE FROM lowcode_field field
USING stored_file_model model
WHERE field.model_id = model.id
  AND field.field_code = 'url';

WITH stored_file_config AS (
    SELECT model.id,
           JSONB_SET(
               JSONB_SET(
                   JSONB_SET(
                       COALESCE(model.entity_config, '{}'::JSONB),
                       '{properties}',
                       COALESCE(
                           (
                               SELECT JSONB_AGG(property.value ORDER BY property.ordinality)
                               FROM JSONB_ARRAY_ELEMENTS(
                                   COALESCE(model.entity_config -> 'properties', '[]'::JSONB)
                               ) WITH ORDINALITY AS property(value, ordinality)
                               WHERE property.value ->> 'name' <> 'url'
                           ),
                           '[]'::JSONB
                       ),
                       TRUE
                   ),
                   '{queryFields}',
                   COALESCE(
                       (
                           SELECT JSONB_AGG(query_field.value ORDER BY query_field.ordinality)
                           FROM JSONB_ARRAY_ELEMENTS(
                               COALESCE(model.entity_config -> 'queryFields', '[]'::JSONB)
                           ) WITH ORDINALITY AS query_field(value, ordinality)
                           WHERE query_field.value ->> 'propertyName' <> 'url'
                       ),
                       '[]'::JSONB
                   ),
                   TRUE
               ),
               '{formulaProperties}',
               COALESCE(
                   (
                       SELECT JSONB_AGG(property.value ORDER BY property.ordinality)
                       FROM JSONB_ARRAY_ELEMENTS(
                           COALESCE(model.entity_config -> 'formulaProperties', '[]'::JSONB)
                       ) WITH ORDINALITY AS property(value, ordinality)
                       WHERE property.value ->> 'propertyCode' <> 'url'
                   ),
                   '[]'::JSONB
               ) || $json$[
                 {
                   "propertyCode":"url",
                   "label":"文件公开访问地址",
                   "kotlinType":"String",
                   "kind":"KOTLIN",
                   "expression":"\"/infra/file/content/$id\"",
                   "dependencies":["id"],
                   "nullable":false,
                   "description":"根据文件编号计算的统一内容接口相对路径。"
                 }
               ]$json$::JSONB,
               TRUE
           ) AS entity_config
    FROM lowcode_model model
    WHERE model.model_code = 'storedFile'
)
UPDATE lowcode_model model
SET entity_config = config.entity_config,
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-25 13:00:00'
FROM stored_file_config config
WHERE model.id = config.id
  AND model.entity_config IS DISTINCT FROM config.entity_config;

WITH upload_contracts AS (
    SELECT $json$
           {
             "contentType":"application/json",
             "required":true,
             "description":"Yudao 兼容上传结果，data 为统一内容接口的相对路径。",
             "schema":{
               "type":"string",
               "description":"GET /infra/file/content/{id} 的相对路径。"
             }
           }
           $json$::JSONB AS legacy_response,
           $json$
           {
             "contentType":"application/json",
             "required":true,
             "description":"文件上传结果，仅包含字符串 id 和相对 url。",
             "schema":{"typeRef":{"dtoCode":"fileUploadOutput"}}
           }
           $json$::JSONB AS identified_response
), updated_route AS (
    SELECT model.id,
           JSONB_SET(
               model.route_config,
               '{customOperations}',
               (
                   SELECT JSONB_AGG(
                       CASE operation.value ->> 'operationCode'
                           WHEN 'uploadFile' THEN operation.value || JSONB_BUILD_OBJECT(
                               'name', '上传文件',
                               'description',
                               'Yudao 兼容上传接口。CommonResult.data 直接返回 GET /infra/file/content/{id} 的相对路径；业务表原样保存该相对路径，浏览器通过当前前端同源代理访问。',
                               'responseBody', contracts.legacy_response
                           )
                           WHEN 'uploadFileWithId' THEN operation.value || JSONB_BUILD_OBJECT(
                               'name', '上传文件（含编号）',
                               'description',
                               '与 uploadFile 共享上传、SHA-256 去重和对象存储逻辑，CommonResult.data 返回字符串 id 和相对 url。',
                               'responseBody', contracts.identified_response
                           )
                           WHEN 'uploadStreamWithId' THEN operation.value || JSONB_BUILD_OBJECT(
                               'description',
                               '以原始请求体上传单个文件并记录进度。完成时 CommonResult.data 返回字符串 id 和相对 url。',
                               'responseBody', contracts.identified_response
                           )
                           ELSE operation.value
                       END
                       ORDER BY operation.ordinality
                   )
                   FROM JSONB_ARRAY_ELEMENTS(model.route_config -> 'customOperations')
                       WITH ORDINALITY AS operation(value, ordinality)
               ),
               TRUE
           ) AS route_config
    FROM lowcode_model model
    CROSS JOIN upload_contracts contracts
    WHERE model.model_code = 'storedFile'
)
UPDATE lowcode_model model
SET route_config = updated.route_config,
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-25 13:00:00'
FROM updated_route updated
WHERE model.id = updated.id
  AND model.route_config IS DISTINCT FROM updated.route_config;

-- 计算属性已经替代运行时 URL builder，应用无需再装配专用 starter。
UPDATE library_definition
SET spec = JSONB_SET(
        spec,
        '{runtimeDependencies}',
        COALESCE(
            (
                SELECT JSONB_AGG(dependency ORDER BY dependency #>> '{}')
                FROM JSONB_ARRAY_ELEMENTS(
                    COALESCE(spec -> 'runtimeDependencies', '[]'::JSONB)
                ) dependency
                WHERE dependency #>> '{}' <> '//lib/starter/starter-file-content'
            ),
            '[]'::JSONB
        ),
        TRUE
    )
WHERE spec ->> 'dependency' = '//studio/lib/system/file'
  AND COALESCE(spec -> 'runtimeDependencies', '[]'::JSONB) @>
      '["//lib/starter/starter-file-content"]'::JSONB;
