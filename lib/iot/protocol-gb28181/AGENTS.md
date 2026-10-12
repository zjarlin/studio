# protocol-gb28181

GB/T 28181（安全防范视频监控联网系统）SIP 信令只读驱动。

- 平台在本驱动里扮演**上级平台（SIP 服务器 + MANSCDP 客户端）**：设备（摄像机/NVR）向平台 REGISTER，
  平台再按标准用 MANSCDP MESSAGE 查询设备状态、目录与设备信息。
- 只做信令与状态读取，不实现 RTP/PS 视频解码；视频平面由媒体服务负责。
- 地址格式 `Query:CmdType`（如 `Query:DeviceStatus`）或 `Query:CmdType/字段`，见 `Gb28181Address`。
