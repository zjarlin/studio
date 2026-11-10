package site.addzero.biz.iot.assembly

import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.model.InteractionKind
import site.addzero.iot.model.ThingModels
import java.sql.Connection

/**
 * 把「本体协议」与「组件协议」实例化为设备上的点位绑定。
 *
 * - 本体指向装配自身：点位键不带前缀，现场连接取 [AssemblyConfiguration.connectionId]；
 * - 组件点位键加 `组件键.实例键.` 前缀。
 *
 * 产品只保存模板，不能携带现场连接或点位；设备绑定连接后由模板补齐缺失点位，
 * 已有点位保留身份与设备侧覆盖值（地址、倍率、偏移）。
 */
internal fun assemblyProtocols(
    kind: AssemblyKind,
    input: AssemblyConfiguration,
    protocols: List<DeviceProtocol>,
    model: (String) -> String,
): AssemblyConfiguration {
    if (kind == AssemblyKind.PRODUCT) {
        require(input.connections.isEmpty()) { "产品只保存协议模板，请将现场连接配置在设备中" }
        require(input.properties.isEmpty() && input.actions.isEmpty() && input.events.isEmpty()) {
            "产品的协议映射请配置在本体或组件模板中"
        }
    }
    val properties = input.properties.toMutableList()
    val componentPrefixes = input.components.map { "${it.key}.${it.instanceKey}." }
    instantiate(kind, input, input.protocol, input.connectionId, "", "本体", input.modelId,
        owned = { key -> componentPrefixes.none { key.startsWith(it) } },
        properties = properties, protocols = protocols, model = model)
    input.components.forEach { component ->
        instantiate(kind, input, component.protocol, component.connectionId,
            "${component.key}.${component.instanceKey}.", component.title, component.modelId,
            owned = { key -> key.startsWith("${component.key}.${component.instanceKey}.") },
            properties = properties, protocols = protocols, model = model)
    }
    return input.copy(properties = properties)
}

/**
 * 校验一个协议模板，并在已绑定现场连接时把模板点位补进装配点位。
 *
 * @param prefix 点位键前缀；本体为空串，组件为 `组件键.实例键.`。
 * @param owned 判断某个点位是否属于这个模板（本体需要排除所有组件前缀）。
 */
private fun instantiate(
    kind: AssemblyKind,
    input: AssemblyConfiguration,
    profile: AssemblyProtocolConfiguration?,
    connectionId: String?,
    prefix: String,
    label: String,
    modelId: String?,
    owned: (String) -> Boolean,
    properties: MutableList<PropertyConfiguration>,
    protocols: List<DeviceProtocol>,
    model: (String) -> String,
) {
    require(kind == AssemblyKind.DEVICE || connectionId == null) { "产品${label}不能绑定现场连接" }
    if (profile == null) {
        require(connectionId == null) { "请先为${label}选择协议" }
        return
    }
    val driver = protocols.find { it.driverId == profile.driverId }
    require(driver?.code == profile.protocolCode) { "${label}协议驱动未安装或不匹配" }
    val document = model(requireNotNull(modelId) { "请先为${label}选择物模型" })
    val definition = ThingModels.parse(document)
    val keys = mutableSetOf<String>()
    profile.properties.forEach { point ->
        require(keys.add(point.key)) { "${label}点位映射重复：${point.key}" }
        val property = requireNotNull(definition.interactions.find { it.key == point.key && it.kind == InteractionKind.PROPERTY }) {
            "${label}属性不在物模型中：${point.key}"
        }
        require(point.readAddress.isNullOrBlank() || property.readable) { "该属性不支持读取：${label}.${point.key}" }
        require(point.writeAddress.isNullOrBlank() || property.writable) { "该属性不支持写入：${label}.${point.key}" }
        require(!point.readAddress.isNullOrBlank() || !point.writeAddress.isNullOrBlank()) { "请填写点位地址：${label}.${point.key}" }
        require(point.scale.isFinite() && point.offset.isFinite()) { "点位换算参数不合法：${label}.${point.key}" }
    }
    val existing = properties.filter { owned(it.key) }
    if (connectionId == null) {
        require(!input.enabled) { "${label}尚未配置现场连接" }
        require(existing.isEmpty()) { "请先绑定${label}现场连接" }
        return
    }
    val connection = requireNotNull(input.connections.find { it.id == connectionId }) { "${label}连接不在当前装配中" }
    require(connection.protocolCode == profile.protocolCode && connection.driverId == profile.driverId) {
        "连接与${label}的协议不一致"
    }
    require(existing.all { it.connectionId == connectionId }) { "${label}点位必须使用已绑定的现场连接" }
    profile.properties.forEach { point ->
        val key = prefix + point.key
        if (properties.none { it.key == key }) {
            properties.add(PropertyConfiguration(key = key, connectionId = connectionId,
                readAddress = point.readAddress, writeAddress = point.writeAddress, scale = point.scale, offset = point.offset))
        }
    }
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
