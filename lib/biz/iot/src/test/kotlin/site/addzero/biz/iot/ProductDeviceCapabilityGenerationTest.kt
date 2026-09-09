package site.addzero.biz.iot

import java.time.LocalDateTime
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.JoinTable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.thing.generated.entity.IotTag
import site.addzero.biz.iot.thing.generated.entity.IotThingModel

class ProductDeviceCapabilityGenerationTest {
    @Test
    fun `products and devices reuse protocols tags and thing models`() {
        val productType = ImmutableType.get(IotProduct::class.java)
        val deviceType = ImmutableType.get(IotDevice::class.java)

        assertMiddleTable(productType, "protocols", IotProtocol::class.java, "iot_product_protocol")
        assertMiddleTable(productType, "tags", IotTag::class.java, "iot_product_tag")
        assertMiddleTable(productType, "thingModels", IotThingModel::class.java, "iot_product_thing_model")
        assertMiddleTable(deviceType, "protocols", IotProtocol::class.java, "iot_device_protocol")
        assertMiddleTable(deviceType, "tags", IotTag::class.java, "iot_device_tag")
        assertMiddleTable(deviceType, "thingModels", IotThingModel::class.java, "iot_device_thing_model")

        assertTrue(productType.props.getValue("allProtocols").isFormula)
        assertTrue(deviceType.props.getValue("allProtocols").isFormula)
        assertTrue(deviceType.props.getValue("allTags").isFormula)
        assertTrue(deviceType.props.getValue("allThingModels").isFormula)
        assertFalse("product" in ImmutableType.get(IotTag::class.java).props)
        assertFalse("device" in ImmutableType.get(IotTag::class.java).props)
    }

    @Test
    fun `generated maintenance models expose complete CRUD contracts`() {
        val contracts = listOf("iotThingModel", "iotProtocol", "iotTag", "iotDriverBinding")
            .map(::runtimeModelContract)
            .associateBy { it.path }

        assertEquals(
            setOf("/iot/thing-model", "/iot/protocol", "/iot/tag", "/iot/driver-binding"),
            contracts.keys,
        )
        contracts.values.forEach { contract ->
            assertTrue(setOf("CREATE", "DELETE", "GET", "PAGE", "UPDATE").all(contract.enabledOperations::contains))
        }
        assertEquals(
            "iot_thing_model_type",
            contracts.getValue("/iot/thing-model").properties.single { it.name == "type" }.dictionaryCode,
        )
        assertTrue(contracts.getValue("/iot/driver-binding").queryFields.any { it.propertyName == "ownerNodeId" })
    }

    @Test
    fun `device capability formulas remain loadable without a product`() {
        val device = IotDevice {
            id = 1
            name = "独立设备"
            nodeType = "DEVICE"
            createTime = LocalDateTime.MIN
            deleted = 0
            status = 1
            product = null
            protocols = emptyList()
            tags = emptyList()
            thingModels = emptyList()
        }

        assertTrue(ImmutableObjects.isLoaded(device, "allProtocols"))
        assertTrue(ImmutableObjects.isLoaded(device, "allTags"))
        assertTrue(ImmutableObjects.isLoaded(device, "allThingModels"))
        assertTrue(device.allProtocols.isEmpty())
        assertTrue(device.allTags.isEmpty())
        assertTrue(device.allThingModels.isEmpty())
    }

    @Test
    fun `capability migration creates reusable tag and association tables`() {
        val sql = checkNotNull(javaClass.classLoader.getResource(CAPABILITY_MIGRATION)).readText()

        listOf(
            "iot_tag",
            "iot_product_tag",
            "iot_device_tag",
            "iot_product_protocol",
            "iot_device_protocol",
        ).forEach { table -> assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS $table")) }
    }
}

private fun assertMiddleTable(
    ownerType: ImmutableType,
    propertyName: String,
    targetType: Class<*>,
    tableName: String,
) {
    val property = ownerType.props.getValue(propertyName)

    assertTrue(property.isMiddleTableDefinition)
    assertEquals(targetType, property.targetType?.javaClass)
    assertEquals(tableName, property.getAnnotation(JoinTable::class.java)?.name)
}

private const val CAPABILITY_MIGRATION =
    "db/migration/V20260906_090000__add_product_device_capabilities.sql"
