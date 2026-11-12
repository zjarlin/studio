# Config Center Starter Agent 使用指南

## 职责边界

本模块是「运行期应用配置」的唯一后端实现：注册一个匿名只读 Ktor 端点，把宿主提供的
配置原样下发。它只做传输与缓存。

**不做**：不定义配置有哪些字段（白名单在前端宿主）、不决定值怎么解码（来源实现负责）、
不参与业务权限、不写数据库。

## 真实依赖入口

- 模块依赖路径：`studio/lib/common/config-center/impl-config-center-ktor`（`module.yaml`）。
- 对外契约：`site.addzero.starter.configcenter.RuntimeConfigurationProvider`（`fun interface`，
  `suspend fun provide(): Map<String, Any?>`）与 `RuntimeConfigurationCachePolicy`。
- Starter：`ConfigCenterStarter`（`order = 15`，`dependsOn = WebStarter`，`allowAnonymous`）。

## 三条不可改的取舍

1. **匿名**：登录页在没有令牌时就要拿到品牌与登录页布局。配置里不放任何账号/租户/密钥。
2. **不套统一响应包络**（`respondRaw`）：前端要拿裸对象，`{code,data,msg}` 会让每个消费方
   都写一遍解包，且静态托管场景天然是裸 JSON。
3. **来源缺失返回 `{}`**：宿主没接数据库是合法状态；500 只会让人误判配置中心坏了。

## 契约

- `RuntimeConfigurationProvider.provide()` 每次必须返回**完整**配置（缓存不在实现里）。
- `CachedRuntimeConfiguration.current()` 是 `suspend` 的：来源要读库，缓存只负责时间窗。
- 配置键：`app.runtimeConfig.path`（默认 `/system/app-config`）、
  `app.runtimeConfig.cacheSeconds`（默认 60，`0` = 关闭缓存）。

## 验证

```bash
cd studio && ./kotlin test -m impl-config-center-ktor
```

## 宿主侧参考实现

`studio/lib/system/foundation/.../config/RuntimeConfigurationProviderImpl.kt`：
读 `infra_config` 的 `category = 'ui'` 行，按值形状解码（`true`/`false`/`null` 字面量，
以 `{` / `[` 开头按 JSON，其余当字符串）。这是**示例而非通用规则** —— 换存储时自己实现。
