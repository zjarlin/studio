package site.addzero.biz.iot.assembly

import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.model.ThingModels
import site.addzero.iot.model.InteractionKind
import java.sql.Connection

/** 模板映射在设备绑定现场连接时实例化，运行时仍消费唯一的装配点位。 */
internal fun componentProtocols(
    kind: AssemblyKind,
    input: AssemblyConfiguration,
    protocols: List<DeviceProtocol>,
    model: (String) -> String,
): AssemblyConfiguration {
    if (kind == AssemblyKind.PRODUCT) {
        require(input.connections.isEmpty()) { "产品只保存组件模板，请将现场连接配置在设备中" }
        require(input.properties.isEmpty() && input.actions.isEmpty() && input.events.isEmpty()) {
            "产品的协议映射请配置在组件模板中"
        }
    }
    val properties = input.properties.toMutableList()
    input.components.forEach { component ->
        val profile = component.protocol
        require(kind == AssemblyKind.DEVICE || component.connectionId == null) { "产品组件不能绑定现场连接" }
        require(profile != null || component.connectionId == null) { "请先为组件选择协议" }
        if (profile == null) return@forEach
        val driver = protocols.find { it.driverId == profile.driverId }
        require(driver?.code == profile.protocolCode) { "组件协议驱动未安装或不匹配：${component.title}" }
        val definition = ThingModels.parse(model(component.modelId))
        val keys = mutableSetOf<String>()
        profile.properties.forEach { point ->
            require(keys.add(point.key)) { "组件点位映射重复：${point.key}" }
            val property = requireNotNull(definition.interactions.find { it.key == point.key && it.kind == InteractionKind.PROPERTY }) {
                "组件属性不在物模型中：${point.key}"
            }
            require(point.readAddress.isNullOrBlank() || property.readable) { "该属性不支持读取：${point.key}" }
            require(point.writeAddress.isNullOrBlank() || property.writable) { "该属性不支持写入：${point.key}" }
            require(!point.readAddress.isNullOrBlank() || !point.writeAddress.isNullOrBlank()) { "请填写点位地址：${point.key}" }
            require(point.scale.isFinite() && point.offset.isFinite()) { "点位换算参数不合法：${point.key}" }
        }
        val connectionId = component.connectionId
        val prefix = "${component.key}.${component.instanceKey}."
        if (connectionId == null) {
            require(!input.enabled) { "组件尚未配置现场连接：${component.title}" }
            require(properties.none { it.key.startsWith(prefix) }) { "请先绑定组件连接：${component.title}" }
            return@forEach
        }
        val connection = requireNotNull(input.connections.find { it.id == connectionId }) { "组件连接不在当前设备中" }
        require(connection.protocolCode == profile.protocolCode && connection.driverId == profile.driverId) {
            "连接与组件的协议不一致：${component.title}"
        }
        require(properties.filter { it.key.startsWith(prefix) }.all { it.connectionId == connectionId }) {
            "组件点位必须使用已绑定的现场连接：${component.title}"
        }
        profile.properties.forEach { point ->
            val key = prefix + point.key
            if (properties.none { it.key == key }) {
                properties.add(PropertyConfiguration(key = key, connectionId = connectionId,
                    readAddress = point.readAddress, writeAddress = point.writeAddress, scale = point.scale, offset = point.offset))
            }
        }
    }
    return input.copy(properties = properties)
}

internal fun bindComponentConnections(
    connection: Connection,
    components: List<AssemblyModelOwner>,
    input: List<ComponentConfiguration>,
    connections: Map<String, Long>,
) {
    components.zip(input).forEach { (saved, component) ->
        val target = component.connectionId?.let { requireNotNull(connections[it]) { "组件连接不存在" } }
        connection.singleLink(saved.id, target, "COMPONENT_CONNECTION")
    }
}
