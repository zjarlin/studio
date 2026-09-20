package site.addzero.biz.iot.driver.binding.runtime

import org.koin.core.annotation.Single
import site.addzero.biz.iot.connection.IotConnectionDescriptor
import site.addzero.biz.iot.driver.DriverCatalog
import tools.jackson.databind.JsonNode

@Single
class IotConnectionDescriptorResolver(
    private val catalog: DriverCatalog,
) {
    fun resolve(binding: IotConnectionBindingRecord): IotConnectionDescriptor = IotConnectionDescriptor(
        bindingId = binding.id,
        revision = binding.revision,
        transport = catalog.resolveTransport(binding.capabilityKey, binding.configuration),
        configuration = binding.configuration.toNeutralMap(),
    )
}

private fun JsonNode.toNeutralMap(): Map<String, Any?> {
    require(isObject) { "连接配置必须是对象" }
    return properties().associate { property -> property.key to property.value.toNeutralValue() }
}

private fun JsonNode.toNeutralValue(): Any? = when {
    isNull -> null
    isObject -> toNeutralMap()
    isArray -> map(JsonNode::toNeutralValue)
    isString -> stringValue()
    isBoolean -> booleanValue()
    isIntegralNumber -> longValue()
    isNumber -> doubleValue()
    else -> toString()
}
