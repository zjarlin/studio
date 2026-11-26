# 驱动开发指南（本仓库内约定）

一个协议族 = 一个 `backend/drivers/<family>/` 目录（或 `<family>.ts`），只做三件事：

1. **地址解析**（纯函数，不碰 IO）：把 `PlcTag.address` 文本 → `PlcAddress`；
2. **帧编解码**（`PlcSession`）：把「读/写请求」变成线上字节，把响应剥成裸数据字节；
3. **驱动声明**（`PlcDriver`）：`protocol` / `transportKind` / `defaultPort` /
   `defaultDataFormat` / `capabilities` / `byteWidth`。

## 硬约束

- **禁止自己建 socket**。传输一律用 `context.transport`（`open/close/transact/send/onLoss`），
  这样同一份协议代码能跑 TCP、UDP、串口和测试假传输。
- **会话只管帧**。数据类型、字节序重排、工程换算、质量与时间戳都在 `PlcConnectionImpl` 里，
  驱动**不得**再实现一遍（否则 `dataFormat` 会叠两次）。
- `read()` 的返回值语义（不能混）：
  - `request.bit === true` → 返回**每字节一个 0/1**，长度 = 位个数；
  - `request.bit === false` → 返回**协议自然字序的原始字节**，长度 = `request.bytes`。
- 设备/协议失败**抛 `PlcError`**（`DEVICE_ERROR` / `PROTOCOL_ERROR` / `UNSUPPORTED_ADDRESS` …），
  由连接层统一转成 `quality: 'bad'` 的样本。**不要**自己 catch 成默认值。
- 地址解析失败抛 `invalidAddress(raw, 原因)`；语法对但该协议不支持这种组合抛
  `unsupportedAddress(raw, 原因)`。两者都是 `PlcError`。
- `capabilities` 必须诚实：`maxBytesPerRequest` 是**单次报文**上限，连接层靠它切段；
  声明过大 = 现场大点表必炸。
- **禁止 `any`**（ESLint error）。`noUncheckedIndexedAccess` 开着：数组下标要么先判长度，
  要么写 `arr[i]!`（并在注释里说明长度已保证）。
- 注释用**中文**，写「为什么」而不是「做了什么」。Prettier：无分号、双引号、行宽 100。

## 可复用的工具

| 需要什么 | 用这个                                                                                     |
| -------- | ------------------------------------------------------------------------------------------ |
| 拼报文   | `backend/frame.ts` 的 `FrameBuilder`（`u8/u8s/u16be/u16le/u32be/bytes/ascii/pad/toBytes`） |
| 拆报文   | `FrameReader`（`u8/u16be/u16le/u32be/readBytes/rest/ascii/skip/expectEnd`，全部越界检查）  |
| 长度预检 | `expectLength(bytes, min, label)`                                                          |
| 十六进制 | `toHexUpper` / `fromHexUpper` / `bytesToAscii` / `asciiToBytes`                            |
| CRC/LRC  | `crc16Modbus` / `lrcModbus`                                                                |
| 事务号   | 自己用闭包计数，参考 `drivers/modbus/framing.ts` 的 `createIdCounter`                      |

## 测试

- 用 `tests/fake-transport.ts` 的 `FakeTransport`：`new FakeTransport(handler)`，
  `handler` 收到发出的帧、返回设备应答帧；`transport.sent` 记录所有发出的帧。
- 断言两件事：**发出的帧逐字节正确**、**响应能解回正确值**。
- 至少覆盖：正常读、正常写、异常响应（→ bad 样本 + 正确错误码）、地址解析表。
- 运行：`bun test studio/packages/common/infra-backend/plc4x-ts/tests/<family>.test.ts`。

## 参考实现

`backend/drivers/modbus/` 是唯一完整样例：`address.ts`（解析）、`framing.ts`（组帧收帧）、
`session.ts`（读写会话）、`index.ts`（驱动声明与注册表条目）。
