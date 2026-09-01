package site.addzero.biz.system.agent.configuration

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class AgentStorageMetadataMigrationTest {
    @Test
    fun `Agent storage entities are generated in feature packages`() {
        val sql = Path.of(ENTITY_MIGRATION_PATH).readText()

        assertContains(sql, "'agentConversation'")
        assertContains(sql, "'site.addzero.biz.system.agent.conversation'")
        assertContains(sql, "\"sourceMode\":\"GENERATED\"")
        assertContains(sql, "':lib:biz:system-agent'")
    }

    @Test
    fun `Agent storage routes stay internal`() {
        val sql = Path.of(ROUTE_MIGRATION_PATH).readText()

        assertContains(sql, "'/agent-internal/definition'")
        assertContains(sql, "'generateController', false")
        assertContains(sql, "'enabledOperations', '[]'::JSONB")
    }
}

private const val ENTITY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260821_181400__generate_agent_entities.sql"
private const val ROUTE_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260821_181410__internalize_agent_storage_routes.sql"
