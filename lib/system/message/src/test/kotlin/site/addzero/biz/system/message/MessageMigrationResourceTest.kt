package site.addzero.biz.system.message

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class MessageMigrationResourceTest {
    @Test
    fun `user message table is bootstrapped before legacy alter migrations`() {
        assertTrue(compareMigrationVersions(BOOTSTRAP_MIGRATION, LEGACY_MIGRATION) < 0)

        val sql = assertNotNull(javaClass.classLoader.getResource(BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"system_user_message\"")
        LEGACY_COLUMNS.forEach { column -> assertContains(sql, "\"$column\"") }
    }

    @Test
    fun `notify template is bootstrapped before legacy normalization migrations`() {
        assertTrue(compareMigrationVersions(TEMPLATE_BOOTSTRAP_MIGRATION, TEMPLATE_NORMALIZATION_MIGRATION) < 0)

        val sql = assertNotNull(javaClass.classLoader.getResource(TEMPLATE_BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"system_notify_template\"")
        TEMPLATE_LEGACY_COLUMNS.forEach { column -> assertContains(sql, "\"$column\"") }
    }

    @Test
    fun `repair template seed supports notify schemas with optional legacy type`() {
        val prepareSql = assertNotNull(javaClass.classLoader.getResource(TEMPLATE_TYPE_PREPARE_MIGRATION)).readText()
        val cleanupSql = assertNotNull(javaClass.classLoader.getResource(TEMPLATE_TYPE_CLEANUP_MIGRATION)).readText()
        assertContains(prepareSql, "column_name = 'type'")
        assertContains(prepareSql, "ALTER COLUMN \"type\" SET DEFAULT 0")
        assertContains(cleanupSql, "ALTER COLUMN \"type\" DROP DEFAULT")
    }
}

private fun compareMigrationVersions(left: String, right: String): Int {
    val leftParts = migrationVersion(left)
    val rightParts = migrationVersion(right)
    repeat(maxOf(leftParts.size, rightParts.size)) { index ->
        val comparison = leftParts.getOrElse(index) { 0 }.compareTo(rightParts.getOrElse(index) { 0 })
        if (comparison != 0) {
            return comparison
        }
    }
    return 0
}

private fun migrationVersion(path: String): List<Long> = path.substringAfterLast('/')
    .substringBefore("__")
    .removePrefix("V")
    .split('.')
    .map(String::toLong)

private const val BOOTSTRAP_MIGRATION =
    "db/migration/V1000.313890271.999999__bootstrap_user_message_for_legacy_migrations.sql"
private const val LEGACY_MIGRATION = "db/migration/V1000.313890272__model_jimmer_generated.sql"
private const val TEMPLATE_BOOTSTRAP_MIGRATION =
    "db/migration/V1000.313890272.20260715100000__bootstrap_notify_template_for_legacy_migrations.sql"
private const val TEMPLATE_NORMALIZATION_MIGRATION =
    "db/migration/V1000.313890272.20260715120212__model_jimmer_generated.sql"
private const val TEMPLATE_TYPE_PREPARE_MIGRATION =
    "db/migration/V20260715_191400__prepare_notify_template_type_default.sql"
private const val TEMPLATE_TYPE_CLEANUP_MIGRATION =
    "db/migration/V20260715_191600__remove_notify_template_type_default.sql"
private val LEGACY_COLUMNS = listOf(
    "content",
    "read_status",
    "source_id",
    "source_name",
    "source_type",
    "time_text",
    "title",
)
private val TEMPLATE_LEGACY_COLUMNS = listOf("code", "content", "name", "nickname", "remark", "type")
