package site.addzero.iot.gb28181

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import site.addzero.iot.device.*
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * 平台侧 GB28181 会话：作为上级平台监听 UDP，接受设备 REGISTER，
 * 再按标准 MANSCDP 查询设备状态/目录/设备信息。
 *
 * 只读：不发起 INVITE（视频平面），不下发云台控制。
 */
internal class Gb28181DeviceSession(private val settings: Gb28181Settings) : DeviceSession {
    private val closed = AtomicBoolean(false)
    private val socket = DatagramSocket(null)
    private val sequence = AtomicInteger(1)
    /** 已注册设备：国标编码 → 最近一次 REGISTER 的源地址。 */
    private val registrations = ConcurrentHashMap<String, InetSocketAddress>()
    private val exchangeLock = Mutex()

    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    /**
     * 监听型会话：平台持有监听套接字与设备注册态，不能像客户端驱动那样在读失败后丢弃重建。
     * 设备只在注册过期前重发 REGISTER，丢掉会话就会长期读不到值。
     */
    override val reconnectable = false

    suspend fun initialize() = withContext(Dispatchers.IO) {
        socket.reuseAddress = true
        socket.bind(InetSocketAddress(InetAddress.getByName(settings.bindAddress), settings.port))
        socket.soTimeout = settings.timeoutMillis.toInt()
        currentCoroutineContext().ensureActive()
    }

    /** 当前已注册的设备编码，按注册时间排序，便于诊断。 */
    fun registeredDevices(): List<String> = registrations.keys.sorted()

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        if (addresses.isEmpty()) {
            return emptyList()
        }
        val parsed = addresses.map { it to Gb28181Address.parse(it.address) }
        return exchangeLock.withLock {
            check(!closed.get()) { "设备会话已关闭" }
            // 同一次读取里按命令分组，一个命令只发一次查询。
            val byQuery = parsed.groupBy { it.second }
            val responses = mutableMapOf<Gb28181Address, Map<String, String>>()
            byQuery.keys.forEach { target ->
                responses[target] = query(target)
            }
            parsed.map { (address, target) ->
                val values = responses.getValue(target)
                val field = target.field.ifEmpty { "Result" }
                val text = Gb28181Manscdp.value(values, field)
                when {
                    text == null -> DeviceReading(
                        address.key, null, "NOT_FOUND",
                        error = "设备响应缺少字段 $field（${target.cmdType}）",
                    )
                    else -> DeviceReading(address.key, coerce(text), "OK")
                }
            }
        }
    }

    /** 按地址语法把响应文本转成平台点位类型；非数值字段保留原文。 */
    private fun coerce(text: String): Any? = when (text.uppercase()) {
        "ONLINE", "ON" -> true
        "OFFLINE", "OFF" -> false
        else -> text.toDoubleOrNull() ?: text
    }

    /** 发一次 MANSCDP 查询并等响应；先保证设备已注册，否则无法确定目的地址。 */
    private suspend fun query(target: Gb28181Address): Map<String, String> {
        val device = awaitRegistration()
        val sn = sequence.getAndIncrement()
        val body = Gb28181Manscdp.query(target.cmdType, device.id, sn)
        val message = buildMessage(device, sn, body)
        val response = runInterruptible(Dispatchers.IO) {
            socket.send(DatagramPacket(message.toByteArray(Charsets.UTF_8), message.toByteArray(Charsets.UTF_8).size, device.address))
            receiveMatching(device.id, sn)
        }
        return Gb28181Manscdp.parseResponse(response)
    }

    /** 目的地址来自设备自己的 REGISTER 源地址，平台不猜。 */
    private fun buildMessage(device: Registration, sn: Int, body: String): String {
        val branch = sipBranch()
        val callId = sipCallId(settings.bindAddress)
        val bytes = body.toByteArray(Charsets.UTF_8).size
        return "MESSAGE sip:${device.id}@${device.address.hostString}:${device.address.port} SIP/2.0\r\n" +
            "Via: SIP/2.0/UDP ${settings.bindAddress}:${settings.port};rport;branch=$branch\r\n" +
            "From: <sip:${settings.serverId}@${settings.bindAddress}>;tag=$sn\r\n" +
            "To: <sip:${device.id}@${device.address.hostString}>\r\n" +
            "Call-ID: $callId\r\n" +
            "CSeq: $sn MESSAGE\r\n" +
            "Contact: <sip:${settings.serverId}@${settings.bindAddress}:${settings.port}>\r\n" +
            "Content-Type: Application/MANSCDP+xml\r\n" +
            "Max-Forwards: 70\r\n" +
            "User-Agent: addzero-iot-gb28181/1.0\r\n" +
            "Content-Length: $bytes\r\n\r\n" +
            body
    }

    private val InetSocketAddress.hostString: String get() = address?.hostAddress ?: hostString

    /** 读一包直到拿到与请求 SN 匹配的 200 OK 响应；其他报文（如重复 REGISTER）先处理掉。 */
    private fun receiveMatching(deviceId: String, sn: Int): String {
        val deadline = System.nanoTime() + settings.timeoutMillis * 1_000_000
        while (System.nanoTime() < deadline) {
            val buffer = ByteArray(MAX_DATAGRAM)
            val packet = DatagramPacket(buffer, buffer.size)
            try {
                socket.receive(packet)
            } catch (timeout: java.net.SocketTimeoutException) {
                throw TimeoutException("等待 GB28181 设备 $deviceId 响应超时（$sn）")
            }
            val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
            val message = SipMessage.parse(text)
            if (!message.isResponse && message.method == "REGISTER") {
                // 设备在两次查询之间重新注册：记下新地址，但不当作查询响应。
                handleRegister(message, packet)
                continue
            }
            if (message.isResponse && message.statusCode == 200 && matchSn(message, sn)) {
                return message.body
            }
        }
        throw TimeoutException("等待 GB28181 设备 $deviceId 响应超时（$sn）")
    }

    private fun matchSn(message: SipMessage, sn: Int): Boolean =
        message.header("cseq")?.substringBefore(' ')?.toIntOrNull() == sn

    private data class Registration(val id: String, val address: InetSocketAddress)

    /** 等待至少一个设备注册；采集启动时设备可能还在注册途中。 */
    private suspend fun awaitRegistration(): Registration {
        val deadline = System.nanoTime() + settings.timeoutMillis * 1_000_000
        while (System.nanoTime() < deadline) {
            currentCoroutineContext().ensureActive()
            // 收包是阻塞调用，放到 IO 线程，避免阻塞调用方协程。
            runInterruptible(Dispatchers.IO) { pollOnce() }
            registrations.entries.firstOrNull()?.let { return Registration(it.key, it.value) }
            delay(20)
        }
        throw TimeoutException("尚无 GB28181 设备向平台注册（${settings.bindAddress}:${settings.port}）")
    }

    /** 非阻塞地收一包并处理（注册挑战/确认）。 */
    private fun pollOnce() {
        val buffer = ByteArray(MAX_DATAGRAM)
        val packet = DatagramPacket(buffer, buffer.size)
        try {
            socket.receive(packet)
        } catch (timeout: java.net.SocketTimeoutException) {
            return
        }
        val text = String(packet.data, 0, packet.length, Charsets.UTF_8)
        val message = SipMessage.parse(text)
        if (!message.isResponse && message.method == "REGISTER") {
            handleRegister(message, packet)
        }
    }

    /**
     * 处理 REGISTER：需要鉴权时先回 401，设备带 Authorization 重发后回 200。
     * 注册地址取报文的源地址（而不是 Contact 里的值），与真实平台一致，避免被伪造头误导。
     */
    private fun handleRegister(message: SipMessage, packet: DatagramPacket) {
        val from = message.header("from").orEmpty()
        val deviceId = Regex("sip:(\\d+)@").find(from)?.groupValues?.get(1) ?: return
        val source = InetSocketAddress(packet.address, packet.port)
        val authorization = message.header("authorization")
        if (settings.challenges) {
            if (authorization == null) {
                val nonce = sipBranch("pf")
                send(source, challenge(message, nonce))
                return
            }
            val uri = Gb28181Digest.parse(authorization)["uri"].orEmpty()
            val method = "REGISTER"
            val username = Gb28181Digest.parse(authorization)["username"].orEmpty()
            if (!Gb28181Digest.verify(authorization, method, settings.realm, settings.password)) {
                send(source, unauthorized(message))
                return
            }
            // 口令与用户名都要匹配，避免任意设备复用同一挑战。
            if (username != deviceId) {
                send(source, unauthorized(message))
                return
            }
            @Suppress("UNUSED_EXPRESSION") uri
        }
        registrations[deviceId] = source
        send(source, ok(message, deviceId, source))
    }

    private fun challenge(message: SipMessage, nonce: String): String = buildResponse(
        message, 401, "Unauthorized",
        extra = "WWW-Authenticate: ${Gb28181Digest.challenge(settings.realm, nonce)}\r\n",
    )

    private fun unauthorized(message: SipMessage): String =
        buildResponse(message, 401, "Unauthorized")

    private fun ok(message: SipMessage, deviceId: String, source: InetSocketAddress): String = buildResponse(
        message, 200, "OK",
        extra = "Contact: <sip:$deviceId@${source.hostString}:${source.port}>\r\nExpires: 3600\r\n",
    )

    private fun buildResponse(message: SipMessage, code: Int, reason: String, extra: String = ""): String {
        val to = message.header("to").orEmpty()
        val toWithTag = if (to.contains("tag=")) to else "$to;tag=${sipBranch("tag")}"
        return "SIP/2.0 $code $reason\r\n" +
            "Via: ${message.header("via").orEmpty()}\r\n" +
            "From: ${message.header("from").orEmpty()}\r\n" +
            "To: $toWithTag\r\n" +
            "Call-ID: ${message.header("call-id").orEmpty()}\r\n" +
            "CSeq: ${message.header("cseq").orEmpty()}\r\n" +
            extra +
            "User-Agent: addzero-iot-gb28181/1.0\r\n" +
            "Content-Length: 0\r\n\r\n"
    }

    private fun send(target: InetSocketAddress, text: String) {
        val bytes = text.toByteArray(Charsets.UTF_8)
        socket.send(DatagramPacket(bytes, bytes.size, target))
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val values = read(addresses)
            values.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach {
                    emit(
                        DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)
                    )
                }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> =
        throw UnsupportedOperationException("GB28181 信令驱动当前只提供读取")

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("GB28181 信令驱动当前不提供动作调用")

    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("GB28181 信令驱动当前不提供原生事件")

    override suspend fun close() = withContext(NonCancellable) {
        if (closed.compareAndSet(false, true)) {
            try {
                socket.close()
            } catch (error: IOException) {
                throw IllegalStateException("关闭 GB28181 监听失败", error)
            }
        }
        Unit
    }

    private companion object {
        /** SIP 报文上限：MANSCDP 目录响应可能较大，留足余量。 */
        const val MAX_DATAGRAM = 65_535
    }
}
