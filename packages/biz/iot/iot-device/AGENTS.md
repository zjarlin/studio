# 产品与设备功能包维护约定

- 本包唯一目录是 `packages/biz/iot/iot-device`，不要再创建 `iot/acquisition` 或独立的 `iot-acquisition` 包。
- 包根按四块组织：`shared/`、`backend/`、`frontend/`、`standalone/`。接口、模型、服务 token 放 `shared/`；Cordis 注册、HTTP/gRPC、PLC 等实现全部放 `backend/`；页面只通过通用 `useService(token)` 取服务（缺省必选并一次性读；`{ optional: true }` 表示可选能力；`{ reactive: true }` 跟着装卸重算），不新增业务 `InjectionKey` 或 hook；`standalone/` 是无后端消费入口（见下文）。
- `frontend/` 只能依赖本包 `shared/` 与通用前端依赖，不能 import `backend/`、`@deepseek-ai/cordis`、`@zjarlin/http` 的门面或 PLC 实现。
- **本包服务的生命周期归市场 Fiber，不归 `@Single`**：`frontend/cordis-plugin.ts` 的 `apply(ctx)` 里 `ctx.di.bindInstance(IOT_DEVICE_SERVICE_TOKEN, ...)`，装 = 绑、卸 = 解绑。`shared/api.ts` 只导出设备目录的默认实现，**不声明此服务的 provider** —— 恢复成 `@Single` 会让「市场里卸载」退化成纯标签变化（容器里那份实现还在，页面照旧能开）。判据见 `backend/tests/device-di.test.ts`：未装时解析不到、卸载后立刻解析不到、重复装卸不残留。
- 页面判断「服务在不在」必须用 `useService(token, { reactive: true })`（返回 `ComputedRef`，订阅 `notifyResolverChange`）。不带 `reactive` 的 `useService` 只在 `setup` 读一次，卸载后仍握着失效实例。模板里**不要**把 `useService` 的结果收进普通对象再 `panels.x` —— `<script setup>` 只解包顶层 ref，对象里的 ref 恒真，页签就再也去不掉（真实缺陷，见 `detail-workspace-panel/registry.ts` 里 `useWorkspacePanel` 的那段注释）。
- `shared/index.ts` 定义产品、设备、分类接口与模型、采集契约和服务名；HTTP 传输契约只用 `@zjarlin/http/contract` 的 `RequestClient`，不要在包内镜像 `XxxTransport` / `XxxRequestOptions`；`shared/http-service.ts` 用 `@inject(HOST_REQUEST_CLIENT)` 取传输，不 import `@zjarlin/http` 的 `./client` 门面。不要把 URL、protobuf 消息或 PLC 地址放进 `PointRef`。
- `backend/local.ts`、`backend/remote.ts`、`backend/provider.ts` 的导出是 Cordis 函数插件或实现适配器，不要改成返回插件工厂。连接生命周期交给当前 Fiber 管理。
- Vue 页面在 `<script setup>` 中直接从 `shared/` 取服务 token 并调用通用 `useService(token)`，不新增按业务命名的 hook，也不缓存全局单例。
- 在同一进程并用多种采集实现时隔离 Cordis 服务名 `ACQUISITION`，不要覆盖其他作用域的实现；Vue/Inversify 服务统一使用 shared 导出的 `ACQUISITION_TOKEN`。新增适配器至少测请求映射、质量/零值和错误传播。
- 页面路径与菜单 `component` 保持现有 `iot/assets/index`，包改名不得顺手改页面目录和 URL。
- **`product_key` / `device_key` 只透传、不派生**：后端把 body 里的值原样落库
  （`PRODUCT_TEXT` / `DEVICE_TEXT` 里**在**这两列），更新路径同样可写，显式 `null` 落
  NULL。**别在这里补 `uniqueKey()` / 拼音派生** —— 宿主那份「标识由名称派生」的约定只覆盖
  **前端**（`identifierFromName` 生成初值、表单只读），后端一旦也派生，同一份数据在
  「接口直调」与「表单提交」两条路上会得到两个键；而 TS 侧现在是旧协议的翻译层，判据是
  「同一请求两端同结果」，JVM 那边不派生。
  判定由 `tests/asset-key.test.ts` 钉住（六条：两列都在白名单里、原样透传、不派生、
  显式 `null` 落 NULL）。

- 消费示例及发布命令见 [README](README.md)。源码工作区仍用 `workspace:*`，发布脚本会生成不含工作区依赖的 tarball；只发布 `verify:package` 在 182 上实际验证的 tarball。

- 装配和接入走同包的 `shared/assembly.ts`、`shared/assembly-api.ts` 与 `backend/runtime/`。保留市场 ID `iot/assembly-panels`，由 `./di` 登记。worker 的编排和关停由本包的 `./backend/worker` 提供；宿主读取环境与配置中心、决定启动形态，协议驱动保留独立。
- **协议访问只走 `@zjarlin/device-client-ts` 的 `ClientRuntime`**：`startWorker` 用
  `ClientRuntime.open({ addresses, clients: [createMqttDeviceClient(), createOpcUaDeviceClient(...), createIec104DeviceClient()], runtimeDrivers, ... })`
  起一个统一运行时；`CollectionWorker` / `OperationWorker` / `DevicePreviewService` / 推送接入都持有
  这个 `ClientRuntime`，读/写/指令/事件/帧只调它的门面（`runtime.readMany` / `runtime.subscribeEvents` /
  `runtime.subscribeFrames` / `runtime.writeAndWait` / `runtime.invoke` / `runtime.close`）。
  不要 `private get devices() { return runtime.devices }`，也不要直接 import mqtt-ts / opcua-ts / iec104-ts
  去 new 客户端（除了 `worker.ts` 的 `createSubscriptionClients()` 这一处组合根）。
- **一问一答地址换算只在 `worker.ts` 的 `addressTagOf()`**（`ClientAddressResolver`）：
  按当前协议表解析平台地址 → `PlcTag`（源码驱动的 `convertAddress()` 优先）。不要在子组件里再拼 `PlcTag`。
- 测试夹具要包一张假会话表时用 `ClientRuntime.fromDevices(new DeviceClientRuntime([...]))`，
  不要写 `{ devices } as unknown as ClientRuntime`。
- 别在其他文件写 `new DeviceClientRuntime(...)` 当「默认空表」：推送接入等由 `worker.ts` 传共享
  `runtime`（`PushIngestionRuntimeOptions.runtime`）；没有共享运行时才自建空表。

## 两种消费形态（同一份页面、同一份服务契约）

| 形态 | 入口 | 数据层 | 用法 |
|---|---|---|---|
| 宿主热插拔 | `./cordis-plugin` | 宿主 `HOST_REQUEST_CLIENT` → `/admin-api/iot/*` | 构建期由 宿主真实注册模块（`ui/src/host/registrations.ts`） 发现并登记；市场里可装卸，默认启用 |
| 独立消费（无后端） | `./standalone` | 消费方给的 `store` 适配器，缺省 `localStorage` | `app.use(createIotDeviceWorkspace())`，一行即用 |

- 独立形态**不碰 HTTP**，也不要求消费方先装 `@zjarlin/cordis-ext` / `system-dict` / `system-permission`：`standalone/index.ts` 自建一个只服务于本功能的容器，并把 `HOST_DICT` / `HOST_I18N` / `HOST_PERMISSION` / `HOST_VIEWPORT` / `UploadFileApi` 绑成能跑的最小实现。
- 想接自己的数据库就传 `store: { load(), save() }`（IndexedDB / SQLite WASM / 自己的后端都行）；想整体换实现就传 `service`。`initial` 是**首次种子**，不是「永远这份数据」——用内存存储会让「保存成功、刷新丢了」，那是最容易被当成包坏了的失败。
- 独立形态的验收：`ui/scripts/verify-iot-device-standalone.mjs`（断言「一行入口渲染出完整功能」+「零后端请求」+「读路径真的走服务」+「写路径落进同一份存储」）。
- **不要写「`npm i @zjarlin/iot-device-ui`」**：本包 `private: true`、没有 `dist/`，npm 上取不到。当前只有 `workspace:*`（同工作区）与 `bun pm pack` 出的 tgz（跨仓）两种接法，与 `@zjarlin/permission-meta` 同一套。要变成真的公开包，得先改 `private` 并把 `.vue` / `.ts` 编成 `dist/`——那是一个独立任务，不是顺手改文档。
- 热插拔的验收：`ui/scripts/verify-iot-hotplug.mjs`（装上有数据与工具按钮、卸掉改口供为「未启用」、再装回来不刷新即恢复、装配页签随装卸增减）。
