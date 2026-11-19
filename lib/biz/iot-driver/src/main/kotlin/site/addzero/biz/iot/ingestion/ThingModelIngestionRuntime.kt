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
              "x-schema-version":"1",
              "required":["transport"],
              "properties":{
                "transport":{"type":"string","title":"传输方式","description":"上报数据的传输方式","x-group":"connection","enum":[${DriverTransport.entries.joinToString(",") { "\"${it.name}\"" }}]},
                "endpoint":{"type":"string","title":"Broker / 服务地址","description":"MQTT 使用 mqtt:tcp://host:port，HTTP 使用基础地址","x-group":"connection","x-transports":["MQTT","HTTP"]},
                "subscribeTopics":{"type":"array","title":"订阅主题","description":"MQTT 上报主题，支持 + 和 # 通配符","items":{"type":"string"},"x-group":"connection","x-transports":["MQTT"]},
                "sourceNodeKey":{"type":"string","title":"来源设备键","description":"报文未包含来源键时使用的设备 deviceKey","x-group":"decode"},
                "username":{"type":"string","title":"用户名","description":"Broker 用户名，可留空","x-group":"connection","x-transports":["MQTT"]},
                "password":{"type":"string","title":"密码","description":"Broker 密码，可留空","x-group":"connection","x-transports":["MQTT"]},
                "qos":{"type":"integer","title":"QoS","description":"订阅服务质量等级","x-group":"connection","x-transports":["MQTT"]}
              }
            }
        """.trimIndent()
        val BINDING_SCHEMA = """
            {
              "type":"object",
              "x-schema-version":"1",
              "x-mapping-modes":["single","batch"],
              "required":["recordsPath","sourcePath","sourceIndex","valuePath","sourceNumberPattern"],
              "x-sample":{"ts":"1700000000","records":[{"source":"Device01","value":12.3},{"source":"Device02","value":45.6}]},
              "x-sample-config":{
                "recordsPath":"records",
                "timestampPath":"ts",
                "timestampUnit":"SECONDS",
                "sourcePath":"source",
                "sourceNumberPattern":"\\D*(\\d+)",
                "sourceIndex":1,
                "sourceNodeKey":"Device01",
                "valuePath":"value"
              },
              "properties":{
                "recordsPath":{"type":"string","title":"数据记录路径","description":"报文中遥测记录数组所在的位置，可从样例选择","x-group":"mapping","x-editor":"path-picker"},
                "timestampPath":{"type":"string","title":"时间字段路径","description":"报文中的时间字段，可从样例选择","x-group":"mapping","x-editor":"path-picker"},
                "timestampUnit":{"type":"string","title":"时间单位","description":"时间字段的单位","enum":["SECONDS","MILLIS","ISO_LOCAL"],"x-group":"mapping"},
                "zoneOffsetHours":{"type":"integer","title":"时区偏移（小时）","description":"ISO_LOCAL 时间使用的时区偏移","x-group":"advanced"},
                "sourcePath":{"type":"string","title":"来源字段路径","description":"相对单条记录中来源编号的字段，如 source；下拉已从样例的第一条记录取路径","x-group":"mapping","x-editor":"path-picker","x-path-base":"records.0"},
                "sourceIndex":{"type":"integer","title":"来源编号","description":"来源字段解析出的设备编号，如 Device01 中的 01 → 1；只填当前选中属性对应的编号","x-group":"mapping","x-mode":"single"},
                "valuePath":{"type":"string","title":"取值路径","description":"相对单条记录中属性值的字段，如 value；下拉已从样例的第一条记录取路径","x-group":"mapping","x-mode":"single","x-editor":"path-picker","x-path-base":"records.0"},
                "sourceNodeKey":{"type":"string","title":"来源设备键","description":"按设备过滤上报，留空表示不过滤","x-group":"mapping","x-mode":"single"},
                "sourceNumberPattern":{"type":"string","title":"来源编号规则","description":"正则第一个捕获组作为编号，如 \\D*(\\d+)；一般无需修改","default":"\\D*(\\d+)","x-group":"advanced"},
                "ignoredSources":{"type":"array","title":"忽略的来源","description":"匹配到的来源编号不产生事件","items":{"type":"string"},"x-group":"advanced"},
                "mappings":{
                  "type":"array",
                  "title":"编号区间映射",
                  "description":"批量模式：按来源编号区间生成多个属性标识；单属性模式下由界面自动生成，无需填写",
                  "x-group":"mapping",
                  "x-mode":"batch",
                  "x-editor":"range-map",
                  "items":{
                    "type":"object",
                    "required":["indexMin","indexMax","valuePath"],
                    "properties":{
                      "indexMin":{"type":"integer","title":"起始编号"},
                      "indexMax":{"type":"integer","title":"结束编号"},
                      "indexSubtract":{"type":"integer","title":"编号减去","description":"计算属性标识后缀时减去的数值"},
                      "sourceNodeKey":{"type":"string","title":"来源设备键"},
                      "identifierPrefix":{"type":"string","title":"属性标识前缀"},
                      "identifierWidth":{"type":"integer","title":"编号位数","description":"不足位数时左侧补零"},
                      "identifier":{"type":"string","title":"精确属性标识","description":"填写后覆盖前缀+编号规则"},
                      "valuePath":{"type":"string","title":"取值路径","description":"相对单条记录中属性值的字段，如 value","x-editor":"path-picker","x-path-base":"records.0"}
                    }
                  }
                },
                "outbound":{
                  "type":"object",
                  "title":"命令上下文",
                  "description":"命令下发的频道与载荷模板",
                  "x-group":"command",
                  "required":["channelTemplate","payloadTemplate"],
                  "properties":{
                    "channelTemplate":{"type":"string","title":"命令频道模板"},
                    "payloadTemplate":{"type":"object","title":"命令载荷模板"},
                    "qos":{"type":"integer","title":"QoS"}
                  }
                }
              }
            }
        """.trimIndent()
    }
}
