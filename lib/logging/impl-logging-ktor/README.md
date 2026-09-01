# Curl Log Starter

Maven 坐标：`site.addzero:starter-curllog`

该模块为 Ktor 应用提供异常请求的可重放 curl、敏感数据脱敏、异常过滤和通知扩展点。
它通过 Koin 暴露 `CurlLogConfigSpi` 与 `CurlLogNotificationSink`，并通过有序 `AppStarter` 安装 Ktor 插件。

默认配置不会启用请求异常日志或外部通知。启用后仅捕获 JSON 请求体，文件上传、SSE 和 WebSocket 请求流不会被读取。
Authorization 默认脱敏，只有宿主显式配置后才会保留。

```yaml
app:
  curlLog:
    enabled: false
    includeAuthorization: false
    maxBodyBytes: 1048576
    ignoredErrorCodes: "401,403,404"
    ignoredExceptionClassNames: ""
    weCom:
      enabled: false
      webhook: ""
      title: "接口异常"
      maxContentBytes: 3800
      duplicateIntervalSeconds: 60
```

宿主可以提供额外的 `CurlLogNotificationSink` Koin 实现接入其他通知渠道。企微 webhook 必须由宿主配置或环境变量注入，不应写入库源码。
