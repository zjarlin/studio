# 产品与设备功能包维护约定

- 本包唯一目录是 `packages/biz/iot-device`，不要再创建 `iot/acquisition` 或独立的 `iot-acquisition` 包。
- 包根按三块组织：`shared/`、`backend/`、`frontend/`。接口、模型、服务 token 放 `shared/`；Cordis 注册、HTTP/gRPC、PLC 等实现全部放 `backend/`；页面只通过通用 `injectService(token)` 取服务，不新增业务 `InjectionKey` 或 hook。
- `frontend/` 只能依赖本包 `shared/` 与通用前端依赖，不能 import `backend/`、`@deepseek-ai/cordis`、`@ui-kit/http` 或 PLC 实现。服务实现使用共享 token 通过 `@Single(token)` 注册，页面统一调用 `injectService(token)`。
- `shared/index.ts` 定义产品、设备、分类接口与模型、采集契约和服务名；HTTP 传输契约只用 `@zjarlin/ui-kit/shared/http` 的 `RequestClient`，不要在包内镜像 `XxxTransport` / `XxxRequestOptions`；`backend/di.ts` 用 `@inject(HOST_REQUEST_CLIENT)` 取传输，不 import `@ui-kit/http`。不要把 URL、protobuf 消息或 PLC 地址放进 `PointRef`。
- `backend/local.ts`、`backend/remote.ts`、`backend/provider.ts` 的导出是 Cordis 函数插件或实现适配器，不要改成返回插件工厂。连接生命周期交给当前 Fiber 管理。
- Vue 页面在 `<script setup>` 中直接从 `shared/` 取服务 token 并调用通用 `injectService(token)`，不新增按业务命名的 hook，也不缓存全局单例。
- 在同一进程并用多种采集实现时隔离 Cordis 服务名 `ACQUISITION`，不要覆盖其他作用域的实现；Vue/Inversify 服务统一使用 shared 导出的 `ACQUISITION_TOKEN`。新增适配器至少测请求映射、质量/零值和错误传播。
- 页面路径与菜单 `component` 保持现有 `iot/assets/index`，包改名不得顺手改页面目录和 URL。
- 消费示例及发布命令见 [README](README.md)。源码工作区仍用 `workspace:*`，发布脚本会生成不含工作区依赖的 tarball；只发布 `verify:package` 在 182 上实际验证的 tarball。
