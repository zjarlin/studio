-- 单文件 multipart 上传最终统一为一个返回公开 DTO 的端点。
WITH upload_response AS (
    SELECT $json$
           {
             "contentType":"application/json",
             "required":true,
             "description":"文件上传结果，仅包含字符串 id 和相对 url。",
             "schema":{"typeRef":{"dtoCode":"fileUploadOutput"}}
           }
           $json$::JSONB AS response_body
), updated_route AS (
    SELECT model.id,
           JSONB_SET(
               model.route_config,
               '{customOperations}',
               COALESCE(
                   (
                       SELECT JSONB_AGG(
                           CASE operation.value ->> 'operationCode'
                               WHEN 'uploadFile' THEN operation.value || JSONB_BUILD_OBJECT(
                                   'name', '上传文件',
                                   'description',
                                   '上传单个文件。成功时 CommonResult.data 返回 FileUploadOutput，仅包含字符串 id 和相对 url；url 指向 GET /infra/file/content/{id}。',
                                   'path', '/infra/file/upload',
                                   'responseBody', upload.response_body
                               )
                               ELSE operation.value
                           END
                           ORDER BY operation.ordinality
                       )
                       FROM JSONB_ARRAY_ELEMENTS(
                           COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)
                       ) WITH ORDINALITY AS operation(value, ordinality)
                       WHERE operation.value ->> 'operationCode' <> 'uploadFileWithId'
                   ),
                   '[]'::JSONB
               ),
               TRUE
           ) AS route_config
    FROM lowcode_model model
    CROSS JOIN upload_response upload
    WHERE model.model_code = 'storedFile'
)
UPDATE lowcode_model model
SET route_config = updated.route_config,
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-25 15:01:01'
FROM updated_route updated
WHERE model.id = updated.id
  AND model.route_config IS DISTINCT FROM updated.route_config;
