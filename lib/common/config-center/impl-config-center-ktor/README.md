# Config Center Starter（Ktor）

运行期应用配置的后端半边：开一个匿名只读端点，把「发版后还想改」的应用配置交给前端。
前端消费方是 `packages/common/config-center`（`@zjarlin/config-center`）。

仓库内依赖路径 `studio/lib/common/config-center/impl-config-center-ktor`；未发布为独立 Maven 制品。

- 端点与缓存：`src/main/kotlin/site/addzero/starter/configcenter/ConfigCenterStarter.kt`
- 契约（来源接口 + 缓存策略）：`src/main/kotlin/site/addzero/starter/configcenter/RuntimeConfiguration.kt`
- Agent 使用指南：[`AGENTS.md`](./AGENTS.md)

## 默认行为

- `GET <apiPrefix>/system/app-config`，`allowAnonymous`，响应体是**裸配置对象**（不套统一成功包络）。
- 来源由宿主提供 `RuntimeConfigurationProvider`；未注册时返回 `{}`（不算错误，纯静态演示也合法）。
- 缓存默认 60 秒，可用 `app.runtimeConfig.cacheSeconds` 调整（`0` = 每次问来源）。
- 端点路径可用 `app.runtimeConfig.path` 覆盖。

## 最小接入

```yaml
# 宿主 module.yaml
dependencies:
  - //studio/lib/common/config-center/impl-config-center-ktor
```

```kotlin
@Single
class MyRuntimeConfiguration(private val queries: MyQueries) : RuntimeConfigurationProvider {
    override suspend fun provide(): Map<String, Any?> = queries.readUiConfig()
}
```

## 为什么是匿名 + 缓存

登录页要用标题、logo 和登录页布局，此时还没有令牌；配置里只有品牌与开关，不含账号、
租户或任何密钥。缓存则是因为这份配置读数据库，但一个请求一份的最新度没有必要。
