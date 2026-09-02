-- 保持 EXISTING_REST 元数据与 Controller 暴露的文件协议说明一致。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(
                CASE operation ->> 'operationCode'
                    WHEN 'uploadFile' THEN jsonb_set(
                        operation,
                        '{description}',
                        to_jsonb($description$
成功时 CommonResult.data 返回后端统一静态资源接口 GET /infra/file/content/{id} 的相对路径，例如 /infra/file/content/1934912345678901248。该资源接口直接返回文件二进制，不使用 CommonResult 包装，并支持图片、音视频和文档预览以及 Range、ETag 等缓存与断点续传能力。
表单保存时原样提交该相对路径，不要保存域名、端口或应用网关前缀。回显预览时再使用当前应用 API 根地址解析；不要直接调用 new URL(relativePath, apiBaseUrl)，因为以 / 开头的路径会丢失应用网关前缀。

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

async function uploadAndPreview(file: File, apiBaseUrl: string) {
  const formData = new FormData()
  formData.append('file', file)
  const response = await fetch(resolveApiRelativeUrl(apiBaseUrl, '/infra/file/upload'), {
    method: 'POST',
    body: formData,
  })
  const result = await response.json() as CommonResult<string>
  if (result.code !== 0) {
    throw new Error(result.msg)
  }
  const relativePath = result.data
  const formPayload = { fileUrl: relativePath }
  const previewUrl = resolveApiRelativeUrl(apiBaseUrl, relativePath)
  return { formPayload, previewUrl }
}
$description$::TEXT),
                        true
                    )
                    WHEN 'uploadFileWithId' THEN jsonb_set(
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

async function uploadFileReference(file: File, apiBaseUrl: string) {
  const formData = new FormData()
  formData.append('file', file)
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
                    WHEN 'getFileContent' THEN jsonb_set(
                        operation,
                        '{description}',
                        to_jsonb($description$
后端统一静态资源访问接口。上传接口返回的 data 或文件记录 url 均指向该接口的相对路径。
接口直接返回公开文件的二进制内容，不使用 CommonResult 包装，可用于图片、音视频和文档预览，同时支持普通下载、HEAD 元数据查询、Range 断点续传和条件缓存。
文件内容由宿主通过 app.objectStorage.type 选中的单个 ObjectStorage provider 读取，不按文件记录的 uploadType 动态切换。当前仓库提供 pg 和 minio provider；独立 s3 与 local provider 尚未实现，不能视为已适配。

断点续传流程：
1. 保存上次响应的 ETag，以及本地已完整写入的字节数 N。
2. 继续下载时发送 Range: bytes=N- 和 If-Range: {ETag}。
3. 收到 206 时按 Content-Range 校验后追加；收到 200 时说明版本已变化，必须覆盖旧内容；收到 416 时按 Content-Range 中的总长度重新确认本地进度。
4. 仅查询文件长度和版本时可发送 HEAD，同一路径返回响应头但不返回正文。

If-None-Match 和 If-Modified-Since 用于缓存校验，命中时返回 304，不传输正文。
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
    update_time = TIMESTAMP '2026-08-22 14:56:00'
WHERE model.model_code = 'storedFile';
