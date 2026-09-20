package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots

class IotFormControlMetadataMigrationTest {
    @Test
    fun `产品和设备表单使用受控图片与地图控件`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "('iotProduct', 'image', 'image-upload')")
        assertContains(sql, "('iotDevice', 'image', 'image-upload')")
        assertContains(sql, "('iotDevice', 'address', 'map')")
    }

    @Test
    fun `生成表单配置上传 JSON 编辑和业务必填字段`() {
        val sql = Path.of(GENERATED_FORM_MIGRATION_PATH).readText()

        assertContains(sql, "('iotProduct', 'icon', 'image-upload')")
        assertContains(sql, "('iotDevice', 'config', 'json-editor')")
        assertContains(sql, "('iotDevice', 'displayConfig', 'json-editor')")
        assertContains(sql, "('iotProduct', '[\"name\",\"categoryId\"]'::JSONB)")
        assertContains(sql, "('iotDevice', '[\"name\",\"deviceKey\",\"productId\",\"projectId\"]'::JSONB)")
        assertContains(sql, "('iotProductCategory', '[\"name\"]'::JSONB)")
    }

    @Test
    fun `IoT 快照保留生成表单元数据`() {
        val snapshot = LowcodeMetadataSnapshots.decode(Path.of(SNAPSHOT_PATH).readText())
        val models = snapshot.metadata.models.associateBy { model -> model.modelCode }
        val product = models.getValue("iotProduct")
        val device = models.getValue("iotDevice")
        val category = models.getValue("iotProductCategory")

        listOf(product, device).forEach { model ->
            assertEquals("image", model.routeConfig?.detailWorkspace?.imageProperty)
            assertEquals("LEFT", model.routeConfig?.detailWorkspace?.imagePosition?.name)
            assertEquals(3, model.routeConfig?.detailWorkspace?.summaryColumns)
        }
        assertEquals(setOf("name", "categoryId"), product.routeConfig?.formRequiredFields)
        assertEquals(setOf("name", "deviceKey"), device.routeConfig?.formRequiredFields)
        assertEquals(setOf("name"), category.routeConfig?.formRequiredFields)
        assertEquals("image-upload", product.fields.single { field -> field.fieldCode == "icon" }.formControl)
        assertEquals("json-editor", device.fields.single { field -> field.fieldCode == "config" }.formControl)
        assertEquals("json-editor", device.fields.single { field -> field.fieldCode == "displayConfig" }.formControl)
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_102000__configure_product_device_form_controls.sql"
private const val GENERATED_FORM_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_105000__configure_generated_form_metadata.sql"
private const val SNAPSHOT_PATH = "src/main/lowcode-metadata/metadata.json"
