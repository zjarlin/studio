package site.addzero.platform.lowcode

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeRuntimeContractMigrationTest {
    @Test
    fun `repairs databases that passed the original migration version`() {
        val resource = javaClass.classLoader.getResource(REPAIR_MIGRATION)
        val sql = checkNotNull(resource).readText()

        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS lowcode_runtime_contract"))
        assertTrue(sql.contains("CREATE INDEX IF NOT EXISTS idx_lowcode_runtime_contract_target_module"))
        assertTrue(sql.contains("CHECK (num_nonnulls(route_config, contract_config) = 1)"))
    }
}

private const val REPAIR_MIGRATION =
    "db/migration/V20260821_010000__ensure_lowcode_runtime_contract.sql"
