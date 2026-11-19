# IoT 管理

## 模块边界

本目录只做依赖聚合，不再包含 `src/`。宿主继续依赖 `//studio/lib/biz/iot`，按需消费时可直接选择下列子模块。

| 模块 | 职责 |
| --- | --- |
| iot-contracts | 元数据、生成实体/DTO/接口、共享历史迁移 |
| iot-product / iot-device | 产品模板与设备管理 |
| iot-assembly | 装配事务、设备操作、轮询采集运行时、遥测与共享数据库方言（采集唯一实现） |
| iot-ingestion / iot-collection / iot-driver-binding | 推送接入、旧绑定历史查询与试读、驱动绑定 |
| iot-protocol / iot-thing | 协议配置与物模型业务 |
| iot-scada | 租户画面资产、变量、脚本和流程 |
| iot-command / iot-event | 命令与事件记录 |
| iot-stats / iot-agent | 统计、Agent 工具 |
| iot-test-support / iot-tests | 共享测试夹具、跨功能集成测试；不进入生产依赖 |

各业务模块只依赖契约及所需功能，不反向依赖本聚合模块。`PushIngestionRuntime` 随推送接入放在 iot-ingestion，保持原包名兼容。实体与接口只有一份手写源码，维护在 `iot-contracts/src/main/kotlin`；Studio 代码生成器已移除。迁移文件名与内容保持兼容，不变更设计库归属。

在宿主根目录执行 `./studio/kotlin build -m iot`；测试必须选择功能模块，例如 `./studio/kotlin test -m iot-assembly -m iot-scada -m iot-rule -m iot-tests`，不能再以空聚合模块的测试结果代表全部功能通过。

产品、设备聚合的接入和维护见 [AGENTS.md](AGENTS.md)。仓库依赖入口为 `//studio/lib/biz/iot`；设备 SPI、协议与驱动实现同在 `lib/biz/iot/<name>`。

## 配置与运行

从产品或设备详情进入“装配与运行”：发布 WoT Thing Model，选择本体模型和组件实例，添加连接，绑定属性点位、动作与事件，再保存。产品提供模板；设备应用模板后保留自己的配置和模型版本。设备明确启用后由宿主采集。

物模型属性定义含义，点位绑定实际协议地址，不维护资产标签模型。协议与驱动目录来自运行时 SDK/SPI，不维护数据库协议字典。底层统一使用 DeviceClient、DevicePlans 和 DeviceExecutions；协议适配、标准模型、采集运行时分别是同目录下的独立模块（`protocol-*`、`thing-model`、`device-runtime`），与业务聚合一起引入。采集循环只在 `iot-assembly/AssemblyRuntime` 中实现；`iot-collection` 的旧运行时已清理。

“模拟调试”创建隔离会话，模拟样本与操作写入 `iot_simulation_*`；真实采集与推送上报统一保存至按月分区的 `iot_aggregate_telemetry`，同时维护最新值和连接检查点。写入和动作有幂等请求标识及操作记录，UNKNOWN 结果不能自动重放。旧 `iot_telemetry*` 表仅在迁移期审计双写，读侧已切到聚合表。

聚合遥测与告警 outbox 默认保留 180 天（`IOT_RETENTION_DAYS`），每 6 小时清理一次（`IOT_RETENTION_SWEEP_INTERVAL_MILLIS`）：PostgreSQL 丢弃过期整月分区，SQLite 分批删除，边界月份按保守口径保留整月。

## 元数据与资产关系

普通实体、CRUD 和详情入口由 canonical metadata 生成。`CUSTOM_PANEL` 是宿主功能组件的注册点，不手改生成页。装配事务、授权、设备指令和采集调度由本模块负责。

设备仍单归属产品；组件引用独立模型版本。设备产品关联只存于 PRODUCT 图边，生成 CRUD 使用可写投影读取同一事实。分类和包含关系通过 `iot_asset_relation` 实时投影，各自的目录是唯一写入入口；不重复维护第二份关系。

旧采集配置、旧物模型和历史表保留迁移审计用途，新功能入口统一在聚合详情。未实施拓扑版本、发布/启用历史或业务规则命名空间。

### 项目定制边界

通用模块只保留可配置的数值策略：白皮书 §5.2.5 的压缩待定点上限与静默时长集中在 `IotWhitepaperDefaults`，保留天数由宿主配置注入。以下属于宿主项目语义，不在通用领域继续扩展：

- `IotDevice.rulePlanId`（天津规则方案作用域）：列保留审计，新逻辑请用宿主扩展表。
- `PowerTopologyCategoryType` 的五类供电拓扑：存量字典，新分类走系统字典。
- 专有网关能力（四信/讯饶等）：由对应驱动 capability 声明，不写进产品/设备实体。

## 运行依赖与验证

设备模拟器不再随 JVM 应用部署，统一使用独立部署的 ProtoForge；本应用只负责协议驱动、采集入库和业务装配。

宿主根目录执行上面的功能模块测试。数据库集成测试设置 `IOT_TEST_JDBC_URL`、`IOT_TEST_DB_USER` 和可选密码，测试创建并清理独立 schema。迁移先在备份克隆验证；库测试、完整入库、前端验证和实际生效状态分别记录在 [执行记录](../../../../docs/iot-refactor/README.md)。

故障上报、维修任务创建和状态流转仍在同一事务内发布相关站内消息。
