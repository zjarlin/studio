-- 区分浏览器待上传文件与服务端返回的文件记录。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN operation ->> 'operationCode' = 'uploadFileWithId' THEN jsonb_set(
                        operation,
                        '{description}',
                        to_jsonb($description$
成功时 CommonResult.data 返回文件记录。关联字段提交 data.id；即时预览优先使用 data.url。data.url 指向后端统一静态资源接口 GET /infra/file/content/{id}，前端按当前应用 API 根地址解析。雪花 ID 必须保留为 string，不能转换为 JavaScript number。
重新打开表单时，如果业务详情接口返回关联文件的 url，直接解析该 url；如果只返回 fileId，则按文档声明的统一接口路径 /infra/file/content/{fileId} 回显。该资源接口直接返回文件二进制，不使用 CommonResult 包装。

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

interface UploadedFile {
  id: string
  url: string
}

// File 是浏览器 DOM 类型，由 <input type="file">、拖放或剪贴板等浏览器 API 提供。
async function uploadFileReference(browserFile: File, apiBaseUrl: string) {
  const formData = new FormData()
  formData.append('file', browserFile)
  const response = await fetch(resolveApiRelativeUrl(apiBaseUrl, '/infra/file/upload-with-id'), {
    method: 'POST',
    body: formData,
  })
  const result = await response.json() as CommonResult<UploadedFile>
  if (result.code !== 0) {
    throw new Error(result.msg)
  }
  const fileId = result.data.id
  const previewUrl = resolveApiRelativeUrl(apiBaseUrl, result.data.url)
  return { fileId, previewUrl }
}

function previewSavedFile(apiBaseUrl: string, file: UploadedFile): string {
  return resolveApiRelativeUrl(apiBaseUrl, file.url)
}

function previewSavedFileById(apiBaseUrl: string, fileId: string): string {
  const contentPath = '/infra/file/content/' + encodeURIComponent(fileId)
  return resolveApiRelativeUrl(apiBaseUrl, contentPath)
}
$description$::TEXT),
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
    update_time = TIMESTAMP '2026-08-24 10:15:00'
WHERE model.model_code = 'storedFile';
