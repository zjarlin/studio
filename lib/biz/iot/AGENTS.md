# IoT 聚合使用指南

## 边界与依赖

宿主依赖 `//lib/biz/iot`，同时选择 `//studio/lib/iot/protocol-reader` 和 `//studio/lib/iot/device-simulator` 的实现。业务模块负责资产授权、装配事务、运行调度和 PostgreSQL 持久化；协议、模型解析和动作执行复用 `device-api`、`thing-model`、`device-runtime`，禁止在 Controller 中重新实现协议。

不在本模块新增规则方案命名空间、拓扑发布版本或自动拓扑切换。`iot_assembly_state.revision` 仅是配置乐观锁与在途结果隔离标记；模型版本是不可变的 WoT TM 发布版本。

## 聚合入口

`AssemblyReader.get(AssemblyOwner(AssemblyKind.DEVICE, "设备原始 ID"))` 读取完整装配；产品使用 `PRODUCT`。业务 ID 保留字符串，内部图身份使用 UUID。`AssemblyWriter.save(owner, configuration)` 要求 `expectedRevision`，一次事务保存模型、组件、连接和绑定；`applyProduct` 复制产品模板为独立实例；`stop` 不做协议校验。

公共 HTTP 端点安装在原 `IotDeviceController`、`IotProductController` 的 `/assembly` 下。共享 Controller 仅复用传输，不再新增同前缀 Routes。宿主的统一 REST 鉴权区分读取、模型发布、配置写入和设备控制权限。

## 模型与关系

`ModelDocumentStore.publish(ModelPublishInput("meter", tmJson))` 校验 W3C WoT TM，并发布新版本。组件引用模型版本，不引用另一个产品。设备可有多个同模板实例，完整属性键为 `componentKey.instanceKey.propertyKey`。属性是设备能力，点位绑定保存协议地址。IoT 不提供资产标签模型或产品、设备标签关联；不要重新生成 `iotTag`、`tags` 或 `allTags`。

装配关系通过 `iot_node_link` 维护；组件和属性实例身份稳定。重命名属性时提交其原 `PropertyConfiguration.id`，不能按展示名称重新分配身份，否则无法自然串联历史。共享连接变更会递增所有引用设备的配置修订。

## 运行与错误

`AssemblyRuntime.run()` 必须在宿主协程生命周期中运行，取消后关闭会话。数据库 advisory lock 选出采集执行者，每条连接独立周期；写库前再次校验配置修订和启用状态。历史和最新值必须同时保留 `quality`、原始值和源时间，坏质量不能转成零。

`DeviceOperations.execute(owner, "WRITE" / "INVOKE", input)` 要求请求标识和配置修订，重复请求返回原记录。`UNKNOWN` 和中断后的 `PENDING` 不代表失败且不能自动重放。多步骤动作不提供事务回滚。

`SimulatorService` 管理独立 `iotSimulator` 聚合，协议配置、运行快照、日志保存在 `iot_simulator_*`。`SimulatorLinks` 提供产品/设备可选关联，不要求模拟器归属于业务设备。模拟器页面的客户端读写只写模拟日志；设备显式使用模拟地址并启用采集后，才走正常遥测入库。关闭页面不会停止服务，宿主调用 `reap()` 回收退出或已删除的实例，关闭时调用 `shutdown()`。

## 配置与验证

运行前通过宿主 Flyway 安装模块资源中的迁移。迁移必须先在原库备份恢复的克隆库中执行；不能把手工执行迁移的设计库直接当 Flyway 验收库。原资产缺少租户信息时不能猜测归属。

从工作区根目录运行：

```sh
./kotlin build -m iot
IOT_TEST_JDBC_URL=jdbc:postgresql://localhost:5432/test IOT_TEST_DB_USER=test ./kotlin test -m iot
./kotlin package -m iot-app -f executable-jar
```

集成测试在指定测试库中创建、删除独立 schema。参考 `AssemblyStoreIntegrationTest`，不要针对生产库运行。模拟器运行依赖及安装入口见 `studio/lib/iot/device-simulator/AGENTS.md`。

前端工作台由 PostgreSQL 元数据的 `CUSTOM_PANEL` 和 `REST_PAGE` 生成，宿主注册本文末尾的分区面板。先在 Studio 编辑 PG 元数据并修改必要的编译器，再物化前端；新环境通过显式 refresh 安装初始化迁移，不导出元数据快照，禁止手改带生成标记的文件。

## 传输与旧资产映射

聚合契约中的 ID 和配置修订是字符串；点值、动作参数和事件中的整数保持 JSON 数值。`AssemblyJson` 为 HTTP 与持久化提供同一个数值策略，禁止复用会把所有 Long 转成字符串的资产 CRUD mapper。

设备的产品关系唯一存放于 `iot_node_link` 的 PRODUCT 边。`iot_device_product_link` 是生成 CRUD 的读取投影；普通资产表单不提交 `productId` 或产品的 `deviceIds`，CRUD mutation 也拒绝直接修改这些关系。产品归属统一通过设备装配的 `apply-product` 事务修改，确保模型、组件、连接和配置修订一致。旧 `iot_device.product_id` 仅保留迁移前快照。不要再读写旧外键实现业务关系，也不要把完整查询结果回传到 CRUD 更新端点。

移除属性或组件时必须在同一事务中归档属性身份并清除 `iot_aggregate_latest`，保留 `iot_aggregate_telemetry` 历史；最新值查询只返回未归档属性，避免重新应用产品后显示重复点位。点位标定存在 `iot_interaction_binding.quadratic/scale/offset_value`，工程值公式为 `y = a*x^2 + k*x + b`；旧数据 `a=0` 保持线性兼容，可写点不得配置非零二次项。

新资产第一次保存装配时按当前上下文确定租户；已有资产的空租户不推断或批量改写。模拟实例每 5 秒心跳，失去进程超过 90 秒标记 EXPIRED；这不表示设备写入失败，操作 PENDING/UNKNOWN 仍禁止自动重放。

资产全图读取 `iot_asset_relation`：设备/产品装配关系直接来自唯一写入表；已有分类、项目和包含关系从所属目录实时投影。`iot_group` 同样是实时读模型，不得写入或消费 `*_import` 快照。这样分类改名、关联变化与新建分类不会让图漂移。不同类型使用类型加原 ID 的映射，不能仅按数值 ID 猜端点。

设备详情的采集历史使用 `/assembly/history-page?id=...&pageNo=1&pageSize=10`，返回 `list/total`，默认最近 24 小时，可指定 ISO `from/to`，最大 31 天、每页最大 100。沿用当前宿主生成器分页契约；翻页要求稳定结果时固定 `to`。面板分别注册为 `iot.assembly.models/connections/behaviors/observations/simulation`，不再注册单一嵌套工作台。天津配置及完整模拟验收见仓库 `examples/tianjin-assembly/README.md`。

独立设备模拟器菜单和列表由 `iotSimulator` PostgreSQL 元数据生成；宿主注册 `iot.simulator.server` 面板。配置保存必须携带 expectedRevision，运行中禁止改配/删除。复用 `DeviceSimulator.prepare/protocols`，不在 Controller 解析 S7/Modbus 地址。修改后运行 simulator 的真实协议测试及 iot 的隔离 schema 集成测试，并重新生成前端。

MQTT 驱动目录来自 protocol-mqtt，AssemblyRuntime 按 subscriptionBased 原生订阅入库，重连带退避；连接状态综合所有点位质量，不能被单个活跃主题覆盖。坏质量仍存 null。发布指令在操作审计中记 PUBLISHED；UNKNOWN 保持未知，不可当作失败自动重试。
