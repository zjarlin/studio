package site.addzero.iot.driver.mapping

data class JsonTelemetryConfig(
    val recordsPath: String,
    val timestampPath: String?,
    val timestampUnit: TimestampUnit = TimestampUnit.SECONDS,
    val zoneOffsetHours: Int = 0,
    val sourcePath: String,
    val sourceNumberPattern: String,
    val ignoredSources: Set<String> = emptySet(),
    val mappings: List<JsonTelemetryMapping>,
)
