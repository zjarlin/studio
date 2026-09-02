-- 最终兼容契约：旧 Yudao 使用字符串路径，需要编号的调用方使用同形别名。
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
), operation_templates AS (
    SELECT model.id,
           COALESCE(
               (
                   SELECT operation
                   FROM JSONB_ARRAY_ELEMENTS(
                       COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)
                   ) operation
                   WHERE operation ->> 'operationCode' = 'uploadFile'
                   LIMIT 1
               ),
               $json$
               {
                 "operationCode":"uploadFile",
                 "name":"上传文件",
                 "path":"/infra/file/upload",
                 "method":"POST",
                 "transport":"HTTP",
                 "implementation":"EXISTING_REST",
                 "authenticated":false,
                 "suspending":true,
                 "parameters":[],
                 "requestBody":{
                   "contentType":"multipart/form-data",
                   "required":true,
                   "description":"单文件上传表单。",
                   "schema":{
                     "type":"object",
                     "required":["file"],
                     "properties":{
                       "file":{"type":"string","format":"binary"},
                       "directory":{"type":"string"},
                       "keepOriginalName":{"type":"boolean"}
                     }
                   }
                 },
                 "responseEnvelope":true
               }
               $json$::JSONB
           ) AS operation
    FROM lowcode_model model
    WHERE model.model_code = 'storedFile'
), updated_route AS (
    SELECT model.id,
           JSONB_SET(
               model.route_config,
               '{customOperations}',
               (
                   SELECT JSONB_AGG(entry.operation ORDER BY entry.operation ->> 'operationCode')
                   FROM (
                       SELECT existing.value AS operation
                       FROM JSONB_ARRAY_ELEMENTS(
                           COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)
                       ) existing(value)
                       WHERE existing.value ->> 'operationCode' NOT IN ('uploadFile', 'uploadFileWithId')

                       UNION ALL

                       SELECT template.operation || JSONB_BUILD_OBJECT(
                           'operationCode', 'uploadFile',
                           'name', '上传文件',
                           'description',
                           'Yudao 兼容上传接口。CommonResult.data 直接返回 GET /infra/file/content/{id} 的相对路径；业务表原样保存该相对路径，浏览器通过当前前端同源代理访问。',
                           'path', '/infra/file/upload',
                           'responseBody', contracts.legacy_response
                       )

                       UNION ALL

                       SELECT template.operation || JSONB_BUILD_OBJECT(
                           'operationCode', 'uploadFileWithId',
                           'name', '上传文件（含编号）',
                           'description',
                           '与 uploadFile 共享上传、SHA-256 去重和对象存储逻辑，CommonResult.data 返回字符串 id 和相对 url。',
                           'path', '/infra/file/upload-with-id',
                           'responseBody', contracts.identified_response
                       )
                   ) entry
               ),
               TRUE
           ) AS route_config
    FROM lowcode_model model
    INNER JOIN operation_templates template ON template.id = model.id
    CROSS JOIN upload_contracts contracts
)
UPDATE lowcode_model model
SET route_config = updated.route_config,
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-25 15:01:00'
FROM updated_route updated
WHERE model.id = updated.id
  AND model.route_config IS DISTINCT FROM updated.route_config;
