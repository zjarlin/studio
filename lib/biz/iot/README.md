# IoT 管理

产品、设备聚合的接入和维护见 [AGENTS.md](AGENTS.md)。仓库依赖入口为 `//lib/biz/iot`。

## 配置与运行

从产品或设备详情进入“装配与运行”：发布 WoT Thing Model，选择本体模型和组件实例，添加连接，绑定属性点位、动作与事件，再保存。产品提供模板；设备应用模板后保留自己的配置和模型版本。设备明确启用后由宿主采集。

物模型属性定义含义，点位绑定实际协议地址，不维护资产标签模型。协议与驱动目录来自运行时 SDK/SPI，不维护数据库协议字典。底层统一使用 DeviceClient、DevicePlans 和 DeviceExecutions；协议适配、标准模型、模拟引擎分别在独立 lib 中。

“模拟调试”创建隔离会话，模拟样本与操作写入 `iot_simulation_*`；真实采集保存至 PostgreSQL 按月分区的 `iot_aggregate_telemetry`，同时维护最新值和连接检查点。写入和动作有幂等请求标识及操作记录，UNKNOWN 结果不能自动重放。历史不自动删除。

## 元数据与资产关系

普通实体、CRUD 和详情入口由 canonical metadata 生成。`CUSTOM_PANEL` 是宿主功能组件的注册点，不手改生成页。装配事务、授权、设备指令和采集调度由本模块负责。

设备仍单归属产品；组件引用独立模型版本。设备产品关联只存于 PRODUCT 图边，生成 CRUD 使用可写投影读取同一事实。分类、项目和包含关系通过 `iot_asset_relation` 实时投影，各自的目录是唯一写入入口；不重复维护第二份关系。

旧采集配置、旧物模型和历史表保留迁移审计用途，新功能入口统一在聚合详情。未实施拓扑版本、发布/启用历史或业务规则命名空间。

## 运行依赖与验证

模拟环境按 [device-simulator/AGENTS.md](../../../studio/lib/iot/device-simulator/AGENTS.md) 安装，通过宿主 `IOT_SIMULATOR_PYTHON` 指定解释器。支持 Modbus TCP、RTU、ASCII、S7、OPC UA；RTU/ASCII 模拟使用 TCP 传输对应帧，原生 OPC UA 当前支持 None 安全策略。

宿主根目录执行 `./kotlin test -m iot`。数据库集成测试设置 `IOT_TEST_JDBC_URL`、`IOT_TEST_DB_USER` 和可选密码，测试创建并清理独立 schema。迁移先在备份克隆验证；库测试、完整入库、前端验证和实际生效状态分别记录在 [执行记录](../../../docs/iot-refactor/README.md)。

故障上报、维修任务创建和状态流转仍在同一事务内发布相关站内消息。
