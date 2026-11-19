package site.addzero.iot.device

import kotlinx.coroutines.flow.Flow

/** 已安装的能力无需联系任何设备即可发现。 */
interface DeviceClient {
    fun protocols(): List<DeviceProtocol>
    fun validate(connection: DeviceConnection, addresses: List<DeviceAddress> = emptyList())
    suspend fun connect(connection: DeviceConnection): DeviceSession
}

/** 会话由持有方关闭；采集观测数据时必须响应取消。 */
interface DeviceSession {
    val capabilities: Set<DeviceOperation>

    /**
     * 会话是否可在读失败后安全地丢弃并重建。
     *
     * 客户端型协议（平台主动连设备）为 true：失败后重建连接是对的。
     * 监听型协议（平台自己监听端口、设备主动连过来）为 false：会话持有监听套接字与
     * 设备注册态，丢掉就等于丢掉注册，而设备往往要等到注册过期才重发。
     */
    val reconnectable: Boolean get() = true
    suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading>
    suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult>
    suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult
    fun observe(addresses: List<DeviceAddress>, intervalMillis: Long = 1000): Flow<DeviceObservation>
    fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation>
    suspend fun close()
}

/** 可选的原始推送帧能力，供各协议专用的采集运行时使用。 */
data class DeviceFrame(
    val channel: String,
    val payload: ByteArray,
    val attributes: Map<String, String> = emptyMap(),
)

interface StreamingDeviceSession : DeviceSession {
    fun frames(topics: List<String>): Flow<DeviceFrame>
}
