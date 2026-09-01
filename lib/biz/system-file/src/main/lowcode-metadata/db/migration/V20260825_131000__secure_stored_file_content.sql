-- 文件内容响应在同源访问时禁止主动内容执行。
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
                            CONCAT(
                                operation.value ->> 'description',
                                E'\n\n安全响应策略：所有 GET、Range、HEAD 和条件请求响应均返回 X-Content-Type-Options: nosniff。只有明确允许的位图、音频和视频 MIME 类型使用 Content-Disposition: inline；HTML、SVG、XML、JavaScript、PDF、未知或无效类型使用 Content-Disposition: attachment。'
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
    update_time = TIMESTAMP '2026-08-25 13:10:00'
WHERE model.model_code = 'storedFile'
  AND model.route_config IS NOT NULL
  AND EXISTS (
      SELECT 1
      FROM JSONB_ARRAY_ELEMENTS(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
      WHERE operation ->> 'operationCode' = 'getFileContent'
        AND COALESCE(operation ->> 'description', '') NOT LIKE '%X-Content-Type-Options: nosniff%'
  );
