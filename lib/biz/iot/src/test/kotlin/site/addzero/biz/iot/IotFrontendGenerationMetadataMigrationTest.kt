package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class IotFrontendGenerationMetadataMigrationTest {
    @Test
    fun `模拟器独立生成菜单和共享工作台`() {
        val route = runtimeMetadataSnapshot().routes.getValue("iotSimulator")
        assertEquals("/iot/simulator", route.path)
        assertEquals(true, route.menu?.enabled)
        assertEquals("iot.simulator.server", route.detailWorkspace?.tabs?.single()?.componentKey)
        assertEquals("设备模拟器", route.displayName)
    }

    @Test
    fun `产品和设备快照均包含真实聚合子页`() {
        val routes = runtimeMetadataSnapshot().routes
        val product = assertNotNull(routes.getValue("iotProduct").detailWorkspace)
        val device = assertNotNull(routes.getValue("iotDevice").detailWorkspace)
        assertEquals(listOf("models", "connections", "behaviors", "simulation"), product.tabs.map { it.tabCode })
        assertEquals(listOf("models", "connections", "behaviors", "observations", "history", "simulation"), device.tabs.map { it.tabCode })
        assertEquals("/iot/device/assembly/history-page", device.tabs.single { it.tabCode == "history" }.path)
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
    "src/main/lowcode-metadata/db/studio/migration/V20260905_090000__require_explicit_category_menu.sql"
private const val LIBRARY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_104000__restore_iot_library_dependency.sql"
private const val DETAIL_WORKSPACE_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260906_100000__configure_iot_device_detail_workspace.sql"
private const val BASE_MODEL_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260906_101000__compose_iot_device_data_base_models.sql"
private const val FIELD_TYPE_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260906_101500__normalize_iot_device_data_field_types.sql"
