package site.addzero.biz.iot.thing
import site.addzero.iot.driver.*

import site.addzero.biz.iot.thing.generated.entity.IotThingModel

/** 按物模型类型和标识合并定义，设备直接关联定义覆盖产品关联定义。 */
internal fun mergeThingModels(
    productThingModels: List<IotThingModel>,
    deviceThingModels: List<IotThingModel>,
): List<IotThingModel> = buildMap {
    productThingModels.forEach { thingModel ->
        put(thingModel.identityKey(), thingModel)
    }
    deviceThingModels.forEach { thingModel ->
        put(thingModel.identityKey(), thingModel)
    }
}.values.toList()

private fun IotThingModel.identityKey(): Pair<String, String> = type to identifier
