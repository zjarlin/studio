package site.addzero.biz.system.agent.tool

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class AgentToolSetMetadataMigrationTest {
    @Test
    fun `Agent 工具集合由 system agent 模块生成`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "package_name = 'site.addzero.biz.system.agent.tool'")
        assertContains(sql, "target_module = ':lib:biz:system-agent'")
        assertContains(sql, "site.addzero.biz.system.agent.tool.AgentToolPolicy")
    }

    @Test
    fun `Agent 会话服务引用 conversation 功能包实体`() {
        val sql = Path.of(CONVERSATION_MIGRATION_PATH).readText()

        assertContains(sql, "'site.addzero.biz.system.agent.conversation'")
        assertContains(sql, "site.addzero.biz.system.agent.conversation.generated.entity.StoredAgentConversation")
        assertContains(sql, "\"sourceMode\":\"GENERATED\"")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260821_180100__move_agent_tool_set_to_system_agent.sql"
private const val CONVERSATION_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260821_181400__generate_agent_entities.sql"
