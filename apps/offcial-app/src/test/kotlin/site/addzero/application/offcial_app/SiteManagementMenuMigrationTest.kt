package site.addzero.application.offcial_app

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull

class SiteManagementMenuMigrationTest {
    @Test
    fun `site management menu uses an absolute root path`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(MIGRATION_PATH)).readText()

        assertContains(sql, "\"path\" = '/site'")
        assertContains(sql, "\"id\" = 960000")
        assertContains(sql, "\"path\" = 'site'")
    }
}

private const val MIGRATION_PATH =
    "db/migration/V20260920_130000__normalize_site_management_menu_root.sql"
