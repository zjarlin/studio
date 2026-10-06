package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverDecodeRequest(
    val capabilityKey: String? = null,
    val channel: String,
    val payload: String,
    val payloadEncoding: PayloadEncoding = PayloadEncoding.TEXT,
    val config: JsonNode,
    val attributes: Map<String, String> = emptyMap(),
    /** 物模型绑定级上下文；与连接级 config 分开传递，避免协议参数互相覆盖。 */
    val context: JsonNode? = null,
)
