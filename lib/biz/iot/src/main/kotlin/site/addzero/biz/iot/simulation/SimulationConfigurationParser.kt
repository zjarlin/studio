package site.addzero.biz.iot.simulation

import org.koin.core.annotation.Single
import site.addzero.iot.simulation.SimulationConfiguration
import site.addzero.iot.simulation.SimulationPoint
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper

@Single
class SimulationConfigurationParser(private val mapper: ObjectMapper) {
    fun parse(json: String): SimulationConfiguration = parse(mapper.readTree(json))

    fun parse(node: JsonNode): SimulationConfiguration = try {
        require(node["transport"]?.stringValue() == "SIMULATOR") { "请选择模拟器配置" }
        val points = requireNotNull(node["points"]) { "缺少模拟点位" }
        require(points.isArray) { "模拟点位须为数组" }
        SimulationConfiguration(
            protocol = node["protocol"]?.stringValue().orEmpty(),
            host = node["host"]?.stringValue() ?: "127.0.0.1",
            port = node.integer("port", 0),
            unitId = node.integer("unitId", 1),
            points = points.asSequence().map { point ->
                val value = requireNotNull(point["value"]?.takeUnless { it.isNull }) { "模拟值不能为空" }
                SimulationPoint(point["identifier"]?.stringValue().orEmpty(), point["address"]?.stringValue().orEmpty(),
                    mapper.convertValue(value, Any::class.java))
            }.toList(),
        )
    } catch (error: IllegalArgumentException) {
        throw ValidationException(error.message ?: "模拟配置不合法")
    }

    private fun JsonNode.integer(name: String, default: Int): Int {
        val value = get(name) ?: return default
        require(value.isIntegralNumber && value.canConvertToInt()) { "$name 须为整数" }
        return value.intValue()
    }
}
