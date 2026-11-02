# IEC 61850 MMS 协议库使用与维护

## 边界与依赖

入口 `site.addzero.iot.iec61850.Iec61850DeviceClients.create()`，宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-iec61850`，只依赖 device-api 与 Kotlin 协程，不引入第三方 ASN.1 或 IEC 61850 运行时，也没有 Maven 发布。

本模块是**只读**有限实现，不是完整 IEC 61850 客户端。已实现的 MMS 服务只有 `Read`；`GetNameList` 等服务的请求编码在库内保留（用于联调核对），但采集链路不调用。控制（Control，需要 SBO/select-before-operate 与命令状态机）、报告（Report/Buffered Report Control Block）、数据集与文件服务均未实现，`write`/`invoke`/`events` 显式抛 `UnsupportedOperationException`，不做静默降级。

线协议事实以标准文档与独立实现交叉核对：`mz-automation/libiec61850`（GPL-3.0，**只读参考，未复制代码**）与 `pyiec61850-ng`（libiec61850 的 Python 绑定）。本轮用它作为**外部客户端**验证目标侧互操作，不作为本库的运行时依赖。

## 使用

```kotlin
val client = Iec61850DeviceClients.create()
val connection = DeviceConnection("iec61850:tcp://127.0.0.1:102", "iec61850")
val session = client.connect(connection)
try {
    val readings = session.read(listOf(
        DeviceAddress("voltage", "IED1/MMXU1.Vol.phsA:FLOAT32"),
        DeviceAddress("breaker", "IED1/CSWI1.Pos.stVal:BOOLEAN"),
    ))
} finally {
    session.close()
}
```

默认端口 102（MMS 标准端口）。连接不能包含凭据、路径或片段，唯一允许的查询参数是 `session-selector`（会话/表示选择子，默认 1），需与目标 IED 约定一致。

| 点位地址 | 说明 |
| --- | --- |
| `IED1/MMXU1.Vol.phsA:FLOAT32` | 测量值，MMS floating-point（`0x87`） |
| `IED1/CSWI1.Pos.stVal:BOOLEAN` | 状态量（`0x83`） |
| `IED1/LLN0.Health.stVal:UINT32` | 无符号整数（`0x86`） |
| `IED1/LLN0.Nam.plate:VISIBLE_STRING` | 可见字符串（`0x8A`） |

支持类型：`BOOLEAN`、`INT32`、`UINT32`、`FLOAT32`、`FLOAT64`、`VISIBLE_STRING`；缺省 `FLOAT32`。逻辑节点后的功能约束固定为 `ST`，即 MMS item 名为 `LN$ST$DO$DA`——本适配只读状态与测量量，不涉及控制。

READ 与 OBSERVE 共用同一条 Read 链路，OBSERVE 是轮询，`subscriptionBased=false`。一轮读取按点位**逐个**发送 Read（每个变量单独一个 invokeID），不合并为一条多变量请求。

## 生命周期与错误

请求在互斥锁内串行执行，invokeID 单调递增不回绕；响应 invokeID 与请求不一致时该点位判为 `IEC61850_ERROR`。

- 关联阶段任何一层不符合预期（COTP 未确认、会话未接受、AARE 缺失、Initiate-Response 标签错）都抛 `IOException` 并关闭会话，由宿主重连。
- 单点解码失败（未知 MMS 类型、非有限浮点）返回 `INVALID_DATA` 与空值，不编造数值、不补零。
- 外部取消保留取消语义（`CancellationException` 不被吞掉），本地超时是普通 `TimeoutException`；两者都会关闭通道以解除阻塞读写。
- `sourceTimeMillis` 保持为空：Read 服务本身不带时标（时标在报告/带时标数据对象里）。

## 实现要点（改动前必读）

1. **TPKT 长度字段含 4 字节头**，等于整帧字节数；COTP 载荷从 `4 + 1 + LI` 开始（LI 计的是它自己之后的字节数）。
2. **会话层参数用单字节长度前缀**（ISO 8327），不是 BER 长度。参数体超过 127 字节时首字节最高位为 1，若按 BER 解析会被误判为长形式长度而取错 `0xC1` 用户数据。
3. 表示层 CPA 的 context-definition-result-list 必须放**表示上下文 transfer syntax** `51 01`，不能放应用上下文 OID。
4. 关联阶段用户数据用 ACSE 选择子（1），已建立会话后的 MMS 数据必须用 MMS 选择子（3），否则对端丢弃并等到超时。
5. MMS floating-point 是**1 字节指数宽度 + IEEE 754**（指数宽度 8），不是裸 4/8 字节。
6. AccessResult 用 IMPLICIT 标签（`0x83/0x85/0x86/0x87/0x8A`），不能再套一层 `0x80`。
7. 读 `ByteArray` 标签/长度/PDU 类型时一律 `and 0xff`：Kotlin `Byte.toInt()` 会符号扩展，`0xA9` 会被算成 `-87`。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```
./kotlin test -m protocol-iec61850 -m protocol-reader
```

`Iec61850DeviceIntegrationTest` 用**独立构造**的固定帧（不引用生产编解码生成预期）与真实 TCP 服务覆盖：BER 编解码、地址解析、完整关联、浮点/布尔/整数/字符串解码、关联被拒、坏质量、并发串行、本地超时、轮询初值与变化、离线配置校验。

正式验收还需要：模拟器/真实 IED 侧的独立标准客户端互操作、真实平台产品与设备配置、最新值、变化、失联空值、恢复、分页历史与桌面冒烟。库测试通过不能单独增加协议覆盖数。
