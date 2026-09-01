-- 补全上传接口的公开响应结构，避免 EXISTING_REST 元数据覆盖 Controller 的字段说明。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE operation ->> 'operationCode'
                    WHEN 'uploadFile' THEN jsonb_set(
                        operation,
                        '{responseBody,schema}',
                        $json$
                        {
                          "type": "string",
                          "description": "统一静态资源接口 GET /infra/file/content/{id} 的相对路径。表单保存时原样提交；预览时使用当前应用 API 根地址解析。"
                        }
                        $json$::JSONB,
                        true
                    )
                    WHEN 'uploadFileWithId' THEN jsonb_set(
                        operation,
                        '{responseBody,schema}',
                        $json$
                        {
                          "type": "object",
                          "description": "已保存的文件记录。提交文件引用字段时使用 id，预览时使用 url。",
                          "required": ["id", "url"],
                          "properties": {
                            "id": {
                              "type": "string",
                              "description": "文件主键。雪花 ID 在 JSON 中按字符串返回，前端不得转换为 number。"
                            },
                            "url": {
                              "type": "string",
                              "description": "统一静态资源接口 GET /infra/file/content/{id} 的相对路径。表单保存时原样提交；预览时使用当前应用 API 根地址解析。"
                            }
                          }
                        }
                        $json$::JSONB,
                        true
                    )
                    ELSE operation
                END
                ORDER BY operation ->> 'operationCode'
            )
            FROM jsonb_array_elements(model.route_config -> 'customOperations') operation
        ),
        true
    ),
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-22 15:11:00'
WHERE model.model_code = 'storedFile';
