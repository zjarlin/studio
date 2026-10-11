# Industrial protocol reading

Agent 接入与维护指南：[AGENTS.md](AGENTS.md)。

Depend on this module in a JVM host and inject `DeviceReader` from `spi-iot-driver`. Apache PLC4X 1.0.0 provides bundled Modbus, S7 and OPC UA drivers; protocol availability is discovered from the actual runtime classpath. Public contracts do not expose PLC4X types.

`validate(config)` checks point addresses without connecting. `read(config)` returns one quality-tagged result per point and always releases the connection. The host supplies scheduling, retries and durable storage. Connection strings and address syntax follow the [PLC4X protocol documentation](https://plc4x.apache.org/plc4x/latest/users/protocols/modbus.html).

Driver discovery initializes encoding and byte-order services with this module's class loader before asynchronous reads. This keeps SDK service discovery working inside executable JARs, whose nested libraries are unavailable to the JVM common pool's system class loader.

IEC104 通过 PLC4X 原生订阅接入统一 `DeviceSession.observe`，宿主按目录的 `subscriptionBased` 选择订阅采集。它只提供观察能力，不支持单次读取或写入；连接、地址、质量与释放语义见 [AGENTS.md](AGENTS.md)，真实报文验证见 `IndustrialSubscriptionTest`。

HTTP JSON 与 MTConnect current 文档由 [protocol-http](../protocol-http/AGENTS.md) 接入统一客户端与单次读取目录，使用标准 HTTP GET、JSON Pointer 与按设备 UUID 区分的 XML 数据项。产品配置、采集调度和历史入库继续由宿主负责。
