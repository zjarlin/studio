# online-openapi

把「接口资产 + 在线调用」从组态里独立出来的复用包：任何应用都能维护一份
「方法 + URL + 请求头 + 请求体」的接口资产，并在运行态按调用者身份真实调用它。

## 分层

| 模块 | 职责 |
|---|---|
| `spi-online-openapi` | 调用契约（`OnlineOpenApiRequest` / `OnlineOpenApiResponse` / `OnlineOpenApiGateway`）、接口内容校验、`{{name}}` 插值、`OnlineOpenApiCaller` 单次调用流程。无网络实现、无宿主配置。 |
| `impl-online-openapi-ktor` | JVM `HttpClient` 实现与宿主配置（`app.onlineOpenApi.*`）：精确 origin 白名单、本站 origin 自动注入调用者令牌、禁止重定向与凭据、请求/响应各限 64 KiB。 |

## 与组态的关系

组态只是消费方：`iot-scada` 的 `HTTP_REQUEST` 动作与图元接口取值都调用
`OnlineOpenApiGateway` / `OnlineOpenApiCaller`，不再自己维护一份 HTTP 策略。
接口资产的引用关系、项目权限与画面绑定仍留在组态侧——那些是组态的业务，不是调用能力。

## 配置

`backend/src/main/resources/config/common.yaml`：

```yaml
app:
  onlineOpenApi:
    allowedOrigins: "$ONLINE_OPENAPI_ALLOWED_ORIGINS:"   # 精确 origin，留空即全部拒绝（本站除外）
    timeoutMillis: "$ONLINE_OPENAPI_TIMEOUT_MILLIS:10000"
```

本站 origin 取自 `app.publicBaseUrl`，即使不在白名单里也放行，并自动注入当前调用者的
`Authorization: Bearer`；外部地址永远拿不到令牌。
