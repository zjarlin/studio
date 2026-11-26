# 装配 / 组件库后端

把「组件库抽屉」的七个接口、装配工作台的装配视图与运行时只读接口，以及协议
接入面板的能力/绑定/schema 接口从 Kotlin 迁到 TS 宿主。页面、服务契约与 HTTP
客户端（`shared/index.ts`、`shared/api.ts`）一行未改。

## 装配形态：DI 托管，宿主不认识任何类名

Controller 全部 `@Single(ApiController)`；Service 全部 `@Single()` + `@inject(GRM_DB)`，
连接由 `legacyDbOf()`（`@zjarlin/ts-grm-ext`）把 ts-grm 的 `Db` 收窄成本域需要的
`manager()` / `transaction()` / `dialect`。宿主只写一句
`routeAppsOf(root.di.useAll(ApiController))`，本包靠 `package.json` 的 `./controllers`
出口 + `scripts/bundle-controllers.ts` 被自动发现。

一个 `routeKey` 只能对应一个 `ApiController`，而装配工作台要挂 `/iot/device` 与
`/iot/product` 两个前缀 —— 所以路由体只建一次（`AssemblyRoutes` / `IngestionRoutes`，
`@Single()`），身份由七个薄壳类分别认领：`ComponentController`、`AssemblyDeviceController`、
`AssemblyProductController`、`DriverController`、`DriverBindingController`、
`ThingBindingController`、`IngestionApiController`。`/iot/device` 与 `/iot/product`
的基址与 `iot-device` 的目录 CRUD **共享**，`routeAppsOf()` 按端点判重，子路径不重叠即合法。

## 覆盖端点

| 方法 | 路径 | service |
|---|---|---|
| GET | `/iot/component?keyword=` | `ComponentCatalogService.list` |
| GET | `/iot/component/protocols` | `allDrivers()` 静态清单 |
| GET | `/iot/component/models?keyword=&latestOnly=&limit=` | `.models` |
| GET | `/iot/component/models/{id}` | `.model` |
| POST | `/iot/component/models` | `.publishModel` |
| POST | `/iot/component` | `.save` |
| DELETE | `/iot/component/{id}` | `.remove` |

### 装配工作台（`component-controller` 之外）

| 方法 | 路径 | service |
|---|---|---|
| GET | `/iot/{device,product}/assembly?id=` | `AssemblyViewService.view` |
| PUT | `/iot/{device,product}/assembly?id=` | `AssemblyWriteService.save`（整图重建 + revision+1） |
| GET | `/iot/{device,product}/assembly/models?id=&keyword=&latestOnly=&limit=` | `ComponentCatalogService.models`（默认 1000） |
| POST | `/iot/{device,product}/assembly/models?id=` | `ComponentCatalogService.publishModel` |
| DELETE | `/iot/{device,product}/assembly/models/{modelId}?id=` | `ComponentCatalogService.removeModel`（有引用拒绝、共享模型归属校验） |
| GET | `/iot/{device,product}/assembly/capabilities?id=` | `allDrivers()` 静态清单 |
| GET | `/iot/{device,product}/assembly/connections?id=` | `AssemblyViewService.availableConnections`（租户级，忽略 `id`） |
| GET | `/iot/{device,product}/assembly/effective-model?id=` | `EffectiveModelService.document` |
| GET | `/iot/device/assembly/description?id=` | `ThingDescriptionService.describe`（原始 `application/td+json`，绕过统一信封） |
| POST | `/iot/{device,product}/assembly/stop?id=` | `AssemblyWriteService.stop`（enabled=false + revision+1） |
| POST | `/iot/{device,product}/assembly/apply-product?id=` | `AssemblyWriteService.applyProduct`（产品调用会回 400；设备复制模板，expectedRevision 比的是设备装配 revision） |
| POST | `/iot/{device,product}/assembly/read?id=&component=` | `TelemetryQueryService.preview`（按 Kotlin 规则选点，回最近采样；无值标 `WAITING`） |
| POST | `/iot/device/assembly/write?id=` / `invoke?id=` | `OperationExecutionService.execute`（幂等领单 + 操作记录） |
| GET | `/iot/{device,product}/assembly/latest?id=` | `TelemetryQueryService.latest` |
| GET | `/iot/{device,product}/assembly/status?id=` | `TelemetryQueryService.status` |
| GET | `/iot/{device,product}/assembly/history?id=&from=&to=&propertyId=&limit=` | `TelemetryQueryService.history`（默认 1 小时、limit 1..1000） |
| GET | `/iot/{device,product}/assembly/history-page?id=&from=&to=&pageNo=&pageSize=&propertyKey=` | `TelemetryQueryService.historyPage`（默认 24 小时窗口） |
| GET | `/iot/{device,product}/assembly/statistics?id=&from=&to=` | `TelemetryQueryService.statistics` |
| GET | `/iot/{device,product}/assembly/statistics/buckets?id=&propertyId=&from=&to=&bucketMillis=` | `TelemetryQueryService.bucketStatistics` |
| GET | `/iot/{device,product}/assembly/events?id=&after=` | `TelemetryQueryService.events`（id 排他游标、上限 200） |
| GET | `/iot/{device,product}/assembly/operations?id=` | `TelemetryQueryService.operations`（上限 200） |

### 协议接入面板

| 方法 | 路径 | service |
|---|---|---|
| GET | `/iot/driver/capabilities` | `listCapabilities()`（6 个编解码能力 + 静态 schema） |
| GET | `/iot/driver-binding/page?pageNo=&pageSize=&ownerNodeId=` | `BindingPageService.driverPage` |
| GET | `/iot/thing-binding/page?pageNo=&pageSize=&ownerNodeId=` | `BindingPageService.thingPage` |
| GET | `/iot/ingestion/connection-schema` | `genericSchemas().connectionSchema` |
| GET | `/iot/ingestion/binding-schema` | `genericSchemas().bindingSchema` |

`AssemblyView` 按 Kotlin `AssemblyReader.view()` 还原：本体/组件的 `MODEL` 边、
产品的 `PRODUCT` 边、组件与连接的 `COMPONENT*` / `USES_CONNECTION` 边，以及
`PROPERTY|ACTION|EVENT` 交互 + `INTERACTION` 绑定的点位/动作/事件配置。
所有雪花号 `CAST(... AS TEXT)`，避免 sql.js 精度丢失。

`/thing/**` 子资源（属性值直读/写入、动作调用、SSE 事件订阅）仍未迁移，保持 404。
`write` / `invoke` 不在 HTTP 请求里直接下发：幂等领单 + 校验通过后保持 `PENDING`，
由下面的纯 TS worker 领走、真调用 plc4x-ts 后回写 `SUCCEEDED` / `FAILED`。
`read`（试读）仍返回 `iot_aggregate_latest` 的最近采样，未采集到标 `WAITING`。

## 纯 TS worker（无 Kotlin）

默认**随 REST 主进程一起启动**（`bun run start` / `bun run dev`）：与 HTTP 共用同一条
业务连接和已注册的实体元数据，在 `prepare`（迁移 → 连接 → 门禁）完成后启动，退出时
先停 worker 再停 HTTP。`IOT_WORKER_ENABLED=false` 可关闭。

排障时可改用独立进程：`cd backend-ts && bun run worker`（开发期 `bun run worker:dev`），
但必须同时把主进程的 `IOT_WORKER_ENABLED` 设为 false。**任何时刻只能有一个 worker 实例**：
采集 tick 没有选主，多开会重复轮询、重复落库（操作领单本身有 RUNNING 乐观锁）。

可选环境变量见 `backend-ts/.env.example`：`IOT_WORKER_ENABLED`、`PLC_TIMEOUT_MS`、
`WORKER_COLLECTION_TICK_MS`、`WORKER_OPERATION_BATCH`、`WORKER_OPERATION_POLL_MS`。

- `runtime/driver-mapping.ts` —— 平台 `driverId`（`plc4x:s7` / `S7` / `modbus-tcp`）
  与 plc4x-ts 协议名（`siemens-s7` / `modbus-tcp` …）互认，解析 `connectionString`
  里的 IP、端口、从站号、串口参数；未实现的 OPC UA / MQTT / SLMP 等直接报错。
- `runtime/address-converter.ts` —— 平台 PLC4X 地址 → plc4x-ts 零基地址
  （`holding-register:419:REAL{unit-id:7,byte-order:'LITTLE_ENDIAN'}` →
  `s=7;format=DCBA;holding:418`，`%DB1.DBW0:INT` → `DB1.0`），并生成 `PlcTag`。
- `runtime/plc-runtime.ts` —— 一个 Cordis 上下文 + plc4x-ts 服务，连接惰性建链，
  连接串变化时换连接。
- `runtime/telemetry-store.ts` —— latest / telemetry / collection-state 写入、
  `PENDING → RUNNING` 领单和终态回写，全部带 revision 守卫与方言分支。
- `runtime/collection-worker.ts` —— 按装配启用状态起停轮询任务；部分成功按本轮成功，
  全失败才指数退避（与 Kotlin `AssemblyRuntime` 一致）。
- `runtime/operation-worker.ts` —— WRITE 与 INVOKE 步骤编排；读取用平台的
  `q*raw²+scale*raw+offset` 换算，写入做线性逆运算；plc4x-ts 没有的原生方法调用
  落 `FAILED` 并写明原因。

已知差异：plc4x-ts 没有订阅型事件通道，`events` 绑定暂不启动；历史表不压缩
（`historyPrecision` 暂未接入），按每次采样写入，不丢点。

## 文件

- `entities.ts` — 本域 15 张表的实体声明。`base_node_relation` 复用 iot-device
  包注册的 `BaseNodeRelation` 同名实体，不在此重复声明。
- `driver-catalog.ts` — 驱动 descriptor 静态清单（Kotlin `DeviceClientRegistry`
  的 14 个内置驱动 + `ProtocolCatalog.protocolExamples` 的 PLC4X 协议），
  供 `/iot/component/protocols` 与 `/assembly/capabilities`。
- `capability-catalog.ts` — `/iot/driver/capabilities` 的 6 个编解码能力，以及
  `/iot/ingestion/*-schema` 的两份通用 JSON schema（Kotlin classpath JSON 与
  `ThingModelIngestionRuntime` 常量的逐字还原）。**与 `driver-catalog.ts` 不同源**：
  前者是 DECODE/ENCODE 能力，后者是 READ/WRITE/OBSERVE 设备协议。
- `service/component-catalog-service.ts` — 组件库与物模型读写。
- `service/assembly-view-service.ts` — 完整装配视图读取、租户级连接清单 + 公共 `ownerNodeId()` 校验。
- `service/assembly-write-service.ts` — `PUT /assembly` 的整图原子保存、`stop` 停用、`applyProduct` 复制模板（乐观锁、组件回填、图边重建、交互/绑定、revision+1）。
- `service/effective-model-service.ts` — 本体 + 组件实例能力的有效物模型并集（`ThingModels.compose`）。
- `service/thing-description-service.ts` — 设备 TD 导出，按绑定补 `forms`/`security`/`links`，经 `rawResponse` 绕过统一信封。
- `service/telemetry-query-service.ts` — 试读 preview + 运行时 latest/status/history/history-page/statistics/buckets/events/operations。
- `service/operation-execution-service.ts` — `write`/`invoke` 的幂等领单、校验与操作记录回读（校验通过保持 `PENDING`，交 worker 下发）。
- `service/binding-page-service.ts` — 两类绑定分页（租户 + 逻辑删除 + ownerNodeId）。
- `controller/component-controller.ts` — 组件库七个端点的 `RouteApp`。
- `controller/assembly-controller.ts` — 装配工作台二十二个端点（含 GET/PUT 根）的两个 `RouteApp`。
- `controller/ingestion-controller.ts` — 协议接入四个前缀的 `RouteApp`。

## 与 Kotlin 对齐的关键语义

- 租户过滤走 `iot_node.tenant_id`：`NULL`（共享）或 = 访问租户；归档看 `iot_node.archived`。
  `IS NOT DISTINCT FROM` 用 `IS NULL OR = :tid` 等价改写，兼容 SQLite。
- 组件→模型是 `base_node_relation(relation='MODEL')` 单边，保存时先删后插（`singleLink`）。
- 组件 key = `componentKey(协议码 + '-' + 模型键)`：非法字符转下划线、前导数字补下划线、截断 64。
- 模型发布按 `(model_key, 租户)` 取 `MAX(version)+1`，文档 id 改写成 `urn:iot:model:<id>`，
  digest 为 SHA-256；发布后不可变（DB 触发器），本域只 INSERT。
- 删除组件前查 `iot_component_instance(catalog_id, archived=false)` 引用数，有引用则拒绝。
- 跨方言只用 QueryBuilder + 命名参数，不用 `?` 占位符（PostgreSQL 不认）。
  可选参数为 `null` 时要显式 `CAST(:param AS TEXT)`，否则 pg 报「无法确定参数类型」。
- 运行时的时间列 PG 交 `Date`、sql.js 交整数毫秒，读侧统一转 ISO-8601；
  时间比较参数按方言分别传 ISO 字符串与毫秒整数。
- JSONB / TEXT 的 `value` / `raw_value` / `data` / `input` / `result` 先
  `CAST(... AS TEXT)` 再 `JSON.parse`；Kotlin 写空值时列里是字符串 `"null"`。
- `/history-page` 的 `propertyKey` 过滤 `identifier`，空串按不过滤；count 与列表
  共用同一条 WHERE。`total` 前端 `Number(...)` 消费，返回字符串安全。
- `/thing-binding/page` 有意比 Kotlin 契约多加了 `ownerNodeId` 过滤：Kotlin 的
  queryFields 是空的，前端却总是带该参数，不加会混入其它资产的绑定。
