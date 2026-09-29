package site.addzero.iot.mqtt

import tools.jackson.core.JsonPointer
import tools.jackson.databind.ObjectMapper

/** Exact topic plus optional RFC 6901 pointer, e.g. device/state#/temperature. */
internal data class TopicAddress(val topic: String, val pointer: JsonPointer) {
    companion object {
        private val mapper = ObjectMapper()
        fun parse(address: String): TopicAddress {
            val topic = address.substringBefore('#')
            require(topic.isNotBlank() && topic.length <= 1000 && topic.none { it in "+#\u0000" }) { "MQTT 点位须使用具体主题，不能包含通配符" }
            val pointer = address.substringAfter('#', "")
            require('#' !in address || pointer.startsWith('/')) { "JSON Pointer 须以 / 开头" }
            return TopicAddress(topic, JsonPointer.compile(pointer))
        }
    }

    fun value(payload: ByteArray): Any {
        require(payload.size <= 1_048_576) { "MQTT 报文超过 1 MiB" }
        val node = requireNotNull(mapper.readTree(payload)) { "MQTT 空报文" }.at(pointer)
        require(!node.isMissingNode && !node.isNull) { "MQTT 报文缺少配置的字段" }
        return mapper.convertValue(node, Any::class.java)
    }

    fun payload(value: Any): ByteArray {
        if (pointer.matches()) return mapper.writeValueAsBytes(value)
        val root = mapper.createObjectNode()
        val parent = if (pointer.head().matches()) root else root.withObject(pointer.head())
        parent.set(pointer.last().matchingProperty, mapper.valueToTree(value))
        return mapper.writeValueAsBytes(root)
    }
}
