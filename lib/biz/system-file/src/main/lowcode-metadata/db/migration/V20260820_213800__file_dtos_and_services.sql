WITH dto_data(id, dto_code, name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (
        -202608202138001, 'fileUploadInput', '文件上传输入', 'FileUploadInput', 'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"name","sourcePath":"name","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"directory","sourcePath":"directory","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"contentType","sourcePath":"contentType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"contentLength","sourcePath":"contentLength","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
          {"name":"contentSha256","sourcePath":"contentSha256","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"keepOriginalName","sourcePath":"keepOriginalName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false}},
          {"name":"publicAccess","sourcePath":"publicAccess","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false},"defaultValue":{"kind":"BOOLEAN","value":"true"}},
          {"name":"openStream","sourcePath":"openStream","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Function0","arguments":[{"qualifiedName":"java.io.InputStream","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"onProgress","sourcePath":"onProgress","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Function1","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false},{"qualifiedName":"kotlin.Unit","arguments":[],"nullable":false}],"nullable":false}}
        ]$json$::jsonb,
        '对象存储上传使用的内部流式输入。'
      ),
      (
        -202608202138002, 'fileUploadProgressOutput', '文件上传进度输出', 'FileUploadProgressOutput', 'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"uploadId","sourcePath":"uploadId","nullability":"NON_NULL","schema":{"type":"string","description":"上传任务编号。"}},
          {"name":"status","sourcePath":"status","nullability":"NON_NULL","schema":{"type":"string","description":"上传状态。"}},
          {"name":"totalBytes","sourcePath":"totalBytes","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"文件总字节数。"}},
          {"name":"uploadedBytes","sourcePath":"uploadedBytes","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"已上传字节数。"}},
          {"name":"percent","sourcePath":"percent","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"上传百分比。"}},
          {"name":"fileId","sourcePath":"fileId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"完成后的文件编号。"}},
          {"name":"errorMessage","sourcePath":"errorMessage","nullability":"NULLABLE","schema":{"type":"string","description":"失败信息。"}},
          {"name":"updateTime","sourcePath":"updateTime","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"更新时间戳。"}}
        ]$json$::jsonb,
        '流式上传的实时进度快照。'
      ),
      (
        -202608202138003, 'stagedFile', '暂存文件', 'StagedFile', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"path","sourcePath":"path","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.nio.file.Path","arguments":[],"nullable":false}},
          {"name":"originalFileName","sourcePath":"originalFileName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"contentType","sourcePath":"contentType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"contentLength","sourcePath":"contentLength","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
          {"name":"contentSha256","sourcePath":"contentSha256","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}}
        ]$json$::jsonb,
        'multipart 内容写入临时文件后的内部状态。'
      ),
      (
        -202608202138004, 'stagedSingleUpload', '暂存单文件上传', 'StagedSingleUpload', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"file","sourcePath":"file","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.system.file.generated.dto.StagedFile","arguments":[],"nullable":false}},
          {"name":"directory","sourcePath":"directory","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"keepOriginalName","sourcePath":"keepOriginalName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false}},
          {"name":"form","sourcePath":"form","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.system.file.FileUploadForm","arguments":[],"nullable":false}}
        ]$json$::jsonb,
        '单文件 multipart 解析后的内部状态。'
      ),
      (
        -202608202138005, 'stagedFolderUpload', '暂存文件夹上传', 'StagedFolderUpload', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"files","sourcePath":"files","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.system.file.generated.dto.StagedFile","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"relativePaths","sourcePath":"relativePaths","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"directory","sourcePath":"directory","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"keepOriginalName","sourcePath":"keepOriginalName","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Boolean","arguments":[],"nullable":false}}
        ]$json$::jsonb,
        '文件夹 multipart 解析后的内部状态。'
      )
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.system.file', dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    ':lib:biz:system-file', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-20 21:38:00', TIMESTAMP '2026-08-20 21:38:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, class_name, description, operations) AS (
    VALUES
      (
        -202608202138101, 'fileApplication', '文件应用服务', 'FileApplicationService',
        '上传、查询、读取和删除对象存储文件。',
        $json$[
          {"operationCode":"upload","name":"上传文件","path":"/infra/file/upload","method":"POST","implementation":"SERVICE_ONLY","requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"fileUploadInput"}}},"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"storedFile","dtoCode":""}}}},
          {"operationCode":"find","name":"查询文件","path":"/infra/file/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"storedFile","dtoCode":""}}}},
          {"operationCode":"findContent","name":"查询文件内容元数据","path":"/infra/file/content-metadata","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"storedFile","dtoCode":""}}}},
          {"operationCode":"writeContent","name":"写出文件内容","path":"/infra/file/content","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"outputStream","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"java.io.OutputStream","arguments":[],"nullable":false}}},{"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}]},
          {"operationCode":"writeContentRange","name":"写出文件内容区间","path":"/infra/file/content-range","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"range","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.ranges.LongRange","arguments":[],"nullable":false}}},{"name":"outputStream","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"java.io.OutputStream","arguments":[],"nullable":false}}},{"name":"publicOnly","location":"QUERY","required":true,"schema":{"type":"boolean"}}]},
          {"operationCode":"delete","name":"删除文件","path":"/infra/file/delete","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
        ]$json$::jsonb
      ),
      (
        -202608202138102, 'fileUploadProgress', '文件上传进度服务', 'FileUploadProgressService',
        '记录、查询并观察文件上传进度。',
        $json$[
          {"operationCode":"start","name":"开始上传","path":"/infra/file/upload-progress/start","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"totalBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}]},
          {"operationCode":"report","name":"报告上传进度","path":"/infra/file/upload-progress/report","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"totalBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"uploadedBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}]},
          {"operationCode":"complete","name":"完成上传","path":"/infra/file/upload-progress/complete","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"totalBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"fileId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}]},
          {"operationCode":"fail","name":"标记上传失败","path":"/infra/file/upload-progress/fail","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"totalBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"uploadedBytes","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"errorMessage","location":"QUERY","required":false,"schema":{"type":"string"}}]},
          {"operationCode":"get","name":"查询上传进度","path":"/infra/file/upload-progress","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"fileUploadProgressOutput"}}}},
          {"operationCode":"observe","name":"观察上传进度","path":"/infra/file/upload-progress/stream","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"uploadId","location":"QUERY","required":true,"schema":{"type":"string"}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlinx.coroutines.flow.Flow","arguments":[{"qualifiedName":"site.addzero.biz.system.file.generated.dto.FileUploadProgressOutput","arguments":[],"nullable":false}],"nullable":false}}}}
        ]$json$::jsonb
      )
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name,
    'site.addzero.biz.system.file', contract_data.class_name, '/infra/file',
    ':lib:biz:system-file', 1, 1, contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-20 21:38:00', TIMESTAMP '2026-08-20 21:38:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.file'
                      AND feature.value ->> 'targetModule' = ':lib:biz:system-file'
                    THEN feature.value || jsonb_build_object(
                        'dtoCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'fileUploadInput', 'fileUploadProgressOutput', 'stagedFile',
                                    'stagedSingleUpload', 'stagedFolderUpload'
                                ])
                            ) dto_codes
                        ),
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY['fileApplication', 'fileUploadProgress'])
                            ) contract_codes
                        )
                    )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-20 21:38:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.biz.system.file'
      AND feature ->> 'targetModule' = ':lib:biz:system-file'
);
