# Web JSON 边界

服务端宿主共享的 JSON、HTTP 传输、安全与控制器契约。

REST 权限支持精确路径、以 `/**` 结尾的资源子树，以及仅匹配单个路径段的 `*`。

`PublicApiUrlResolver` 只在公开响应边界把 API 相对路径转换为当前宿主可访问的绝对地址。
它依次追加 `app.publicBaseUrl`、`app.web.apiPrefix` 和资源路径，保留公开地址中的网关路径，
且不读取对象存储 endpoint。持久化模型仍只保存对象键或 API 相对路径。
