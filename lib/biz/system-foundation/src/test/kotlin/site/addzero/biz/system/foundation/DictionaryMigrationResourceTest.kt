package site.addzero.biz.system.foundation

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull

class DictionaryMigrationResourceTest {
    @Test
    fun `legacy dictionary soft delete column is scoped to seed migration window`() {
        val restore = assertNotNull(javaClass.classLoader.getResource(RESTORE_MIGRATION)).readText()
        val remove = assertNotNull(javaClass.classLoader.getResource(REMOVE_MIGRATION)).readText()

        assertContains(restore, "ADD COLUMN IF NOT EXISTS \"deleted_time\" TIMESTAMP")
        assertContains(remove, "DROP COLUMN IF EXISTS \"deleted_time\"")
    }
}

private const val RESTORE_MIGRATION =
    "db/migration/V20260702_114000__restore_legacy_dict_deleted_time.sql"
private const val REMOVE_MIGRATION =
    "db/migration/V20260728_145000__remove_legacy_dict_deleted_time.sql"
