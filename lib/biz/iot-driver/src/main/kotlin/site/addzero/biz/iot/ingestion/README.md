# 物模型接入

通过结构化配置将通用 JSON 上报和服务命令转换为平台 IoT 事件与输出帧。只有该配置无法表达的专有二进制协议才使用 Provider。

运行时通过 `POST /iot/thing-ingestion/ingest` 接收网关推送。请求中的 `sourceNodeKey`
使用设备 `deviceKey` 或设备编号定位设备，服务按该设备有效的物模型映射逐条解码：
通用 JSON 使用标签级 `binding.configuration`，四信、讯饶、Modbus、S7 等专有能力使用
连接级配置。解码结果只有属于绑定物模型的属性才会写入 `iot_telemetry` 与
`iot_telemetry_latest`，同一采样时间的重试按主键幂等更新。
