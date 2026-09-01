-- 主动文档使用 attachment 下载，公开描述不再承诺文档内联预览。
UPDATE lowcode_model model
SET route_config = JSONB_SET(
        model.route_config,
        '{customOperations}',
        (
            SELECT JSONB_AGG(
                CASE
                    WHEN operation.value ->> 'operationCode' = 'getFileContent' THEN
                        operation.value || JSONB_BUILD_OBJECT(
                            'description',
                            REPLACE(
                                operation.value ->> 'description',
                                '可用于图片、音视频和文档预览',
                                '可用于安全媒体预览和其他文件下载'
                            )
                        )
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
    update_time = TIMESTAMP '2026-08-25 15:03:10'
WHERE model.model_code = 'storedFile'
  AND EXISTS (
      SELECT 1
      FROM JSONB_ARRAY_ELEMENTS(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
      WHERE operation ->> 'operationCode' = 'getFileContent'
        AND operation ->> 'description' LIKE '%可用于图片、音视频和文档预览%'
  );
