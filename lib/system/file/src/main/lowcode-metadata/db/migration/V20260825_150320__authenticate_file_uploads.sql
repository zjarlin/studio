-- 单文件上传会写入对象存储，仅内容读取接口保持公开。
UPDATE lowcode_model model
SET route_config = JSONB_SET(
        model.route_config,
        '{customOperations}',
        (
            SELECT JSONB_AGG(
                CASE
                    WHEN operation.value ->> 'operationCode' IN ('uploadFile', 'uploadFileWithId') THEN
                        operation.value || JSONB_BUILD_OBJECT('authenticated', TRUE)
                    ELSE operation.value
                END
                ORDER BY operation.ordinality
            )
            FROM JSONB_ARRAY_ELEMENTS(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB))
                WITH ORDINALITY AS operation(value, ordinality)
        ),
        TRUE
    ),
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-25 15:03:20'
WHERE model.model_code = 'storedFile'
  AND EXISTS (
      SELECT 1
      FROM JSONB_ARRAY_ELEMENTS(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
      WHERE operation ->> 'operationCode' IN ('uploadFile', 'uploadFileWithId')
        AND operation -> 'authenticated' IS DISTINCT FROM 'true'::JSONB
  );
