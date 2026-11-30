# 运行期插件注册表

本包提供插件市场的后端持久化实现。`shared/` 只放 HTTP 形状，`backend/` 负责
Controller、Service 与宿主 `runtime_plugin` 端口，`di.ts` 只登记浏览器侧的 HTTP
实现。注册表是全局表，租户隔离由后续版本单独设计。

## 入口

- `@zjarlin/system-plugin-registry/shared`：请求与响应形状。
- `@zjarlin/system-plugin-registry/backend`：数据库 Service。
- `@zjarlin/system-plugin-registry/controllers`：宿主 Controller 自动发现入口。
- `@zjarlin/system-plugin-registry/di`：把 HTTP 实现登记到插件市场的可选端口。

## 验证

```bash
cd studio/packages/system/system-plugin-registry
bun x tsc --noEmit -p tsconfig.json
```
