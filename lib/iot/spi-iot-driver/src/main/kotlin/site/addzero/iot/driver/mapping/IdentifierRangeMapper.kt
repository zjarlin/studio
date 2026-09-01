package site.addzero.iot.driver.mapping

import tools.jackson.databind.JsonNode

class IdentifierRangeMapper {
    fun resolve(
        identifier: String,
        numberPattern: String,
        mappings: JsonNode,
    ): String? {
        require(mappings.isArray) { "节点区间映射必须是数组" }
        val match = Regex(numberPattern).matchEntire(identifier) ?: return null
        val number = match.groupValues.getOrNull(1)?.toIntOrNull() ?: return null
        return mappings.firstNotNullOfOrNull { mapping ->
            val exactValues = mapping["exactValues"]
            val inExactValues = exactValues?.takeIf(JsonNode::isArray)
                ?.any { value -> value.intValue() == number } == true
            val minimum = mapping["indexMin"]?.intValue()
            val maximum = mapping["indexMax"]?.intValue()
            val inRange = minimum != null && maximum != null && number in minimum..maximum
            mapping["sourceNodeKey"]?.stringValue()?.takeIf { inExactValues || inRange }
        }
    }
}
