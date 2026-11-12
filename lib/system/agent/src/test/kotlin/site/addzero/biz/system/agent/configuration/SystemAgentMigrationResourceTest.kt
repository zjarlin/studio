package site.addzero.biz.system.agent.response.configuration

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SystemAgentMigrationResourceTest {
    @Test
    fun `module owns all Agent persistence tables`() {
        val sql = MIGRATIONS.joinToString("\n") { path ->
            checkNotNull(javaClass.classLoader.getResource(path)) { "Missing migration: $path" }.readText()
        }

        EXPECTED_TABLES.forEach { table ->
            assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS \"$table\""), "Missing table migration: $table")
        }
    }

    @Test
    fun `conversation CRUD contract is generated without a duplicate controller`() {
        val contract = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/R__lowcode_runtime_contract_lib_biz_system_agent.sql",
            ),
        ).readText()

        assertTrue(contract.contains("'MODEL:agentConversation'"))
        assertTrue(contract.contains("\"generateController\":false"))
        assertTrue(
            javaClass.classLoader.getResource(
                "site/addzero/biz/system/agent/generated/controller/StoredAgentConversationController.class",
            ) == null,
        )
    }

    @Test
    fun `conversation storage includes tenant scope`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260821_155000__agent_conversation_tenant_scope.sql",
            ),
        ).readText()

        assertTrue(migration.contains("ALTER TABLE \"platform_agent_conversation\""))
        assertTrue(migration.contains("ADD COLUMN IF NOT EXISTS \"tenant_id\" BIGINT"))
    }

    @Test
    fun `responses schema reconciliation restores the complete storage contract`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260821_155100__agent_responses_schema_reconciliation.sql",
            ),
        ).readText()

        assertTrue(migration.contains("ADD COLUMN IF NOT EXISTS \"external_id\" VARCHAR(128)"))
        RESPONSES_TABLES.forEach { table ->
            assertTrue(migration.contains("CREATE TABLE IF NOT EXISTS \"$table\""), "Missing table: $table")
        }
    }

    @Test
    fun `ships an editable constant completion definition`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260822_170000__constant_item_completion_agent.sql",
            ),
        ).readText()

        assertTrue(migration.contains("'constantItemCompletion'"))
        assertTrue(migration.contains("\"constant_item_completion\""))
        assertFalse(migration.contains("\${"))
        assertTrue(migration.contains("ON CONFLICT DO NOTHING"))
    }

    @Test
    fun `ships an editable metadata column completion definition`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260822_180000__metadata_column_completion_agent.sql",
            ),
        ).readText()

        assertTrue(migration.contains("'metadataColumnCompletion'"))
        assertTrue(migration.contains("\"metadata_column_completion\""))
        assertTrue(migration.contains("targetColumnKey"))
        assertFalse(migration.contains("\${"))
        assertTrue(migration.contains("ON CONFLICT DO NOTHING"))
    }

    @Test
    fun `refreshes only stale builtin agent models`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_150000__refresh_builtin_agent_models.sql",
            ),
        ).readText()

        assertTrue(migration.contains("'constantItemCompletion'"))
        assertTrue(migration.contains("'metadataColumnCompletion'"))
        assertTrue(migration.contains("SET \"model_code\" = 'gpt-5.4-mini'"))
        assertTrue(migration.contains("AND \"model_code\" = 'gpt-5-mini'"))
    }

    @Test
    fun `ships an editable page form fill definition`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260924_160000__page_form_fill_agent.sql",
            ),
        ).readText()

        assertTrue(migration.contains("'pageFormFill'"))
        assertTrue(migration.contains("\"page_form_fill\""))
        assertTrue(migration.contains("\"additionalProperties\": true"))
        assertFalse(migration.contains("\${"))
        assertTrue(migration.contains("ON CONFLICT DO NOTHING"))
    }

    @Test
    fun `ships both text to 3d generation definitions`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20261112_140000__text3d_agent_definitions.sql",
            ),
        ).readText()

        // 页面读取 /agent/definitions/{code}；缺任一条都会以 404「结构化输出配置不存在」报错。
        assertTrue(migration.contains("'scadaText3d'"))
        assertTrue(migration.contains("'scadaText3dIndustrial'"))
        assertTrue(migration.contains("\"scada_scene\""))
        assertTrue(migration.contains("\"industrial_scene\""))
        // strict 结构化输出在 Responses 上强制 additionalProperties:false + 全量 required。
        assertTrue(migration.contains("\"strict\": true"))
        assertTrue(migration.contains("\"additionalProperties\": false"))
        assertTrue(migration.contains("\"industrial-scene\""))
        assertFalse(migration.contains("\${"))
        assertTrue(migration.contains("ON CONFLICT DO NOTHING"))
    }

    @Test
    fun `custom metadata operation ignores translation fields`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_150100__clarify_metadata_custom_operation.sql",
            ),
        ).readText()

        assertTrue(migration.contains("operation.type=translate 时才读取 targetLanguage"))
        assertTrue(migration.contains("operation.type=custom 时只执行 instruction"))
        assertTrue(migration.contains("AND \"instructions\" ="))
    }

    @Test
    fun `metadata completion migrates from whole values to local edits`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_160100__localize_metadata_cell_patches.sql",
            ),
        ).readText()

        assertTrue(migration.contains("\"edits\""))
        assertTrue(migration.contains("\"match\""))
        assertTrue(migration.contains("\"replacement\""))
        assertTrue(migration.contains("禁止返回或重写整格新值"))
        assertTrue(migration.contains("? 'newValue'"))
    }

    @Test
    fun `metadata completion preserves the existing editable transport field`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_160300__preserve_metadata_agent_editable_transport.sql",
            ),
        ).readText()

        assertTrue(migration.contains("'editable=true', 'agentEditable=true'"))
        assertTrue(migration.contains("'metadataColumnCompletion'"))
    }

    @Test
    fun `metadata completion supports only structured scalar leaf pointers`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_173000__add_structured_cell_pointer_edits.sql",
            ),
        ).readText()

        assertTrue(migration.contains("\"path\""))
        assertTrue(migration.contains("RFC 6901 JSON Pointer"))
        assertTrue(migration.contains("禁止替换整个对象或集合"))
        assertTrue(migration.contains("\"required\": [\"path\", \"match\", \"replacement\"]"))
    }

    @Test
    fun `metadata completion scopes every edit to its patch row`() {
        val migration = checkNotNull(
            javaClass.classLoader.getResource(
                "db/migration/V20260824_173100__scope_metadata_edits_to_each_row.sql",
            ),
        ).readText()

        assertTrue(migration.contains("不得复制其他行片段"))
        assertTrue(migration.contains("禁止复制其他行的候选片段"))
        assertTrue(migration.contains("expectedValue 返回“说明。”"))
        assertTrue(migration.contains("properties,edits,items,properties,match,description"))
    }
}

private val MIGRATIONS = listOf(
    "db/migration/V20260807_140000__agent_definition.sql",
    "db/migration/V20260808_090000__agent_chat.sql",
    "db/migration/V20260808_120000__agent_conversation_model.sql",
    "db/migration/V20260820_122900__agent_responses.sql",
    "db/migration/V20260820_123000__agent_tool_calls.sql",
    "db/migration/V20260821_155000__agent_conversation_tenant_scope.sql",
    "db/migration/V20260821_155100__agent_responses_schema_reconciliation.sql",
)

private val EXPECTED_TABLES = setOf(
    "platform_agent_definition",
    "platform_agent_provider_settings",
    "platform_agent_conversation",
    "platform_agent_message",
    "platform_agent_conversation_item",
    "platform_agent_response",
    "platform_agent_context_snapshot",
    "platform_agent_tool_call",
)

private val RESPONSES_TABLES = setOf(
    "platform_agent_conversation_item",
    "platform_agent_response",
    "platform_agent_context_snapshot",
    "platform_agent_tool_call",
)
