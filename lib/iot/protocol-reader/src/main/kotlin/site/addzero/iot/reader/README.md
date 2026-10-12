# Industrial protocol reader

Apache PLC4X adapters behind `DeviceReader`. Driver discovery and address validation work offline. Each grouped poll opens a bounded connection and releases it on success, failure or cancellation. No writes are performed. Connection reuse can later be implemented behind the same SPI.

串口总线由 SerialDeviceSession 按真实端口统一互斥；每次读取或写入独占 SDK 连接，完成即关闭，不让持续采集与控制重复占有串口。不同 DeviceClients 实例也共享进程级总线互斥，波特率等参数仍由 PLC4X 设置。串口 observe 为轮询，每轮释放端口；写入失败不自动重试。真实并发回归位于 device-simulator 的 SerialSimulatorTest。

MEWTOCOL：`../protocol-mewtocol`，driverId=mewtocol，`mewtocol:tcp://127.0.0.1:2049?station=1`，点位 `DT100:FLOAT32` / `R0:BOOL`。
