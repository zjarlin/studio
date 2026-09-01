package site.addzero.iot.driver

data class OutboundFrame(
    val channel: String,
    val payload: ByteArray,
    val attributes: Map<String, String> = emptyMap(),
)
