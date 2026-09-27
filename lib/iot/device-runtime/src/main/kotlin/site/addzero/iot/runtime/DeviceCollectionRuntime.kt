package site.addzero.iot.runtime

/** 宿主提供的采集任务；实现负责响应协程取消并释放已打开的设备连接。 */
interface DeviceCollectionRuntime {
    /** 执行采集任务，返回或异常退出后由宿主生命周期策略决定是否重试。 */
    suspend fun run()
}
