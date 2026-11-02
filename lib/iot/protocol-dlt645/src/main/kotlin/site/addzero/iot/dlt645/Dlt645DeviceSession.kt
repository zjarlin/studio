package site.addzero.iot.dlt645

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

internal class Dlt645DeviceSession(private val settings: Dlt645Settings) : DeviceSession {
    // 通道套接字在协程取消或外部关闭时解除阻塞读写。
    private val socket = SocketChannel.open().socket()
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private lateinit var input: DataInputStream
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = exchange {
        socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
        socket.soTimeout = settings.timeoutMillis.toInt()
        socket.tcpNoDelay = true
        input = DataInputStream(socket.getInputStream())
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        val bindings = addresses.map { it to Dlt645Address.parse(it.address) }
        return exchange {
            bindings.map { (address, binding) -> readPoint(address.key, binding) }
        }
    }

    private fun readPoint(key: String, address: Dlt645Address): DeviceReading {
        val request = byteArrayOf(0x68) + settings.meterAddress + byteArrayOf(0x68, 0x11, 4) +
            address.identifier.map { ((it.toInt() and 0xff) + 0x33).toByte() }.toByteArray()
        val packet = byteArrayOf(-2, -2, -2, -2) + request + byteArrayOf(checksum(request).toByte(), 0x16)
        socket.getOutputStream().write(packet)
        val response = receive()
        protocolCheck(response.copyOfRange(1, 7).contentEquals(settings.meterAddress), "响应表地址与请求不一致")
        val control = response[8].toInt() and 0xff
        val data = response.copyOfRange(10, response.size - 2).map { (it.toInt() - 0x33).toByte() }.toByteArray()
        if (control == 0xd1) {
            protocolCheck(data.size == 1, "异常响应必须包含一字节错误码")
            val error = (data[0].toInt() and 0xff).toString(16).padStart(2, '0')
            return DeviceReading(key, null, "DLT645_ERROR", error = "电表拒绝读取，错误码 0x$error")
        }
        protocolCheck(control == 0x91, "响应控制码不支持，当前不读取后续帧")
        protocolCheck(data.size >= 4 && data.copyOfRange(0, 4).contentEquals(address.identifier), "响应数据标识与请求不一致")
        return try {
            val value = address.decode(data.copyOfRange(4, data.size))
            DeviceReading(key, value, "OK")
        } catch (error: IllegalArgumentException) {
            DeviceReading(key, null, "INVALID_DATA", error = error.message)
        }
    }

    private fun receive(): ByteArray {
        var first = input.readUnsignedByte()
        var preamble = 0
        while (first == 0xfe && preamble < 4) {
            first = input.readUnsignedByte()
            preamble++
        }
        protocolCheck(first == 0x68, "响应首字节错误")
        val header = ByteArray(10)
        header[0] = first.toByte()
        input.readFully(header, 1, 9)
        protocolCheck(header[7].toInt() == 0x68, "响应第二起始符错误")
        val remaining = ByteArray((header[9].toInt() and 0xff) + 2)
        input.readFully(remaining)
        val response = header + remaining
        protocolCheck(response.last().toInt() == 0x16, "响应结束符错误")
        val sum = checksum(response.copyOf(response.size - 2))
        protocolCheck(sum == response[response.lastIndex - 1].toInt() and 0xff, "响应校验和错误")
        return response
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
                // 保留外部取消和本轮超时语义，不能被通道关闭异常覆盖。
                currentCoroutineContext().ensureActive()
                throw error
            }
        }
        result ?: throw TimeoutException("DL/T 645 设备通信超时")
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
        throw UnsupportedOperationException("DL/T 645 当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("DL/T 645 当前不提供表计操作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("DL/T 645 当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket.close()
        }
    }
}

private fun checksum(data: ByteArray) = data.sumOf { it.toInt() and 0xff } and 0xff

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("DL/T 645: $message")
    }
}
