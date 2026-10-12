# GB/T 28181 信令驱动

平台侧实现 GB/T 28181-2016 的 SIP 信令面：监听 UDP 端口接收设备 REGISTER（含 401 Digest 挑战），
注册成功后用标准 MANSCDP `MESSAGE` 查询设备状态（DeviceStatus）、目录（Catalog）与设备信息（DeviceInfo），
把结果映射为平台点位读数。

只读驱动：不实现 RTP 视频接收、云台控制与录像回放。
