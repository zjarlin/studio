package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotFormControlMetadataMigrationTest {
    @Test
    fun `产品和设备表单使用受控图片与地图控件`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "('iotProduct', 'image', 'image-upload')")
        assertContains(sql, "('iotDevice', 'image', 'image-upload')")
        assertContains(sql, "('iotDevice', 'address', 'map')")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260904_102000__configure_product_device_form_controls.sql"
