package site.addzero.iot.iec61850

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
 * IEC 61850 MMS 只读会话。
 *
 * 建立过程按 ISO 栈自下而上：COTP 连接协商 → 会话 CONNECT（含表示层 CP 与 ACSE AARQ，
 * 其用户信息里是 MMS Initiate-Request）→ 校验 ACCEPT/AARE/Initiate-Response。
 * 之后每条读取都用会话 DATA + 表示层 + MMS confirmed-request 包裹。
 *
 * 只实现读取。IEC 61850 的控制（Control）需要 SBO/select-before-operate 与
 * 命令状态机，没有可通用验证的确认语义，不在本适配范围内。
 */
internal class Iec61850DeviceSession(private val settings: Iec61850Settings) : DeviceSession {
    // 通道套接字在协程取消或外部关闭时解除阻塞读写。
    private val socket = SocketChannel.open().socket()
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private lateinit var input: DataInputStream
    private var invokeId = 0
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() = exchange {
        socket.connect(InetSocketAddress(settings.host, settings.port), settings.timeoutMillis.toInt())
        socket.soTimeout = settings.timeoutMillis.toInt()
        socket.tcpNoDelay = true
        input = DataInputStream(socket.getInputStream())
        associate()
    }

    /** 完成 COTP + Session + Presentation + ACSE + MMS 的完整关联。 */
    private fun associate() {
        val sourceReference = settings.sessionSelector
        socket.getOutputStream().write(Iec61850Frames.cotpConnectRequest(sourceReference))
        val cc = readCotpFrame()
        protocolCheck(cc.pduType == Iec61850Frames.COTP_CC, "COTP 连接未确认（PDU 0x%02X）".format(cc.pduType))
        val aarq = Iec61850Frames.acseAarq(Iec61850Frames.initiateRequest())
        val cp = Iec61850Frames.presentationConnect(aarq)
        socket.getOutputStream().write(Iec61850Frames.cotpData(Iec61850Frames.sessionConnect(settings.sessionSelector, cp)))
        val accept = readCotpFrame()
        protocolCheck(accept.pduType == Iec61850Frames.COTP_DT, "会话建立阶段期望数据帧")
        val initiateResponse = Iec61850Frames.extractInitiateResponse(accept.payload)
        protocolCheck(initiateResponse != null && initiateResponse.isNotEmpty(), "关联未返回 MMS Initiate-Response")
        protocolCheck((initiateResponse!![0].toInt() and 0xff) == 0xA9, "Initiate-Response 标签不正确")
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        validateAddresses(addresses)
        if (addresses.isEmpty()) return emptyList()
        val parsed = addresses.map { it to Iec61850Address.parse(it.address) }
        return exchange {
            // 每个变量单独发一次 Read；IEC 61850 的变量访问规格按 domain+item 定位。
            parsed.map { (address, binding) ->
                readOne(address.key, binding)
            }
        }
    }

    private fun readOne(key: String, binding: Iec61850Address): DeviceReading {
        val id = nextInvokeId()
        val request = Iec61850Frames.confirmedRequest(id, 0xA4, Iec61850Frames.readRequest(binding.domain, binding.itemName))
        val response = exchangeService(request)
        val parsed = Iec61850Frames.parseConfirmedResponse(response)
            ?: return DeviceReading(key, null, "IEC61850_ERROR", error = "响应不是 confirmed-response")
        if (parsed.first != id) {
            return DeviceReading(key, null, "IEC61850_ERROR", error = "响应 invokeID 与请求不一致")
        }
        val value = Iec61850Frames.decodeFirstAccessResult(parsed.second)
        return if (value == null) {
            DeviceReading(key, null, "INVALID_DATA", error = "无法解码 ${binding.path} 的响应值")
        } else {
            DeviceReading(key, value, "OK")
        }
    }

    /** 发送一条 MMS 服务并返回响应 MMS PDU。 */
    private fun exchangeService(mmsRequest: ByteArray): ByteArray {
        val presentation = Iec61850Frames.presentationData(mmsRequest)
        socket.getOutputStream().write(Iec61850Frames.cotpData(Iec61850Frames.sessionData(presentation)))
        val frame = readCotpFrame()
        protocolCheck(frame.pduType == Iec61850Frames.COTP_DT, "服务响应期望数据帧")
        return Iec61850Frames.extractMms(frame.payload)
            ?: throw IOException("IEC 61850: 响应无法剥离到 MMS 层")
    }

    /** 读一个完整 TPKT/COTP 帧；长度来自 TPKT 头，不做截断扫描。 */
    private fun readCotpFrame(): Iec61850Frames.CotpFrame {
        val header = ByteArray(4)
        input.readFully(header)
        protocolCheck(header[0].toInt() == Iec61850Frames.COTP_VERSION, "TPKT 版本不是 3")
        val length = ((header[2].toInt() and 0xff) shl 8) or (header[3].toInt() and 0xff)
        protocolCheck(length in 5..65535, "TPKT 长度不合法：$length")
        val rest = ByteArray(length - 4)
        input.readFully(rest)
        return Iec61850Frames.parseCotp(header + rest)
            ?: throw IOException("IEC 61850: COTP 帧无法解析")
    }

    private fun nextInvokeId(): Int {
        invokeId = (invokeId + 1) and 0x7fffffff
        return invokeId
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
        result ?: throw TimeoutException("IEC 61850 设备通信超时")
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
        throw UnsupportedOperationException("IEC 61850 当前只提供读取")
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("IEC 61850 当前不提供控制操作")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("IEC 61850 当前不提供原生事件")
    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            socket.close()
        }
    }
}

private fun protocolCheck(valid: Boolean, message: String) {
    if (!valid) {
        throw IOException("IEC 61850: $message")
    }
}
