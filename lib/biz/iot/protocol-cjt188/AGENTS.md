# 水气表协议库使用与维护

## 边界与依赖

入口 `site.addzero.iot.cjt188.Cjt188DeviceClients.create()`，宿主通过 protocol-reader 的统一 `DeviceClients` 消费。仓库依赖 `//studio/lib/biz/iot/protocol-cjt188`；当前没有 Maven 发布。

帧编码、长度、校验和、尾标识的解码由已发布的 `cn.fox-tech:fox-edge-server-protocol-cjt188-core:1.2.3` 提供，POM 标注 Apache-2.0。公共 API 不暴露其类型。它的高级 GetData 接口与独立实表客户端在数据标识约定和数值解析上存在差异，本库只使用核心帧接口，自己验证 901F 数据块中的工程量、单位、时间、状态字及响应关联。没有声称为完整 CJ/T 188 SDK。新增依赖后必须检查实际依赖图不存在 Hutool，不能只检查顶层 POM。

独立验证参考 BSD-3-Clause 的 `aixiwang/python_cjt188` 提交 `a6c2e942e70f25d32ba75d878fcfce23f01df28e`，这是报告过 DN15 实表使用的历史 Python 2.7 实现，不放入 JVM 运行时，也不将其视为当前维护的完整 SDK。

## 使用与配置

```kotlin
val client = Cjt188DeviceClients.create()
val connection = DeviceConnection("cjt188:tcp://127.0.0.1:37121?meter-address=00000000000001&meter-type=16", "cjt188")
val session = client.connect(connection)
try {
    val values = session.read(listOf(DeviceAddress("volume", "901F/total-volume")))
} finally {
    session.close()
}
```

`meter-address` 为十四位十进制单表地址，不允许广播或通配地址，线上低字节在前。`meter-type` 使用十进制：16至19为水表、48为燃气表。端口 37121 是透明 TCP 服务约定，不是标准规定的 TCP 端口。拒绝未知或重复参数、路径、凭据和片段。

READ 与 OBSERVE 共用真正的 0x01 读表请求，每轮只读取一次 901F 数据块，不跨轮次缓存。OBSERVE 是轮询，`subscriptionBased=false`。

| 点位地址 | 数据含义 |
| --- | --- |
| `901F/total-volume` | 累计体积，四字节无符号 BCD，两位小数；L 或 m³ 单位统一输出 m³ |
| `901F/settlement-volume` | 第二体积读数；模板定义为结算累计量，输出 m³；接真实厂家仪表前确认具体结算含义 |
| `901F/meter-time` | 七字节本地表内时间，输出 ISO 日期时间字符串；协议没有时区，不能据此伪造 UTC 来源时间 |
| `901F/status` | 两字节小端原始状态字，具体业务位含义归宿主模型 |

不提供串口、热量表数据块、冻结历史、写地址、阀门操作、校时或发现，不声明硬件合规。其它厂商的数据标识字节序或数据块长度不同，需要单独兼容与验证，不能默默当作本格式。

## 生命周期与错误

请求串行执行，校验返回类型、精确表号、控制码、回显数据标识和递增序号。允许零至四个 FE 前导码，数据帧按长度读取，不扫描 16 尾字节截断数据。核心库对短异常帧的最小长度限制通过规范化合法前导码处理，校验和仍由 SDK 验证。

0xC1 拒绝响应返回 `CJT188_ERROR/null`；非法 BCD、单位、日期或数据块长度产生 `INVALID_DATA/null`。帧错误、关联不符、超时或失联抛出异常并关闭连接，后续由宿主重连；不补零、不重放。协程取消保留取消语义，显式 close 解除阻塞。没有可靠来源时区，`sourceTimeMillis` 保持为空。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行：

```
./kotlin test -m protocol-cjt188 -m protocol-reader -m device-runtime
```

`Cjt188DeviceIntegrationTest` 使用独立固定向量和真实 TCP 验证编码、单位、坏质量、关联校验、分帧、并发、超时、取消、观察和原端口恢复。正式验收还需要模拟器独立客户端、真实平台设备/产品配置、最新值、变化、失联空值、恢复、分页历史和桌面冒烟；不能仅凭库测试增加协议覆盖数。
