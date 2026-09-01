package site.addzero.biz.iot.thing
import site.addzero.iot.driver.*

import java.time.LocalDateTime
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.thing.generated.entity.IotThingModel

class ThingModelMergeTest {
    @Test
    fun `device linked model overrides product linked model with the same type and identifier`() {
        val productTemperature = thingModel(1, "temperature", "PROPERTY")
        val productAlarm = thingModel(2, "alarm", "EVENT")
        val deviceTemperature = thingModel(3, "temperature", "PROPERTY")
        val deviceAlarmProperty = thingModel(4, "alarm", "PROPERTY")

        val merged = mergeThingModels(
            productThingModels = listOf(productTemperature, productAlarm),
            deviceThingModels = listOf(deviceTemperature, deviceAlarmProperty),
        )

        assertEquals(listOf(3L, 2L, 4L), merged.map(IotThingModel::id))
    }
}

private fun thingModel(id: Long, identifier: String, type: String): IotThingModel = IotThingModel {
    this.id = id
    createTime = LocalDateTime.MIN
    deleted = 0
    this.identifier = identifier
    this.type = type
}
