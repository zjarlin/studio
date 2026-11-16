# iot-assembly 使用指南

## 职责和入口

本模块只负责 assembly，实现位于 `src/main/kotlin/site/addzero/biz/iot/assembly`。包内 README 与 Controller/Service 是真实 API 入口。宿主在 module.yaml 声明 `//studio/lib/biz/iot/iot-assembly` 即可消费；沿用宿主的 Koin 和 Controller 注册机制，不另建 JVM 入口。

## OPC UA 证书上传端点

`OpcUaCertificateController`（`/iot/opcua/certificates/upload`）只校验 multipart，把证书字节交给
`OpcUaCredentialStoreImpl.save()`：`SecretTextCipher`（复用 `JWT_SECRET`）加密后写入平台
`ObjectStorage`（`platform_object_storage` BYTEA / MinIO），返回 `cert://opcua-cert-<uuid>`
供连接串引用。服务端不落证书文件，连接串既无路径也无证书内容，多实例连同一个库即可共享；
不需要证书目录、挂载卷或专用环境变量。`OpcUaCredentialStoreImpl` 是 `@Single`，注入
`ObjectStorage` 并在 init 时注册到 `device-api` 的 `DeviceCredentialStores`，
驱动层通过 `DeviceCredentialStore` SPI 按 key 取回字节。旧的手填绝对路径由 `protocol-opcua`
兼容读取。端点不提供列举与删除，也不属于装配草稿、不参与 `AssemblyWriter.save`。
端点**没有** `allowAnonymous`，
沿用平台登录态；`REST_PERMISSION_VALIDATION=true` 的环境需要额外给
`POST:/iot/opcua/certificates/upload` 授权。协议侧边界见 `../protocol-opcua/AGENTS.md`。

## 依赖与配置

实体、DTO、Service 接口来自 `../iot-contracts`（手写源码）；功能依赖见本模块 module.yaml。证书存储额外依赖 `spi-object-storage` 与 `crypto-core`，两者都在 common 层，不会形成 iot 反向依赖。协议能力复用相邻 device-runtime、protocol-reader，禁止反向依赖父聚合模块。契约源码为手写 Kotlin（`../iot-contracts` 的 `src/main/kotlin`），Studio 代码生成器已移除，不再有 `codeStudioSync` 或脚手架登记。

数据库、租户上下文和调度生命周期由宿主提供，默认配置仍在 backend 的 YAML。异常沿用领域和传输层处理；UNKNOWN 设备执行结果不得自动重试。数据库测试只能使用隔离测试库。

## 验证

在 iot-platform 根目录执行 `./studio/kotlin test -m iot-assembly`；独立 Studio 仓库使用 `./kotlin test -m iot-assembly`。跨域集成验证另执行 `./studio/kotlin test -m iot-tests`。测试辅助库 iot-test-support 只作 test-dependency。


## 本体协议与组件协议

单体资产（产品/设备就是它自己）只在 `AssemblyConfiguration.protocol` + `connectionId` 配置协议与点位地址，点位键不带前缀；`components` 留空，不虚构 `base.instance1` 之类的组件。

由多个可独立寻址的组件组成时才使用组件：组件是租户组件库里的「一种协议 + 一个物模型」定义，不绑定产品；`ComponentConfiguration.protocol` 保存该组件的驱动、协议与基础属性地址映射，`connectionId` 仅用于设备绑定，点位键为 `组件键.实例键.属性键`。组件语义对应现场的组合关系（例如钢化炉的「三色灯 + 三路电表」），不是单体资产的必经步骤。

`AssemblyWriter.save` 在事务中校验物模型属性、协议兼容和修订，绑定连接后补齐模板点位，保留已有设备点位 ID 与覆盖。产品拒绝现场连接及顶层运行时绑定；`applyProduct` 只复制模型、本体协议与组件模板，不能复制端点或凭据。旧产品须显式转换后再套用。

`/assembly/read?component=` 接受空串或 `core` 表示只试读本体点位，`组件键.实例键` 表示只读该组件；仅设备支持真实试读。

产品物模型不另存第二份字段：`GET /assembly/effective-model` 按本体 + 各组件实例（`组件键.实例键.` 前缀）并集导出 Thing Model，前端「组件」页只做预览与导出。

持久化依赖 PostgreSQL/SQLite 的 `V20261107_180000__assembly_core_protocol.sql`（`iot_assembly_state` 增加 `protocol_configuration` 与 `connection_id`）与 `V20261104_160000__component_protocol_template.sql`，宿主必须同步包含迁移。回归入口为 `ComponentProtocolTest`、`CoreProtocolIntegrationTest`、`ComponentProtocolIntegrationTest` 和使用隔离 schema 的 `AssemblyStoreIntegrationTest`。

> 维护注意：直接对 `iot-app.iot_device` 执行 UPDATE 会让 `iot_register_asset_node()` 触发器按连接的 `search_path`（psql 默认 `public`）去找 `iot_node`，可能写进 `public.iot_node` 而不是 `iot-app.iot_node`。手工修数据必须先 `SET LOCAL search_path TO "iot-app", public;`，并同步修正 `iot-app.iot_node.archived`。

## 物模型版本删除

`ModelDocumentStore.list` 和装配读取返回 `referenceCount`，统计有效产品、设备及组件的 MODEL 引用。`DELETE /assembly/models/{modelId}` 调用 `ModelDocumentStore.delete`：只允许所属租户删除未引用版本，和装配保存共用图锁并在同一事务内再次校验。删除归档节点，不清除不可变文档，后续发布版本号仍递增。共享可读不代表可删除；当前草稿解除引用后须先保存，再删除版本。真实路由、归档、重复删除、跨租户与解除引用场景由 `ModelDeletionTest` 覆盖。
