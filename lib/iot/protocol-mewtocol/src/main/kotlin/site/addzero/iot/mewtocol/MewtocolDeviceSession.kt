package site.addzero.iot.mewtocol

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

/**
 * MEWTOCOL-COM 只读会话：按连续地址块合并请求，读取字寄存器与触点。
 *
 * 只实现 RDD/RCS/RCC 读取。写入、强制置位、监控注册与 PLC 状态读取均不在范围内，
 * 避免在没有真实 PLC 验证的情况下声明控制能力。
 */
internal class MewtocolDeviceSession(private val settings: MewtocolSettings) : DeviceSession {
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
        if (addresses.isEmpty()) {
            return emptyList()
        }
        val bindings = addresses.map { it to MewtocolAddress.parse(it.address) }
        return exchange {
            val readings = LinkedHashMap<String, DeviceReading>()
            // 同区连续字合并为一次 RDD，减少往返并保持一轮内一致。
            bindings.filter { !it.second.isContact }
                .groupBy { it.second.area }
                .forEach { (area, group) ->
                    readWords(area, group, readings)
                }
            bindings.filter { it.second.isContact }
                .groupBy { it.second.area }
                .forEach { (area, group) ->
                    readContacts(area, group, readings)
                }
            // 保持调用方顺序，避免上层按位置取值时错位。
            bindings.map { (address, _) ->
                readings[address.key] ?: DeviceReading(address.key, null, "INVALID_DATA", error = "点位未被读取")
            }
        }
    }

    /** 把一个字区内的点位按连续区间合并读取，单次请求不超过帧长允许的字数。 */
    private fun readWords(
        area: Char,
        group: List<Pair<DeviceAddress, MewtocolAddress>>,
        readings: MutableMap<String, DeviceReading>,
    ) {
        val sorted = group.sortedBy { it.second.index }
        var cursor = 0
        while (cursor < sorted.size) {
            val startWord = sorted[cursor].second.index
            var end = cursor
            // 只按起始地址向后延伸：区间字数保持不超过上限，避免拆帧。
            while (end + 1 < sorted.size) {
                val candidateEnd = sorted[end + 1].second.index + sorted[end + 1].second.type.words - 1
                if (candidateEnd - startWord + 1 > MewtocolFrame.MAX_WORDS_PER_REQUEST) {
                    break
                }
                end++
            }
            val endWord = sorted[end].second.index + sorted[end].second.type.words - 1
            val words = requestWords(area, startWord, endWord)
            for (index in cursor..end) {
                val (address, binding) = sorted[index]
                val offset = binding.index - startWord
                val own = words.subList(offset, offset + binding.type.words)
                readings[address.key] = if (own.any { it == null }) {
                    DeviceReading(address.key, null, "INVALID_DATA", error = "MEWTOCOL 响应字包含非法十六进制字符")
                } else {
                    try {
                        DeviceReading(address.key, binding.decode(own.map { requireNotNull(it) }), "OK")
                    } catch (error: IllegalArgumentException) {
                        DeviceReading(address.key, null, "INVALID_DATA", error = error.message)
                    }
                }
            }
            cursor = end + 1
        }
    }

    /** 触点按单点 RCS 读取：字单位 RCC 的位序容易与真实主站解释不一致，单点请求没有歧义。 */
    private fun readContacts(
        area: Char,
        group: List<Pair<DeviceAddress, MewtocolAddress>>,
        readings: MutableMap<String, DeviceReading>,
    ) {
        for ((address, binding) in group) {
            val response = request(MewtocolFrame.encode(settings.station, "RCS$area" + binding.index.toString().padStart(4, '0')))
            readings[address.key] = try {
                DeviceReading(address.key, binding.decodeContact(response.data), "OK")
            } catch (error: IllegalArgumentException) {
                DeviceReading(address.key, null, "INVALID_DATA", error = error.message)
            }
        }
    }

    /**
     * 读取闭区间字数据；BCC 正确的帧里出现非法十六进制时按单点坏质量处理，
     * 不能因为一个畸形字丢掉整台设备后续的采集周期。
     */
    private fun requestWords(area: Char, startWord: Int, endWord: Int): List<Int?> {
        val body = "RD$area" + startWord.toString().padStart(5, '0') + endWord.toString().padStart(5, '0')
        val response = request(MewtocolFrame.encode(settings.station, body))
        val expected = (endWord - startWord + 1) * 4
        protocolCheck(response.data.length == expected, "响应字数量与请求不一致")
        return response.data.chunked(4).map { chunk -> runCatching { MewtocolFrame.wordFromWire(chunk) }.getOrNull() }
    }

    /** 发送一帧并校验站号、回显命令与错误响应。 */
    private fun request(packet: ByteArray): MewtocolFrame.Response {
        socket.getOutputStream().write(packet)
        val response = receive()
        protocolCheck(response.station == settings.station, "响应站号与请求不一致")
        if (response.error != null) {
            throw IOException("MEWTOCOL: PLC 返回错误码 ${response.error}")
        }
        return response
    }

    private fun receive(): MewtocolFrame.Response {
        val buffer = StringBuilder()
        while (true) {
            val byte = input.read()
            protocolCheck(byte >= 0, "连接已关闭")
            val character = byte.toChar()
            buffer.append(character)
            protocolCheck(buffer.length <= 118, "响应帧超过 MEWTOCOL 长度上限")
            if (character == MewtocolFrame.TERMINATOR) {
                break
            }
        }
        return try {
            MewtocolFrame.decode(buffer.toString())
        } catch (error: IllegalArgumentException) {
            throw IOException("MEWTOCOL 响应帧无效", error)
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
        result ?: throw TimeoutException("MEWTOCOL 设备通信超时")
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
        throw UnsupportedOperationException("MEWTOCOL 当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("MEWTOCOL 当前不提供 PLC 操作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("MEWTOCOL 当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket.close()
        }
    }
}

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("MEWTOCOL: $message")
    }
}
