# Industrial protocol reading

Agent 接入与维护指南：[AGENTS.md](AGENTS.md)。

Depend on this module in a JVM host and inject `DeviceReader` from `spi-iot-driver`. Apache PLC4X 1.0.0 provides bundled Modbus, S7 and OPC UA drivers; protocol availability is discovered from the actual runtime classpath. Public contracts do not expose PLC4X types.

`validate(config)` checks point addresses without connecting. `read(config)` returns one quality-tagged result per point and always releases the connection. The host supplies scheduling, retries and durable storage. Connection strings and address syntax follow the [PLC4X protocol documentation](https://plc4x.apache.org/plc4x/latest/users/protocols/modbus.html).

Driver discovery initializes encoding and byte-order services with this module's class loader before asynchronous reads. This keeps SDK service discovery working inside executable JARs, whose nested libraries are unavailable to the JVM common pool's system class loader.
