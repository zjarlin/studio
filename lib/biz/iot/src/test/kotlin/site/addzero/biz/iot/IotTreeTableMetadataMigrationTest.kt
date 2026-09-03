package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotTreeTableMetadataMigrationTest {
    @Test
    fun `product and device lists declare draggable category trees`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'iotProductCategory'")
        assertContains(sql, "'iotDeviceCategory'")
        assertContains(sql, "'queryValueProperty', 'rawId'")
        assertContains(sql, "'nodeTypeProperty', 'nodeType'")
        assertContains(sql, "'project', 'projectId'")
        assertContains(sql, "'category', 'categoryId'")
        assertContains(sql, "'draggable', TRUE")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260903_100000__configure_product_device_tree_tables.sql"
