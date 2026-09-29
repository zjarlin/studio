package site.addzero.iot.simulation.messages

import tools.jackson.core.JsonPointer
import tools.jackson.module.kotlin.jacksonObjectMapper
import site.addzero.iot.simulation.SimulationPoint
import java.math.BigDecimal

internal class MessageState(points: List<SimulationPoint>) {
    private data class Address(val topic: String, val pointer: JsonPointer)
    private val mapper = jacksonObjectMapper()
    private val points = points.associateBy { it.identifier }
    private val reads = points.associate { it.identifier to address(it.address) }
    private val writes = points.filter { it.writable }.associate { it.identifier to address(requireNotNull(it.writeAddress)) }
    val commandTopics = writes.values.map { it.topic }.distinct()
    private val values = points.associate { it.identifier to valid(it.identifier, it.value) }.toMutableMap()

    init {
        require(reads.values.none { it.topic in commandTopics }) { "遥测主题与指令主题须分开" }
        reads.values.toList().forEachIndexed { i, a ->
            reads.values.drop(i + 1).forEach { b ->
                val x = a.pointer.toString(); val y = b.pointer.toString()
                require(a.topic != b.topic || (x != y && !x.startsWith("$y/") && !y.startsWith("$x/"))) { "同一主题的 JSON Pointer 不能重叠" }
            }
        }
    }
    private fun address(source: String): Address {
        val topic = source.substringBefore('#'); val path = source.substringAfter('#', "")
        require(topic.isNotBlank() && topic.none { it in "+#\u0000" } && (path.isEmpty() || path.startsWith('/'))) { "MQTT 点位必须是具体主题及 JSON Pointer" }
        return Address(topic, JsonPointer.compile(path))
    }
    private fun valid(id: String, value: Any): Any {
        val point = points.getValue(id)
        val type = point.dataType ?: when (point.value) { is Boolean -> "Boolean"; is String -> "String"; else -> "Double" }
        when (type) {
            "Boolean" -> require(value is Boolean)
            "String" -> require(value is String && value.length <= 4096)
            "Double" -> require(value is Number && value.toDouble().isFinite())
            "Int64" -> {
                require(value is Number)
                try { BigDecimal(value.toString()).longValueExact() } catch (_: ArithmeticException) { throw IllegalArgumentException("Int64 数值超出范围") }
            }
        }
        return value
    }
    @Synchronized fun update(updates: Map<String, Any>) {
        require(updates.isNotEmpty() && points.keys.containsAll(updates.keys)) { "只能更新已配置的模拟点位" }
        val prepared = updates.mapValues { (id, value) -> valid(id, value) }
        values.putAll(prepared)
    }
    @Synchronized fun command(topic: String, payload: ByteArray): Boolean {
        if (payload.size > 1_048_576) return false
        val document = mapper.readTree(payload)
        val updates = writes.filterValues { it.topic == topic }.mapNotNull { (id, address) ->
            val node = document.at(address.pointer)
            if (node.isMissingNode || node.isNull) null else id to mapper.convertValue(node, Any::class.java)
        }.toMap()
        if (updates.isEmpty()) return false
        update(updates)
        return true
    }
    @Synchronized fun snapshot(): Map<String, Any> = values.toMap()
    @Synchronized fun payloads(): Map<String, ByteArray> = reads.entries.groupBy { it.value.topic }.mapValues { (_, entries) ->
        if (entries.singleOrNull()?.value?.pointer?.matches() == true) mapper.writeValueAsBytes(values.getValue(entries.single().key))
        else {
            val root = mapper.createObjectNode()
            entries.forEach { (id, address) ->
                var path = address.pointer
                var parent = root
                while (!path.tail().matches()) {
                    parent = parent.withObjectProperty(path.matchingProperty)
                    path = path.tail()
                }
                parent.set(path.matchingProperty, mapper.valueToTree(values.getValue(id)))
            }
            mapper.writeValueAsBytes(root)
        }
    }
}
