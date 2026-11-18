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
        val config = readConfig(configNode)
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
            // 新配置直接带精确属性标识；旧配置仍按前缀 + 补零编号生成，保持历史数据可解析。
            val identifier = mapping.identifier?.takeIf(String::isNotBlank)
                ?: run {
                    val normalizedIndex = index - mapping.indexSubtract
                    val suffix = normalizedIndex.toString().padStart(mapping.identifierWidth, '0')
                    mapping.identifierPrefix + suffix
                }
            IotEventEnvelope(
                eventType = IotEventType.PROPERTY_REPORTED,
                sourceNodeKey = mapping.sourceNodeKey,
                thingIdentifier = identifier,
                value = record.atPath(mapping.valuePath),
                occurredAtEpochMillis = occurredAt,
                attributes = mapOf("source" to source),
            )
        }
    }

    /**
     * 配置不完整时给出简明提示，而不是让 Jackson 的反序列化异常带整段堆栈冒到界面。
     * 参数缺失属于可预期的配置错误，用 IllegalArgumentException 走框架的 400 分支。
     */
    private fun readConfig(configNode: JsonNode): JsonTelemetryConfig {
        val required = listOf("recordsPath", "sourcePath", "sourceNumberPattern", "mappings")
        val missing = required.filter { name ->
            val value = configNode[name]
            value == null || value.isNull ||
                (value.isArray && value.size() == 0) ||
                (value.isString && value.stringValue().isNullOrBlank())
        }
        if (missing.isNotEmpty()) {
            throw IllegalArgumentException(
                "通用字段映射配置不完整，缺少：${missing.joinToString("、")}。请先在上方配置字段映射。"
            )
        }
        return try {
            objectMapper.treeToValue(configNode, JsonTelemetryConfig::class.java)
        } catch (error: Exception) {
            throw IllegalArgumentException("通用字段映射配置格式错误：${error.message}")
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
