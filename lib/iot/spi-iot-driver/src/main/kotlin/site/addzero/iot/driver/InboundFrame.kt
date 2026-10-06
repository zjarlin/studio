package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class InboundFrame(
    val capabilityKey: String? = null,
    val channel: String,
    val payload: ByteArray,
    val attributes: Map<String, String> = emptyMap(),
    /** 物模型绑定级上下文；专有编解码按其协议语义解释，例如 Modbus 偏移地址、从站或字节序。 */
    val context: JsonNode? = null,
)
