package site.addzero.biz.iot.ingestion

import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import tools.jackson.databind.JsonNode

/** Parses the persisted, language-neutral JSON contract at the application boundary. */
object PollingConfigurationParser {
    fun parse(config: JsonNode): ReadConfiguration {
        require(config.isObject && config["transport"]?.stringValue() == "POLLING") { "请选择轮询采集" }
        val points = config["points"]
        require(points?.isArray == true) { "请配置采集点位" }
        return ReadConfiguration(
            connectionString = config.requiredText("connectionString"),
            intervalMillis = config.integer("intervalMillis", 5000),
            timeoutMillis = config.integer("timeoutMillis", 5000),
            points = points.asSequence().map { point ->
                ReadPoint(
                    identifier = point.requiredText("identifier"),
                    address = point.requiredText("address"),
                    scale = point.number("scale", 1.0),
                    offset = point.number("offset", 0.0),
                    unit = point["unit"]?.takeIf { it.isString }?.stringValue(),
                )
            }.toList(),
        )
    }
}

private fun JsonNode.requiredText(key: String): String {
    val value = this[key]
    require(value?.isString == true && value.stringValue().isNotBlank()) { "$key 不能为空" }
    return value.stringValue().trim()
}

private fun JsonNode.integer(key: String, default: Long): Long {
    val value = this[key] ?: return default
    require(value.isIntegralNumber) { "$key 必须为整数" }
    return value.longValue()
}

private fun JsonNode.number(key: String, default: Double): Double {
    val value = this[key] ?: return default
    require(value.isNumber) { "$key 必须为数值" }
    return value.doubleValue()
}
