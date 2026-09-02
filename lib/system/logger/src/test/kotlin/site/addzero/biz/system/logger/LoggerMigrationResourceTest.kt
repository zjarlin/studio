package site.addzero.biz.system.logger

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class LoggerMigrationResourceTest {
    @Test
    fun `login request columns are created before the generated type migration`() {
        val repairVersion = REPAIR_MIGRATION.substringAfterLast('/').substringBefore("__").removePrefix("V")
        val typeVersion = TYPE_MIGRATION.substringAfterLast('/').substringBefore("__").removePrefix("V")
        assertTrue(compareFlywayVersions(repairVersion, typeVersion) < 0)

        val sql = assertNotNull(javaClass.classLoader.getResource(REPAIR_MIGRATION)).readText()
        assertContains(sql, "ADD COLUMN IF NOT EXISTS \"request_method\"")
        assertContains(sql, "ADD COLUMN IF NOT EXISTS \"request_url\"")
    }
}

private fun compareFlywayVersions(left: String, right: String): Int {
    val leftParts = left.split('.').map(String::toLong)
    val rightParts = right.split('.').map(String::toLong)
    repeat(maxOf(leftParts.size, rightParts.size)) { index ->
        val comparison = (leftParts.getOrElse(index) { 0 }).compareTo(rightParts.getOrElse(index) { 0 })
        if (comparison != 0) {
            return comparison
        }
    }
    return 0
}

private const val REPAIR_MIGRATION =
    "db/migration/V1000.152481621.20260720000000__ensure_login_log_request_columns.sql"
private const val TYPE_MIGRATION =
    "db/migration/V1000.152481621.20260728215719__model_jimmer_generated.sql"
