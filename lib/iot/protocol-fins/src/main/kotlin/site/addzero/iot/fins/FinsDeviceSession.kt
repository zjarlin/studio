package site.addzero.iot.fins

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import site.addzero.iot.device.*
import java.nio.ByteBuffer
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

internal class FinsDeviceSession(
    private val settings: FinsSettings,
    private val transport: FinsTransport,
) : DeviceSession {
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private lateinit var nodes: FinsNodes
    private var sequence = 0
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() {
        nodes = exchange { transport.initialize() }
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        val bindings = addresses.map { it to FinsAddress.parse(it.address) }
        return exchange {
            bindings.map { (address, binding) -> readPoint(address.key, binding) }
        }
    }

    private fun readPoint(key: String, address: FinsAddress): DeviceReading {
        sequence = (sequence + 1) and 0xff
        val request = ByteBuffer.allocate(18)
            .put(0x80.toByte()).put(0).put(2).put(0).put(nodes.destination.toByte()).put(0)
            .put(0).put(nodes.source.toByte()).put(0).put(sequence.toByte())
            .putShort(0x0101).put(address.area.toByte()).putShort(address.word.toShort())
            .put(address.bit.toByte()).putShort(address.count.toShort()).array()
        val response = transport.exchange(request)
        protocolCheck(response.size >= 14, "FINS 响应缺少帧头")
        protocolCheck(response[0].toInt() and 0xc0 == 0xc0,
            "收到的 FINS 报文不是响应")
        protocolCheck(response[9] == request[9] && response[10].toInt() == 1 && response[11].toInt() == 1,
            "FINS 响应事务或命令不匹配")
        protocolCheck(response.sliceArray(3..5).contentEquals(request.sliceArray(6..8)) &&
            response.sliceArray(6..8).contentEquals(request.sliceArray(3..5)), "FINS 响应源或目标节点不匹配")
        val endCode = ByteBuffer.wrap(response, 12, 2).short.toInt() and 0xffff
        if (endCode != 0) {
            return DeviceReading(key, null, "FINS_ERROR", error = "设备拒绝读取，FINS 错误码 0x${endCode.toString(16).padStart(4, '0')}")
        }
        return try {
            val value = address.decode(response.copyOfRange(14, response.size), settings.lowWordFirst)
            DeviceReading(key, value, "OK")
        } catch (error: IllegalArgumentException) {
            DeviceReading(key, null, "INVALID_DATA", error = error.message)
        }
    }

    private suspend fun <T : Any> exchange(operation: () -> T): T = mutex.withLock {
        check(!closed.get()) { "设备会话已关闭" }
        val result = withTimeoutOrNull(settings.timeoutMillis) {
            try {
                runInterruptible(Dispatchers.IO) { operation() }
            } catch (error: Throwable) {
                try {
                    closeTransport()
                } catch (closeError: Exception) {
                    error.addSuppressed(closeError)
                }
                // 通道关闭异常不能覆盖外层取消或本轮超时的协程语义。
                currentCoroutineContext().ensureActive()
                throw error
            }
        }
        result ?: throw TimeoutException("FINS 设备通信超时")
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val values = read(addresses)
            values.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach { emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)) }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> =
        throw UnsupportedOperationException("FINS 当前只提供读取，不发送写入指令")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("FINS 当前不提供控制器动作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("FINS 当前不提供原生事件")

    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            transport.close()
        }
    }
}
