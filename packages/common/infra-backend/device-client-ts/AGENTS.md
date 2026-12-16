# device-client-ts Agent 使用指南

`@zjarlin/device-client-ts` 是订阅型设备客户端的**通用契约层**，与 `packages/common/infra-backend/plc4x-ts`
同属协议基础设施：plc4x-ts 管一问一答的寄存器协议（Modbus / S7 / MC / FINS），本包管
"非寄存器、带会话"这一类协议的公共抽象（当前 MQTT / OPC UA）。

## 职责边界

- 只提供契约（`shared/`）与连接运行时（`backend/runtime.ts`）。`shared/` 是纯类型，
  浏览器可导入；`backend/` 只依赖 `node:*` 之外的纯 TS，可在 Node/Bun 进程导入。
- **不认识任何具体协议**：不 import mqtt、node-opcua，也不 import mqtt-ts / opcua-ts。
  具体客户端由调用方构造 `DeviceClientRuntime([...clients])` 时注入。
- 不做业务：连接信息只认 `DeviceConnectionLike`，`ConnectionConfiguration` 只存在于业务包。
- 不做调度、不做持久化；`DeviceReading.quality` 用平台同口径字符串，但样本适配留在业务侧。
- **不做协议语义判断**：端点/安全策略的精确匹配（如 OPC UA 不得降级到 None）由各协议
  包的 `DeviceSession.connect()` 自己保证，本运行时不介入。

## 契约

- `shared/contract.ts`：`DeviceReading` / `DeviceSession` / `DeviceClient` / `DeviceConnectionLike`。
  `DeviceSession` 只含最小集 connect/subscribe/read/write/isConnected/close。
  INVOKE / EVENTS 是独立可选能力：`DeviceInvokable`、`DeviceEventSource` +
  `supportsInvoke()` / `supportsEvents()` 类型守卫，客户端用 `DeviceClient.supportsInvoke`
  / `supportsEvents` 声明；都不进 DeviceSession 最小集。
  OBSERVE 不改方法集：`subscribe(addresses)` 仍属最小集，支持的会话在其中建监控项、让
  read 从推送缓存取最新值。`DeviceEventSubscription.onDiscard` 是可选诊断旁路：协议丢弃
  单帧事件时报告原因，不参与订阅身份；实现必须吞掉回调异常，不支持诊断的协议直接忽略。
- `backend/runtime.ts`：`DeviceClientRuntime`，按连接 id 管会话，连接串/驱动变化时重建，
  会话失活在下一轮 ensure 时重建，读操作可批量，写操作不重放。帧订阅的 `cancel()`
  与消费循环退出都有上限，协议建订或迭代器清理迟到时只释放调用方，迟到帧不再回调。
  `invoke()` 建会话后探测能力守卫；`subscribeEvents()` 先用 `supportsEvents(connection)`
  看客户端声明，再建会话并复核会话守卫。不支持就明确抛错、不额外建链，也不静默成功。

## 不能做的事

- 不要在本包 import 任何协议包或 `@zjarlin/iot-assembly-ui` 等 biz 包；依赖方向是
  `协议包 → device-client-ts`，绝不反向。
- 不要把 `DeviceSession` 撑成全家桶；扩展能力留在协议包，避免 MQTT 被迫实现 OPC UA 的方法调用。
- 不要给 `DeviceClientRuntime` 设默认协议客户端。
