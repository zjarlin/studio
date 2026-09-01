package site.addzero.objectstorage.postgresql

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ObjectStorageMigrationResourceTest {
    @Test
    fun `PostgreSQL provider 包含对象存储迁移`() {
        val sql = requireNotNull(javaClass.classLoader.getResourceAsStream(MIGRATION_PATH)) {
            "缺少对象存储 Flyway 迁移: $MIGRATION_PATH"
        }.bufferedReader().use { reader -> reader.readText() }

        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS platform_object_storage"))
        assertTrue(sql.contains("content BYTEA NOT NULL"))
    }
}

private const val MIGRATION_PATH = "db/migration/V20260808_150000__platform_object_storage.sql"
