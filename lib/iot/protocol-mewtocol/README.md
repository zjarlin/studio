# protocol-mewtocol

松下 MEWTOCOL-COM 只读客户端：透明 TCP 上的 ASCII 帧，支持 DT/LD/FL 字区与 X/Y/R/T/C/L 触点读取。

- 入口：`site.addzero.iot.mewtocol.MewtocolDeviceClients.create()`
- 连接：`mewtocol:tcp://127.0.0.1:2049?station=1`
- 点位：`DT100:FLOAT32`、`WR` 不支持、`R0:BOOL`
- 使用与维护说明见 [AGENTS.md](AGENTS.md)
