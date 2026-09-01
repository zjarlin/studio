package site.addzero.iot.driver.mapping

data class JsonTelemetryMapping(
    val indexMin: Int,
    val indexMax: Int,
    val indexSubtract: Int = 0,
    val sourceNodeKey: String,
    val identifierPrefix: String,
    val identifierWidth: Int = 0,
    val valuePath: String,
)
