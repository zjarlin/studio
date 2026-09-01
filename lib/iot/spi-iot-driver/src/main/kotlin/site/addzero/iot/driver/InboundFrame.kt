package site.addzero.iot.driver

data class InboundFrame(
    val capabilityKey: String? = null,
    val channel: String,
    val payload: ByteArray,
    val attributes: Map<String, String> = emptyMap(),
)
