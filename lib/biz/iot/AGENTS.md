# IoT 聚合使用指南

本目录不再承载源码。功能实现、测试和依赖分别维护在 `iot-<feature>/`，完整职责表见 README.md。契约源码是 `iot-contracts` 里的手写 Kotlin；Studio 元数据 contributor 与脚手架生成已移除。不得在此恢复 `src/`，不得让子模块反向依赖本聚合模块。测试夹具只进入 test-dependencies。

画面事件需要执行设备、变量、流程或 HTTP 动作时，统一调用 `ScadaActionService`，禁止在 Controller、前端或 desktop sidecar 复制设备执行逻辑。HTTP 必须由宿主实现 `ScadaHttpActionGateway` 并默认拒绝；UI 导航、消息与延迟不进入 JVM 动作服务。具体协议见 `iot-scada/src/main/kotlin/site/addzero/biz/iot/scada/README.md`。

## 边界与依赖

宿主依赖 `//studio/lib/biz/iot`，同时选择 `//studio/lib/biz/iot/protocol-reader` 的实现。设备模拟器统一使用独立部署的 ProtoForge，不再内置模拟协议服务器。业务模块负责资产授权、装配事务、运行调度和 PostgreSQL / SQLite 持久化；协议、模型解析和动作执行复用 `device-api`、`thing-model`、`device-runtime`，禁止在 Controller 中重新实现协议。

### 两层能力 SPI（不要强行合并）

- **连接型能力**：`device-api` 的 `DeviceClient.protocols()` / `DeviceOperation` 描述物理连接能做什么（READ / WRITE / INVOKE / OBSERVE / EVENTS / DISCOVER），由 `protocol-reader` 的 `DeviceClientRegistry` 声明式注册表分发；`/iot/component/protocols` 与装配页取这份数据。新增连接协议只在注册表加一行，**不要改 `InstalledDeviceClient` 的 `when`**；SSH 隧道必须由最外层 `TunneledDeviceClient` 装饰，历史上把裸客户端注册成单例曾导致隧道参数被 PLC4X 静默忽略。
- **编解码型能力**：`spi-iot-driver` 的 `IotCodecSpi` / `DriverOperation` 描述报文如何解码编码（DECODE / ENCODE / HEALTH_CHECK），由 `iot-driver` 的 `DriverCatalog` 按 Koin 发现；`/iot/driver/capabilities` 与「上报接入」页取这份数据。

两套注册表职责不同，不是上下层替换关系：一个 Modbus 连接可以没有上报编解码能力，一个 HTTP 上报编解码器也不绑定具体设备连接。目录出口分别消费各自数据源，前端需要同时使用两类能力时显式并行读取，不要伪造 driverId 与 capabilityKey 的对应关系。

不在本模块新增规则方案命名空间、拓扑发布版本或自动拓扑切换。`iot_assembly_state.revision` 仅是配置乐观锁与在途结果隔离标记；模型版本是不可变的 WoT TM 发布版本。

## 聚合入口

`AssemblyReader.get(AssemblyOwner(AssemblyKind.DEVICE, "设备原始 ID"))` 读取完整装配；产品使用 `PRODUCT`。业务 ID 保留字符串，内部图身份使用 Long。`AssemblyWriter.save(owner, configuration)` 要求 `expectedRevision`，一次事务保存模型、组件、连接和绑定；`applyProduct` 复制产品模板为独立实例；`stop` 不做协议校验。

公共 HTTP 端点安装在原 `IotDeviceController`、`IotProductController` 的 `/assembly` 下。共享 Controller 仅复用传输，不再新增同前缀 Routes。宿主的统一 REST 鉴权区分读取、模型发布、配置写入和设备控制权限。

## 模型与关系

`ModelDocumentStore.publish(ModelPublishInput("meter", tmJson))` 校验 W3C WoT TM，并发布新版本。组件引用模型版本，不引用另一个产品。设备可有多个同模板实例，完整属性键为 `componentKey.instanceKey.propertyKey`。属性是设备能力，点位绑定保存协议地址。IoT 不提供资产标签模型或产品、设备标签关联；不要重新生成 `iotTag`、`tags` 或 `allTags`。

装配关系通过 `base_node_relation` 维护；组件和属性实例身份稳定。重命名属性时提交其原 `PropertyConfiguration.id`，不能按展示名称重新分配身份，否则无法自然串联历史。共享连接变更会递增所有引用设备的配置修订。

## 运行与错误

`AssemblyRuntime.run()` 必须在宿主协程生命周期中运行，取消后关闭会话。数据库 advisory lock 选出采集执行者，每条连接独立周期；写库前再次校验配置修订和启用状态。历史和最新值必须同时保留 `quality`、原始值和源时间，坏质量不能转成零。

`DeviceOperations.execute(owner, "WRITE" / "INVOKE", input)` 要求请求标识和配置修订，重复请求返回原记录。`UNKNOWN` 和中断后的 `PENDING` 不代表失败且不能自动重放。多步骤动作不提供事务回滚。

## 配置与验证

运行前通过宿主 Flyway 安装模块资源中的迁移。迁移必须先在原库备份恢复的克隆库中执行；不能把手工执行迁移的设计库直接当 Flyway 验收库。原资产缺少租户信息时不能猜测归属。

从工作区根目录运行：

```sh
./studio/kotlin build -m iot
IOT_TEST_JDBC_URL=jdbc:postgresql://localhost:5432/test IOT_TEST_DB_USER=test ./studio/kotlin test -m iot-assembly -m iot-scada -m iot-rule -m iot-tests
./studio/kotlin package -m backend -f executable-jar
```

集成测试在指定测试库中创建、删除独立 schema。参考 `AssemblyStoreIntegrationTest`，不要针对生产库运行。

SQLite 桌面使用独立 `db/migration-sqlite` 迁移、单实例和单连接池（`maximumPoolSize=1`）。采集注入 `DatabaseLock`，SQLite 使用进程内锁，PostgreSQL 保留跨进程 advisory lock。手写聚合 SQL 的 JSON、时间、UUID 参数和行锁由 `AssemblySqlDialect.kt` 适配；不要在公共查询中增加 PostgreSQL 专用表达式。`SqliteAssemblyIntegrationTest` 不需要外部数据库，覆盖真实迁移、装配、遥测、幂等操作和重启读取。此基线面向新建本地库，不迁移生产历史数据。

前端工作台由 PostgreSQL 元数据的 `CUSTOM_PANEL` 和 `REST_PAGE` 生成，宿主注册本文末尾的分区面板。产品详情保留模型与装配（组件协议模板）；设备详情按单一职责拆分为模型、装配、连接、点位、动作、事件、实时数据和采集历史；禁止再使用“连接与点位”或“动作与事件”这种复合页签。模型编辑必须在主工作区内完成，模型较大时不得用弹窗表单承载完整编辑器。先在 Studio 编辑 PG 元数据并修改必要的编译器，再物化前端；新环境通过显式 refresh 安装初始化迁移，不导出元数据快照，禁止手改带生成标记的文件。

## 传输与旧资产映射

组态画面、变量和函数由 `scada/ScadaAssetStore.kt` 按 `tenant_id` 持久化（业务「项目」维度已退役，租户是唯一隔离维度）。模型权威是 PostgreSQL 的 `iotScadaAsset` 元数据，禁用通用 CRUD；`/iot/scada-asset` 聚合端点执行租户、工程权限和修订校验。图身份由 `iot_node` 维护，`iot_asset_relation` 只投影真实装配关系，不再有 PROJECT 边。字段与基础实体继续通过 JDBC 编译，不增加元数据文件快照。变量仅复用现有设备遥测，不在此模块重写设备协议。`ScadaVariableRuntime` 在宿主生命周期中按租户配置运行，数据库租约和修订防止重复/过期提交；运行启停、最新值、历史分页及 Node 依赖见 `scada/README.md`。验证用 `ScadaAssetStoreTest`、`PostgresScadaAssetTest`，后者只能指向隔离测试库。

聚合契约中的 ID 和配置修订是字符串；点值、动作参数和事件中的整数保持 JSON 数值。`AssemblyJson` 为 HTTP 与持久化提供同一个数值策略，禁止复用会把所有 Long 转成字符串的资产 CRUD mapper。

设备的产品关系唯一存放于 `base_node_relation` 的 PRODUCT 边。`iot_device_product_link` 是生成 CRUD 的读取投影；普通资产表单不提交 `productId` 或产品的 `deviceIds`，CRUD mutation 也拒绝直接修改这些关系。产品归属统一通过设备装配的 `apply-product` 事务修改，确保模型、组件、连接和配置修订一致。旧 `iot_device.product_id` 仅保留迁移前快照。不要再读写旧外键实现业务关系，也不要把完整查询结果回传到 CRUD 更新端点。

移除属性或组件时必须在同一事务中归档属性身份并清除 `iot_aggregate_latest`，保留 `iot_aggregate_telemetry` 历史；最新值查询只返回未归档属性，避免重新应用产品后显示重复点位。点位标定存在 `iot_interaction_binding.quadratic/scale/offset_value`，工程值公式为 `y = a*x^2 + k*x + b`；旧数据 `a=0` 保持线性兼容，可写点不得配置非零二次项。

新资产第一次保存装配时按当前上下文确定租户；已有资产的空租户不推断或批量改写。操作 PENDING/UNKNOWN 不表示设备写入失败，禁止自动重放。

资产全图读取 `iot_asset_relation`：设备/产品装配关系直接来自唯一写入表；已有分类和包含关系从所属目录实时投影。`iot_group` 同样是实时读模型，不得写入或消费 `*_import` 快照。这样分类改名、关联变化与新建分类不会让图漂移。不同类型使用类型加原 ID 的映射，不能仅按数值 ID 猜端点。

设备详情的采集历史使用 `/assembly/history-page?id=...&pageNo=1&pageSize=10`，返回 `list/total`，默认最近 24 小时，可指定 ISO `from/to`，最大 31 天、每页最大 100。沿用当前宿主生成器分页契约；翻页要求稳定结果时固定 `to`。面板分别注册为 `iot.assembly.models/components/connections/points/actions/events/observations/history`，不再注册单一嵌套工作台。历史由元数据注册的 CUSTOM_PANEL 消费原分页接口，与实时页共用点位标题、质量和时间显示；固定查询时间上界后翻页，刷新再推进时间范围。设备模拟与协议联调使用独立部署的 ProtoForge，见 `backend/deployment/protoforge/README.md`。

MQTT 驱动目录来自 protocol-mqtt，AssemblyRuntime 按 subscriptionBased 原生订阅入库，重连带退避；连接状态综合所有点位质量，不能被单个活跃主题覆盖。坏质量仍存 null。发布指令在操作审计中记 PUBLISHED；UNKNOWN 保持未知，不可当作失败自动重试。

推送/订阅型接入由独立 `PushIngestionRuntime`（实现 `DevicePushRuntime`）常驻消费，读取 `iot_driver_binding` 中 `transport=MQTT` 且带 `subscribeTopics` 的连接；它与轮询采集开关解耦，`IOT_COLLECTION_ENABLED=false` 不会停止 MQTT 接入。原始帧按连接调用 `InboundThingModelIngestionService.ingestConnection`，逐条用 binding 的协议上下文解码并只写绑定物模型的属性。网关 HTTP 回调走匿名 `POST /iot/thing-ingestion/ingest`，控制器命名为 `InboundThingModelIngestionController`，不得与预览用的 `ThingModelIngestionController` 同名，否则类名冲突会让匿名路由被覆盖并返回 401。
