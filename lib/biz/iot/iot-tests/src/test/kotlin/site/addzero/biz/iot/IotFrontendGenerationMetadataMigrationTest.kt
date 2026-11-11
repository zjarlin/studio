package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class IotFrontendGenerationMetadataMigrationTest {
    @Test
    fun `内置设备模拟器已移除`() {
        assertFalse(runtimeMetadataSnapshot().routes.containsKey("iotSimulator"))
        val model = runtimeMetadataSnapshot().routes.getValue("iotDevice")
        assertFalse(model.detailWorkspace?.tabs.orEmpty().any { it.tabCode == "simulation" })
        val product = runtimeMetadataSnapshot().routes.getValue("iotProduct")
        assertFalse(product.detailWorkspace?.tabs.orEmpty().any { it.tabCode == "simulation" })
    }

    @Test
    fun `设备列表移除冗余查询条件`() {
        val parameters = runtimeMetadataSnapshot().routes.getValue("iotDevice")
            .queryFields.map { field -> field.parameterName }
        assertFalse(parameters.contains("activeTime"))
        assertFalse(parameters.contains("address"))
        assertFalse(parameters.contains("deviceKey"))
        assertTrue(parameters.contains("deviceName"))

        val sql = Path.of(DEVICE_QUERY_MIGRATION_PATH).readText()
        assertContains(sql, "'activeTime', 'address', 'deviceKey'")
        assertContains(sql, "model_code = 'iotDevice'")
    }

    @Test
    fun `设备筛选收敛为产品与设备页真正会发的四条`() {
        // 瞬时属性（deviceThreeColor/deviceWorkStatus 等）映射不到数据库列，留在
        // queryFields 里会被下推成 SQL 而整条列表请求报错；筛选契约只保留
        // studio/packages/biz/iot 实际会发的那几条，两个应用因此行为一致。
        val parameters = runtimeMetadataSnapshot().routes.getValue("iotDevice")
            .queryFields.map { field -> field.parameterName }
        assertEquals(listOf("categoryId", "deviceName", "productId", "serialNumber"), parameters.sorted())
        assertFalse(parameters.contains("deviceThreeColor"))

        val sql = Path.of(DEVICE_FILTER_CONVERGE_MIGRATION_PATH).readText()
        assertContains(sql, "model_code = 'iotDevice'")
        assertContains(sql, "'deviceName', 'serialNumber', 'categoryId', 'productId'")
    }

    @Test
    fun `产品列表保留常用查询条件和当前项目范围`() {
        val parameters = runtimeMetadataSnapshot().routes.getValue("iotProduct")
            .queryFields.map { field -> field.parameterName }
        // 生产厂家属于旧模板登记项，已随表单字段一起退役。
        assertEquals(listOf("name", "categoryId", "model", "projectId"), parameters)

        val sql = Path.of(PRODUCT_QUERY_MIGRATION_PATH).readText()
        assertContains(sql, "model_code = 'iotProduct'")
        assertContains(sql, "'authType', 'config', 'dataFormat', 'description', 'deviceCount', 'driverBindStatus'")
        assertContains(sql, "'icon', 'image', 'netType', 'productKey', 'protocolId', 'remark', 'state', 'useScenarios'")
    }

    @Test
    fun `产品和设备快照均包含真实聚合子页`() {
        val routes = runtimeMetadataSnapshot().routes
        val product = assertNotNull(routes.getValue("iotProduct").detailWorkspace)
        val device = assertNotNull(routes.getValue("iotDevice").detailWorkspace)
        // 产品维护模型与组件模板；真实连接、数据和控制只属于设备。
        assertEquals(listOf("models", "components"), product.tabs.map { it.tabCode })
        // 连接与点位按实例合并为「接入」：组件再多也不新增页签。
        assertEquals(
            listOf("observations", "models", "components", "access", "actions", "events", "history"),
            device.tabs.map { it.tabCode },
        )
        assertEquals("iot.assembly.access", device.tabs.single { it.tabCode == "access" }.componentKey)
        assertFalse(device.tabs.any { it.tabCode == "connections" || it.tabCode == "points" })
        assertEquals("/iot/device/assembly/history-page", device.tabs.single { it.tabCode == "history" }.path)
        assertEquals("iot.assembly.history", device.tabs.single { it.tabCode == "history" }.componentKey)

        val sql = Path.of(ACCESS_MERGE_MIGRATION_PATH).readText()
        assertContains(sql, "'access'")
        assertContains(sql, "iot.assembly.access")
        assertContains(sql, "model_code = 'iotDevice'")
    }

    @Test
    fun `分类菜单默认关闭而产品设备保持开启`() {
        val sql = Path.of(EXPLICIT_MENU_MIGRATION_PATH).readText()

        assertContains(sql, "'{\"enabled\":true}'::JSONB")
        assertContains(sql, "model_code IN ('iotProduct', 'iotDevice')")
        assertContains(sql, "model_code = 'iotProductCategory'")
        assertContains(sql, "route_config = route_config - 'menu'")
        assertFalse(sql.contains("model_code IN ('iotProduct', 'iotDevice', 'iotProductCategory')"))
    }

    @Test
    fun `IoT Library 保留应用编译模块依赖`() {
        val sql = Path.of(LIBRARY_MIGRATION_PATH).readText()

        assertContains(sql, "'{dependency}'")
        assertContains(sql, "'//lib/biz/iot'")
        assertContains(sql, "definition.code = 'iot'")
    }

    @Test
    fun `设备详情工作台通过元数据配置复杂信息和监测来源`() {
        val sql = Path.of(DETAIL_WORKSPACE_MIGRATION_PATH).readText()

        assertContains(sql, "'iotDeviceData'")
        assertContains(sql, "'{detailWorkspace}'")
        assertContains(sql, "\"source\":\"MODEL_PAGE\"")
        assertContains(sql, "\"source\":\"REST_PAGE\"")
        assertContains(sql, "\"path\":\"/system/operate-log/page-list\"")
        assertContains(sql, "field_code IN ('config', 'displayConfig')")
        assertContains(sql, "route_config = route_config - 'excludePaths'")

        val baseModelSql = Path.of(BASE_MODEL_MIGRATION_PATH).readText()
        assertContains(baseModelSql, "\"baseModels\":[\"SNOWFLAKE_ID\",\"CREATE_TIME\",\"UPDATE_TIME\"]")
        assertContains(baseModelSql, "model_code = 'iotDeviceData'")

        val fieldTypeSql = Path.of(FIELD_TYPE_MIGRATION_PATH).readText()
        assertContains(fieldTypeSql, "WHEN 'deviceId' THEN 'Long'")
        assertContains(fieldTypeSql, "WHEN 'description' THEN 'String'")
    }
}

private const val EXPLICIT_MENU_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260905_090000__require_explicit_category_menu.sql"
private const val LIBRARY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260904_104000__restore_iot_library_dependency.sql"
private const val DETAIL_WORKSPACE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260906_100000__configure_iot_device_detail_workspace.sql"
private const val DEVICE_FILTER_CONVERGE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261031_160000__iot_device_filter_set_converge.sql"
private const val DEVICE_QUERY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261006_120000__remove_device_redundant_queries.sql"
private const val PRODUCT_QUERY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261006_140000__remove_product_redundant_queries.sql"
private const val BASE_MODEL_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260906_101000__compose_iot_device_data_base_models.sql"
private const val FIELD_TYPE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260906_101500__normalize_iot_device_data_field_types.sql"
private const val ACCESS_MERGE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261111_140000__merge_connection_and_points_into_access.sql"
