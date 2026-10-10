package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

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
    fun `生成的运行时契约保留详情布局和表单必填字段`() {
        val models = runtimeMetadataSnapshot().routes
        val product = models.getValue("iotProduct")
        val device = models.getValue("iotDevice")
        val category = models.getValue("iotProductCategory")

        listOf(product, device).forEach { model ->
            assertEquals("image", model.detailWorkspace?.imageProperty)
            assertEquals("LEFT", model.detailWorkspace?.imagePosition?.name)
            assertEquals(3, model.detailWorkspace?.summaryColumns)
        }
        assertEquals(setOf("name", "categoryId"), product.formRequiredFields)
        assertEquals(setOf("name", "deviceKey"), device.formRequiredFields)
        assertEquals(setOf("name"), category.formRequiredFields)
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_102000__configure_product_device_form_controls.sql"
private const val GENERATED_FORM_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_105000__configure_generated_form_metadata.sql"
