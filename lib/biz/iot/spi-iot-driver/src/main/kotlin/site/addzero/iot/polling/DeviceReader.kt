package site.addzero.iot.polling

data class ReadProtocol(val code: String, val name: String, val connectionExample: String, val addressExample: String)

data class PointReading(
    val identifier: String,
    val value: Any?,
    val rawValue: Any?,
    val quality: String,
    val error: String? = null,
)

/** 一次读取会打开并始终关闭自己的连接；重试由调度运行时负责。 */
interface DeviceReader {
    fun protocols(): List<ReadProtocol>
    fun validate(configuration: ReadConfiguration)
    suspend fun read(configuration: ReadConfiguration): List<PointReading>
}
