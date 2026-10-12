package site.addzero.iot.device

import kotlinx.coroutines.flow.Flow

/** Installed capabilities are discoverable without contacting any device. */
interface DeviceClient {
    fun protocols(): List<DeviceProtocol>
    fun validate(connection: DeviceConnection, addresses: List<DeviceAddress> = emptyList())
    suspend fun connect(connection: DeviceConnection): DeviceSession
}

/** The owner closes the session; collecting an observation must respect cancellation. */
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

/** Optional raw push-frame capability used by protocol-specific ingestion runtimes. */
data class DeviceFrame(
    val channel: String,
    val payload: ByteArray,
    val attributes: Map<String, String> = emptyMap(),
)

interface StreamingDeviceSession : DeviceSession {
    fun frames(topics: List<String>): Flow<DeviceFrame>
}
