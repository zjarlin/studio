# 工业协议读取

Agent 接入与维护指南：[AGENTS.md](AGENTS.md)。

在 JVM 宿主中依赖本模块，并从 `spi-iot-driver` 注入 `DeviceReader`。Apache PLC4X 1.0.0 提供内置的 Modbus、S7 与 OPC UA 驱动；协议可用性从实际运行时类路径中发现。公共契约不暴露 PLC4X 类型。

`validate(config)` 在不建立连接的情况下校验点位地址。`read(config)` 为每个点位返回一个带质量标记的结果，并且总是释放连接。调度、重试与持久化存储由宿主提供。连接字符串与地址语法遵循 [PLC4X 协议文档](https://plc4x.apache.org/plc4x/latest/users/protocols/modbus.html)。

驱动发现在异步读取之前，用本模块的类加载器初始化编码与字节序服务。这样可让 SDK 服务发现仍在可执行 JAR 内工作，因为其中的嵌套库对 JVM 公共池的系统类加载器不可见。

IEC104 通过 PLC4X 原生订阅接入统一 `DeviceSession.observe`，宿主按目录的 `subscriptionBased` 选择订阅采集。它只提供观察能力，不支持单次读取或写入；连接、地址、质量与释放语义见 [AGENTS.md](AGENTS.md)，真实报文验证见 `IndustrialSubscriptionTest`。

HTTP JSON 与 MTConnect current 文档由 [protocol-http](../protocol-http/AGENTS.md) 接入统一客户端与单次读取目录，使用标准 HTTP GET、JSON Pointer 与按设备 UUID 区分的 XML 数据项。产品配置、采集调度和历史入库继续由宿主负责。
