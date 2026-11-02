# HTTP 文档设备采集

仓库依赖 `//studio/lib/biz/iot/protocol-http`，尚未发布 Maven 制品。公共入口 `site.addzero.iot.http.HttpDeviceClients.create()` 返回 `device-api` 的 `DeviceClient`；宿主通常复用 `protocol-reader` 的 `DeviceClients.create()` 自动装配。HTTP 通信使用 JDK 21 HttpClient，JSON Pointer 使用 Jackson，MTConnect XML 使用启用安全解析的 JAXP；SDK 类型不进入公共 API。

## 配置与最小使用

```kotlin
val client = HttpDeviceClients.create()
val session = client.connect(DeviceConnection("http-json:http://127.0.0.1:8080", "http-json"))
try {
    val values = session.read(listOf(DeviceAddress("temperature", "/sensor#/temperature")))
} finally { session.close() }
```

- `http-json` 支持 HTTP/HTTPS GET，点位为相对资源路径加 RFC 6901 JSON Pointer。不带片段表示整个 JSON 值。也可使用普通 `http://` 或 `https://` 连接地址；驱动仍为 `http-json`。
- `mtconnect` 使用 `mtconnect:http://` 或 `mtconnect:https://` 连接，点位 `/current#设备UUID/数据项ID:类型`，类型为 STRING（默认）、LONG、DOUBLE、BOOLEAN。按 DeviceStream 的 UUID 和 dataItemId 选择数据，不跨设备混读。支持 current 文档采集；不提供 probe 发现、sample 历史或写入能力。
- 两个驱动目录声明 READ 与 OBSERVE，`subscriptionBased=false`。观察是定期发出真实 GET；周期调度、持久化、权限与重连由宿主现有运行时负责。没有跨轮缓存读取或第二套接入服务。

## 生命周期和质量

读取的本地整体超时抛出 `HttpTimeoutException`，不会把协议超时作为采集任务取消；外层调用方取消仍保持协程取消语义。

一次 read 有整体超时；取消会取消 HTTP 请求。每轮同一资源只请求一次，响应体最多 1 MiB。HTTP 错误为 HTTP_ERROR，缺字段、非法 JSON/XML、非法数值为 INVALID_DATA，MTConnect UNAVAILABLE 为 NO_DATA，坏质量的 value 为 null。网络断开或超时抛出异常，由宿主记为连接异常并恢复。HTTP JSON 时间是响应接收时间；MTConnect 使用数据项 timestamp，缺失时为空。条件与服务器事件不作为原生事件能力暴露。

HTTPS 使用 JVM 信任库；不自动跟随重定向。点位只能引用同一设备的资源，连接地址不接受内嵌用户凭据。调用方必须 close 会话以释放 HttpClient；重复 close 安全。不得添加数据库、厂商规则或模拟器专用协议分支。

## 验证

在含 `studio/`、`project.yaml`（入口 `./studio/kotlin`）的宿主根目录运行 `./studio/kotlin test -m protocol-http -m protocol-reader`。`HttpDeviceIntegrationTest` 使用真实本地 HTTP 服务验证 JSON 多点、值变化、错误、MTConnect 命名空间/设备映射/时间/不可用、外部实体拒绝、超时恢复及响应体上限。宿主还需重新打包与验证产品配置、最新值、历史入库和目标端启动；库测试不代表网络设备已经接入。
