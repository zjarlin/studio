# protocol-modbus-strict

严格帧校验的 Modbus TCP 读取：**事务号 + 功能码 + 精确字节数** 三层匹配，并可主动避开邻居的
响应长度，用于透明网桥后面「会广播他人响应」的设备。

- 入口：`site.addzero.iot.modbusstrict.StrictModbusDeviceClients.create()`，`driverId = "modbus-strict"`
- 连接：`modbus-strict:tcp://192.168.14.20:502?unit-id=1&retries=5&avoid-byte-counts=3,24`
- 点位：`input-register:101:INT`、`discrete-input:1`、`holding-register:3:INT`
- 容错：对端断连（`Broken pipe`/`EOF`）自动重连重试同一块；重试耗尽只把该块点位标坏，
  其余块照常返回 `OK`。现场「每条 TCP 只服务 2–3 次交换」的网关无需改设备即可接入。
- 只读诊断定位：只有 `READ`/`OBSERVE`，不提供写入、设备操作、原生事件，也不做 32 位/浮点拼接。
  控制下发仍用 `plc4x:modbus-tcp`；目录名称里已写死「只读诊断」，避免误配。
- `avoid-byte-counts` 是协议目录里的常规选项（不再是连接编辑页的隐藏高级字段），由
  `ConnectionOptions` 统一渲染；连接编辑页不设常驻告警，需要时在协议下拉里选择本驱动，
  切换时保留主机、端口、Unit ID 与已填的回避字节数。
- 邻居帧的字节数可用 `site.addzero.iot.reader.FrameContaminationProbe.detect(host, port, ...)` 现场测得，
  命令行入口 `site.addzero.iot.reader.FrameContaminationCli <host> <port> [unitId] [fc] [address]`。
  该自检只发一帧只读请求、单条短连接、结束即关，**不自动插入采集链路**（现场网关同一时刻
  通常只服务一个客户端），需要时由运维或诊断页面显式调用。

使用与维护说明见 [AGENTS.md](AGENTS.md)。
