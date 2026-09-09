package site.addzero.biz.iot.thing

import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.thing.generated.entity.IotTag
import site.addzero.biz.iot.thing.generated.entity.IotThingModel

/** 按物模型类型和标识合并定义，设备直接关联定义覆盖产品关联定义。 */
internal fun mergeThingModels(
    productThingModels: List<IotThingModel>,
    deviceThingModels: List<IotThingModel>,
): List<IotThingModel> = mergeByKey(productThingModels, deviceThingModels) { it.type to it.identifier }

/** 设备协议覆盖产品的同解析码协议；未设解析码时按编号区分。 */
internal fun mergeProtocols(
    productProtocols: List<IotProtocol>,
    deviceProtocols: List<IotProtocol>,
): List<IotProtocol> = mergeByKey(productProtocols, deviceProtocols) { it.protocolKey ?: it.id }

/** 设备标签覆盖产品的同键标签。 */
internal fun mergeTags(
    productTags: List<IotTag>,
    deviceTags: List<IotTag>,
): List<IotTag> = mergeByKey(productTags, deviceTags, IotTag::tagKey)

private fun <T, K> mergeByKey(
    inherited: List<T>,
    direct: List<T>,
    key: (T) -> K,
): List<T> = buildMap {
    inherited.forEach { put(key(it), it) }
    direct.forEach { put(key(it), it) }
}.values.toList()
