package site.addzero.biz.system.file

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class FileContentMigrationResourceTest {
    @Test
    fun `legacy file content is copied to object storage`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(MIGRATION_PATH)) {
            "缺少文件内容兼容迁移: $MIGRATION_PATH"
        }.bufferedReader().use { it.readText() }

        assertTrue(sql.contains("INSERT INTO platform_object_storage"))
        assertTrue(sql.contains("FROM infra_file_content"))
        assertTrue(sql.contains("ON CONFLICT (object_key) DO NOTHING"))
    }

    @Test
    fun `file visibility defaults existing content to public`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(PUBLIC_ACCESS_MIGRATION_PATH)) {
            "缺少文件访问级别迁移: $PUBLIC_ACCESS_MIGRATION_PATH"
        }.bufferedReader().use { it.readText() }

        assertTrue(sql.contains("public_access BOOLEAN NOT NULL DEFAULT TRUE"))
    }

    @Test
    fun `file content sha256 is constrained for idempotent uploads`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(CONTENT_SHA256_MIGRATION_PATH)) {
            "缺少文件 SHA-256 迁移: $CONTENT_SHA256_MIGRATION_PATH"
        }.bufferedReader().use { it.readText() }

        assertTrue(sql.contains("content_sha256 VARCHAR(64)"))
        assertTrue(sql.contains("uk_infra_file_content_sha256_access"))
        assertTrue(sql.contains("ON infra_file (content_sha256, public_access)"))
        assertTrue(sql.contains("uk_infra_file_path"))
    }

    @Test
    fun `stored file schema does not persist computed url`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(DROP_URL_MIGRATION_PATH)) {
            "缺少文件 URL 清理迁移: $DROP_URL_MIGRATION_PATH"
        }.bufferedReader().use { it.readText() }

        assertTrue(sql.contains("ALTER TABLE IF EXISTS infra_file"))
        assertTrue(sql.contains("DROP COLUMN IF EXISTS url"))
    }
}

private const val MIGRATION_PATH =
    "db/migration/V20260808_151000__migrate_file_content_to_object_storage.sql"
private const val PUBLIC_ACCESS_MIGRATION_PATH =
    "db/migration/V20260811_190000__add_file_public_access.sql"
private const val CONTENT_SHA256_MIGRATION_PATH =
    "db/migration/V20260818_203000__add_file_content_sha256.sql"
private const val DROP_URL_MIGRATION_PATH =
    "db/migration/V20260825_130100__drop_stored_file_url.sql"
