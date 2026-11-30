# mqtt-ts Agent 使用指南

`@zjarlin/mqtt-ts` 是 MQTT 设备协议抽象，与 `packages/common/infra-backend/plc4x-ts` 同属协议层：
后者管一问一答的寄存器协议（Modbus / S7 / MC / FINS），本包管订阅型协议中的
MQTT。订阅型客户端的通用契约与连接运行时在 `@zjarlin/device-client-ts`，本包
单向依赖它并原样重导出契约符号（消费方 import 路径不变）；OPC UA 由
`@zjarlin/opcua-ts` 按同一契约实现，不经过本包。

## 职责边界

- 本包只有 Node 两半：`shared/`（纯类型、纯函数，浏览器也能 import）与
  `backend/`（mqtt.js 会话、客户端、连接运行时）。没有前端半边，不提供 Vue 组件或页面。
- 不做业务：不认识设备表、装配配置、租户、采集计划、告警规则。连接信息通过
  `DeviceConnectionLike` 这个最小结构传入，`ConnectionConfiguration` 只存在于业务包。
- 不做调度：什么时候读、读哪些点位由调用方决定；本包只负责一次订阅/读/写能否成功。
- 不做持久化：样本交给调用方落库；`DeviceReading.quality` 用平台同口径字符串，
  但「协议样本 → 平台 `PropertySample`」的适配留在业务包，本包不反向依赖 `biz`。

## 真实依赖入口

- `./shared`：类型与纯函数。`DeviceClient` / `DeviceSession` / `DeviceConnectionLike` /
  `DeviceReading` 由 `@zjarlin/device-client-ts` 定义，本包仅重导出；MQTT 专有的
  主题地址与报文解析在 `topic-address.ts`、`message-inbox.ts`、`broker-settings.ts`。
- `./backend`（等同包根）：`MqttSession` / `createMqttDeviceClient`，以及从通用包重导出的
  `DeviceClientRuntime`。这一半依赖 `mqtt`，只能由 Node/Bun 进程导入，浏览器产物不得引用。

## 不能做的事

- 不要在业务包里再写一份 MQTT 连接串、主题指针或报文质量语义；本包是唯一实现。
- 不要把 `shared/` 改成依赖 `mqtt` 或 `node:*`；它是浏览器可导入的纯半边。
- 不要在本包里 import `@zjarlin/iot-assembly-ui` 或其它 `biz` 包；依赖方向是 `biz → common`。
- 不要让消费方把平台样本类型传进来；适配发生在业务侧的 `sample-conversion.ts`。
