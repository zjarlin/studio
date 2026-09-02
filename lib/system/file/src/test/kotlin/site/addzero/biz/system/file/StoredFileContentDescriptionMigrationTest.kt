package site.addzero.biz.system.file

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class StoredFileContentDescriptionMigrationTest {
    @Test
    fun `describes passive media preview and active document download`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "可用于安全媒体预览和其他文件下载")
        assertContains(sql, "'getFileContent'")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260825_150310__align_file_content_download_description.sql"
