package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse

class IotTreeTableMetadataMigrationTest {
    @Test
    fun `product and device lists declare draggable category trees`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'iotProductCategory'")
        assertContains(sql, "'iotDeviceCategory'")
        assertContains(sql, "'queryValueProperty', 'rawId'")
        assertContains(sql, "'nodeTypeProperty', 'nodeType'")
        assertContains(sql, "'draggable', TRUE")
    }

    @Test
    fun `device tree uses BaseNode node type values for filters`() {
        val sql = Path.of(NODE_TYPE_MIGRATION_PATH).readText()

        assertContains(sql, "'{treeTable,queryParameterByNodeType}'")
        assertContains(sql, "'{\"PROJECT\": \"projectId\"}'::JSONB")
        assertContains(sql, "'{treeTable,nodeTypeProperty}' = 'nodeType'")
    }

    @Test
    fun `device tree uses the category API id as its value`() {
        val sql = Path.of(DEVICE_CATEGORY_ID_MIGRATION_PATH).readText()

        assertContains(sql, "'{treeTable,queryValueProperty}'")
        assertContains(sql, "'\"id\"'::JSONB")
        assertContains(sql, "model_code = 'iotDevice'")
        assertContains(sql, "'{treeTable,treeModelCode}' = 'iotDeviceCategory'")
    }

    @Test
    fun `device tree selection declares project and collection category filters`() {
        val sql = Path.of(FILTER_MIGRATION_PATH).readText()

        assertContains(sql, "'projectId', 'projectId', 'projectId'")
        assertContains(sql, "'categoryId', 'categoryIds', 'categoryId'")
        assertContains(sql, "'EQ'")
    }

    @Test
    fun `product category tree reuses inherited name`() {
        val sql = Path.of(PRODUCT_CATEGORY_FIELD_MIGRATION_PATH).readText()

        assertContains(sql, "model.model_code = 'iotProductCategory'")
        assertContains(sql, "field.field_code = 'name'")
    }

    @Test
    fun `product category explicitly enables persistent sibling sorting`() {
        val sql = Path.of(PRODUCT_CATEGORY_SORT_MIGRATION_PATH).readText()
        val runtimeSql = Path.of(PRODUCT_CATEGORY_SORT_RUNTIME_MIGRATION_PATH).readText()

        assertContains(sql, "'[\"SORT\"]'::JSONB")
        assertContains(sql, "'{tree,sortProperty}'")
        assertContains(sql, "'\"sort\"'::JSONB")
        assertContains(runtimeSql, "ADD COLUMN IF NOT EXISTS sort INTEGER")
        assertContains(runtimeSql, "ROW_NUMBER() OVER (PARTITION BY parent_id ORDER BY id)")
    }

    @Test
    fun `device category enables graph tree maintenance without fake sorting`() {
        val sql = Path.of(DEVICE_CATEGORY_TREE_MIGRATION_PATH).readText()

        assertContains(sql, "model_code = 'iotDeviceCategory'")
        assertContains(sql, "\"parentIdProperty\":\"parentId\"")
        assertContains(sql, "\"sortProperty\":null")
        assertContains(sql, "'[\"TREE\"]'::JSONB")
    }

    @Test
    fun `设备列表补回所属产品过滤条件`() {
        val sql = Path.of(DEVICE_PRODUCT_QUERY_MIGRATION_PATH).readText()

        assertContains(sql, "'productId', '所属产品编号'")
        assertContains(sql, "'productId',\n       'EQ', 'SINGLE', 'productId'")
        assertContains(sql, "ON CONFLICT (model_id, query_code) DO UPDATE")
        assertContains(sql, "ON CONFLICT (query_id, order_no) DO UPDATE")
        // 只追加产品条件，不能改动既有名称/序列号/分类查询的展示顺序。
        assertFalse(sql.contains("'deviceName'"))
        assertFalse(sql.contains("'serialNumber'"))
        assertFalse(sql.contains("DELETE FROM"))
    }

    @Test
    fun `Excel 字典项类型迁移到功能包`() {
        val applicationSql = Path.of(EXCEL_TYPE_MIGRATION_PATH).readText()
        val studioSql = Path.of(EXCEL_TYPE_STUDIO_MIGRATION_PATH).readText()

        listOf(applicationSql, studioSql).forEach { sql ->
            assertContains(sql, "site.addzero.platform.crud.CrudExcelDictionaryOption")
            assertContains(sql, "site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption")
        }
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260903_154000__configure_product_device_tree_tables.sql"
private const val FILTER_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260903_154500__configure_device_tree_filters.sql"
private const val NODE_TYPE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260904_093000__align_device_tree_node_types_with_metadata.sql"
private const val DEVICE_CATEGORY_ID_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260910_160000__use_device_category_id_in_tree_table.sql"
private const val PRODUCT_CATEGORY_FIELD_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260904_101000__remove_product_category_duplicate_name_field.sql"
private const val PRODUCT_CATEGORY_SORT_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260905_093000__configure_product_category_sorting.sql"
private const val PRODUCT_CATEGORY_SORT_RUNTIME_MIGRATION_PATH =
    "../iot-contracts/src/main/resources/db/migration/V20260905_092000__restore_product_category_sort.sql"
private const val DEVICE_CATEGORY_TREE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260907_090000__configure_device_category_tree_crud.sql"
private const val DEVICE_PRODUCT_QUERY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261023_120000__restore_device_product_query.sql"
private const val EXCEL_TYPE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260903_170020__move_crud_excel_dictionary_option.sql"
private const val EXCEL_TYPE_STUDIO_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260903_170030__move_crud_excel_dictionary_option.sql"
