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

    @Test
    fun `device tree selection declares project and collection category filters`() {
        val sql = Path.of(FILTER_MIGRATION_PATH).readText()

        assertContains(sql, "'projectId', 'projectId', 'projectId'")
        assertContains(sql, "'categoryId', 'categoryIds', 'categoryId'")
        assertContains(sql, "'EQ'")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260903_154000__configure_product_device_tree_tables.sql"
private const val FILTER_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260903_154500__configure_device_tree_filters.sql"
