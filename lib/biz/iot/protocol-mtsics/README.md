# protocol-mtsics

Mettler-Toledo MT-SICS 称重终端只读客户端：透明 TCP 上的 ASCII 命令/响应帧。

- 入口：`site.addzero.iot.mtsics.MtsicsDeviceClients.create()`
- 连接：`mtsics:tcp://127.0.0.1:1701`
- 点位：`net`、`stable`、`zero`、`range`（无只读皮重/毛重查询）
- 使用与维护说明见 [AGENTS.md](AGENTS.md)
