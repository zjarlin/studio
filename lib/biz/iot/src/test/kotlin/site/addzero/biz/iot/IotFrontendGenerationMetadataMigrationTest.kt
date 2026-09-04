package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotFrontendGenerationMetadataMigrationTest {
    @Test
    fun `产品设备和分类显式开启菜单生成`() {
        val sql = Path.of(MENU_MIGRATION_PATH).readText()

        assertContains(sql, "'{\"enabled\":true}'::JSONB")
        assertContains(sql, "'iotProduct', 'iotDevice', 'iotProductCategory'")
    }

    @Test
    fun `IoT Library 保留应用编译模块依赖`() {
        val sql = Path.of(LIBRARY_MIGRATION_PATH).readText()

        assertContains(sql, "'{dependency}'")
        assertContains(sql, "'//lib/biz/iot'")
        assertContains(sql, "definition.code = 'iot'")
    }
}

private const val MENU_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_103000__configure_generated_frontend_menus.sql"
private const val LIBRARY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_104000__restore_iot_library_dependency.sql"
