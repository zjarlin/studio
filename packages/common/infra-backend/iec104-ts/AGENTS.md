# iec104-ts Agent 使用指南

`@zjarlin/iec104-ts` 是 IEC 60870-5-104 的订阅型设备协议包，与 `plc4x-ts`（一问一答的
寄存器协议）、`mqtt-ts` / `opcua-ts`（订阅型）同级。通用契约与连接运行时在
`@zjarlin/device-client-ts`，本包只实现 104 本身。

## 职责边界

- 只有 Node 两半：`shared/` 是纯函数（APCI / ASDU / 地址 / 连接串，浏览器可 import），
  `backend/` 用 `node:net` 建会话。没有前端半边。
- 不认识设备表、装配、租户、采集计划；连接信息只收 `DeviceConnectionLike`。
- 不做调度：总召唤什么时候发、轮询多快由调用方决定。
- 不做持久化与工程换算：`DeviceReading` 交回调用方，`scale`/`offset` 在业务侧。

## 真实依赖入口

- `./shared`：`encodeIFrame` / `decodeApdu` / `takeApdu`、`parseAsdu` /
  `buildInterrogationAsdu`、`decodeCp56Time2a`、`parseIoa`、`parseIec104Connection`。
- `./backend`：`createIec104DeviceClient()`（`driverIds` 认 `iec-60870-5-104`、
  `plc4x:iec-60870-5-104`、`iec104` 等写法）与 `Iec104Session`。

## 不能做的事

- 不要在业务包里再写一份 APCI 序号编码、CP56Time2a 解码或 104 连接串解析。
- 不要把 IV 折成 0 或 false：`invalid` 必须落 `INVALID_VALUE`，否则下游会把
  无效读数当成真实值入库。
- 不要跳过序号：接收序号不连续时整条连接作废（`isConnected() === false`），
  由 `DeviceClientRuntime` 重建；跳过会让后续所有帧错位解释。
- 不要在 `shared/` 里 import `node:*`，也不要 import 任何 `biz` 包（依赖方向 `biz → common`）。

## 本期范围

监视方向（总召唤 + 自发上送 + 品质/时标）已完成；遥控、设定值、时钟同步、
文件传输未实现，`write()` 明确抛错。
