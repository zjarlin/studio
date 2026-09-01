# Web JSON Boundary

Central JSON, HTTP transport, security, and controller contracts shared by server hosts.

REST permissions support exact paths, a trailing `/**` resource subtree, and `*` for exactly one path segment.

`PublicApiUrlResolver` 只在公开响应边界把 API 相对路径转换为当前宿主可访问的绝对地址。
它依次追加 `app.publicBaseUrl`、`app.web.apiPrefix` 和资源路径，保留公开地址中的网关路径，
且不读取对象存储 endpoint。持久化模型仍只保存对象键或 API 相对路径。
