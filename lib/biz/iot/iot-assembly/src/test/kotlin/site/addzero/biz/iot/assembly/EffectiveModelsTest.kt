package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingModels

class EffectiveModelsTest {
    private val body = ThingModels.parse(
        """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"钢化炉",
            "properties":{"temperature":{"type":"number","unit":"℃","readOnly":true}}}"""
    )
    private val light = ThingModels.parse(
        """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"三色灯",
            "properties":{"heartbeat":{"type":"integer","title":"心跳","readOnly":true}}}"""
    )

    @Test
    fun `产品物模型按组件实例前缀取并集`() {
        val effective = ThingModels.compose(body, listOf(ThingComponent("light", "instance1", light)))
        val document = assemblyMapper.readTree(effectiveModelDocument("钢化炉", effective.interactions))
        assertEquals("tm:ThingModel", document["@type"].stringValue())
        assertEquals("钢化炉", document["title"].stringValue())
        val properties = document["properties"]
        assertNotNull(properties["temperature"])
        val heartbeat = properties["light.instance1.heartbeat"]
        assertNotNull(heartbeat)
        assertEquals("integer", heartbeat["type"].stringValue())
        assertEquals("心跳", heartbeat["title"].stringValue())
    }

    @Test
    fun `没有本体的产品也能只导出组件字段`() {
        val effective = ThingModels.compose(null, listOf(ThingComponent("meter", "instance1", light)))
        val document = assemblyMapper.readTree(effectiveModelDocument("电表产品", effective.interactions))
        assertEquals(setOf("meter.instance1.heartbeat"), document["properties"].properties().map { it.key }.toSet())
        assertNull(document["actions"])
    }
}
