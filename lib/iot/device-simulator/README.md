# 设备模拟器

独立 JVM 库，配置驱动真实协议服务器，统一 `DeviceSimulator` / `SimulatedDevice` 接口。消费及维护规范见 [AGENTS.md](AGENTS.md)。

| 协议 | 服务端实现 | 传输 |
| --- | --- | --- |
| Modbus TCP | j2mod 3.4.0 | TCP |
| Modbus RTU | j2mod 3.4.0 / jSerialComm | 串口、TCP 帧传输 |
| Modbus ASCII | j2mod 3.4.0 / jSerialComm | 串口、TCP 帧传输 |
| Siemens S7 | Snap7 1.4.2 / JNA | COTP |
| OPC UA | Eclipse Milo 1.1.7 | TCP，匿名、None 安全策略 |
| MQTT 3.1.1 | Moquette 0.18.0 / Eclipse Paho 1.2.5 | TCP，本地匿名 Broker |

JAR 直接运行协议 SDK，无 Python、pip、venv、worker 脚本或启动时下载。S7 动态库随 JAR 打包并由 JNA 加载；来源、校验摘要、许可证及平台范围见 [native/README.md](src/main/resources/native/README.md)。只有虚拟串口模式需要系统 `socat`；物理串口使用 jSerialComm 自带本机库。串口路径只能由同一主机上的客户端使用。

```kotlin
val engine = DeviceSimulators.create()
val config = engine.prepare(SimulationConfiguration(
    protocol = "s7",
    points = listOf(SimulationPoint("redLight", "Q0.1", false,
        name = "红灯", description = "故障报警", dataType = "BOOL")),
))
val device = engine.start(config)
try {
    // 将 connectionString 交给 protocol-reader 中的 DeviceClients。
    device.update(mapOf("redLight" to true))
    val current = device.snapshot()
} finally {
    device.stop()
}
```

协议目录通过 JVM `ServiceLoader<SimulationProvider>` 发现。每个实现提供真实服务能力、模板、地址和传输；PLC4X ServiceLoader 负责客户端目录，两者不能混为一谈。宿主负责配置持久化、权限、采集和入库。

在宿主仓库根目录执行 `./kotlin test -m device-simulator`。集成测试直接启动 JVM 服务并通过真实客户端读写；没有依赖 Python 环境变量的跳过分支。入库验收脚本在 `examples/tianjin-assembly/protocol_acceptance.py`，它只是开发测试工具，不属于应用运行依赖。
