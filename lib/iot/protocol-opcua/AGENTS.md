# OPC UA 设备会话：Agent 使用指南

## 依赖与入口

宿主依赖 `//studio/lib/iot/protocol-opcua`，通过 `site.addzero.iot.opcua.NodeDeviceClients.create()` 获取 `DeviceClient`。Eclipse Milo 版本以 module.yaml 为准，不让 SDK 类型进入业务模型。

## 使用

```kotlin
val client = NodeDeviceClients.create()
val session = client.connect(DeviceConnection("opc.tcp://127.0.0.1:4840"))
try {
    val values = session.read(listOf(DeviceAddress("temperature", "ns=2;s=Temperature")))
} finally {
    session.close()
}
```

当前地址使用 OPC UA NodeId；模拟器的 `opcua:tcp://` URL 同样可作为连接输入。协议地址解析交给 SDK。读取、写入、方法与事件都在同一 SDK 会话中进行。

## 生命周期与错误

每个连接由调用者持有并关闭。Flow 取消必须释放监控项和订阅；原生事件不能转成轮询属性变化。连接配置中没有声明的安全模式不能自动降级。写入超时为未知结果，禁止自动重发。

## 验证

宿主根目录执行 `./kotlin build -m protocol-opcua`；真实协议验收执行 device-simulator 模块集成测试，服务端使用打包的 JVM SDK，不需要 Python；虚拟串口按其 AGENTS.md 安装 socat。

- `validate()` 同时拒绝非 None 安全策略和模式，不会自动降级。目录公开用户名、密码和安全参数；密码属于敏感选项。关闭会话会完成观察流；整数写入拒绝小数和溢出，数组保留服务器节点的元素类型。

写入按节点读回的 SDK 类型保留 Byte/UInt16/UInt32/UInt64 与数组元素类型；无符号整数必须使用 Milo Unsigned 的范围校验，禁止直接写 JSON Int/Double 导致 Bad_TypeMismatch。完整 HTTP 到 PostgreSQL 验收需覆盖原生 opcua 和 plc4x:opcua 两个驱动。
