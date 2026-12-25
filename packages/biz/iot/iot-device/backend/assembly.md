# 装配 / 组件库后端

本包的装配后端提供组件库、物模型、设备连接、协议接入及采集读写接口。
客户端契约在 `../shared/assembly.ts`，HTTP 实现在 `../shared/assembly-api.ts`。

## 装配形态：DI 托管，宿主不认识任何类名

Controller 全部 `@Single(ApiController)`；Service 全部 `@Single()` + `@inject(GRM_DB)`，
注入的就是 ts-grm 的 `Db` 本体，各服务用 `Pick<Db, …>` 收窄成本域真正需要的那几项
（`queries` / `queriesIn` / `insertsIn` / `updatesIn` / `deletesIn` / `transaction` /
`query` / `dialect`）。宿主只写一句
`routeAppsOf(root.di.getAll(ApiController))`，本包靠 `package.json` 的 `./controllers`
出口 + `scripts/bundle-controllers.ts` 被自动发现。

一个 `routeKey` 只能对应一个 `ApiController`，而装配工作台要挂 `/iot/device` 与
`/iot/product` 两个前缀 —— 所以路由体只建一次（`AssemblyRoutes` / `IngestionRoutes`，
`@Single()`），身份由六个薄壳类分别认领：`ComponentController`、`AssemblyDeviceController`、
`AssemblyProductController`、`DriverBindingController`、`ThingBindingController`、
`IngestionApiController`。`/iot/device` 与 `/iot/product`
的基址与同包的目录 CRUD **共享**，`routeAppsOf()` 按端点判重，子路径不重叠即合法。

`/iot/driver` **不在**本包：驱动目录、能力清单与试连都是驱动域的数据，端点随数据
一起搬到了 `@zjarlin/iot-driver-ui/controllers`（`DriverController`，八条）。装配侧只
复用目录函数（`allDrivers` / `visibleDrivers` / `genericSchemas` …）供装配侧读，
不再注册那条路径 —— 同一条端点两个属主会被 `routeAppsOf()` 的冲突检测在启动时拦下。

## 模型标识：`publishModel` 不采信客户端键

`POST /iot/component/models` 与 `POST /iot/{device,product}/assembly/models` 的入参是
`{ key?, document }`，但 **`model_key` 由 `document.title` 派生**（`modelKeyOf(title)`，
与前端显示同一个函数 `@zjarlin/ui-foundation/value/name-identifier`）：

- 标题为空 → 400「模型标题不能为空（模型标识由标题自动生成）」；
- 标题里没有可转成字母/数字的字符 → 400，不编造 `untitled`；
- 客户端传的 `key` 只在**该键在库里已存在**（同租户、且租户为 `NULL` 的共享模型另算）时才沿用 ——
  这正是「编辑旧模型」的语义：标题可以改，已落库的标识不能改，改动只发布成新版本；
- 键不存在 → 忽略客户端值，按标题派生，等于新建模型；版本号取该键的 `MAX(version)+1`。

这样绕过前端直接打接口也改不动标识。派生规则、序号规则与前端是一份实现，
所以下拉里看到的 `模型标识` 就是库里的值。

## 覆盖端点

| 方法 | 路径 | service |
|---|---|---|
| GET | `/iot/component?keyword=` | `ComponentCatalogService.list` |
| GET | `/iot/component/protocols` | `allDrivers()` 静态清单 |
| GET | `/iot/component/models?keyword=&latestOnly=&limit=` | `.models` |
| GET | `/iot/component/models/{id}` | `.model` |
| POST | `/iot/component/models` | `.publishModel`（**模型标识由文档标题派生，客户端 `key` 只在已存在时沿用**，见下） |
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
| GET | `/iot/driver-binding/page?pageNo=&pageSize=&ownerNodeId=` | `BindingPageService.driverPage` |
| GET | `/iot/thing-binding/page?pageNo=&pageSize=&ownerNodeId=` | `BindingPageService.thingPage` |
| GET | `/iot/ingestion/connection-schema` | `genericSchemas().connectionSchema` |
| GET | `/iot/ingestion/binding-schema` | `genericSchemas().bindingSchema` |

能力清单（`GET /iot/driver/capabilities`）、驱动目录（`/iot/driver/list`）与试连
（`/iot/driver/test`）在驱动包，见 `iot-driver/README.md` 的「后端半边」一节。

`AssemblyView` 按 Kotlin `AssemblyReader.view()` 还原：本体/组件的 `MODEL` 边、
产品的 `PRODUCT` 边、组件与连接的 `COMPONENT*` / `USES_CONNECTION` 边，以及
`PROPERTY|ACTION|EVENT` 交互 + `INTERACTION` 绑定的点位/动作/事件配置。
所有雪花号 `CAST(... AS TEXT)`，避免 sql.js 精度丢失。

`/thing/**` 子资源已经迁移：属性值直读/写入、动作调用和 SSE 事件订阅分别由
`AssemblyRoutes` 的 `thing/properties`、`thing/actions`、`thing/events` 路由提供。
属性读写与动作调用保持 Kotlin 的裸值/204/409 语义，事件订阅返回原始
`text/event-stream`；对应的路由元数据、动作输出和 SSE 取消路径由
`backend/tests/properties-endpoint.test.ts` 与 `backend/tests/events-endpoint.test.ts`
锁定。事件流消费已落库的 `iot_observed_event`；subscription 型事件绑定由 worker
通过协议原生事件通道写入该表（OPC UA 的 EventNotifier、MQTT 主题上的 JSON 报文），
condition 型事件由 worker 按绑定周期读取条件点位并在上升沿写入，plc4x 仍不支持
原生结构化事件。两类事件在落库前都按物模型 `events.<key>.data` 做 JSON Schema
Draft 7 校验（`runtime/event-schema.ts`）。
`write` / `invoke` 不在 HTTP 请求里直接下发：幂等领单 + 校验通过后保持 `PENDING`，
由下面的纯 TS worker 领走、真调用 plc4x-ts 后回写 `SUCCEEDED` / `FAILED`。
`read`（试读）仍返回 `iot_aggregate_latest` 的最近采样，未采集到标 `WAITING`。

## 纯 TS worker（无 Kotlin）

采集、指令执行与选主从 `./backend/worker` 导出。`attachWorker` 复用容器里的 Db 和装配服务、提供试读与试连，并随调用它的 Fiber 关停；`startWorker` 接受已打开的 Db 和解析好的选项，不读进程环境。

默认**随 REST 主进程一起启动**（`bun run start` / `bun run dev`）：与 HTTP 共用同一条
业务连接和已注册的实体元数据，在 `prepare`（迁移 → 连接 → 门禁）完成后启动，退出时
先停 worker 再停 HTTP。`IOT_WORKER_ENABLED=false` 可关闭。

排障时可改用独立进程：`cd backend-ts && bun run worker`（开发期 `bun run worker:dev`）。
两种形态可以同时存在 —— 它们抢**同一把**选主锁（`runtime/leader.ts`）。

### 选主（`runtime/leader.ts`）

采集是**状态**不是批次（每台设备一条长活任务、每条现场连接一条会话），两个实例
同时跑就是重复轮询、重复落库、重复删历史。所以整段采集运行时包在
`Db.tryLock('iot.assembly.runtime')` 里，键名**照抄** Kotlin `AssemblyRuntime` ——
迁移期 JVM 与 TS 混跑时两边也互斥。

| 环节 | 语义 |
| --- | --- |
| 当选 | 拿锁 → `setup()`（把上个进程遗留的 `RUNNING` 指令排回 `PENDING`）→ `run()` |
| 退位 | `run()` 返回即释放锁，循环等一个间隔再试（**不是**关停） |
| 落选 | `first` 给 `null`，继续按 `IOT_COLLECTION_RETRY_DELAY_MILLIS` 重试 |
| 关停 | `stop()` 打断等待，`run` 里查 `tenure.stopped` 退出 |

三条**不要改**的地方：

1. **`setup()` 必须在锁里**。它把 `RUNNING` 排回 `PENDING`，从实例也做会把在位
   实例正在下发的指令抢回队列 —— 同一条写指令被下发两次，这是「多开」唯一会
   造成不可逆后果的那一步。
2. **落选要继续重试**。「拿不到就退出」在单实例部署里看不出来，多实例下是功能性
   缺陷：主实例挂掉之后备实例不接班，采集要等有人重启它。
3. **键名不许加 `.ts` 之类的前后缀**。改键 = 两边都当选，而症状是重复落库。

保留期清理**不选主**：每条语句独立、删的是已过期分区/行，重复执行只多一次空转
（Kotlin 侧它也是独立 Starter，没有 `DatabaseLock`）。

同一保留期也清理 `iot_observed_event`，但只删已经写入 `rule_dispatched_at` 的旧行；
未派发事件留给规则补扫，不能因为“过期”先丢事实。事件删除后同步清理
`iot_rule_event_consume` 账本，历史补偿只允许出现可回收的孤儿账本，不允许事件仍存在
而账本先丢。

可选环境变量（**不在**仓库根 `.env.production` 里重复声明：生产档只配数据库）：
`IOT_WORKER_ENABLED`、`PLC_TIMEOUT_MS`、`WORKER_COLLECTION_TICK_MS`、`WORKER_OPERATION_BATCH`、
`WORKER_OPERATION_POLL_MS`、`IOT_COLLECTION_RETRY_DELAY_MILLIS`。宿主统一把这些键转换成包内选项；省略的调节项使用采集组件的默认值。REST 宿主支持配置中心覆盖，独立入口读进程环境。

- `runtime/driver-mapping.ts` —— 平台 `driverId`（`plc4x:s7` / `S7` / `modbus-tcp`）
  与 plc4x-ts 协议名（`siemens-s7` / `modbus-tcp` …）互认，解析 `connectionString`
  里的 IP、端口、从站号、串口参数；未实现的 OPC UA / MQTT / SLMP 等直接报错。
- `runtime/address-converter.ts` —— **薄适配**：真正的换算在
  `@zjarlin/plc4x-ts/shared` 的 `convertPlc4xAddress()` / `plc4xPointTag()`，
  这里只补本包的身份规则（`read:<key>` / `write:<key>`）与双向地址。
  换算规则下沉的理由见 plc4x-ts 的 README「平台 PLC4X 地址 → 驱动地址」。
- `@zjarlin/device-client-ts` 的 `ClientRuntime` —— 采集模块唯一的协议运行时：一个
  `DeviceClientRuntime` 会话表同时注册 MQTT / OPC UA / IEC104 与 plc4x-ts 的一问一答驱动
  （内部 `PlcConnection` 经适配器变成对外 `DeviceSession`），连接惰性建链、连接串变化时换连接。
  业务组件（collection / operation / preview / push）只持有 `ClientRuntime`，只调它的门面；
  `private get devices()` 与直接 `runtime.devices.*` 都不要再出现。
- `runtime/telemetry-store.ts` —— latest / telemetry / collection-state 写入、
  `PENDING → RUNNING` 领单和终态回写，全部带 revision 守卫与方言分支。
- `runtime/collection-worker.ts` —— 按装配启用状态起停轮询任务；部分成功按本轮成功，
  全失败才指数退避（与 Kotlin `AssemblyRuntime` 一致）。
- `runtime/leader.ts` —— 选主循环：把 `Db.tryLock` 的「持锁跑完 block」翻译成
  「长期当选 + 退位重试」，见上面「选主」一节。
- `runtime/operation-worker.ts` —— WRITE 与 INVOKE 步骤编排；读数与换算都走
  plc4x-ts 的 `readingOfSample()` / `readingWithEngineering()` / `removeEngineering()`
  （**不要**在本文件再写一份 `scaledValue()` / `rawValue()`，也不要再写
  `quality === 'OK' ? applyEngineering(...) : null` 这种三元门控 —— 订阅型与轮询型
  共用库里那一条）；plc4x-ts 没有的原生方法调用落 `FAILED` 并写明原因。
- `runtime/sample-conversion.ts` —— 只做**命名映射**（`PropertySample` 的字段），
  质量码与换算口径都在库里（轮询型 `readingOfSample()`、订阅型 `readingWithEngineering()`）；
  `sampleOf()` / `readingToSample()` / `toPropertySample()` 三个入口必须给出同一个值。

事件能力边界：`EventBinding.subscription` 由支持原生结构化事件的协议启动订阅
（OPC UA 经 `EventNotifier`；MQTT 的 `address` 是主题过滤器，`fields` 是 JSON
顶层字段投影，空列表表示整条报文）。MQTT 的 retained 报文跳过，坏 JSON / 非对象 /
空报文只丢当前帧、不终止订阅；普通报文没有协议时间，落库的 `source_time` 保持
`NULL`，不用接收时间冒充设备事件时间。plc4x 没有原生结构化事件通道，不建无意义
会话，也不把轮询值伪装成事件。`EventBinding.condition` 在采集侧按
`intervalMillis` 读取一个点位，质量 `OK` 才比较，且只在 `false → true` 的上升沿
写 `iot_observed_event`（来源 `POLLING`）；首次满足与质量恢复后的首个满足只建立
基准。规则引擎的 EVENT 触发（遥测落库后的事件总线）是另一条链路，不承担条件边沿
判定。历史表按点位 `historyPrecision` 做压缩，任务结束与静默超时会提交尾部点。

事件数据校验：两类事件写入前都执行 `validateEventData()`，schema 取自组合后的
`events.<key>.data`（与 Kotlin `EventObservation.kt` 的
`definition.outputSchema?.let { ThingModels.validateValue(it, data) }` 同口径）：

- 事件没有 `data`，或 `data` 是空串 / `{}` → 放行，保持旧行为；
- 数据不符合 schema → **只丢弃这一条事件**并记录 warning，订阅与条件任务继续运行。
  条件事件在比较后推进边沿状态，坏数据被丢弃后要等下一次 `false → true` 才再次触发
  （旧 Kotlin 整条流重入会重置基准，这是有意的差异，避免同一坏数据反复尝试）；
- 组件能力按组合后的前缀 `组件键.实例键.事件键` 查 schema，私有能力保持无前缀；
- 技能组合本身冲突（组件键重复、能力标识冲突）时 worker 只告警并跳过本轮校验，
  轮询采集照常运行，不让校验失败把整台设备停采。

## 文件

- `entities.ts` — 本域 15 张表的实体声明。`base_node_relation` 复用 iot-device
  包注册的 `BaseNodeRelation` 同名实体，不在此重复声明。
- **驱动目录与能力清单已搬到 `@zjarlin/iot-driver-ui/backend/catalog`**（`driver-catalog.ts`
  / `capability-catalog.ts` / `runtime/driver-mapping.ts` 三份随「驱动域归驱动包」
  一起搬走）。本包只剩 `/iot/ingestion/*-schema` 要用的两份通用 JSON schema
  （`genericSchemas()`），通过 `@zjarlin/iot-driver-ui/backend/catalog` 再导出。
  依赖方向因此是单向的：`iot-device → iot-driver`。驱动包不 import 装配包的
  任何东西（`PlcConnectionSpec` 是为断这个环而抽出的最小形参类型）。
- `service/component-catalog-service.ts` — 组件库与物模型读写。
- `service/assembly-view-service.ts` — 完整装配视图读取、租户级连接清单 + 公共 `ownerNodeId()` 校验。
- `service/assembly-write-service.ts` — `PUT /assembly` 的整图原子保存、`stop` 停用、`applyProduct` 复制模板（乐观锁、组件回填、图边重建、交互/绑定、revision+1）。
- `service/effective-model-service.ts` — 本体 + 组件实例能力的有效物模型并集（`ThingModels.compose`）。
- `service/thing-description-service.ts` — 设备 TD 导出，按绑定补 `forms`/`security`/`links`，经 `rawResponse` 绕过统一信封。
- `service/telemetry-query-service.ts` — 试读 preview + 运行时 latest/status/history/history-page/statistics/buckets/events/operations。
- `service/operation-execution-service.ts` — `write`/`invoke` 的幂等领单、校验与操作记录回读（校验通过保持 `PENDING`，交 worker 下发）。
- `service/binding-page-service.ts` — 两类绑定分页（租户 + 逻辑删除 + ownerNodeId）。
- `service/graph-visibility.ts` — `iot_node` 的两条公共可见性判据（`nodeVisible` /
  `nodeNotArchived`）与「严格属于某租户」的 `nodeOfTenant`。收在这里是因为改造前
  每个服务各抄一遍 `archived = ? AND (tenant_id IS NULL OR tenant_id = ?)`，抄错的
  症状是**静默 0 行**而不是报错。
- `service/value-predicates.ts` — `lessThan` / `greaterThan`：`FieldFilter` 只有闭区间
  （`gte` / `lte`），半开区间与游标只能走 `where` 构造器。
- `backend/tests/assembly-read-sqljs.test.ts` — 三个读服务在**真 sql.js** 上的集成用例
  （建真表、插真行、调真服务）。拆 JOIN、JS 拼前缀、CASE 改分支这几类改写的缺陷都
  只会给「看起来正常但内容不对」的响应，编译与「读 0 行」都发现不了。
- `controller/component-controller.ts` — 组件库八个端点的 `RouteApp`（`POST` / `PUT` 同义保存）。
- `controller/assembly-controller.ts` — 装配工作台二十二个端点（含 GET/PUT 根）的两个 `RouteApp`。
- `controller/ingestion-controller.ts` — 协议接入**三个**前缀的 `RouteApp`
  （`/iot/{driver,thing}-binding`、`/iot/ingestion`）。`/iot/driver` 的八条端点
  在 `@zjarlin/iot-driver-ui/controllers`。

## 与 Kotlin 对齐的关键语义

- 租户过滤走 `iot_node.tenant_id`：`NULL`（共享）或 = 访问租户；归档看 `iot_node.archived`。
  `IS NOT DISTINCT FROM` 用 `IS NULL OR = :tid` 等价改写，兼容 SQLite。
- 组件→模型是 `base_node_relation(relation='MODEL')` 单边，保存时先删后插（`singleLink`）。
- 组件 key = `componentKey(协议码 + '-' + 模型键)`：非法字符转下划线、前导数字补下划线、截断 64。
- 模型发布按 `(model_key, 租户)` 取 `MAX(version)+1`，文档 id 改写成 `urn:iot:model:<id>`，
  digest 为 SHA-256；发布后不可变（DB 触发器），本域只 INSERT。
- 删除组件前查 `iot_component_instance(catalog_id, archived=false)` 引用数，有引用则拒绝。
- 读写走 ts-grm 端口：读 `db.queries()` / `queriesIn()` + `FieldFilter`，写
  `insertsIn` / `updatesIn` / `deletesIn`。**业务代码里不出现列名，也不手写占位符** ——
  列名由描述符的命名策略算，占位符由连接按方言给（PG `$1` / sql.js `?`）。
- 端口表达不了的形状才写裸 SQL，且必须在方法注释里写明**为什么**（聚合 `GROUP BY`、
  相关子查询、`ON CONFLICT` upsert、JSONB 路径查询）。此时占位符一律经
  `placeholderOf(db.dialect() === 'postgres' ? 'numbered' : 'positional', i)` 生成，
  并且**按 SQL 文本出现顺序** push 参数：写错一位在 sql.js 上恰好是对的（`?` 是位置
  参数），只在 PG 上错位成静默空结果 —— `component-catalog-service.ts` 的
  `modelsLatest()` 上踩过一次。
- 半开区间（`< to` / `id > cursor`）走 `value-predicates.ts` 的 `lessThan()` /
  `greaterThan()`：`FieldFilter` 只有闭区间 `gte` / `lte`。
- 运行时的时间列 PG 交 `Date`、sql.js 交整数毫秒，读侧统一转 ISO-8601；
  时间比较参数按方言分别传 ISO 字符串与毫秒整数。
- `bigint` 列（所有雪花号）由端口自动 `cast(… as text)`，调用点不写 CAST；
  手写 `Number()` 二次转换会丢精度（19 位的号在 double 里只剩 16 位）。
- JSONB / TEXT 的 `value` / `raw_value` / `data` / `input` / `result` 先
  `CAST(... AS TEXT)` 再 `JSON.parse`；Kotlin 写空值时列里是字符串 `"null"`。
- `/history-page` 的 `propertyKey` 过滤 `identifier`，空串按不过滤；count 与列表
  共用同一条 WHERE。`total` 前端 `Number(...)` 消费，返回字符串安全。
- `/thing-binding/page` 有意比 Kotlin 契约多加了 `ownerNodeId` 过滤：Kotlin 的
  queryFields 是空的，前端却总是带该参数，不加会混入其它资产的绑定。
