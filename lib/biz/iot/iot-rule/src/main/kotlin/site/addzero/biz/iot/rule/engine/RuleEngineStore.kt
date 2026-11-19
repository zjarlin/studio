package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.assembly.instant
import site.addzero.biz.iot.assembly.jsonParameter
import site.addzero.biz.iot.assembly.nullableLong
import site.addzero.biz.iot.assembly.rows
import site.addzero.biz.iot.assembly.utc
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import java.sql.ResultSet
import java.time.Instant

@Single
class RuleEngineStore(
    private val database: AssemblyDatabase,
    private val context: CallContextProvider,
) {
    private val ids = SnowflakeIdGenerator()

    fun pageDefinitions(keyword: String?, status: RuleLifecycleState?, pageNo: Int, pageSize: Int): RulePage<RuleDraftView> {
        require(pageNo in 1..100_000 && pageSize in 1..100) { "分页参数无效" }
        val normalized = keyword?.trim()?.takeIf(String::isNotEmpty)
        return database.read { connection ->
            val where = buildString {
                append(" WHERE deleted=0 AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)")
                if (normalized != null) append(" AND (rule_code LIKE ? OR name LIKE ?)")
                if (status != null) append(" AND status=?")
            }
            val params = buildList<Any?> {
                add(database.tenantId)
                if (normalized != null) {
                    add("%$normalized%")
                    add("%$normalized%")
                }
                if (status != null) add(status.name)
            }
            val total = connection.rows("SELECT count(*) FROM iot_rule_definition$where", *params.toTypedArray()) { it.getLong(1) }.single()
            val pageParams = params + listOf(pageSize, (pageNo - 1) * pageSize)
            val list = connection.rows(
                "SELECT * FROM iot_rule_definition$where ORDER BY update_time DESC,id DESC LIMIT ? OFFSET ?",
                *pageParams.toTypedArray(),
                map = ::definition,
            )
            RulePage(list, total)
        }
    }

    fun definition(id: Long): RuleDraftView = database.read { connection -> findDefinition(connection, id) }

    fun saveDraft(input: RuleDraftInput): RuleDraftView = database.transaction { connection ->
        val now = Instant.now()
        val existing = connection.rows(
            "SELECT * FROM iot_rule_definition WHERE rule_code=? AND deleted=0 AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            input.dsl.ruleCode,
            database.tenantId,
            map = ::definitionRow,
        ).singleOrNull()
        val actor = context.current.userId
        if (existing == null) {
            if (input.expectedVersion != null) throw ValidationException("规则草稿不存在")
            val id = ids.generate(null)
            connection.execute(
                """INSERT INTO iot_rule_definition(id,rule_code,name,description,status,draft_version,draft_dsl,tenant_id,creator,updater,create_time,update_time)
                   VALUES(?,?,?,?,?,?,${connection.jsonParameter},?,?,?,?,?)""",
                id,
                input.dsl.ruleCode,
                input.dsl.name,
                input.dsl.description,
                RuleLifecycleState.DRAFT.name,
                1L,
                database.mapper.writeValueAsString(input.dsl),
                database.tenantId,
                actor,
                actor,
                now.utc(),
                now.utc(),
            )
        } else {
            if (input.expectedVersion == null || input.expectedVersion != existing.draftVersion) {
                throw ValidationException("规则草稿已被其他操作修改，请刷新后重试")
            }
            val nextVersion = existing.draftVersion + 1
            val updated = connection.execute(
                """UPDATE iot_rule_definition SET name=?,description=?,status=?,draft_version=?,draft_dsl=${connection.jsonParameter},
                   validation=NULL,updater=?,update_time=? WHERE id=? AND draft_version=? AND deleted=0""",
                input.dsl.name,
                input.dsl.description,
                RuleLifecycleState.DRAFT.name,
                nextVersion,
                database.mapper.writeValueAsString(input.dsl),
                actor,
                now.utc(),
                existing.id,
                existing.draftVersion,
            )
            if (updated != 1) throw ValidationException("规则草稿已被其他操作修改，请刷新后重试")
        }
        val saved = connection.rows(
            "SELECT * FROM iot_rule_definition WHERE rule_code=? AND deleted=0 AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            input.dsl.ruleCode,
            database.tenantId,
            map = ::definition,
        ).single()
        saved
    }

    fun saveValidation(id: Long, version: Long, result: RuleCompileResult): RuleDraftView = database.transaction { connection ->
        val current = findDefinition(connection, id)
        if (current.version != version) throw ValidationException("规则草稿已更新，请重新校验")
        connection.execute(
            """UPDATE iot_rule_definition SET status=?,validation=${connection.jsonParameter},updater=?,update_time=? WHERE id=?""",
            if (result.valid) RuleLifecycleState.VALIDATED.name else RuleLifecycleState.DRAFT.name,
            database.mapper.writeValueAsString(result),
            context.current.userId,
            Instant.now().utc(),
            id,
        )
        findDefinition(connection, id)
    }

    fun publish(id: Long, expectedVersion: Long, compiled: CompiledRule): RuleVersionView = database.transaction { connection ->
        val draft = findDefinitionRow(connection, id)
        if (draft.draftVersion != expectedVersion) throw ValidationException("规则草稿已更新，请重新校验后发布")
        val nextVersion = (connection.rows(
            "SELECT COALESCE(MAX(version),0)+1 FROM iot_rule_version WHERE rule_id=?",
            id,
        ) { it.getLong(1) }.single())
        val versionId = ids.generate(null)
        val now = Instant.now()
        connection.execute(
            """INSERT INTO iot_rule_version(id,rule_id,version,rule_code,name,dsl,compiled,published_by,published_at,tenant_id)
               VALUES(?,?,?,?,?,${connection.jsonParameter},${connection.jsonParameter},?,?,?)""",
            versionId,
            id,
            nextVersion,
            compiled.dsl.ruleCode,
            compiled.dsl.name,
            database.mapper.writeValueAsString(compiled.dsl),
            database.mapper.writeValueAsString(compiled),
            context.current.userId,
            now.utc(),
            database.tenantId,
        )
        connection.execute(
            """UPDATE iot_rule_definition SET status=?,published_version=?,validation=${connection.jsonParameter},updater=?,update_time=? WHERE id=?""",
            RuleLifecycleState.PUBLISHED.name,
            nextVersion,
            database.mapper.writeValueAsString(RuleCompileResult(true, compiled.issues, compiled.queryPlan, compiled.actionPlan, database.mapper.writeValueAsString(compiled.dsl))),
            context.current.userId,
            now.utc(),
            id,
        )
        connection.rows("SELECT * FROM iot_rule_version WHERE id=?", versionId, map = ::version).single()
    }

    fun disable(id: Long): RuleDraftView = updateStatus(id, RuleLifecycleState.DISABLED)

    fun enable(id: Long): RuleDraftView = database.transaction { connection ->
        val draft = findDefinitionRow(connection, id)
        if (draft.publishedVersion == null) throw ValidationException("规则尚未发布")
        connection.execute(
            "UPDATE iot_rule_definition SET status=?,updater=?,update_time=? WHERE id=?",
            RuleLifecycleState.PUBLISHED.name,
            context.current.userId,
            Instant.now().utc(),
            id,
        )
        findDefinition(connection, id)
    }

    fun delete(id: Long) = database.transaction { connection ->
        val updated = connection.execute(
            "UPDATE iot_rule_definition SET deleted=1,status=?,updater=?,update_time=? WHERE id=? AND deleted=0",
            RuleLifecycleState.ARCHIVED.name,
            context.current.userId,
            Instant.now().utc(),
            id,
        )
        check(updated == 1) { "规则不存在" }
    }

    fun version(id: Long): RuleVersionView = database.read { connection ->
        connection.rows("SELECT * FROM iot_rule_version WHERE id=? AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            id, database.tenantId, map = ::version).singleOrNull() ?: throw ValidationException("规则版本不存在")
    }

    fun versions(ruleId: Long): List<RuleVersionView> = database.read { connection ->
        connection.rows("SELECT * FROM iot_rule_version WHERE rule_id=? ORDER BY version DESC", ruleId, map = ::version)
    }

    fun activeVersions(): List<RuleVersionView> = database.read { connection ->
        connection.rows("""
            SELECT v.* FROM iot_rule_version v
            JOIN iot_rule_definition d ON d.id=v.rule_id
            WHERE d.deleted=0 AND d.status=? AND d.published_version=v.version
              AND (v.tenant_id IS NULL OR v.tenant_id IS NOT DISTINCT FROM ?)
            ORDER BY v.id
        """, RuleLifecycleState.PUBLISHED.name, database.tenantId, map = ::version)
    }

    /**
     * 查出所有存在已发布版本的租户（含 null 表示的平台级）。
     * 定时任务在调度线程运行、没有 HTTP 请求上下文，必须逐租户建立上下文后调用 activeVersions，
     * 否则 database.tenantId 恒为 null，带 tenant_id 的规则会被过滤掉而永远不执行。
     */
    fun activeTenantIds(): List<Long?> = database.read { connection ->
        connection.rows("""
            SELECT DISTINCT v.tenant_id AS tenant_id
            FROM iot_rule_version v
            JOIN iot_rule_definition d ON d.id=v.rule_id
            WHERE d.deleted=0 AND d.status=? AND d.published_version=v.version
        """, RuleLifecycleState.PUBLISHED.name) { it.nullableLong("tenant_id") }
    }

    fun saveExecution(
        version: RuleVersionView,
        episode: RuleEpisodeView?,
        triggerMode: RuleTriggerMode,
        matched: Boolean,
        evaluatedAt: Instant,
        durationMillis: Long,
        evidence: RuleEvidenceView,
        actionResults: List<RuleActionResultView>,
    ): RuleExecutionView = database.transaction { connection ->
        val id = ids.generate(null)
        val rootId = episode?.scopeObjectId ?: evidence.rootObjectId
        val rootName = episode?.scopeObjectName ?: evidence.rootObjectName
        connection.execute(
            """INSERT INTO iot_rule_execution(id,rule_version_id,episode_id,trigger_mode,matched,evaluated_at,duration_millis,root_object_id,root_object_name,
                   facts,evidence,action_results,tenant_id)
               VALUES(?,?,?,?,?,?,?,?,?,${connection.jsonParameter},${connection.jsonParameter},${connection.jsonParameter},?)""",
            id,
            version.id.toLong(),
            episode?.id?.toLong(),
            triggerMode.name,
            matched,
            evaluatedAt.utc(),
            durationMillis,
            rootId,
            rootName,
            database.mapper.writeValueAsString(evidence.facts),
            database.mapper.writeValueAsString(evidence),
            database.mapper.writeValueAsString(actionResults),
            database.tenantId,
        )
        RuleExecutionView(
            id = id.toString(),
            ruleVersionId = version.id,
            episodeId = episode?.id,
            triggerMode = triggerMode,
            matched = matched,
            evaluatedAt = evaluatedAt,
            durationMillis = durationMillis,
            rootObjectName = rootName,
            facts = evidence.facts,
            evidence = listOf(evidence),
            actionResults = actionResults,
        )
    }

    fun updateEpisode(
        version: RuleVersionView,
        evidence: RuleEvidenceView,
        matched: Boolean,
        matchedCount: Long?,
        totalCount: Long?,
        metricValue: Double?,
        evaluatedAt: Instant,
    ): EpisodeTransition = database.transaction { connection ->
        val existing = connection.rows(
            "SELECT * FROM iot_rule_episode WHERE rule_version_id=? AND scope_object_id=? ORDER BY id DESC LIMIT 1",
            version.id.toLong(),
            evidence.rootObjectId,
            map = ::episode,
        ).singleOrNull()
        if (matched && existing?.state != "ACTIVE") {
            val id = ids.generate(null)
            connection.execute(
                """INSERT INTO iot_rule_episode(id,rule_version_id,scope_object_id,scope_object_name,state,started_at,last_evaluated_at,
                       match_ratio,matched_count,total_count,tenant_id)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                id,
                version.id.toLong(),
                evidence.rootObjectId,
                evidence.rootObjectName,
                "ACTIVE",
                evaluatedAt.utc(),
                evaluatedAt.utc(),
                (evidence.facts["matchRatio"] as? Number)?.toDouble() ?: metricValue,
                matchedCount,
                totalCount,
                database.tenantId,
            )
            EpisodeTransition(connection.rows("SELECT * FROM iot_rule_episode WHERE id=?", id, map = ::episode).single(), justStarted = true)
        } else if (!matched && existing?.state == "ACTIVE") {
            connection.execute(
                """UPDATE iot_rule_episode SET state='RECOVERED',last_evaluated_at=?,ended_at=?,end_reason=?,
                   match_ratio=?,matched_count=?,total_count=? WHERE id=?""",
                evaluatedAt.utc(),
                evaluatedAt.utc(),
                "RECOVERED",
                evidence.facts["matchRatio"] ?: metricValue,
                matchedCount,
                totalCount,
                existing.id.toLong(),
            )
            EpisodeTransition(
                connection.rows("SELECT * FROM iot_rule_episode WHERE id=?", existing.id.toLong(), map = ::episode).single(),
                justRecovered = true,
            )
        } else if (existing != null) {
            connection.execute(
                """UPDATE iot_rule_episode SET scope_object_name=?,last_evaluated_at=?,match_ratio=?,matched_count=?,total_count=? WHERE id=?""",
                evidence.rootObjectName,
                evaluatedAt.utc(),
                evidence.facts["matchRatio"] ?: metricValue,
                matchedCount,
                totalCount,
                existing.id.toLong(),
            )
            EpisodeTransition(connection.rows("SELECT * FROM iot_rule_episode WHERE id=?", existing.id.toLong(), map = ::episode).single())
        } else {
            EpisodeTransition(null)
        }
    }

    fun executions(versionId: Long, limit: Int = 100): List<RuleExecutionView> = database.read { connection ->
        require(limit in 1..500) { "查询条数须为 1 至 500" }
        connection.rows(
            "SELECT * FROM iot_rule_execution WHERE rule_version_id=? ORDER BY evaluated_at DESC LIMIT ?",
            versionId,
            limit,
            map = ::execution,
        )
    }

    fun executionsByRule(ruleId: Long, limit: Int = 100): List<RuleExecutionView> = database.read { connection ->
        require(limit in 1..500) { "查询条数须为 1 至 500" }
        connection.rows("""
            SELECT e.* FROM iot_rule_execution e JOIN iot_rule_version v ON v.id=e.rule_version_id
            WHERE v.rule_id=? ORDER BY e.evaluated_at DESC LIMIT ?
        """, ruleId, limit, map = ::execution)
    }

    private fun updateStatus(id: Long, status: RuleLifecycleState): RuleDraftView = database.transaction { connection ->
        connection.execute(
            "UPDATE iot_rule_definition SET status=?,updater=?,update_time=? WHERE id=? AND deleted=0",
            status.name,
            context.current.userId,
            Instant.now().utc(),
            id,
        )
        findDefinition(connection, id)
    }

    private fun findDefinition(connection: java.sql.Connection, id: Long): RuleDraftView =
        connection.rows("SELECT * FROM iot_rule_definition WHERE id=? AND deleted=0 AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            id, database.tenantId, map = ::definition).singleOrNull() ?: throw ValidationException("规则不存在")

    private fun findDefinitionRow(connection: java.sql.Connection, id: Long) = connection.rows(
        "SELECT * FROM iot_rule_definition WHERE id=? AND deleted=0 AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
        id, database.tenantId, map = ::definitionRow,
    ).singleOrNull() ?: throw ValidationException("规则不存在")

    private fun definition(row: ResultSet): RuleDraftView {
        val stored = definitionRow(row)
        return RuleDraftView(
            id = stored.id.toString(),
            ruleCode = stored.ruleCode,
            name = stored.name,
            description = stored.description,
            status = stored.status,
            version = stored.draftVersion,
            dsl = database.mapper.readValue(stored.draftDsl, RuleDsl::class.java),
            validation = stored.validation?.let { database.mapper.readValue(it, RuleCompileResult::class.java) },
            publishedVersion = stored.publishedVersion,
            createTime = stored.createTime,
            updateTime = stored.updateTime,
        )
    }

    private fun definitionRow(row: ResultSet) = StoredDefinition(
        id = row.getLong("id"),
        ruleCode = row.getString("rule_code"),
        name = row.getString("name"),
        description = row.getString("description"),
        status = RuleLifecycleState.valueOf(row.getString("status")),
        draftVersion = row.getLong("draft_version"),
        draftDsl = row.getString("draft_dsl"),
        validation = row.getString("validation"),
        publishedVersion = row.nullableLong("published_version"),
        createTime = requireNotNull(row.instant("create_time")),
        updateTime = requireNotNull(row.instant("update_time")),
    )

    private fun version(row: ResultSet): RuleVersionView {
        val compiled = database.mapper.readValue(row.getString("compiled"), CompiledRule::class.java)
        return RuleVersionView(
            id = row.getLong("id").toString(),
            ruleId = row.getLong("rule_id").toString(),
            version = row.getLong("version"),
            ruleCode = row.getString("rule_code"),
            name = row.getString("name"),
            dsl = database.mapper.readValue(row.getString("dsl"), RuleDsl::class.java),
            queryPlan = compiled.queryPlan,
            actionPlan = compiled.actionPlan,
            publishedBy = row.nullableLong("published_by"),
            publishedAt = requireNotNull(row.instant("published_at")),
        )
    }

    private fun episode(row: ResultSet) = RuleEpisodeView(
        id = row.getLong("id").toString(),
        ruleVersionId = row.getLong("rule_version_id").toString(),
        scopeObjectId = row.getString("scope_object_id"),
        scopeObjectName = row.getString("scope_object_name"),
        state = row.getString("state"),
        startedAt = requireNotNull(row.instant("started_at")),
        lastEvaluatedAt = requireNotNull(row.instant("last_evaluated_at")),
        endedAt = row.instant("ended_at"),
        endReason = row.getString("end_reason"),
        matchRatio = row.objectOrNull("match_ratio")?.let { (it as Number).toDouble() },
        matchedCount = row.nullableLong("matched_count"),
        totalCount = row.nullableLong("total_count"),
    )

    private fun execution(row: ResultSet): RuleExecutionView {
        @Suppress("UNCHECKED_CAST")
        val facts = database.mapper.readValue(row.getString("facts"), Map::class.java) as Map<String, Any?>
        val evidence = (database.mapper.readValue(row.getString("evidence"), RuleEvidenceView::class.java))
        val actions = database.mapper.readValue(row.getString("action_results"), List::class.java)
            .map { database.mapper.convertValue(it, RuleActionResultView::class.java) }
        return RuleExecutionView(
            id = row.getLong("id").toString(),
            ruleVersionId = row.getLong("rule_version_id").toString(),
            episodeId = row.nullableLong("episode_id")?.toString(),
            triggerMode = RuleTriggerMode.valueOf(row.getString("trigger_mode")),
            matched = row.getBoolean("matched"),
            evaluatedAt = requireNotNull(row.instant("evaluated_at")),
            durationMillis = row.getLong("duration_millis"),
            rootObjectName = row.getString("root_object_name"),
            facts = facts,
            evidence = listOf(evidence),
            actionResults = actions,
        )
    }

    private fun ResultSet.objectOrNull(column: String): Any? {
        val value = getObject(column)
        return if (wasNull()) null else value
    }

    private data class StoredDefinition(
        val id: Long,
        val ruleCode: String,
        val name: String,
        val description: String?,
        val status: RuleLifecycleState,
        val draftVersion: Long,
        val draftDsl: String,
        val validation: String?,
        val publishedVersion: Long?,
        val createTime: Instant,
        val updateTime: Instant,
    )
}
