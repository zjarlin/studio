# protocol-modbus-strict

严格帧校验的 Modbus TCP 读取：**事务号 + 功能码 + 精确字节数** 三层匹配，并可主动避开邻居的
响应长度，用于透明网桥后面「会广播他人响应」的设备。

- 入口：`site.addzero.iot.modbusstrict.StrictModbusDeviceClients.create()`，`driverId = "modbus-strict"`
- 连接：`modbus-strict:tcp://192.168.14.20:502?unit-id=1&retries=5&avoid-byte-counts=3,24`
- 点位：`input-register:101:INT`、`discrete-input:1`、`holding-register:3:INT`
- 容错：对端断连（`Broken pipe`/`EOF`）自动重连重试同一块；重试耗尽只把该块点位标坏，
  其余块照常返回 `OK`。现场「每条 TCP 只服务 2–3 次交换」的网关无需改设备即可接入。
- 只读：只有 `READ`/`OBSERVE`，不提供写入。

使用与维护说明见 [AGENTS.md](AGENTS.md)。
