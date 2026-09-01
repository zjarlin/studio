package site.addzero.iot.driver

data class DriverHealth(
    val status: String,
    val message: String,
    val details: Map<String, String> = emptyMap(),
)
