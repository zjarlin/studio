package site.addzero.biz.iot
import site.addzero.iot.driver.*

import java.nio.file.Path
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.JoinTable
import org.babyfish.jimmer.sql.ManyToMany
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.IotDeviceCategory
import site.addzero.biz.iot.product.generated.entity.IotProduct
import site.addzero.biz.iot.product.generated.entity.IotProductCategory
import site.addzero.biz.iot.thing.generated.entity.IotThingModel
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseSort
import site.addzero.platform.persistence.model.BaseTenant
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.JsonNode

class LowcodeIotCoreGenerationTest {
    @Test
    fun `iot resources are graph nodes`() {
        val nodeTypes = listOf(
            IotDevice::class.java,
            IotDeviceCategory::class.java,
            IotProduct::class.java,
            IotProductCategory::class.java,
        )

        assertTrue(nodeTypes.all(BaseNode::class.java::isAssignableFrom))
    }

    @Test
    fun `IoT 运行时元数据不存在纯英文名称和描述`() {
        val snapshot = runtimeMetadataSnapshot()
        val objectMapper = platformObjectMapper()
        val untranslated = buildList {
            snapshot.routes.forEach { (modelCode, route) ->
                addAll(objectMapper.valueToTree<JsonNode>(route).untranslatedMetadata("model:$modelCode"))
            }
            snapshot.contracts.forEach { (contractCode, contract) ->
                addAll(objectMapper.valueToTree<JsonNode>(contract).untranslatedMetadata("contract:$contractCode"))
                contract.operations.forEach { operation ->
                    operation.parameters.filter { parameter -> parameter.description.isNullOrBlank() }
                        .forEach { parameter ->
                            add("contract:$contractCode.${operation.operationCode}.${parameter.name}.description=<blank>")
                        }
                }
            }
        }

        assertTrue(untranslated.isEmpty(), "存在未翻译的 IoT 元数据：\n${untranslated.joinToString("\n")}")
    }

    @Test
    fun `products and devices reuse thing models without tenant inheritance`() {
        val deviceType = ImmutableType.get(IotDevice::class.java)
        val productType = ImmutableType.get(IotProduct::class.java)
        val thingModelType = ImmutableType.get(IotThingModel::class.java)
        val deviceThingModels = deviceType.props.getValue("thingModels")
        val productThingModels = productType.props.getValue("thingModels")

        assertFalse(BaseTenant::class.java.isAssignableFrom(IotDevice::class.java))
        assertTrue("thingModels" in deviceType.props)
        assertTrue("thingModels" in productType.props)
        assertTrue(deviceType.props.getValue("allThingModels").isFormula)
        assertFalse("productThingModels" in deviceType.props)
        assertEquals(IotThingModel::class.java, deviceThingModels.targetType?.javaClass)
        assertEquals(IotThingModel::class.java, productThingModels.targetType?.javaClass)
        assertTrue(deviceThingModels.isMiddleTableDefinition)
        assertTrue(productThingModels.isMiddleTableDefinition)
        assertNotNull(deviceThingModels.getAnnotation(ManyToMany::class.java))
        assertNotNull(productThingModels.getAnnotation(ManyToMany::class.java))
        assertEquals("iot_device_thing_model", deviceThingModels.getAnnotation(JoinTable::class.java)?.name)
        assertEquals("iot_product_thing_model", productThingModels.getAnnotation(JoinTable::class.java)?.name)
        assertFalse("device" in thingModelType.props)
        assertFalse("product" in thingModelType.props)
    }

    @Test
    fun `thing model reuse migration preserves existing assignments`() {
        val sql = Path.of(THING_MODEL_REUSE_MIGRATION_PATH).toFile().readText()

        assertTrue(sql.contains("INSERT INTO iot_product_thing_model(product_id, thing_model_id)"))
        assertTrue(sql.contains("SELECT product_id, id"))
        assertTrue(sql.contains("INSERT INTO iot_device_thing_model(device_id, thing_model_id)"))
        assertTrue(sql.contains("SELECT device_id, id"))
        assertTrue(sql.contains("DROP COLUMN IF EXISTS product_id"))
        assertTrue(sql.contains("DROP COLUMN IF EXISTS device_id"))
    }

    @Test
    fun `product category migration removes queries emptied by inherited tree properties`() {
        val sql = Path.of(PRODUCT_CATEGORY_EMPTY_QUERY_MIGRATION_PATH).toFile().readText()

        assertTrue(sql.contains("model.model_code = 'iotProductCategory'"))
        assertTrue(sql.contains("NOT EXISTS"))
        assertTrue(sql.contains("condition.query_id = query.id"))
    }

    @Test
    fun `categories contain only base node properties`() {
        assertEquals(setOf(BaseNode::class.java), IotDeviceCategory::class.java.interfaces.toSet())
        assertEquals(setOf("id", "name", "namespace", "nodeType"), ImmutableType.get(IotDeviceCategory::class.java).props.keys)
        assertEquals(setOf(BaseNode::class.java, BaseSort::class.java), IotProductCategory::class.java.interfaces.toSet())
        assertEquals(
            setOf("id", "name", "namespace", "nodeType", "sort"),
            ImmutableType.get(IotProductCategory::class.java).props.keys,
        )
    }

    @Test
    fun `generates core IoT REST contracts from models`() {
        val contracts = listOf(
            runtimeModelContract("iotProductCategory"),
            runtimeModelContract("iotDeviceCategory"),
            runtimeModelContract("iotProduct"),
            runtimeModelContract("iotThingModel"),
            runtimeModelContract("iotDevice"),
        ).associateBy { contract -> contract.path }

        assertEquals(
            setOf(
                "/iot/product-category",
                "/iot/device-category",
                "/iot/product",
                "/iot/thing-model",
                "/iot/device",
            ),
            contracts.keys,
        )
        val productCategory = contracts.getValue("/iot/product-category")
        assertTrue("TREE" in productCategory.enabledOperations)
        assertEquals("parentId", productCategory.tree?.parentIdProperty)
        assertEquals("children", productCategory.tree?.childrenProperty)
        assertEquals("name", productCategory.tree?.keywordProperty)
        assertEquals("sort", productCategory.tree?.sortProperty)
        val productCategoryProperties = productCategory.properties.associateBy { property -> property.name }
        assertEquals(setOf("id", "name", "namespace", "nodeType", "sort"), productCategoryProperties.keys)
        assertEquals("node_type", productCategoryProperties.getValue("nodeType").dictionaryCode)
        val deviceCategory = contracts.getValue("/iot/device-category")
        assertTrue("TREE" in deviceCategory.enabledOperations)
        assertEquals("parentId", deviceCategory.tree?.parentIdProperty)
        assertEquals("children", deviceCategory.tree?.childrenProperty)
        assertEquals("name", deviceCategory.tree?.keywordProperty)
        assertEquals(null, deviceCategory.tree?.sortProperty)
        assertEquals(
            setOf("id", "name", "namespace", "nodeType"),
            contracts.getValue("/iot/device-category").properties.mapTo(hashSetOf()) { property -> property.name },
        )
        assertTrue("PAGE" in contracts.getValue("/iot/product").enabledOperations)
        assertTrue("PAGE" in contracts.getValue("/iot/thing-model").enabledOperations)
        assertTrue("PAGE" in contracts.getValue("/iot/device").enabledOperations)
        assertEquals("IoT 产品。", contracts.getValue("/iot/product").modelDescription)
        val productExcel = checkNotNull(contracts.getValue("/iot/product").excel)
        assertTrue(productExcel.importEnabled)
        assertTrue(productExcel.exportEnabled)
        assertEquals("IotProductDO.xls", productExcel.fileName)
        assertEquals("IotProductDO导入模板.xls", productExcel.templateFileName)
        assertEquals(
            listOf(
                "remark",
                "name",
                "productKey",
                "manufacturer",
                "model",
                "icon",
                "description",
                "dataFormat",
                "netType",
                "authType",
                "config",
                "state",
                "useScenarios",
                "image",
            ),
            productExcel.importColumns.map { column -> column.name },
        )
        assertEquals(productExcel.importColumns, productExcel.exportColumns)
        assertEquals(
            "设备唯一标识。",
            contracts.getValue("/iot/device").properties.single { property -> property.name == "deviceKey" }.description,
        )
        val deviceProperties = contracts.getValue("/iot/device").properties.associateBy { property -> property.name }
        val expectedDeviceDescriptions = mapOf(
            "config" to "协议连接配置",
            "displayConfig" to "二维或三维展示配置",
            "categoryBreadcrumbs" to "设备分类面包屑。",
            "deviceThreeColor" to "设备三色灯状态。",
            "deviceWorkStatus" to "设备运行状态。",
            "thingValues" to "设备当前物模型属性值。",
            "categories" to "设备分类",
            "categoryIds" to "设备分类编号集合",
            "product" to "所属产品",
            "productId" to "所属产品编号",
            "area" to "所属地区",
            "areaId" to "所属地区编号",
            "project" to "所属项目",
            "projectId" to "所属项目编号",
        )
        assertEquals(
            expectedDeviceDescriptions,
            expectedDeviceDescriptions.keys.associateWith { name -> deviceProperties.getValue(name).description },
        )
        val deviceExcel = checkNotNull(contracts.getValue("/iot/device").excel)
        assertTrue(deviceExcel.customImport)
        assertTrue(deviceExcel.customExport)
        assertEquals(
            listOf("name", "deviceKey", "status", "keepaliveTime", "address", "installDate"),
            deviceExcel.importColumns.map { column -> column.name },
        )
        assertEquals(
            listOf(
                "deviceKey",
                "name",
                "categoryNames",
                "address",
                "status",
                "keepaliveTime",
                "productName",
                "productModel",
            ),
            deviceExcel.exportColumns.map { column -> column.name },
        )
        assertEquals(
            "设备类型。",
            deviceExcel.exportColumns.single { column -> column.name == "categoryNames" }.description,
        )
        assertEquals("Device.xls", deviceExcel.fileName)
        assertEquals("Device导入模板.xls", deviceExcel.templateFileName)
        assertEquals("数据", deviceExcel.sheetName)
    }
}

private const val PRODUCT_CATEGORY_EMPTY_QUERY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260824_153000__drop_empty_product_category_queries.sql"

private const val THING_MODEL_REUSE_MIGRATION_PATH =
    "../iot-contracts/src/main/resources/db/migration/V20260825_110100__reuse_thing_models.sql"

private fun JsonNode.untranslatedMetadata(path: String): List<String> = when {
    isObject -> properties().flatMap { (name, value) ->
        val childPath = "$path.$name"
        val current = value.takeIf {
            name in HUMAN_TEXT_KEYS && it.isString && it.asString().isPureEnglishMetadataText()
        }?.let { listOf("$childPath=${it.asString()}") }.orEmpty()
        current + value.untranslatedMetadata(childPath)
    }
    isArray -> mapIndexed { index, value -> value.untranslatedMetadata("$path[$index]") }.flatten()
    else -> emptyList()
}

private fun String.isPureEnglishMetadataText(): Boolean =
    any { character -> character in 'A'..'Z' || character in 'a'..'z' } &&
        all { character -> character.code <= 0x7F }

private val HUMAN_TEXT_KEYS = setOf("description", "label", "displayName")
