-- 上传端点不再要求平台令牌，内容读取接口的公开策略保持不变。
UPDATE lowcode_model model
SET route_config = JSONB_SET(
        model.route_config,
        '{customOperations}',
        (
            SELECT JSONB_AGG(
                CASE
                    WHEN operation.value ->> 'operationCode' IN (
                        'uploadFile',
                        'uploadFileWithId',
                        'uploadFolder',
                        'uploadStreamWithId'
                    ) THEN operation.value || JSONB_BUILD_OBJECT('authenticated', FALSE)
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
    update_time = TIMESTAMP '2026-08-31 09:00:00'
WHERE model.model_code = 'storedFile'
  AND EXISTS (
      SELECT 1
      FROM JSONB_ARRAY_ELEMENTS(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
      WHERE operation ->> 'operationCode' IN (
          'uploadFile',
          'uploadFileWithId',
          'uploadFolder',
          'uploadStreamWithId'
      )
        AND operation -> 'authenticated' IS DISTINCT FROM 'false'::JSONB
  );
