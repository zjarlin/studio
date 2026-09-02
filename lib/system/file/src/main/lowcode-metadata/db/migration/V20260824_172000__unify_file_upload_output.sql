-- 统一单文件上传响应，公开契约只暴露字符串文件编号和相对内容地址。
WITH file_feature AS (
    SELECT feature.id
    FROM library_feature feature
    INNER JOIN library_definition library ON library.id = feature.library_id
    WHERE library.spec ->> 'dependency' = '//studio/lib/system/file'
      AND feature.feature_code = 'file'
)
INSERT INTO lowcode_dto (
    id, dto_code, name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types,
    feature_id, status, version, description, create_time, update_time
)
SELECT
    -202608241720001,
    'fileUploadOutput',
    '文件上传输出',
    'FileUploadOutput',
    'OUTPUT',
    'PUBLIC',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$
    [
      {
        "name": "id",
        "sourcePath": "id",
        "nullability": "NON_NULL",
        "schema": {
          "type": "string",
          "description": "文件编号。雪花 ID 在 JSON 中按字符串返回，前端不得转换为 number。"
        }
      },
      {
        "name": "url",
        "sourcePath": "url",
        "nullability": "NON_NULL",
        "schema": {
          "type": "string",
          "description": "统一静态资源接口 GET /infra/file/content/{id} 的相对路径。"
        }
      }
    ]
    $json$::JSONB,
    '[]'::JSONB,
    '[]'::JSONB,
    file_feature.id,
    1,
    1,
    '单文件上传结果。',
    TIMESTAMP '2026-08-24 17:20:00',
    TIMESTAMP '2026-08-24 17:20:00'
FROM file_feature
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    annotations = EXCLUDED.annotations,
    super_types = EXCLUDED.super_types,
    feature_id = EXCLUDED.feature_id,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

WITH upload_contract(description, response_body) AS (
    VALUES (
        $description$
成功时 CommonResult.data 返回 FileUploadOutput，仅包含字符串 id 和相对 url。url 指向 GET /infra/file/content/{id}；表单保存时原样提交，回显时使用当前应用 API 根地址解析。新调用方统一使用 POST /infra/file/upload。

TypeScript 示例：

function resolveApiRelativeUrl(apiBaseUrl: string, relativePath: string): string {
  const url = new URL(apiBaseUrl)
  url.pathname = url.pathname.replace(/\/$/, '') + '/' + relativePath.replace(/^\//, '')
  url.search = ''
  url.hash = ''
  return url.toString()
}

interface CommonResult<T> {
  code: number
  msg: string
  data: T
}

interface FileUploadOutput {
  id: string
  url: string
}

async function uploadFile(browserFile: File, apiBaseUrl: string) {
  const formData = new FormData()
  formData.append('file', browserFile)
  const response = await fetch(resolveApiRelativeUrl(apiBaseUrl, '/infra/file/upload'), {
    method: 'POST',
    body: formData,
  })
  const result = await response.json() as CommonResult<FileUploadOutput>
  if (result.code !== 0) {
    throw new Error(result.msg)
  }
  const previewUrl = resolveApiRelativeUrl(apiBaseUrl, result.data.url)
  return { output: result.data, previewUrl }
}
$description$::TEXT,
        $json$
        {
          "contentType": "application/json",
          "required": true,
          "description": "文件上传结果，仅包含字符串 id 和相对 url。",
          "schema": {"typeRef": {"dtoCode": "fileUploadOutput"}}
        }
        $json$::JSONB
    )
),
alias_contract(description) AS (
    VALUES (
        'POST /infra/file/upload-with-id 是兼容路径，与 uploadFile 使用同一上传逻辑并返回完全相同的 FileUploadOutput。新调用方统一使用 POST /infra/file/upload。'
    )
),
stream_contract(description) AS (
    VALUES (
        '以原始请求体上传单个文件并记录进度。上传完成时 CommonResult.data 返回 FileUploadOutput，仅包含字符串 id 和相对 url。'
    )
)
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE operation ->> 'operationCode'
                    WHEN 'uploadFile' THEN operation || jsonb_build_object(
                        'name', '上传文件',
                        'description', upload_contract.description,
                        'responseBody', upload_contract.response_body
                    )
                    WHEN 'uploadFileWithId' THEN operation || jsonb_build_object(
                        'name', '上传文件（兼容路径）',
                        'description', alias_contract.description,
                        'responseBody', upload_contract.response_body
                    )
                    WHEN 'uploadStreamWithId' THEN operation || jsonb_build_object(
                        'description', stream_contract.description,
                        'responseBody', upload_contract.response_body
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
    update_time = TIMESTAMP '2026-08-24 17:20:00'
FROM upload_contract, alias_contract, stream_contract
WHERE model.model_code = 'storedFile';
