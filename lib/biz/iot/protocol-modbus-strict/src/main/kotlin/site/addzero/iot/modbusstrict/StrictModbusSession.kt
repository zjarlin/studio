package site.addzero.iot.modbusstrict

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
import java.net.Socket
import java.net.SocketTimeoutException
import java.nio.channels.SocketChannel
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * 严格 Modbus TCP 读取会话。
 *
 * 通用 Modbus 驱动只按事务号匹配响应，这在透明网桥后面是危险的：USR-TCP232 这类 Modbus
 * 网关会把**每一个**客户端的响应广播给**所有** TCP 连接，并且只回填该连接最近一次请求的
 * 事务号。于是邻居的一整块数据会被套上我方事务号送进来，字节数不同的情况下仍会被当成
 * 我方一个寄存器的值解码，得到「格式正确、数值完全错误」的读数。
 *
 * 本会话要求 **事务号 + 功能码 + 精确字节数** 三者同时成立才接受一帧；其余帧一律当作污染
 * 丢弃重试。配合 `avoid-byte-counts`，请求长度也会主动避开邻居的帧形状，让二者从结构上就
 * 不可能混淆。宁可报坏质量，也不返回一个可能是别人的值。
 */
internal class StrictModbusSession(private val settings: StrictModbusSettings) : DeviceSession {
    /**
     * 当前传输。可空且可替换：现场网关会在 2–3 次交换或空闲约 1 秒后主动断开，
     * 丢掉一条连接只是常态，不能把它当成会话终结（见 [readBlock] 的重连重试）。
     */
    private var socket: Socket? = null
    private val closed = AtomicBoolean(false)
    private val mutex = Mutex()
    private val transactionIds = AtomicInteger(1)

    /** 已收到但尚未成帧的字节。透明网桥可能把多帧粘在一起，也可能把一帧拆开送。 */
    private var pending = ByteArray(0)

    /** 本次尝试是否收到过任何字节，用来区分「设备慢」与「连接已被对端半关闭」。 */
    private var receivedBytes = false

    /**
     * 单次尝试的等待时间。
     *
     * 健康设备在百毫秒级应答。若每次尝试都按整个连接超时等待，一次重试就吃掉几秒，
     * 多点位轮询必然整体超时；这里把连接超时按重试次数摊平。
     */
    private val attemptMillis = (settings.timeoutMillis / settings.retries).coerceAtLeast(MIN_ATTEMPT_MILLIS)

    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE)

    suspend fun initialize() {
        openTransport()
    }

    /**
     * 建立一条新的传输；调用方负责在此之前丢弃旧连接。
     *
     * [connectTimeoutMillis] 在块内重连时按剩余预算收窄：一次慢握手不能吃掉整块的等待时间。
     */
    private fun openTransport(connectTimeoutMillis: Int = settings.timeoutMillis.toInt()) {
        val opening = SocketChannel.open().socket()
        try {
            opening.connect(InetSocketAddress(settings.host, settings.port), connectTimeoutMillis.coerceAtLeast(1))
            opening.tcpNoDelay = true
            opening.soTimeout = attemptMillis.toInt()
        } catch (error: Throwable) {
            runCatching { opening.close() }
            throw error
        }
        // 新连接上不可能有半帧残留，缓冲必须一起清空，否则会把上一条连接的尾巴拼进新响应。
        // 重复建连（例如 initialize 被再次调用）时先回收旧连接，避免泄漏 fd。
        val previous = socket
        pending = ByteArray(0)
        socket = opening
        if (previous != null) runCatching { previous.close() }
        // 建连期间会话可能已被关闭（close 与采集并发）：装好就先按关闭语义回收，
        // 避免留下一条没人负责的连接。
        if (closed.get()) {
            dropTransport()
            throw IOException("设备会话已关闭")
        }
    }

    /** 丢弃当前传输但保留会话，下一次读取时按需重连。 */
    private fun dropTransport() {
        val dropped = socket
        socket = null
        pending = ByteArray(0)
        if (dropped != null) runCatching { dropped.close() }
    }

    private fun transport(): Socket = socket ?: throw IOException("设备连接尚未建立")

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        require(addresses.size <= 500) { "读取点位最多 500 个" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        if (addresses.isEmpty()) return emptyList()
        val bindings = addresses.map { it to StrictModbusAddress.parse(it.address) }
        val plan = bindings.groupBy { it.second.area }.map { (area, group) -> area to planArea(area, group) }
        val blocks = plan.sumOf { (_, chunks) -> chunks.size }
        return exchange(budgetMillis(blocks)) {
            plan.flatMap { (area, chunks) -> chunks.flatMap { chunk -> readChunk(area, chunk) } }
        }
    }

    /**
     * 一次 read 的总预算。
     *
     * 单块最坏情况是「重试耗尽 + 中途重连一次」，因此按块数乘连接超时再留两次余量。
     * 预算是上界不是延迟：正常块在百毫秒级返回，不会把预算吃满。
     */
    private fun budgetMillis(blocks: Int): Long = settings.timeoutMillis * (blocks + 2L)

    /** 按寄存器区把连续地址合并成尽可能少的请求，减少对下游总线的占用。 */
    private fun planArea(
        area: StrictModbusAddress.Area,
        group: List<Pair<DeviceAddress, StrictModbusAddress>>,
    ): List<List<Pair<DeviceAddress, StrictModbusAddress>>> {
        val sorted = group.sortedBy { it.second.pduOffset }
        val runs = mutableListOf<MutableList<Pair<DeviceAddress, StrictModbusAddress>>>()
        sorted.forEach { entry ->
            val current = runs.lastOrNull()
            if (current == null || entry.second.pduOffset != current.last().second.pduOffset + 1) {
                runs.add(mutableListOf(entry))
            } else {
                current.add(entry)
            }
        }
        return runs.flatMap { run -> splitByShape(area, run) }
    }

    /**
     * 把一段连续地址切成「响应字节数安全」的块。
     *
     * 每条连续地址优先整块读；若预期的响应字节数落在 `avoid-byte-counts` 里，就逐步缩小，
     * 直到字节数不再与邻居的帧形状相同。单点也撞车时仍按单点发出，由调用方如实标记坏质量。
     */
    private fun splitByShape(
        area: StrictModbusAddress.Area,
        run: List<Pair<DeviceAddress, StrictModbusAddress>>,
    ): List<List<Pair<DeviceAddress, StrictModbusAddress>>> {
        val limit = if (area.isBit) settings.maxBitsPerRequest else settings.maxRegistersPerRequest
        val chunks = mutableListOf<List<Pair<DeviceAddress, StrictModbusAddress>>>()
        var remaining: List<Pair<DeviceAddress, StrictModbusAddress>> = run
        while (remaining.isNotEmpty()) {
            val size = chooseSize(area, remaining.size.coerceAtMost(limit))
            chunks.add(remaining.take(size))
            remaining = remaining.drop(size)
        }
        return chunks
    }

    /** 返回一个既不超上限、又能与邻居帧形状区分开的块长度。 */
    private fun chooseSize(area: StrictModbusAddress.Area, maxSize: Int): Int {
        if (settings.avoidByteCounts.isEmpty()) return maxSize
        for (size in maxSize downTo 1) {
            if (byteCount(area, size) !in settings.avoidByteCounts) return size
        }
        return 1
    }

    private fun byteCount(area: StrictModbusAddress.Area, quantity: Int): Int =
        if (area.isBit) (quantity + 7) / 8 else quantity * 2

    /**
     * 单块读取。**任何失败都只影响这一块**：其它块仍照常返回，宿主的采集状态与历史曲线
     * 由好点位的成功来维持，而不是因为一个块坏掉就整轮作废。
     */
    private fun readChunk(
        area: StrictModbusAddress.Area,
        chunk: List<Pair<DeviceAddress, StrictModbusAddress>>,
    ): List<DeviceReading> = when (val block = readBlock(area, chunk.first().second.pduOffset, chunk.size)) {
        is Block.Ok -> chunk.mapIndexed { index, (address, _) ->
            DeviceReading(address.key, decode(area, block.payload, index), "OK")
        }
        is Block.Rejected -> chunk.map { (address, _) ->
            DeviceReading(address.key, null, "INVALID_ADDRESS", error = "设备拒绝读取，异常码 0x%02x".format(block.code))
        }
        is Block.Unreachable -> chunk.map { (address, _) ->
            DeviceReading(address.key, null, "NO_RESPONSE", error = "设备连接中断，重连后仍无法读取：${block.reason}")
        }
        Block.NoResponse -> chunk.map { (address, _) ->
            DeviceReading(address.key, null, "NO_RESPONSE", error = "设备未在超时内返回可校验的响应")
        }
    }

    private fun decode(area: StrictModbusAddress.Area, payload: ByteArray, index: Int): Any =
        if (area.isBit) {
            (payload[index / 8].toInt() shr (index % 8)) and 1 == 1
        } else {
            ((payload[index * 2].toInt() and 0xff) shl 8) or (payload[index * 2 + 1].toInt() and 0xff)
        }

    /**
     * 读一个块，带两层容错：
     *
     * 1. **对端关闭连接就重连重试同一块**。现场电表网关对每条 TCP 只服务 2–3 次交换，
     *    空闲约 1 秒也会断开；`Broken pipe`/`EOF` 是它的正常作息，不是设备故障。每次
     *    传输错误都丢掉连接、清空半帧缓冲，下一次尝试用新连接重发同一块。
     * 2. **重试耗尽只把这一个块判坏**。返回 [Block.Unreachable]，由 [readChunk] 把该块
     *    点位标成坏质量；同轮其它块继续读，部分成功不会因为一块失败而丢光。
     *
     * 重连不额外增加尝试预算：整个过程仍受 `retries` 约束，避免设备真的离线时无穷重连。
     */
    private fun readBlock(area: StrictModbusAddress.Area, offset: Int, quantity: Int): Block {
        val expected = byteCount(area, quantity)
        // 单块预算：每次尝试最多等 attemptMillis（含建连），重试次数用完就收手。
        // 这样最坏一块只花 timeoutMillis 左右，整轮耗时由块数线性可预期。
        val deadline = System.nanoTime() + (attemptMillis * settings.retries) * 1_000_000
        var rejection: Int? = null
        var transportError: String? = null
        for (attempt in 1..settings.retries) {
            if (System.nanoTime() >= deadline) break
            if (socket == null) {
                if (closed.get()) throw IOException("设备会话已关闭")
                try {
                    // 剩余预算同时是本次建连的上限，避免离线设备把每一块都拖满整个超时。
                    val remaining = ((deadline - System.nanoTime()) / 1_000_000).coerceAtLeast(1).toInt()
                    openTransport(minOf(settings.timeoutMillis.toInt(), remaining))
                } catch (error: IOException) {
                    // 协程超时/取消会以线程中断的形式打断阻塞 IO，必须让它照常向上传播，
                    // 否则这里会把「被取消」误当成设备断开，继续重连拖过整个时间预算。
                    if (Thread.currentThread().isInterrupted) throw error
                    transportError = describe(error)
                    continue
                }
            }
            try {
                val transactionId = transactionIds.getAndUpdate { current -> if (current >= 0xFFFE) 1 else current + 1 } and 0xFFFF
                receivedBytes = false
                send(transactionId, area, offset, quantity)
                when (val answer = await(transactionId, area, expected)) {
                    is Answer.Payload -> return Block.Ok(answer.payload)
                    is Answer.Exception -> rejection = answer.code
                    Answer.Interference -> Unit
                    // 一个字节都没等到：既可能是设备慢，也可能是连接已被对端半关闭。
                    // 第一次仍留在原连接上重试（迟到的帧不会跨事务号误配），
                    // 连续两次无响应才判定连接不可用并换新连接。
                    Answer.Silent -> if (attempt > 1) dropTransport()
                }
            } catch (error: IOException) {
                if (Thread.currentThread().isInterrupted) throw error
                // 对端主动断开：这条连接已经不能再用，下一次尝试必须从新连接开始。
                transportError = describe(error)
                dropTransport()
            }
        }
        // 只收到过与本请求同功能码的异常：这是设备真正拒绝，不是邻居污染。
        return rejection?.let { Block.Rejected(it) }
            ?: transportError?.let { Block.Unreachable(it) }
            ?: Block.NoResponse
    }

    private fun describe(error: IOException): String = error.message?.takeIf(String::isNotBlank) ?: error.javaClass.simpleName

    private fun send(transactionId: Int, area: StrictModbusAddress.Area, offset: Int, quantity: Int) {
        val pdu = byteArrayOf(
            area.functionCode.toByte(),
            (offset shr 8).toByte(), offset.toByte(),
            (quantity shr 8).toByte(), quantity.toByte(),
        )
        val frame = byteArrayOf(
            (transactionId shr 8).toByte(), transactionId.toByte(),
            0, 0,
            0, (pdu.size + 1).toByte(),
            settings.unitId.toByte(),
        ) + pdu
        val stream = transport().getOutputStream()
        stream.write(frame)
        stream.flush()
    }

    /** 只接受事务号、功能码、字节数同时匹配的响应；其余帧是广播污染，直接丢弃。 */
    private fun await(transactionId: Int, area: StrictModbusAddress.Area, expectedBytes: Int): Answer {
        val deadline = System.nanoTime() + attemptMillis * 1_000_000
        var sawFrame = false
        while (System.nanoTime() < deadline) {
            val frame = nextFrame(deadline) ?: return if (sawFrame || receivedBytes) Answer.Interference else Answer.Silent
            sawFrame = true
            if (frame.transactionId != transactionId) continue
            if (settings.unitId != 0 && frame.unitId != settings.unitId) continue
            val body = frame.body
            if (body.isEmpty()) continue
            val function = body[0].toInt() and 0xff
            // 异常帧同样可能来自邻居：本连接发 FC04，收到 FC02 异常说明是别人的帧回填了我方
            // 事务号。只有「异常功能码 = 本请求功能码 | 0x80」才记为本请求被拒绝。
            if (function == (area.functionCode or 0x80)) {
                if (body.size >= 2) return Answer.Exception(body[1].toInt() and 0xff)
                continue
            }
            if (function != area.functionCode) continue
            if (body.size < 2) continue
            val declared = body[1].toInt() and 0xff
            // 关键校验：声明字节数、实际字节数、期望字节数三者必须一致。
            if (declared != expectedBytes || body.size - 2 != declared) continue
            return Answer.Payload(body.copyOfRange(2, body.size))
        }
        return if (sawFrame || receivedBytes) Answer.Interference else Answer.Silent
    }

    /** 从缓冲里取下一整帧；到截止时间还凑不齐就返回 null。 */
    private fun nextFrame(deadline: Long): Frame? {
        while (true) {
            parsePending()?.let { return it }
            if (System.nanoTime() >= deadline) return null
            if (!pump(deadline)) return null
        }
    }

    /**
     * 尝试解析缓冲里的一帧。
     *
     * 广播污染会让字节流里出现不属于任何请求的残片，一旦头部不可信就丢掉一个字节重新对齐，
     * 而不是把整条连接判死。
     */
    private fun parsePending(): Frame? {
        while (pending.size >= MBAP_HEADER) {
            val high = pending[0].toInt() and 0xff
            val low = pending[1].toInt() and 0xff
            val protocol = ((pending[2].toInt() and 0xff) shl 8) or (pending[3].toInt() and 0xff)
            val length = ((pending[4].toInt() and 0xff) shl 8) or (pending[5].toInt() and 0xff)
            val unitId = pending[6].toInt() and 0xff
            if (protocol != 0 || length !in 2..254) {
                pending = pending.copyOfRange(1, pending.size)
                continue
            }
            val total = 6 + length
            if (pending.size < total) return null
            val body = pending.copyOfRange(7, total)
            pending = pending.copyOfRange(total, pending.size)
            return Frame((high shl 8) or low, unitId, body)
        }
        return null
    }

    /** 收一次数据；超时返回 false，连接断开直接抛出。 */
    private fun pump(deadline: Long): Boolean {
        val remaining = ((deadline - System.nanoTime()) / 1_000_000).coerceAtLeast(1)
        val stream = transport()
        stream.soTimeout = remaining.coerceAtMost(attemptMillis).toInt()
        val buffer = ByteArray(4096)
        val read = try {
            stream.getInputStream().read(buffer)
        } catch (_: SocketTimeoutException) {
            return false
        }
        if (read <= 0) throw java.io.IOException("设备连接已关闭")
        receivedBytes = true
        pending += buffer.copyOf(read)
        return true
    }

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val values = read(addresses)
            values
                .filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach {
                    emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial))
                }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    private suspend fun <T : Any> exchange(budget: Long, operation: () -> T): T = mutex.withLock {
        check(!closed.get()) { "设备会话已关闭" }
        val result = withTimeoutOrNull(budget) {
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
        result ?: run {
            // 被整体超时打断时线程里可能留下半帧和未读完的响应；这条连接不能再复用。
            dropTransport()
            throw TimeoutException("严格 Modbus 设备通信超时")
        }
    }

    // 本驱动定位为「防串值的只读诊断通道」：不做 FC05/06/16 写入，也不做 32 位/浮点拼接。
    // 写入需要可验证的确认语义，广播污染的链路无法给出这种确认；控制下发请用通用 modbus-tcp。
    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> =
        throw UnsupportedOperationException("modbus-strict 是只读诊断驱动，不提供写入；控制下发请改用 plc4x:modbus-tcp")

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("modbus-strict 是只读诊断驱动，不提供设备操作")

    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("modbus-strict 是只读诊断驱动，观察为轮询实现，不提供原生事件")

    override suspend fun close() = closeTransport()

    private fun closeTransport() {
        if (closed.compareAndSet(false, true)) {
            dropTransport()
        }
    }

    private data class Frame(val transactionId: Int, val unitId: Int, val body: ByteArray)

    private sealed interface Answer {
        class Payload(val payload: ByteArray) : Answer
        class Exception(val code: Int) : Answer
        /** 收到了帧，但没有一帧同时满足事务号、功能码与字节数（广播污染）。 */
        data object Interference : Answer
        /** 一个字节都没收到，可能是超时，也可能是连接已被对端半关闭。 */
        data object Silent : Answer
    }

    private sealed interface Block {
        class Ok(val payload: ByteArray) : Block
        class Rejected(val code: Int) : Block
        /** 连接级失败且重连重试后仍不可用：只影响本块点位。 */
        class Unreachable(val reason: String) : Block
        data object NoResponse : Block
    }

    private companion object {
        /** MBAP 头长度：事务号 2 + 协议 2 + 长度 2 + 单元 1。 */
        const val MBAP_HEADER = 7

        /** 单次尝试的最短等待，避免超时设得很小时退化成必然失败。 */
        const val MIN_ATTEMPT_MILLIS = 400L
    }
}
