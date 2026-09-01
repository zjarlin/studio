package site.addzero.iot.driver.mapping

import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.time.LocalDateTime
import java.time.ZoneOffset

class JsonTelemetryMapper(
    private val objectMapper: ObjectMapper,
) {
    fun decode(payload: ByteArray, configNode: JsonNode): List<IotEventEnvelope> {
        val config = objectMapper.treeToValue(configNode, JsonTelemetryConfig::class.java)
        val root = objectMapper.readTree(payload)
        val records = root.atPath(config.recordsPath)
        require(records?.isArray == true) { "遥测记录路径不是数组: ${config.recordsPath}" }
        val occurredAt = resolveTimestamp(root, config)
        val sourceRegex = Regex(config.sourceNumberPattern)
        return records.mapNotNull { record ->
            val source = record.atPath(config.sourcePath)?.stringValue() ?: return@mapNotNull null
            if (source in config.ignoredSources) return@mapNotNull null
            val index = sourceRegex.find(source)?.groupValues?.getOrNull(1)?.toIntOrNull()
                ?: return@mapNotNull null
            val mapping = config.mappings.firstOrNull { index in it.indexMin..it.indexMax }
                ?: return@mapNotNull null
            val normalizedIndex = index - mapping.indexSubtract
            val suffix = normalizedIndex.toString().padStart(mapping.identifierWidth, '0')
            IotEventEnvelope(
                eventType = IotEventType.PROPERTY_REPORTED,
                sourceNodeKey = mapping.sourceNodeKey,
                thingIdentifier = mapping.identifierPrefix + suffix,
                value = record.atPath(mapping.valuePath),
                occurredAtEpochMillis = occurredAt,
                attributes = mapOf("source" to source),
            )
        }
    }

    private fun resolveTimestamp(root: JsonNode, config: JsonTelemetryConfig): Long {
        val raw = config.timestampPath?.let(root::atPath)?.stringValue()?.takeIf(String::isNotBlank)
            ?: return System.currentTimeMillis()
        return when (config.timestampUnit) {
            TimestampUnit.SECONDS -> raw.toLong() * 1_000L
            TimestampUnit.MILLIS -> raw.toLong()
            TimestampUnit.ISO_LOCAL -> LocalDateTime.parse(raw)
                .toInstant(ZoneOffset.ofHours(config.zoneOffsetHours))
                .toEpochMilli()
        }
    }
}

private fun JsonNode.atPath(path: String): JsonNode? {
    val segments = path.removePrefix("$").removePrefix(".").removeSuffix("[*]")
        .split('.')
        .filter(String::isNotBlank)
    return segments.fold(this as JsonNode?) { current, segment -> current?.get(segment) }
}
