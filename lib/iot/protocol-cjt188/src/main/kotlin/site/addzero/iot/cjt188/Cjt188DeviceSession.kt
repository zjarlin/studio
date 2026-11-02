package site.addzero.iot.cjt188

import cn.foxtech.device.protocol.v1.cjt188.core.CJT188Entity
import cn.foxtech.device.protocol.v1.cjt188.core.CJT188ProtocolFrame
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
import java.io.DataInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.nio.channels.SocketChannel
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

internal class Cjt188DeviceSession(private val settings: Cjt188Settings) : DeviceSession {
    // 通道套接字在协程取消或外部关闭时解除阻塞读写。
    private val socket = SocketChannel.open().socket()
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private lateinit var input: DataInputStream
    private var sequence = 0
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = exchange {
        socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
        socket.soTimeout = settings.timeoutMillis.toInt()
        socket.tcpNoDelay = true
        input = DataInputStream(socket.getInputStream())
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        val bindings = addresses.map { it to Cjt188Field.parse(it.address) }
        if (bindings.isEmpty()) {
            return emptyList()
        }
        return exchange {
            // 同轮所有字段共用一次真实数据块读取，不跨采集轮次缓存。
            val entity = CJT188Entity()
            entity.type.value = settings.meterType
            entity.address.value = settings.wireAddress
            entity.ctrl.value = 0x01
            entity.data = byteArrayOf(0x1f, 0x90.toByte(), sequence.toByte())
            val packet = CJT188ProtocolFrame.encodePack(entity)
            socket.getOutputStream().write(packet)
            val response = receive()
            protocolCheck(response.type.value == settings.meterType, "响应仪表类型与请求不一致")
            protocolCheck(response.address.value == settings.wireAddress, "响应表地址与请求不一致")
            val control = response.ctrl.value
            val data = response.data
            if (control == 0xc1) {
                val detail = data.joinToString(" ") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
                return@exchange bindings.map { (address, _) ->
                    DeviceReading(address.key, null, "CJT188_ERROR", error = "仪表拒绝读取：$detail")
                }
            }
            protocolCheck(control == 0x81, "不支持的响应控制码")
            protocolCheck(data.size >= 3 && data[0].toInt() == 0x1f && (data[1].toInt() and 0xff) == 0x90, "响应数据标识不匹配")
            protocolCheck((data[2].toInt() and 0xff) == sequence, "响应序列号不匹配")
            sequence = (sequence + 1) and 0xff
            bindings.map { (address, field) ->
                try {
                    val value = field.decode(data)
                    DeviceReading(address.key, value, "OK")
                } catch (error: IllegalArgumentException) {
                    DeviceReading(address.key, null, "INVALID_DATA", error = error.message)
                }
            }
        }
    }

    private fun receive(): CJT188Entity {
        var first = input.readUnsignedByte()
        var preamble = 0
        while (first == 0xfe && preamble < 4) {
            first = input.readUnsignedByte()
            preamble++
        }
        protocolCheck(first == 0x68, "响应起始符错误")
        val header = ByteArray(11)
        header[0] = first.toByte()
        input.readFully(header, 1, 10)
        val remaining = ByteArray((header[10].toInt() and 0xff) + 2)
        input.readFully(remaining)
        // 核心库对无前导码的短异常帧有最小长度限制，统一添加合法前导码后交给 SDK 校验。
        val packet = byteArrayOf(-2, -2, -2) + header + remaining
        return try {
            CJT188ProtocolFrame.decodePack(packet)
        } catch (error: RuntimeException) {
            throw IOException("CJ/T 188 响应帧无效", error)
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
                currentCoroutineContext().ensureActive()
                throw error
            }
        }
        result ?: throw TimeoutException("CJ/T 188 设备通信超时")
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
        throw UnsupportedOperationException("CJ/T 188 当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("CJ/T 188 当前不提供仪表操作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("CJ/T 188 当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket.close()
        }
    }
}

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("CJ/T 188: $message")
    }
}
