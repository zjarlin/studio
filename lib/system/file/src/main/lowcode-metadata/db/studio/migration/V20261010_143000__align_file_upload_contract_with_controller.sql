-- 上传端点已由 StoredFileController.allowAnonymous 安装；将历史控制面定义与现有接口对齐。
-- 该修正曾只保存在旧 metadata.json，JDBC 构建切换后必须由控制面迁移维护。
UPDATE ${studioSchema}.lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN operation->>'operationCode' IN (
                        'uploadFile', 'uploadFileWithId', 'uploadFolder', 'uploadStreamWithId'
                    ) THEN jsonb_set(operation, '{authenticated}', 'false'::jsonb)
                    ELSE operation
                END
                ORDER BY ordinal
            )
            FROM jsonb_array_elements(model.route_config->'customOperations')
                WITH ORDINALITY AS operations(operation, ordinal)
        )
    ),
    version = model.version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE model.model_code = 'storedFile';
