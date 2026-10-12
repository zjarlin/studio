# protocol-custom

自定义帧设备读取：请求字节、字段偏移与类型全部由配置给出，适用于对接专有协议。

- 入口：`site.addzero.iot.custom.CustomDeviceClients.create()`
- 连接：`custom:tcp://127.0.0.1:38000?request=01-02-03&frame-mode=raw&byte-order=big-endian`
- 点位：`0:FLOAT32`、`4:UINT16`、`8:BOOL`
- 使用与维护说明见 [AGENTS.md](AGENTS.md)
