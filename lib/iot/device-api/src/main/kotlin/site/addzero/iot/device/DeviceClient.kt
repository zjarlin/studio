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
