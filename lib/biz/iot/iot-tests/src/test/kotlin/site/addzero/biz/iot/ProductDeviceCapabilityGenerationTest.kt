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
import site.addzero.biz.iot.thing.generated.entity.IotThingModel

class ProductDeviceCapabilityGenerationTest {
    @Test
    fun `imported capabilities remain readable for audits`() {
        val productType = ImmutableType.get(IotProduct::class.java)
        val deviceType = ImmutableType.get(IotDevice::class.java)

        assertMiddleTable(productType, "protocols", IotProtocol::class.java, "iot_product_protocol")
        assertMiddleTable(productType, "thingModels", IotThingModel::class.java, "iot_product_thing_model")
        assertMiddleTable(deviceType, "protocols", IotProtocol::class.java, "iot_device_protocol")
        assertMiddleTable(deviceType, "thingModels", IotThingModel::class.java, "iot_device_thing_model")

        assertTrue(productType.props.getValue("allProtocols").isFormula)
        assertTrue(deviceType.props.getValue("allProtocols").isFormula)
        assertTrue(deviceType.props.getValue("allThingModels").isFormula)
        assertFalse("tags" in productType.props)
        assertFalse("tags" in deviceType.props)
        assertFalse("allTags" in deviceType.props)
    }

    @Test
    fun `catalog operations follow the current model protocol and binding contracts`() {
        val contracts = listOf("iotThingModel", "iotProtocol", "iotDriverBinding")
            .map(::runtimeModelContract)
            .associateBy { it.path }

        assertEquals(
            setOf("/iot/thing-model", "/iot/protocol", "/iot/driver-binding"),
            contracts.keys,
        )
        val readOnly = setOf("GET", "PAGE", "SIMPLE_LIST", "LIST_BY_CONDITION")
        assertEquals(readOnly, contracts.getValue("/iot/thing-model").enabledOperations.toSet())
        // 协议术语目录迁移显式开放七项操作，物模型目录仍保持只读。
        assertEquals(
            setOf("CREATE", "DELETE", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST", "UPDATE"),
            contracts.getValue("/iot/protocol").enabledOperations.toSet(),
        )
        // 连接配置由协议接入工作台维护，需保留可写 CRUD。
        assertEquals(
            setOf("CREATE", "DELETE", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST", "UPDATE", "UPSERT"),
            contracts.getValue("/iot/driver-binding").enabledOperations.toSet(),
        )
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
            thingModels = emptyList()
        }

        assertTrue(ImmutableObjects.isLoaded(device, "allProtocols"))
        assertTrue(ImmutableObjects.isLoaded(device, "allThingModels"))
        assertTrue(device.allProtocols.isEmpty())
        assertTrue(device.allThingModels.isEmpty())
    }

    @Test
    fun `runtime contracts contain no tag model or tag fetch paths`() {
        val routes = runtimeMetadataSnapshot().routes
        assertFalse("iotTag" in routes)
        listOf("iotProduct", "iotDevice").forEach { modelCode ->
            val route = routes.getValue(modelCode)
            assertFalse(route.properties.any { it.name in setOf("tags", "allTags") })
            assertFalse(route.fetchPaths.any { path -> path.split('.').any { it in setOf("tags", "allTags") } })
        }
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
