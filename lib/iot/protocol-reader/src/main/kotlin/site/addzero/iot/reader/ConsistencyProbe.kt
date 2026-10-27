package site.addzero.iot.reader

import kotlinx.coroutines.runBlocking
import site.addzero.iot.polling.PointReading
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.TimeoutException

/** 一致性比对里的一个点位：功能码加 0 基协议地址，换算出平台点位地址。 */
data class ProbePoint(
    val identifier: String,
    val functionCode: Int,
    val address: Int,
    val unitId: Int? = null,
) {
    init {
        require(identifier.matches(Regex("[A-Za-z_][A-Za-z0-9_.-]{0,99}"))) { "点位标识格式不合法: $identifier" }
        require(functionCode in 1..6) { "仅支持 Modbus 功能码 1~6: $functionCode" }
        require(address in 0..65535) { "协议地址须为 0 至 65535: $address" }
        require(unitId == null || unitId in 0..255) { "从站地址须为 0 至 255: $unitId" }
    }

    /** PLC4X 点位地址；寄存器地址按 1 基编号写给界面，驱动内部再换算回 0 基 PDU 偏移。 */
    fun platformAddress(registerBase: Int = 1): String {
        val unit = unitId?.let { "{unit-id: $it}" }.orEmpty()
        val area = when (functionCode) {
            1 -> "coil"
            2 -> "discrete-input"
            3 -> "holding-register"
            4 -> "input-register"
            else -> throw IllegalArgumentException("功能码 $functionCode 用于写入，不参与读取比对")
        }
        val zone = if (functionCode == 1 || functionCode == 2) "BOOL" else "UINT"
        return "$area:${address + registerBase}:$zone$unit"
    }
}

data class ProbeSpec(
    val host: String,
    val port: Int,
    val unitId: Int,
    val points: List<ProbePoint>,
    val timeoutMillis: Int = 3000,
    /** PLC4X 点位前缀里的寄存器编号基准，默认按界面 1 基显示编号换算。 */
    val registerBase: Int = 1,
) {
    init {
        require(host.isNotBlank()) { "设备地址不能为空" }
        require(port in 1..65535) { "端口须为 1 至 65535: $port" }
        require(unitId in 0..255) { "从站地址须为 0 至 255: $unitId" }
        require(timeoutMillis in 500..60_000) { "超时须为 0.5 至 60 秒: $timeoutMillis" }
        require(registerBase in 0..1) { "寄存器编号基准只能是 0 或 1: $registerBase" }
    }

    fun connectionString() = "modbus-tcp:tcp://$host:$port"
}

data class ProbeReading(
    val identifier: String,
    val functionCode: Int,
    val address: Int,
    val value: Int?,
    val quality: String,
    val source: String,
    val error: String? = null,
    val observedAt: Long = System.currentTimeMillis(),
)

/** 不经任何平台代码，直接收发 Modbus TCP 的参考读端。 */
object RawModbusProbe {
    const val SOURCE = "modbus-raw"

    fun read(spec: ProbeSpec): List<ProbeReading> = spec.points.map { point ->
        try {
            val value = request(spec, point.unitId ?: spec.unitId, point.functionCode, point.address)
            ProbeReading(point.identifier, point.functionCode, point.address, value, "OK", SOURCE)
        } catch (error: Exception) {
            ProbeReading(point.identifier, point.functionCode, point.address, null, "BAD", SOURCE, error.message ?: error.javaClass.simpleName)
        }
    }

    private fun request(spec: ProbeSpec, unitId: Int, functionCode: Int, address: Int): Int {
        Socket().use { socket ->
            socket.connect(InetSocketAddress(spec.host, spec.port), spec.timeoutMillis)
            socket.soTimeout = spec.timeoutMillis
            val pdu = byteArrayOf(functionCode.toByte(), high(address), low(address), 0, 1)
            socket.getOutputStream().apply {
                write(byteArrayOf(0, 1, 0, 0, high(pdu.size + 1), low(pdu.size + 1), unitId.toByte()) + pdu)
                flush()
            }
            val input = socket.getInputStream()
            val head = input.readExactly(7) ?: throw TimeoutException("设备未返回 MBAP 头")
            if (unsigned(head[2]) != 0 || unsigned(head[3]) != 0) throw IllegalStateException("Modbus 协议标识必须为 0")
            // MBAP 长度是 16 位：Unit ID + PDU，扣除 Unit ID 后才是 PDU 字节数
            val protocolLength = (unsigned(head[4]) shl 8) or unsigned(head[5])
            require(protocolLength >= 2) { "Modbus 响应长度不合法" }
            val response = input.readExactly(protocolLength - 1) ?: throw TimeoutException("设备响应被截断")
            val function = unsigned(response[0])
            if (function and 0x80 != 0) throw IllegalStateException("Modbus 异常码 ${unsigned(response.getOrElse(1) { 0 })}")
            return when (function) {
                1, 2 -> unsigned(response[2]) and 1
                3, 4 -> (unsigned(response[2]) shl 8) or unsigned(response[3])
                else -> throw IllegalArgumentException("不支持的功能码 $function")
            }
        }
    }

    private fun InputStream.readExactly(size: Int): ByteArray? {
        if (size < 0) throw IllegalStateException("Modbus 响应长度不合法")
        val buffer = ByteArray(size)
        var offset = 0
        while (offset < size) {
            val count = read(buffer, offset, size - offset)
            if (count < 0) return null
            offset += count
        }
        return buffer
    }

    private fun unsigned(value: Byte) = value.toInt() and 0xFF
    private fun high(value: Int): Byte = (value ushr 8).toByte()
    private fun low(value: Int): Byte = value.toByte()
}

/** 走平台 PLC4X 协议栈读同一批点位，用来证明平台读端与裸报文一致。 */
object PlatformProbe {
    const val SOURCE = "iot-platform"

    fun read(spec: ProbeSpec): List<ProbeReading> {
        if (spec.points.isEmpty()) return emptyList()
        val reader = DeviceReaders.create()
        val configuration = ReadConfiguration(
            connectionString = spec.connectionString(),
            points = spec.points.map { ReadPoint(it.identifier, it.platformAddress(spec.registerBase)) },
            timeoutMillis = spec.timeoutMillis.toLong(),
        )
        return runBlocking {
            try {
                reader.read(configuration).map { reading: PointReading ->
                    val point = spec.points.single { it.identifier == reading.identifier }
                    ProbeReading(
                        identifier = point.identifier,
                        functionCode = point.functionCode,
                        address = point.address,
                        value = (reading.value as? Number)?.toInt(),
                        quality = reading.quality,
                        source = SOURCE,
                        error = reading.error,
                    )
                }
            } catch (error: Exception) {
                spec.points.map {
                    ProbeReading(it.identifier, it.functionCode, it.address, null, "BAD", SOURCE, error.message ?: error.javaClass.simpleName)
                }
            }
        }
    }
}

data class ConsistencyRow(
    val identifier: String,
    val functionCode: Int,
    val address: Int,
    val values: Map<String, Int?>,
    val quality: Map<String, String>,
    val errors: Map<String, String?>,
) {
    val consistent: Boolean
        get() = quality.values.all { it == "OK" } && values.values.distinct().size == 1

    val status: String
        get() = when {
            quality.values.any { it != "OK" } -> "缺读数"
            consistent -> "一致"
            else -> "不一致"
        }
}

data class ConsistencyReport(
    val target: String,
    val sources: List<String>,
    val rows: List<ConsistencyRow>,
) {
    val consistent: Boolean get() = rows.isNotEmpty() && rows.all { it.consistent }

    companion object {
        /** 同一 identifier 的多次读取合并为一行；缺失的读取端保留为空值，避免静默通过。 */
        fun build(target: String, readings: List<ProbeReading>): ConsistencyReport {
            val sources = readings.map { it.source }.distinct()
            val rows = readings.groupBy { it.identifier }.map { (identifier, group) ->
                val head = group.first()
                ConsistencyRow(
                    identifier = identifier,
                    functionCode = head.functionCode,
                    address = head.address,
                    values = sources.associateWith { source -> group.firstOrNull { it.source == source }?.value },
                    quality = sources.associateWith { source -> group.firstOrNull { it.source == source }?.quality ?: "MISSING" },
                    errors = sources.associateWith { source -> group.firstOrNull { it.source == source }?.error },
                )
            }
            return ConsistencyReport(target, sources, rows)
        }
    }
}

object ConsistencyProbe {
    /**
     * 逐点比对读端。缺省是「裸 Modbus + 平台 PLC4X」两端；
     * 传入 DICS 读端后可证明三方（iot-platform / 裸报文 / DICS）读数一致。
     */
    fun compare(spec: ProbeSpec, dicsBaseUrl: String? = null): ConsistencyReport {
        val readings = buildList {
            addAll(RawModbusProbe.read(spec))
            addAll(PlatformProbe.read(spec))
            dicsBaseUrl?.let { addAll(DicsNetToolsProbe(it).read(spec)) }
        }
        return ConsistencyReport.build("${spec.host}:${spec.port} unit=${spec.unitId}", readings)
    }
}
