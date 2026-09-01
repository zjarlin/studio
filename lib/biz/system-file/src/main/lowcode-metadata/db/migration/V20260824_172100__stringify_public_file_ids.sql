UPDATE lowcode_dto
SET fields = (
        SELECT jsonb_agg(
            CASE
                WHEN field ->> 'name' = 'fileId' THEN field || jsonb_build_object(
                    'schema', ((field -> 'schema') - 'format') || jsonb_build_object(
                        'type', 'string',
                        'description', '完成后的文件编号。雪花 ID 在 JSON 中按字符串返回。'
                    )
                )
                ELSE field
            END
            ORDER BY field_index
        )
        FROM jsonb_array_elements(fields) WITH ORDINALITY AS item(field, field_index)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-24 17:21:00'
WHERE dto_code = 'fileUploadProgressOutput';

UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN operation ->> 'operationCode' = 'getFileContent' THEN operation || jsonb_build_object(
                        'description', replace(
                            operation ->> 'description',
                            '上传接口返回的 data 或文件记录 url 均指向该接口的相对路径。',
                            'FileUploadOutput.url 指向该接口的相对路径。'
                        )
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
    update_time = TIMESTAMP '2026-08-24 17:21:00'
WHERE model.model_code = 'storedFile';
