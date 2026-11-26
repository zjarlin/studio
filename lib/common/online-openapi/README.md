# online-openapi

把「接口资产 + 在线调用」从组态里独立出来的复用包：任何应用都能维护一份
「方法 + URL + 请求头 + 请求体」的接口资产，并在运行态按调用者身份真实调用它。

## 分层

| 模块 | 职责 |
|---|---|
| `spi-online-openapi` | 调用契约（`OnlineOpenApiRequest` / `OnlineOpenApiResponse` / `OnlineOpenApiGateway`）、接口内容校验、`{{name}}` 插值、`OnlineOpenApiCaller` 单次调用流程。无网络实现、无宿主配置。 |
| `impl-online-openapi-ktor` | JVM `HttpClient` 实现与宿主配置（`app.onlineOpenApi.*`）：精确 origin 白名单、本站 origin 自动注入调用者令牌、禁止重定向与凭据、请求/响应各限 64 KiB。 |

前端对应的通用包是同名的 `studio/packages/common/components/online-openapi`
（`@zjarlin/online-openapi-ui`）：接口库页面、编辑器、OpenAPI / curl 导入与取值轮询都在那里，
见该目录 README。两端共用同一份接口内容规则（`api-content.mjs` 与 `OnlineOpenApiContent` 逐条比对测试守门）。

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

旧键 `app.scada.httpAction.*`（`SCADA_HTTP_ACTION_ALLOWED_ORIGINS` / `SCADA_HTTP_ACTION_TIMEOUT_MILLIS`）
已随网关下沉一并退役，部署侧无需补配：原先留空表示「只允许本站」，迁移后行为不变。

## 装配

宿主在 `module.yaml` 依赖 `impl-online-openapi-ktor` 即可，`@Module` 上的 `@ComponentScan`
会自动注册 `ApplicationConfigOnlineOpenApiConfigSpi` 与 `JvmOnlineOpenApiGateway`。
该模块必须带 Koin 编译器插件配置，否则模块 DSL 不生成、网关不会被注册（组态会拿到 `null` 网关）。

```shell
./kotlin test -m spi-online-openapi           # 插值、体序列化、内容校验
./kotlin test -m impl-online-openapi-ktor     # 白名单、本站注入令牌
```
