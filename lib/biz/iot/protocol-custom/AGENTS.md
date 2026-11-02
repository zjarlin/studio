# 自定义帧协议库使用与维护

## 边界与依赖

入口 `site.addzero.iot.custom.CustomDeviceClients.create()`，宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-custom`，只依赖 device-api 与 Kotlin 协程，不启动额外进程，也没有 Maven 发布。

本模块服务于"对接没有公开协议的专有设备"：自定义帧没有标准结构，因此帧的每一部分都必须由配置显式声明，库不做任何猜测。两个协议标识 `custom-tcp` 与 `custom-udp` 共享同一实现，只有传输不同。

## 使用

```kotlin
val client = CustomDeviceClients.create()
val connection = DeviceConnection(
    "custom:tcp://127.0.0.1:38000?request=01-02-03&frame-mode=raw&byte-order=big-endian", "custom-tcp")
val session = client.connect(connection)
try {
    val readings = session.read(listOf(DeviceAddress("temperature", "0:FLOAT32")))
} finally {
    session.close()
}
```

连接参数（其余参数一律拒绝）：

| 参数 | 说明 |
| --- | --- |
| `request` | 必填，读取请求的十六进制字节，例如 `01-02-03` 或 `010203` |
| `frame-mode` | `raw`（默认）或 `delimiter` |
| `delimiter` | `delimiter` 模式的帧尾字节，例如 `0D0A` |
| `byte-order` | 字段内字节序：`big-endian`（默认）或 `little-endian` |

端口必须显式指定。`custom-udp` 不使用 `frame-mode`/`delimiter`（数据报本身有边界），配置了会被拒绝。

点位地址：`<字节偏移>:<类型>`，支持十进制或 `0x` 十六进制偏移。

| 类型 | 字节 | 说明 |
| --- | --- | --- |
| `BOOL` | 1 | 只接受 0 或 1，其它值判为坏质量 |
| `INT16` / `UINT16` | 2 | 有符号 / 无符号 |
| `INT32` / `UINT32` | 4 | 有符号 / 无符号（`UINT32` 以 Long 返回） |
| `FLOAT32` / `FLOAT64` | 4 / 8 | IEEE 754，非有限数判为坏质量 |

只提供 READ 与轮询 OBSERVE。不提供写入：自定义帧的写确认语义完全取决于远端协议，没有可通用验证的方式，需要写入时应在宿主侧按具体协议实现。

## 生命周期与错误

一次读取发送一次配置好的请求，按声明偏移切分响应。响应长度不足某个字段时，只有该字段判为 `INVALID_DATA` 并保留原因，其它字段照常返回；不补零、不猜值、不按类型长度自动平移。

`INVALID_DATA` 还用于非法布尔值、非有限浮点数与非法十六进制。连接被远端关闭或超时抛出异常并关闭会话，由宿主重连。`sourceTimeMillis` 保持为空，因为自定义帧没有约定时间字段。外部取消保留取消语义，`close()` 解除阻塞读写。

自定义帧的字段布局来自设备手册；手册有多个版本或多个量程时，必须为每个版本单独配置并验证，不能凭一次成功读取推断其它型号。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```
./kotlin test -m protocol-custom -m protocol-reader -m device-runtime
```

`CustomDeviceIntegrationTest` 用独立构造的固定字节与真实 TCP/UDP 覆盖两种字节序、偏移越界、坏质量、`delimiter` 分帧、并发、超时、取消、观察与同端口恢复。正式验收还需要模拟器独立客户端、真实平台产品/设备配置、最新值、变化、失联空值、恢复、分页历史和桌面冒烟。
