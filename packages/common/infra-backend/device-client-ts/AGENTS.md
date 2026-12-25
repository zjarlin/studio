# device-client-ts Agent 使用指南

`@zjarlin/device-client-ts` 是采集模块的**统一协议运行时**：一条连接的读写/订阅/事件/帧只有一个
契约面（`DeviceSession` / `DeviceClient`），所有协议（MQTT / OPC UA / IEC104 这类会话型协议，以及
plc4x-ts 的一问一答寄存器协议 Modbus / S7 / MC / FINS）都在同一张会话表里。plc4x-ts 继续持有
自己的 `Plc4x` + `PlcDriver` 驱动体系，由本包的 `plc-adapter.ts` 适配成 `DeviceClient`。

## 职责边界

- `shared/` 是纯类型与类型守卫，浏览器可导入；`backend/` 是 Node/Bun 侧运行时，可被业务 worker import。
- **不认识任何具体协议**：不 import mqtt-ts / opcua-ts / iec104-ts；具体客户端由调用方在
  `ClientRuntime.open({ clients })` 时注入（`createMqttDeviceClient()` 等）。
- **`ClientRuntime` 是一问一答驱动装配与运行期源码驱动的唯一持有者**：内部建 `Plc4x`，
  把驱动注册成 `DeviceClient` 并同步注册进 `DeviceClientRuntime`；换版/停用先 `closeProtocol` 再摘。
  这是本包唯一依赖 `@zjarlin/plc4x-ts` 的地方（`plc-adapter.ts` / `client-runtime.ts`）。
- 不做业务：连接信息只认 `DeviceConnectionLike`（`connectionString` 就是协议 URI），
  `ConnectionConfiguration` 只在业务包；不做调度、不做持久化；样本适配留在业务侧（`sample-conversion.ts`）。
- **不做协议语义判断**：端点/安全策略精确匹配（OPC UA 不得降级到 None 等）由协议包
  `DeviceSession.connect()` 保证，本运行时不介入。

## 对外抽象（用户只认这两层）

**数据面**（`shared/contract.ts`，浏览器安全）：
- `DeviceConnectionLike`：连接的**唯一入参形状**（`id/name/driverId/protocolCode/connectionString/timeoutMillis`）。
- `DeviceSession`（最小集）：`connect / subscribe(addresses) / read(addresses) / write(address, value) / isConnected / close`。
  `subscribe` 是 OBSERVE 语义（建监控项、read 取缓存），不改变方法集。
- `DeviceReading`：`value / rawValue / quality('OK' 或错误码) / sourceTimeMillis / error`。
- `DeviceClient`：`driverIds: string[]` + `createSession(connection, timeoutMs)` + 可选能力声明
  （`supportsInvoke` / `supportsEvents` / `supportsEventTypeBrowse` / `supportsFrames`）。
- 可选能力接口 + 类型守卫：`DeviceInvokable`（`supportsInvoke`）、`DeviceEventSource`（`supportsEvents`）、
  `DeviceEventTypeSource`（`supportsEventTypeBrowse`）、`DeviceFrameSource`（`supportsFrames`）、
  `DeviceWriteAcknowledged`（`supportsWriteAck`）。

**控制面**（`backend/`）：
- `ClientRuntime`：采集模块唯一入口，`ClientRuntime.open({ addresses, clients, plcTimeoutMillis, runtimeDrivers })`。
  门面方法覆盖全部数据面：`read / readMany / write / writeAndWait / invoke / subscribeEvents /
  browseEventTypes / subscribeFrames / supports / supportsEvents / supportsFrames / isConnected / close`，
  外加驱动面 `protocols / describeDrivers / driverOf / probe / syncRuntimeDrivers / closeProtocol`。
  `devices` 只作底层会话表出口（业务侧不直接往上调）。
  `ClientRuntime.fromDevices(devices)` 给测试夹具/只包一张表的场景用：没有 `Plc4x`，驱动面抛错。
- `DeviceClientRuntime`：会话表本身（按连接 id 管会话、`register/unregister`、`list`、`ensure`、
  批量读、写不重放、能力分派、帧订阅 `cancel/closed` 语义）。
- `ClientAddressResolver`：一问一答地址换算注入点（平台地址 → `PlcTag`，由业务侧按驱动注入）。
- `PlcDeviceSession` / `createPlcDeviceClient` / `readingOfPlcSample`：`PlcConnection` → `DeviceSession`
  适配；`PlcConnection` 是内部实现面，业务代码不得直接碰。

## 最小用法

```ts
import { ClientRuntime } from '@zjarlin/device-client-ts/backend'
import { createMqttDeviceClient } from '@zjarlin/mqtt-ts/backend'
import { createOpcUaDeviceClient } from '@zjarlin/opcua-ts/backend'

const runtime = await ClientRuntime.open({
  addresses: { tagOf: (connection, address, direction) => tagOfPoint(connection, address, direction) },
  clients: [createMqttDeviceClient(), createOpcUaDeviceClient()],
})

const connection = {
  id: 'line-1', name: 'line-1', driverId: 'opcua', protocolCode: 'opcua',
  connectionString: 'opc.tcp://127.0.0.1:4840', timeoutMillis: 3_000,
}
const reading = await runtime.read(connection, 'ns=2;s=Speed')
if (reading.quality !== 'OK') console.warn('读取失败', reading.error)
await runtime.write(connection, 'ns=2;s=Rpm', 1500)
await runtime.close(connection.id)
await runtime.dispose()
```

每协议一个客户端工厂（`createMqttDeviceClient()` / `createOpcUaDeviceClient(store)` / `createIec104DeviceClient()`），
都在调用方注入；`ClientRuntime.open()` 还负责装配 plc4x 的一问一答驱动与运行期源码驱动。

## 运行期源码驱动

- `runtimeDrivers` 在 `open()` 返回前装载；单条坏源码只记 `failed` 并跳过，不挂掉整个运行时。
- `syncRuntimeDrivers(sources)` 对齐集合：新增/换版/停用；同协议换版先关该协议活动连接再换驱动，
  并同步 `Plc4x` 注册表与 `DeviceClientRuntime` 的 `DeviceClient`（旧驱动不再认领连接）。
- 源码声明协议与持久化协议不一致、或与内置驱动冲突（「内置驱动占用，拒绝静默覆盖」）都记失败。

## 不能做的事

- 不要在本包 import 任何具体协议包（mqtt-ts / opcua-ts / iec104-ts）或 biz 包；依赖方向是
  `协议包 → device-client-ts`。
- 不要把 `DeviceSession` 撑成全家桶；扩展能力留在协议包，避免 MQTT 被迫实现 OPC UA 的方法调用。
- 不要给 `DeviceClientRuntime` / `ClientRuntime` 设默认协议客户端。
- 不要在业务侧再写 `private get devices() { return runtime.devices }` 或直接调 `runtime.devices.*`：
  用 `ClientRuntime` 门面（`runtime.read/write/subscribeEvents/...`）。
- 不要把 `PlcConnection` 暴露给业务；它只在 `plc-adapter.ts` 里用。

## 验证

```bash
cd studio/packages/common/infra-backend/device-client-ts
bun test tests
```

测试夹具不要 `as unknown as ClientRuntime` 强转：用 `ClientRuntime.fromDevices(new DeviceClientRuntime([...]))`。
`device-client-runtime-events.test.ts` 与 `client-runtime.test.ts` 钉住「MQTT/OPC UA/plc4x 一问一答同表认领」
和坏源码不拖垮其它驱动这两条。
