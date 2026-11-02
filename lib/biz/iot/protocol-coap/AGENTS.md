# CoAP JSON 设备采集

仓库依赖 `//studio/lib/biz/iot/protocol-coap`，尚未发布 Maven 制品。入口 `site.addzero.iot.coap.CoapDeviceClients.create()` 返回 `device-api` 的 DeviceClient，通常通过 protocol-reader 的统一 DeviceClients 装配。通信复用 Eclipse Californium 3.14.0（EPL-2.0 / EDL-1.0 双许可），JSON Pointer 复用 Jackson，协议帧、UDP、确认与分块均由 SDK 处理，不在业务层复制协议。

```kotlin
val session = CoapDeviceClients.create().connect(DeviceConnection("coap://127.0.0.1:5683", "coap"))
try {
    val readings = session.read(listOf(DeviceAddress("temperature", "/sensor/temperature#/value")))
} finally { session.close() }
```

目录返回 driverId/code=coap、UDP、READ/OBSERVE，subscriptionBased=false。点位为当前设备相对资源路径加可选 RFC 6901 JSON Pointer；不带片段读取整个 JSON 值。同一轮同资源只发一个 GET，没有跨轮响应缓存。OBSERVE 当前是实际 GET 轮询，不宣称 RFC 7641 原生 Observe；不提供写入、DTLS、TCP 或 CBOR。

响应接收时间不冒充设备来源时间。非成功响应为 COAP_ERROR，非法 JSON/缺字段/空值为 INVALID_DATA，坏质量 value=null。网络或整体读取超时抛出异常，取消会取消 SDK 请求；宿主负责周期、重连、历史与权限。响应限制 1 MiB。每个会话独立 UDP endpoint，close 取消请求并销毁网络线程，重复关闭安全。

读取的本地超时抛出 `java.util.concurrent.TimeoutException`，不能向宿主泄漏本地 `TimeoutCancellationException` 而终止采集任务；外层调用方取消仍保持协程取消语义。必须直接声明同版本 `element-connector`，确保 SDK 运行时配置与 UDP 连接类可用。

在宿主根目录运行 `./studio/kotlin test -m protocol-coap -m protocol-reader`。CoapDeviceIntegrationTest 启动真实 Californium UDP 服务验证读取、多属性映射、变化、错误、本地超时、调用方取消与恢复。产品配置、网络仿真器及历史入库仍需宿主验证。不能把仿真 UDP 成功等同于 DTLS 安全或全部 CoAP 功能兼容。
