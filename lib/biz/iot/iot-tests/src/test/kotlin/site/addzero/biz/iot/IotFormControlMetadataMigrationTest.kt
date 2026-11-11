package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull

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
        // 历史迁移登记的必填项快照；projectId 字段与绑定已由 V20261111_180000 整体退役。
        assertContains(sql, "('iotDevice', '[\"name\",\"deviceKey\",\"productId\",\"projectId\"]'::JSONB)")
        assertContains(sql, "('iotProductCategory', '[\"name\"]'::JSONB)")
    }

    @Test
    fun `生成的运行时契约保留详情布局和表单必填字段`() {
        val models = runtimeMetadataSnapshot().routes
        val product = models.getValue("iotProduct")
        val device = models.getValue("iotDevice")
        val category = models.getValue("iotProductCategory")

        // 产品恢复首图到基本资料左上；设备保持折叠态(采集视区聚焦，避免空图占据视区)。
        assertEquals("image", product.detailWorkspace?.imageProperty)
        assertEquals("LEFT", product.detailWorkspace?.imagePosition?.name)
        assertEquals(3, product.detailWorkspace?.summaryColumns)
        assertNull(device.detailWorkspace?.imageProperty)
        assertEquals("LEFT", device.detailWorkspace?.imagePosition?.name)
        assertEquals(4, device.detailWorkspace?.summaryColumns)
        assertEquals(setOf("name"), product.formRequiredFields)
        assertEquals(setOf("name", "deviceKey"), device.formRequiredFields)
        assertEquals(setOf("name"), category.formRequiredFields)
    }

    @Test
    fun `产品分类允许留空`() {
        val form = Path.of(PRODUCT_FORM_PATH).readText()
        val categoryLine = form.lineSequence().first { it.contains("aria-label=\"产品分类\"") }

        assertFalse(categoryLine.contains("workspace-form__label--required"), "产品分类不应显示必填星号")
        assertFalse(form.contains("categoryId: [{ required: true"), "产品分类不应参与前端必填校验")
        assertContains(form, "placeholder=\"不分类（可选）\"")

        val sql = Path.of(PRODUCT_CATEGORY_OPTIONAL_MIGRATION_PATH).readText()

        assertContains(sql, "[\"name\"]")
        assertContains(sql, "model_code = 'iotProduct'")
    }

    @Test
    fun `产品表单不再展示旧模板遗留字段`() {
        val form = Path.of(PRODUCT_FORM_PATH).readText()
        for (label in listOf("数据格式", "联网方式", "产品配置", "生产厂家", "使用场景", "产品状态", "设备认证方式")) {
            assertFalse(form.contains("label=\"$label\""), "产品表单不应再出现「$label」")
        }
        for (field in listOf("dataFormat", "netType", "config", "manufacturer", "useScenarios", "state", "authType")) {
            assertFalse(form.contains("'$field'"), "产品表单不应再提交 $field")
        }

        val sql = Path.of(PRODUCT_LEGACY_FIELDS_MIGRATION_PATH).readText()
        assertContains(sql, "'dataFormat', 'netType', 'config', 'manufacturer', 'useScenarios', 'state', 'authType'")
        assertContains(sql, "form_visible = false")
        assertContains(sql, "model_code = 'iotProduct'")

        // 字段本身仍是实体属性（历史数据要能读），但不再出现在表单、列表和筛选中。
        val product = runtimeMetadataSnapshot().routes.getValue("iotProduct")
        val legacy = product.properties.filter { it.name in setOf("dataFormat", "netType", "config", "manufacturer", "useScenarios", "state", "authType") }
        assertEquals(7, legacy.size)
        legacy.forEach { property ->
            assertFalse(property.formVisible, "${property.name} 不应再出现在表单里")
            assertFalse(property.listVisible, "${property.name} 不应再出现在列表里")
            assertFalse(property.createWritable, "${property.name} 不应再允许新建写入")
            assertFalse(property.updateWritable, "${property.name} 不应再允许更新写入")
        }
        assertEquals(setOf("name", "categoryId", "model"), product.queryFields.map { it.parameterName }.toSet())
    }

    @Test
    fun `产品表单只保留产品图片，不再重复展示产品图标`() {
        val sql = Path.of(PRODUCT_ICON_FORM_MIGRATION_PATH).readText()

        assertContains(sql, "field_code = 'icon'")
        assertContains(sql, "form_visible = false")

        val form = Path.of(PRODUCT_FORM_PATH).readText()

        assertEquals(1, Regex("label=\"产品图片\"").findAll(form).count())
        assertFalse(form.contains("label=\"产品图标\""), "产品表单不应再出现产品图标上传控件")
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260904_102000__configure_product_device_form_controls.sql"
private const val GENERATED_FORM_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20260904_105000__configure_generated_form_metadata.sql"

private const val PRODUCT_ICON_FORM_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261017_090000__hide_product_icon_form_field.sql"
private const val PRODUCT_CATEGORY_OPTIONAL_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261108_100000__iot_product_category_optional.sql"
private const val PRODUCT_LEGACY_FIELDS_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261108_150000__retire_product_legacy_fields.sql"
private const val PRODUCT_FORM_PATH =
    "../../../../packages/biz/iot/src/views/iot/assets/product/ProductForm.vue"
