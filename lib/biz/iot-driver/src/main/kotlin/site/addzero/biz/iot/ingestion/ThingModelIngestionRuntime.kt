package site.addzero.biz.iot.ingestion

import org.koin.core.annotation.Single
import site.addzero.iot.driver.InboundFrame
import site.addzero.iot.driver.DriverTransport
import site.addzero.iot.driver.OutboundFrame
import site.addzero.iot.driver.ThingServiceCommand
import site.addzero.iot.driver.mapping.JsonTelemetryMapper
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper

@Single
class ThingModelIngestionRuntime(
    private val objectMapper: ObjectMapper,
) {
    private val telemetryMapper = JsonTelemetryMapper(objectMapper)

    val connectionSchema: JsonNode = objectMapper.readTree(CONNECTION_SCHEMA)
    val bindingSchema: JsonNode = objectMapper.readTree(BINDING_SCHEMA)

    suspend fun decode(frame: InboundFrame, config: JsonNode) =
        telemetryMapper.decode(frame.payload, config)

    suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame {
        val outbound = config["outbound"]
            ?: throw IllegalArgumentException("物模型接入配置缺少 outbound")
        val channelTemplate = outbound["channelTemplate"]?.stringValue()
            ?: throw IllegalArgumentException("物模型接入配置缺少 outbound.channelTemplate")
        val payloadTemplate = outbound["payloadTemplate"]
            ?: throw IllegalArgumentException("物模型接入配置缺少 outbound.payloadTemplate")
        val context = TemplateContext(command)
        val payload = renderNode(payloadTemplate, context)
        val attributes = outbound["qos"]?.intValue()?.let { qos -> mapOf("qos" to qos.toString()) }.orEmpty()
        return OutboundFrame(
            channel = renderText(channelTemplate, context),
            payload = objectMapper.writeValueAsBytes(payload),
            attributes = attributes,
        )
    }

    private fun renderNode(node: JsonNode, context: TemplateContext): JsonNode = when {
        node.isObject -> objectMapper.createObjectNode().also { result ->
            node.properties().forEach { property ->
                result.set(property.key, renderNode(property.value, context))
            }
        }
        node.isArray -> objectMapper.createArrayNode().also { result ->
            node.forEach { element -> result.add(renderNode(element, context)) }
        }
        node.isString -> {
            val template = node.stringValue()
            EXACT_PLACEHOLDER.matchEntire(template)?.groupValues?.get(1)
                ?.let(context::resolve)
                ?: objectMapper.valueToTree(renderText(template, context))
        }
        else -> node
    }

    private fun renderText(template: String, context: TemplateContext): String =
        PLACEHOLDER.replace(template) { match ->
            context.resolve(match.groupValues[1]).stringValue()
        }

    private inner class TemplateContext(
        val command: ThingServiceCommand,
    ) {
        fun resolve(path: String): JsonNode = when {
            path == "parameters" -> command.parameters
            path == "thingIdentifier" -> text(command.thingIdentifier)
            path == "sourceNodeKey" -> text(command.sourceNodeKey.orEmpty())
            path.startsWith("parameters.") -> command.parameters[path.removePrefix("parameters.")]
                ?: throw IllegalArgumentException("命令参数不存在: $path")
            path.startsWith("attributes.") -> text(
                command.attributes[path.removePrefix("attributes.")]
                    ?: throw IllegalArgumentException("命令属性不存在: $path"),
            )
            else -> throw IllegalArgumentException("不支持的命令模板变量: $path")
        }

        private fun text(value: String): JsonNode = objectMapper.valueToTree(value)
    }

    private companion object {
        val EXACT_PLACEHOLDER = Regex("^\\{([^{}]+)}$")
        val PLACEHOLDER = Regex("\\{([^{}]+)}")
        val CONNECTION_SCHEMA = """
            {
              "type":"object",
              "required":["transport"],
              "properties":{
                "transport":{"type":"string","enum":[${DriverTransport.entries.joinToString(",") { "\"${it.name}\"" }}]},
                "endpoint":{"type":"string","title":"Broker / 服务地址","description":"MQTT 使用 mqtt:tcp://host:port，HTTP 使用基础地址"},
                "subscribeTopics":{"type":"array","title":"订阅主题","description":"MQTT 上报主题，支持 + 和 # 通配符"},
                "sourceNodeKey":{"type":"string","title":"来源设备键","description":"报文未包含来源键时使用的设备 deviceKey"},
                "username":{"type":"string","title":"用户名"},
                "password":{"type":"string","title":"密码"},
                "qos":{"type":"integer","title":"QoS"}
              }
            }
        """.trimIndent()
        val BINDING_SCHEMA = """
            {
              "type":"object",
              "required":["recordsPath","sourcePath","sourceNumberPattern","mappings"],
              "properties":{
                "recordsPath":{"type":"string"},
                "timestampPath":{"type":"string"},
                "timestampUnit":{"type":"string","enum":["SECONDS","MILLIS","ISO_LOCAL"]},
                "zoneOffsetHours":{"type":"integer"},
                "sourcePath":{"type":"string"},
                "sourceNumberPattern":{"type":"string"},
                "ignoredSources":{"type":"array","items":{"type":"string"}},
                "mappings":{
                  "type":"array",
                  "items":{
                    "type":"object",
                    "required":["indexMin","indexMax","sourceNodeKey","identifierPrefix","valuePath"],
                    "properties":{
                      "indexMin":{"type":"integer"},
                      "indexMax":{"type":"integer"},
                      "indexSubtract":{"type":"integer"},
                      "sourceNodeKey":{"type":"string"},
                      "identifierPrefix":{"type":"string"},
                      "identifierWidth":{"type":"integer"},
                      "valuePath":{"type":"string"}
                    }
                  }
                },
                "outbound":{
                  "type":"object",
                  "required":["channelTemplate","payloadTemplate"],
                  "properties":{
                    "channelTemplate":{"type":"string"},
                    "payloadTemplate":{"type":"object"},
                    "qos":{"type":"integer"}
                  }
                }
              }
            }
        """.trimIndent()
    }
}
