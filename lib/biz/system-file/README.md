# 文件管理

本模块提供文件元数据、上传、下载、上传进度和删除能力。文件二进制通过平台统一的 `ObjectStorage` SPI 保存，具体存储 provider 由宿主配置选择。

低代码元数据生成常规查询契约和文件传输接口说明。可编辑的 `StoredFileController` 在保留分页 CRUD 主干的同时，负责上传、内容访问、进度订阅和删除的 HTTP/SSE 传输适配；multipart 暂存、OpenAPI 描述和对象内容输出按职责拆分为模块内支持代码。

## 上传幂等

上传暂存阶段计算文件内容的 SHA-256。相同 SHA-256 且访问级别相同的重复上传直接返回已有文件记录，不重复写入元数据或对象内容；数据库唯一索引负责并发兜底。

`keepOriginalName=true` 时，同一路径且内容相同的重放返回已有记录；同一路径但内容不同仍返回“文件路径已存在”。历史记录首次按原路径重放时会读取已有对象并补充 SHA-256。

## 统一静态资源访问

`POST /infra/file/upload` 保留 Yudao 兼容契约，`CommonResult.data` 直接返回字符串相对路径。`POST /infra/file/upload-with-id` 与它共享上传、SHA-256 去重和对象存储逻辑，但 `data` 返回 `FileUploadOutput { id: String, url: String }`。两个 multipart 上传端点均要求平台认证，仅 `GET /infra/file/content/{id}` 保持公开读取。流式上传完成时同样返回 `FileUploadOutput`。这些上传入口都不暴露内部文件记录的名称、存储路径、大小、类型或内容摘要。

上传结果 `url` 统一指向 `GET /infra/file/content/{id}`。前端持久化相对路径或字符串文件 ID，展示时使用当前应用 API 根地址解析，不保存宿主域名、端口或网关前缀。

未修改的旧 Yudao 组件会直接把相对路径作为 `img src`；这类部署必须在前端同源精确转发 `/infra/file/content/**` 到应用 API 或网关。跨源前端则在公共组件的展示边界按 API 根地址解析，不得改为返回并持久化绝对 URL。

只有文件 ID 时，前端使用 `/infra/file/content/{id}` 作为相对路径回显。该接口直接返回文件二进制，不使用 `CommonResult` 包装，可用于安全媒体预览和其他文件下载。

内容接口始终返回 `X-Content-Type-Options: nosniff`。只有明确允许的位图、音频和视频 MIME 类型使用 `Content-Disposition: inline`；HTML、SVG、XML、JavaScript、PDF、未知或无效类型统一使用 `attachment`。该策略对普通 GET、Range、HEAD 和条件请求一致，避免上传的主动内容经由前端同源代理执行。

接口通过宿主配置 `app.objectStorage.type` 选中的单个 `ObjectStorage` provider 读取文件，不按文件记录的 `uploadType` 动态切换。仓库当前提供 `pg` 和 `minio` provider；独立 `s3` 与 `local` provider 尚未实现。未来新增 provider 只需实现 `ObjectStorage` SPI，统一静态资源接口无需增加业务分支。

`GET /infra/file/content/{id}` 支持：

- 普通 GET：返回完整文件内容。
- `Range: bytes=start-end`：返回 `206 Partial Content` 和 `Content-Range`，只读取指定字节区间。
- HEAD：返回与 GET 一致的文件元数据响应头，不读取文件正文。
- `If-None-Match` / `If-Modified-Since`：文件未变化时返回 `304 Not Modified`，不读取文件正文。
- `If-Range`：缓存版本一致时继续范围下载；版本不一致时回退为完整 `200 OK`，避免拼接不同版本的文件。

MinIO 和 PostgreSQL provider 实现原生范围读取。其他 `ObjectStorage` 实现可继续使用默认兼容逻辑，也可以覆盖 `writeRangeTo` 以避免读取无关字节。

## 调用链

上传：`StoredFileController` -> `FileApplicationService` -> `ObjectStorage.put`

下载：`StoredFileController` -> `respondStoredFile` -> `FileApplicationService.writeContentRange` -> `ObjectStorage.writeRangeTo`

删除：`StoredFileController` -> `FileApplicationService.delete` -> `ObjectStorage.delete`
