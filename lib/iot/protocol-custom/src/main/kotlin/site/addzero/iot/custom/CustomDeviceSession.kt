package site.addzero.iot.custom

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
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.nio.channels.SocketChannel
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 自定义帧只读会话。
 *
 * 自定义帧没有标准结构：请求字节、字段偏移与类型全部来自配置。一次读取发送一次
 * 配置好的请求，按声明的偏移切分响应并解码。响应长度不足或字段越界时只把受影响
 * 的点位判为坏质量，不补零、不猜值。
 *
 * 只实现读取。自定义帧的写入语义完全取决于远端协议，没有可通用验证的确认方式，
 * 因此不提供写入。
 */
internal class CustomDeviceSession(private val settings: CustomSettings) : DeviceSession {
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private val socket = if (settings.transport == "tcp") SocketChannel.open().socket() else null
    private val datagram = if (settings.transport == "udp") DatagramSocket() else null
    private var input: java.io.DataInputStream? = null
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = exchange {
        if (socket != null) {
            socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
            socket.soTimeout = settings.timeoutMillis.toInt()
            socket.tcpNoDelay = true
            input = java.io.DataInputStream(socket.getInputStream())
        } else {
            requireNotNull(datagram).soTimeout = settings.timeoutMillis.toInt()
            requireNotNull(datagram).connect(InetAddress.getByName(settings.host), settings.port)
        }
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        if (addresses.isEmpty()) {
            return emptyList()
        }
        val fields = addresses.map { it to CustomField.parse(it.address) }
        return exchange {
            val payload = exchangeFrame(settings.request)
            fields.map { (address, field) ->
                if (field.endExclusive > payload.size) {
                    DeviceReading(address.key, null, "INVALID_DATA",
                        error = "响应只有 ${payload.size} 字节，读不到偏移 ${field.offset} 的字段")
                } else {
                    try {
                        val value = field.type.decode(payload.copyOfRange(field.offset, field.endExclusive), settings.byteOrder)
                        DeviceReading(address.key, value, "OK")
                    } catch (error: IllegalArgumentException) {
                        DeviceReading(address.key, null, "INVALID_DATA", error = error.message)
                    }
                }
            }
        }
    }

    /** 发送一次请求并返回一帧响应。 */
    private fun exchangeFrame(request: ByteArray): ByteArray = when {
        socket != null -> {
            socket.getOutputStream().write(request)
            val stream = requireNotNull(input) { "会话尚未初始化" }
            if (settings.frameMode == "delimiter") {
                readUntilDelimiter(stream)
            } else {
                // raw 模式没有自描述长度：读取当前可用的完整响应。
                val buffer = ByteArray(4096)
                val read = stream.read(buffer)
                protocolCheck(read > 0, "连接已关闭")
                buffer.copyOf(read)
            }
        }
        else -> {
            val target = requireNotNull(datagram)
            target.send(DatagramPacket(request, request.size))
            val buffer = ByteArray(8192)
            val packet = DatagramPacket(buffer, buffer.size)
            target.receive(packet)
            buffer.copyOf(packet.length)
        }
    }

    private fun readUntilDelimiter(stream: java.io.DataInputStream): ByteArray {
        val output = java.io.ByteArrayOutputStream()
        val delimiter = settings.delimiter
        while (true) {
            val byte = stream.read()
            protocolCheck(byte >= 0, "连接已关闭")
            output.write(byte)
            protocolCheck(output.size() <= 65535, "响应帧超过长度上限")
            val current = output.toByteArray()
            if (current.size >= delimiter.size && current.copyOfRange(current.size - delimiter.size, current.size).contentEquals(delimiter)) {
                return current.copyOf(current.size - delimiter.size)
            }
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
                // 保留外部取消与本地超时语义，不能被通道关闭异常覆盖。
                currentCoroutineContext().ensureActive()
                throw error
            }
        }
        result ?: throw TimeoutException("自定义帧设备通信超时")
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
        throw UnsupportedOperationException("自定义帧当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("自定义帧当前不提供动作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("自定义帧当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket?.close()
            datagram?.close()
        }
    }
}

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("自定义帧: $message")
    }
}
