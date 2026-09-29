package site.addzero.biz.site

import java.nio.file.Files
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SiteDatabaseCommentMigrationTest {
    @Test
    fun `database comments cover every metadata owned site entity and column`() {
        val sql = Files.readString(Path.of(COMMENT_MIGRATION_PATH))

        assertEquals(13, TABLE_COMMENT.findAll(sql).count())
        assertEquals(183, COLUMN_COMMENT.findAll(sql).count())
        SITE_TABLES.forEach { table ->
            assertTrue(sql.contains("COMMENT ON TABLE \"$table\" IS"), table)
        }
        assertFalse(sql.contains("ALTER TABLE"))
    }
}

private val TABLE_COMMENT = Regex("(?m)^COMMENT ON TABLE ")
private val COLUMN_COMMENT = Regex("(?m)^COMMENT ON COLUMN ")
private const val COMMENT_MIGRATION_PATH =
    "src/main/resources/db/migration/V20260819_100100__comment_corporate_site_entities.sql"
private val SITE_TABLES = setOf(
    "biz_contact_lead",
    "biz_demo_booking",
    "biz_job",
    "cms_banner",
    "cms_certificate",
    "cms_company_profile",
    "cms_history",
    "cms_industry_information",
    "cms_news",
    "cms_partner",
    "cms_product",
    "cms_site_config",
    "cms_solution",
)
