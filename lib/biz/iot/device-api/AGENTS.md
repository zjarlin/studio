# 统一设备接口：Agent 使用指南

## 边界与依赖

宿主通过 `//studio/lib/biz/iot/device-api` 依赖公共模型。此模块不依赖 Web、数据库、DI 或协议 SDK；当前为 JVM 制品，不宣称已支持 commonMain。模型按可移植 Kotlin API 设计。

## 公共接口

`site.addzero.iot.device.DeviceClient` 提供 `protocols()`、`validate()` 和 `connect()`。通过返回的 `DeviceSession` 读取、写入、调用动作或订阅；调用方在 `finally` 中执行 `close()`。具体驱动由宿主装配，目录仅包含已安装能力。

```kotlin
suspend fun read(client: DeviceClient, connection: DeviceConnection) {
    val session = client.connect(connection)
    try {
        val values = session.read(listOf(DeviceAddress("temperature", "holding-register:1:INT")))
        check(values.single().quality == "OK")
    } finally {
        session.close()
    }
}
```

## 值、错误与生命周期

- 值使用 Kotlin 标量、列表和字符串键映射；SDK 类型不得跨越公共边界。
- `validate()` 为离线校验；目录能力不表示具体连接已经就绪。
- 单点质量与整次通信失败分别表达；失败不得补零。
- 写入结果未知时不得自动重试；动作编排和业务授权由宿主处理。
- 订阅随收集取消释放，关闭连接释放该会话全部资源。

## 验证

在包含 `./kotlin` 与 `studio/` 的宿主根目录执行 `./studio/kotlin build -m device-api`。真实通信测试归适配实现模块，本接口编译通过不代表设备联通或数据入库。

协议目录 subscriptionBased=true 时，宿主消费原生 observe 流持久化，不用缓存轮询替代。DeviceWriteResult.acknowledgement 区分 DEVICE、BROKER、TRANSPORT；state 统一映射为 SUCCEEDED、PUBLISHED、UNKNOWN 或 FAILED。PUBLISHED 仅表示已发布，需设备反馈确认执行。
