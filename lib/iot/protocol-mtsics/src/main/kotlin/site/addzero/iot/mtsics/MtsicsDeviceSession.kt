package site.addzero.iot.mtsics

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
import java.net.InetSocketAddress
import java.nio.channels.SocketChannel
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * MT-SICS 只读会话：只用 S 读取当前读数。
 *
 * MT-SICS 没有"读皮重"命令：T/TI 是执行去皮、Z/ZI 是清零、@ 是复位、SIR 是连续输出，
 * 都会改变终端状态。采集链路绝不能调用它们，因此本会话只发 S；皮重由终端自身的
 * 状态点位上报，毛重由宿主的标定与换算得到，不在这里反推。
 */
internal class MtsicsDeviceSession(private val settings: MtsicsSettings) : DeviceSession {
    // 通道套接字在协程取消或外部关闭时解除阻塞读写。
    private val socket = SocketChannel.open().socket()
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private var input: java.io.DataInputStream? = null
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = exchange {
        socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
        socket.soTimeout = settings.timeoutMillis.toInt()
        socket.tcpNoDelay = true
        input = java.io.DataInputStream(socket.getInputStream())
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        if (addresses.isEmpty()) {
            return emptyList()
        }
        val fields = addresses.map { it to MtsicsField.parse(it.address) }
        return exchange {
            // 一轮只发一条 S：这是 MT-SICS 唯一的只读称重查询。
            val stableReading = command("S")
            val net = stableReading.value
            val stable = stableReading.stable
            val range = when {
                stableReading.overrange -> 1
                stableReading.underrange -> -1
                else -> 0
            }
            fields.map { (address, field) ->
                when (field) {
                    MtsicsField.NET -> reading(address.key, net)
                    MtsicsField.STABLE -> DeviceReading(address.key, stable, "OK")
                    MtsicsField.RANGE -> DeviceReading(address.key, range, "OK")
                    MtsicsField.ZERO -> DeviceReading(address.key, net == 0.0, "OK")
                }
            }
        }
    }

    private fun reading(key: String, value: Any?): DeviceReading =
        if (value == null) {
            DeviceReading(key, null, "MTSICS_ERROR", error = "称重终端未返回可用读数")
        } else {
            DeviceReading(key, value, "OK")
        }

    /** 发送一条命令并解析响应；设备拒绝或语法错误都作为失败抛出。 */
    private fun command(text: String): MtsicsFrame.Response {
        socket.getOutputStream().write((text + MtsicsFrame.TERMINATOR).toByteArray(Charsets.US_ASCII))
        val response = receive()
        if (response.syntaxError) {
            throw IOException("MT-SICS: 终端返回语法错误 ES（命令 $text）")
        }
        if (response.rejected) {
            throw IOException("MT-SICS: 终端拒绝命令 $text")
        }
        protocolCheck(response.command == text, "响应命令与请求不一致：${response.command}")
        return response
    }

    private fun receive(): MtsicsFrame.Response {
        val stream = requireNotNull(input) { "会话尚未初始化" }
        val buffer = StringBuilder()
        while (true) {
            val byte = stream.read()
            protocolCheck(byte >= 0, "连接已关闭")
            buffer.append(byte.toChar())
            protocolCheck(buffer.length <= 64, "MT-SICS 响应超过长度上限")
            if (buffer.length >= 2 && buffer.endsWith(MtsicsFrame.TERMINATOR)) {
                break
            }
        }
        return try {
            MtsicsFrame.decode(buffer.toString())
        } catch (error: IllegalArgumentException) {
            throw IOException("MT-SICS 响应帧无效", error)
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
        result ?: throw TimeoutException("MT-SICS 设备通信超时")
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
        throw UnsupportedOperationException("MT-SICS 当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("MT-SICS 当前不提供终端操作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("MT-SICS 当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket.close()
        }
    }
}

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("MT-SICS: $message")
    }
}
