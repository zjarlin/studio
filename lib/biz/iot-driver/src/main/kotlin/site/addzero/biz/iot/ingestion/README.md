# 物模型接入

通过结构化配置将通用 JSON 上报和服务命令转换为平台 IoT 事件与输出帧。只有该配置无法表达的专有二进制协议才使用 Provider。

运行时通过 `POST /iot/thing-ingestion/ingest` 接收网关推送，按 `sourceNodeKey` 定位设备后，
逐条使用该设备有效 `iot_thing_binding` 的协议上下文解码。通用 JSON/MQTT/HTTP 使用 binding 配置，
四信、讯饶、Modbus、S7 等专有能力使用连接级配置，同时把 binding 级上下文（偏移、从站、标识前缀等）
作为 `context` 传给编解码器，避免协议参数被连接级默认值覆盖。解码结果只有属于绑定物模型的属性才会写入
`iot_telemetry` 与 `iot_telemetry_latest`。
