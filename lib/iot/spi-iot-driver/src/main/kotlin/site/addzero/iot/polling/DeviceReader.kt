package site.addzero.iot.polling

data class ReadProtocol(val code: String, val name: String, val connectionExample: String, val addressExample: String)

data class PointReading(
    val identifier: String,
    val value: Any?,
    val rawValue: Any?,
    val quality: String,
    val error: String? = null,
)

/** A read opens and always closes its connection; retries are owned by the scheduling runtime. */
interface DeviceReader {
    fun protocols(): List<ReadProtocol>
    fun validate(configuration: ReadConfiguration)
    suspend fun read(configuration: ReadConfiguration): List<PointReading>
}
