package site.addzero.iot.reader

import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException

/**
 * 一次自检的结论。
 *
 * `quality=OK` 不能证明读数是对的：透明网桥（USR-TCP232 一类 Modbus 网关）会把别的客户端
 * 响应广播过来并回填本连接的事务号，PLC4X 只按事务号匹配，于是「格式正确、数值全错」。
 * 这里不猜值对不对，只看链路上有没有出现不属于本请求的帧。
 */
data class FrameDiagnosis(
    val target: String,
    val unitId: Int,
    val functionCode: Int,
    val address: Int,
    /** 事务号、功能码、字节数三者都匹配本请求的合法帧数量。 */
    val ownFrames: Int,
    /** 事务号被回填成我方、但功能码或字节数不符的帧数量。这是最危险的一类。 */
    val mismatchedFrames: Int,
    /** 事务号不属于本请求的帧数量。 */
    val foreignFrames: Int,
    /** 观察到的「别人家」响应字节数，可直接作为 avoid-byte-counts 的候选值。 */
    val observedByteCounts: Set<Int>,
    val error: String? = null,
) {
    val verdict: String
        get() = when {
            error != null -> "UNKNOWN"
            mismatchedFrames > 0 || foreignFrames > 0 -> "CONTAMINATED"
            ownFrames > 0 -> "CLEAN"
            else -> "UNKNOWN"
        }

    val contaminated: Boolean get() = verdict == "CONTAMINATED"

    val advice: String
        get() = when (verdict) {
            "CONTAMINATED" -> buildString {
                append("检测到透明网桥广播串帧：通用 plc4x:modbus-tcp 只按事务号匹配响应，读数可能来自其它主站，不能作为有效值入库。")
                append("请在连接编辑页的协议下拉中把驱动切换为 modbus-strict")
                if (observedByteCounts.isNotEmpty()) {
                    append("，并把 avoid-byte-counts 设为 ${observedByteCounts.sorted().joinToString(",")}（本次观察到的邻居响应字节数，请对照现场点位表核实）")
                } else {
                    append("，并用 FrameContaminationProbe 在采集高峰复测出邻居帧的响应字节数后填写 avoid-byte-counts")
                }
                append("。")
            }
            "CLEAN" -> "本次窗口内未发现广播串帧。单帧采样不能证明链路长期安全，建议在采集高峰重复自检；只要链路上还有其它主站，读数正确性问题仍应优先用 modbus-strict 规避。"
            else -> "本次未取得可判定的读数（${error ?: "窗口内无响应"}），不能据此判定链路安全；请确认设备地址、Unit ID 与功能码后重试。"
        }
}

/**
 * Modbus TCP 帧污染自检。
 *
 * 只建立一条短连接、只发一帧「读 1 个点」的只读请求，随后在一个短窗口里把所有到达的
 * MBAP 帧都收下来分类统计，结束立即关连接。它不写设备、不进采集链路、不复用平台会话，
 * 因此可以随时对现场链路调用，也不会与正在采集的会话并发抢占「同一时刻只服务一个客户端」
 * 的网关。
 *
 * 判定依据是帧的形状而不是数值：只要出现「事务号是别人的」或「事务号是我方但功能码/字节数
 * 不符」的帧，就说明链路上存在串帧。后者正是 PLC4X 会误当成合法响应的那一类。
 */
object FrameContaminationProbe {
    /** 固定事务号：网桥回填事务号时才能被明确识别出来。 */
    private const val PROBE_TRANSACTION_ID = 0x4A31

    /**
     * @param functionCode 只读功能码 1~4，默认 FC04（读输入寄存器）。
     * @param address 0 基 PDU 偏移，默认 0（界面上的 1 号寄存器）。
     * @param listenMillis 收到第一帧后继续观察的窗口，用来抓同网段其它主站的广播帧。
     */
    fun detect(
        host: String,
        port: Int,
        unitId: Int = 1,
        functionCode: Int = 4,
        address: Int = 0,
        timeoutMillis: Int = 1500,
        listenMillis: Int = 500,
    ): FrameDiagnosis {
        require(host.isNotBlank()) { "设备地址不能为空" }
        require(port in 1..65535) { "端口须为 1 至 65535：$port" }
        require(unitId in 0..255) { "从站地址须为 0 至 255：$unitId" }
        require(functionCode in 1..4) { "自检只发只读请求，功能码须为 1~4：$functionCode" }
        require(address in 0..65535) { "协议地址须为 0 至 65535：$address" }
        require(timeoutMillis in 100..60_000) { "建连超时须为 100 至 60000 毫秒" }
        require(listenMillis in 50..10_000) { "观察窗口须为 50 至 10000 毫秒" }

        val target = "$host:$port unit=$unitId"
        val expectedBytes = if (functionCode == 1 || functionCode == 2) 1 else 2
        var ownFrames = 0
        var mismatchedFrames = 0
        var foreignFrames = 0
        val observedByteCounts = mutableSetOf<Int>()
        var rejection: String? = null
        var error: String? = null

        try {
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port), timeoutMillis)
                socket.tcpNoDelay = true
                val pdu = byteArrayOf(
                    functionCode.toByte(),
                    (address ushr 8).toByte(), address.toByte(),
                    0, 1,
                )
                val request = byteArrayOf(
                    (PROBE_TRANSACTION_ID ushr 8).toByte(), PROBE_TRANSACTION_ID.toByte(),
                    0, 0,
                    0, (pdu.size + 1).toByte(),
                    unitId.toByte(),
                ) + pdu
                socket.getOutputStream().apply { write(request); flush() }

                socket.soTimeout = listenMillis
                val input = socket.getInputStream()
                val buffer = ByteArray(512)
                var pending = ByteArray(0)
                val deadline = System.nanoTime() + listenMillis * 1_000_000L
                while (System.nanoTime() < deadline) {
                    val read = try {
                        input.read(buffer)
                    } catch (_: SocketTimeoutException) {
                        break
                    }
                    if (read < 0) break
                    if (read == 0) continue
                    pending += buffer.copyOf(read)
                    while (pending.size >= MBAP_HEADER) {
                        val protocol = ((pending[2].toInt() and 0xff) shl 8) or (pending[3].toInt() and 0xff)
                        val length = ((pending[4].toInt() and 0xff) shl 8) or (pending[5].toInt() and 0xff)
                        if (protocol != 0 || length !in 2..254) {
                            // 头部不可信时逐字节重新对齐，不要把整条连接判死。
                            pending = pending.copyOfRange(1, pending.size)
                            continue
                        }
                        val total = 6 + length
                        if (pending.size < total) break
                        val transactionId = ((pending[0].toInt() and 0xff) shl 8) or (pending[1].toInt() and 0xff)
                        val body = pending.copyOfRange(MBAP_HEADER, total)
                        pending = pending.copyOfRange(total, pending.size)

                        val function = body[0].toInt() and 0xff
                        val declared = if (body.size >= 2) body[1].toInt() and 0xff else -1
                        val mine = transactionId == PROBE_TRANSACTION_ID
                        // 本功能码的异常响应是设备真实拒绝，不是邻居污染，不计入任何一类；
                        // 只在整场自检一帧有效读数都没有时才作为「无法判定」的原因。
                        if (mine && function == (functionCode or 0x80)) {
                            val code = if (body.size >= 2) body[1].toInt() and 0xff else 0
                            rejection = "设备拒绝读取，Modbus 异常码 0x${"%02x".format(code)}"
                            continue
                        }
                        val valid = mine && function == functionCode && declared == expectedBytes && body.size - 2 == declared
                        when {
                            valid -> ownFrames++
                            mine -> {
                                mismatchedFrames++
                                if (declared > 0) observedByteCounts.add(declared)
                            }
                            else -> {
                                foreignFrames++
                                if (declared > 0) observedByteCounts.add(declared)
                            }
                        }
                    }
                }
            }
        } catch (failure: Exception) {
            error = failure.message?.takeIf(String::isNotBlank) ?: failure.javaClass.simpleName
        }

        // 连不上/设备拒绝时不能反过来宣称「没有污染」；只有确实拿到过帧才谈得上判定。
        if (error == null && ownFrames == 0 && mismatchedFrames == 0 && foreignFrames == 0 && rejection != null) {
            error = rejection
        }
        return FrameDiagnosis(
            target = target,
            unitId = unitId,
            functionCode = functionCode,
            address = address,
            ownFrames = ownFrames,
            mismatchedFrames = mismatchedFrames,
            foreignFrames = foreignFrames,
            observedByteCounts = observedByteCounts.toSet(),
            error = error,
        )
    }

    private const val MBAP_HEADER = 7
}

/** 现场排查入口：`java -cp <agent-classpath> site.addzero.iot.reader.FrameContaminationCli <host> <port> [unitId] [fc] [address]` */
object FrameContaminationCli {
    @JvmStatic
    fun main(args: Array<String>) {
        require(args.size >= 2) { "用法: <host> <port> [unitId=1] [fc=4] [address=0]" }
        val diagnosis = FrameContaminationProbe.detect(
            host = args[0],
            port = args[1].toInt(),
            unitId = args.getOrNull(2)?.toInt() ?: 1,
            functionCode = args.getOrNull(3)?.toInt() ?: 4,
            address = args.getOrNull(4)?.toInt() ?: 0,
        )
        println("目标 ${diagnosis.target}；FC${diagnosis.functionCode}；PDU 地址 ${diagnosis.address}")
        println("结论 ${diagnosis.verdict}；本请求合法帧 ${diagnosis.ownFrames}，事务号被回填但形状不符 ${diagnosis.mismatchedFrames}，其它事务号帧 ${diagnosis.foreignFrames}")
        if (diagnosis.observedByteCounts.isNotEmpty()) {
            println("观察到的邻居响应字节数：${diagnosis.observedByteCounts.sorted().joinToString(",")}")
        }
        println(diagnosis.advice)
        if (diagnosis.contaminated) throw IllegalStateException("链路存在 Modbus 广播串帧，禁止用通用 modbus-tcp 驱动采集")
    }
}
