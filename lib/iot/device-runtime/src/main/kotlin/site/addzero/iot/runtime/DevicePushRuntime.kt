package site.addzero.iot.runtime

/**
 * 宿主提供的推送/订阅型接入任务（例如 MQTT 常驻订阅）。
 *
 * 与 [DeviceCollectionRuntime] 分开的运行时 SPI：轮询采集开关关闭时，推送接入仍可独立运行，
 * 不会被误认为设备在线，也不会打开不需要的 PLC 轮询。
 */
interface DevicePushRuntime {
    /** 执行常驻订阅任务，返回或异常退出后由宿主生命周期策略决定是否重试。 */
    suspend fun run()
}
