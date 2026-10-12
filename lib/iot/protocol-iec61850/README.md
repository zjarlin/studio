# protocol-iec61850

IEC 61850 MMS 只读客户端：ISO-on-TCP（RFC1006）上的完整 ISO 栈（TPKT/COTP → Session → Presentation → ACSE → MMS）。

- 入口：`site.addzero.iot.iec61850.Iec61850DeviceClients.create()`
- 连接：`iec61850:tcp://127.0.0.1:102`，可选 `?session-selector=<1..65535>`
- 点位：`IED1/MMXU1.Vol.phsA:FLOAT32`（`<逻辑设备>/<逻辑节点>.<数据对象>.<数据属性>[:类型]`）
- 使用与维护说明见 [AGENTS.md](AGENTS.md)
