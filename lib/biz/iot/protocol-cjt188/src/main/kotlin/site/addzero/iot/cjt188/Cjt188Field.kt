package site.addzero.iot.cjt188

import java.time.LocalDateTime
import java.time.DateTimeException
import java.time.format.DateTimeFormatter

internal enum class Cjt188Field(val address: String) {
    TOTAL_VOLUME("901F/total-volume"),
    SETTLEMENT_VOLUME("901F/settlement-volume"),
    METER_TIME("901F/meter-time"),
    STATUS("901F/status");

    fun decode(data: ByteArray): Any {
        require(data.size == 22) { "当前水气表数据块必须包含 22 字节" }
        return when (this) {
            TOTAL_VOLUME -> volume(data, 3)
            SETTLEMENT_VOLUME -> volume(data, 8)
            METER_TIME -> {
                val year = bcd(data[19]) * 100 + bcd(data[18])
                require(year in 1..9999) { "表内年份不合法" }
                val time = try {
                    LocalDateTime.of(year, bcd(data[17]), bcd(data[16]), bcd(data[15]), bcd(data[14]), bcd(data[13]))
                } catch (error: DateTimeException) {
                    throw IllegalArgumentException("表内时间不合法", error)
                }
                time.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME)
            }
            STATUS -> (data[20].toInt() and 0xff) or ((data[21].toInt() and 0xff) shl 8)
        }
    }

    companion object {
        fun parse(address: String): Cjt188Field = entries.firstOrNull { it.address == address }
            ?: throw IllegalArgumentException("点位须为 901F/total-volume、settlement-volume、meter-time 或 status")
    }
}

private fun volume(data: ByteArray, offset: Int): Double {
    var hundredths = 0L
    for (index in 3 downTo 0) {
        hundredths = hundredths * 100 + bcd(data[offset + index])
    }
    // 统一输出立方米，未知单位明确失败，不能以错误倍率显示正常值。
    val factor = when (data[offset + 4].toInt() and 0xff) {
        0x2c -> 0.01
        0x29 -> 0.00001
        else -> throw IllegalArgumentException("不支持的体积单位")
    }
    return hundredths * factor
}

private fun bcd(value: Byte): Int {
    val unsigned = value.toInt() and 0xff
    val high = unsigned ushr 4
    val low = unsigned and 15
    require(high <= 9 && low <= 9) { "响应包含无效 BCD 数字" }
    return high * 10 + low
}
