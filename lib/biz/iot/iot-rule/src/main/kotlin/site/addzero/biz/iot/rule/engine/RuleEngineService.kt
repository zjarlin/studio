package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.assembly.rows
import site.addzero.biz.iot.assembly.utc
import site.addzero.biz.iot.alarm.IotAlarmEvent
import site.addzero.biz.iot.alarm.IotAlarmEventPublisher
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import java.time.Instant

@Single
class RuleEngineService(
    private val catalog: RuleFactCatalog,
    private val compiler: RuleCompiler,
    private val queries: RuleQueryService,
    private val evaluator: RuleEvaluator,
    private val store: RuleEngineStore,
    private val database: AssemblyDatabase,
    private val context: CallContextProvider,
    // 宿主未装配 WebSocket 推送实现时为 null：告警照常落库，只是不发实时事件。
    private val alarmEvents: IotAlarmEventPublisher? = null,
) {
    private val ids = SnowflakeIdGenerator()

    fun catalog(): RuleFactCatalogView = catalog.snapshot

    fun list(keyword: String?, status: RuleLifecycleState?, pageNo: Int, pageSize: Int) =
        store.pageDefinitions(keyword, status, pageNo, pageSize)

    fun get(id: String): RuleDraftView = store.definition(id.toLongId())

    fun create(input: RuleDraftInput): RuleDraftView = store.saveDraft(input.copy(expectedVersion = null))

    fun update(id: String, input: RuleDraftInput): RuleDraftView {
        val current = store.definition(id.toLongId())
        if (current.ruleCode != input.dsl.ruleCode) throw ValidationException("规则编码发布后不可修改")
        return store.saveDraft(input)
    }

    fun delete(id: String) = store.delete(id.toLongId())

    fun validate(id: String): RuleCompileResult {
        val draft = store.definition(id.toLongId())
        val result = compiler.validate(draft.dsl)
        store.saveValidation(draft.id.toLongId(), draft.version, result)
        return result
    }

    fun validate(input: RuleDraftInput): RuleCompileResult = compiler.validate(input.dsl)

    fun simulate(input: RuleSimulationInput): RuleSimulationView {
        val dsl = input.dsl ?: input.ruleId?.let { store.definition(it.toLongId()).dsl }
            ?: throw ValidationException("模拟必须提供 DSL 或规则编号")
        val compiled = compiler.compile(dsl)
        return simulate(compiled, input.from, input.to, input.limit)
    }

    fun publish(id: String, expectedVersion: Long): RuleVersionView {
        val draft = store.definition(id.toLongId())
        if (draft.version != expectedVersion) throw ValidationException("规则草稿已更新，请重新校验")
        val result = compiler.validate(draft.dsl)
        if (!result.valid) throw ValidationException(result.issues.first().message)
        return store.publish(draft.id.toLongId(), expectedVersion, compiler.compile(draft.dsl))
    }

    fun disable(id: String): RuleDraftView = store.disable(id.toLongId())

    fun enable(id: String): RuleDraftView {
        val ruleId = id.toLongId()
        val draft = store.definition(ruleId)
        val published = store.versions(ruleId).firstOrNull { it.version == draft.publishedVersion }
            ?: throw ValidationException("规则尚未发布")
        compiler.compile(published.dsl)
        return store.enable(ruleId)
    }

    fun versions(id: String): List<RuleVersionView> = store.versions(id.toLongId())

    fun executions(id: String, limit: Int): List<RuleExecutionView> = store.executionsByRule(id.toLongId(), limit)

    fun run(versionId: String, from: Instant? = null, to: Instant? = null, triggerMode: RuleTriggerMode = RuleTriggerMode.MANUAL): List<RuleExecutionView> {
        val version = store.version(versionId.toLongId())
        val compiled = compiler.compile(version.dsl)
        val end = to ?: Instant.now()
        val start = from ?: end.minusSeconds(60)
        val batch = queries.load(compiled, start, end, 10_000)
        return batch.contexts.map { context ->
            evaluateAndRecord(version, compiled, context, triggerMode, end)
        }
    }

    internal fun runPublished(version: RuleVersionView, evaluatedAt: Instant): List<RuleExecutionView> {
        val compiled = compiler.compile(version.dsl)
        val lookback = version.queryPlan.window?.duration?.let { java.time.Duration.parse(it) } ?: java.time.Duration.ofMinutes(5)
        val batch = queries.load(compiled, evaluatedAt.minus(lookback), evaluatedAt, 10_000)
        return batch.contexts.map { context -> evaluateAndRecord(version, compiled, context, RuleTriggerMode.SCHEDULE, evaluatedAt) }
    }

    private fun simulate(compiled: CompiledRule, from: Instant, to: Instant, limit: Int): RuleSimulationView {
        val start = Instant.now()
        val batch = queries.load(compiled, from, to, limit)
        val evidence = batch.contexts.map { context -> evaluator.evaluate(compiled, context).evidence }
        val matched = evidence.filter { it.matched }
        return RuleSimulationView(
            evaluatedObjects = evidence.size,
            matchedObjects = matched.size,
            matchedNames = matched.map { it.rootObjectName }.distinct(),
            evidence = evidence,
            estimatedTelemetryPoints = batch.estimatedTelemetryPoints,
            durationMillis = java.time.Duration.between(start, Instant.now()).toMillis(),
            queryPlan = compiled.queryPlan,
        )
    }

    private fun evaluateAndRecord(
        version: RuleVersionView,
        compiled: CompiledRule,
        evaluationContext: RuleEvaluationContext,
        triggerMode: RuleTriggerMode,
        evaluatedAt: Instant,
    ): RuleExecutionView {
        val started = System.nanoTime()
        val evaluation = evaluator.evaluate(compiled, evaluationContext)
        val episode = store.updateEpisode(
            version,
            evaluation.evidence,
            evaluation.matched,
            evaluation.matchedCount,
            evaluation.totalCount,
            evaluation.metricValue,
            evaluatedAt,
        )
        val actions = if (evaluation.matched) executeActions(version, compiled, episode, evaluation.evidence) else emptyList()
        return store.saveExecution(
            version = version,
            episode = episode,
            triggerMode = triggerMode,
            matched = evaluation.matched,
            evaluatedAt = evaluatedAt,
            durationMillis = (System.nanoTime() - started) / 1_000_000,
            evidence = evaluation.evidence,
            actionResults = actions,
        )
    }

    private fun executeActions(
        version: RuleVersionView,
        compiled: CompiledRule,
        episode: RuleEpisodeView?,
        evidence: RuleEvidenceView,
    ): List<RuleActionResultView> {
        if (episode == null) return emptyList()
        return compiled.actionPlan.map { action ->
            when (action.action) {
                RuleActionType.CREATE_ALARM -> createAlarm(version, action, episode, evidence)
                else -> RuleActionResultView(
                    actionId = action.id,
                    action = action.action,
                    idempotencyKey = materializeIdempotency(action, episode),
                    state = "PLANNED",
                    message = "动作已编译并进入受控执行计划",
                )
            }
        }
    }

    private fun createAlarm(
        version: RuleVersionView,
        action: CompiledActionPlan,
        episode: RuleEpisodeView,
        evidence: RuleEvidenceView,
    ): RuleActionResultView {
        val key = materializeIdempotency(action, episode)
        val existing = database.read { connection ->
            connection.rows(
                "SELECT id FROM iot_fault_alarm WHERE trigger_source=? AND rule_code=? AND device_id=? AND deleted=0 LIMIT 1",
                key,
                version.ruleCode,
                evidence.rootObjectId.toLongOrNull(),
            ) { it.getLong(1) }.firstOrNull()
        }
        if (existing != null) {
            return RuleActionResultView(action.id, action.action, key, "IDEMPOTENT", "告警已存在")
        }
        val level = action.params["level"]?.toString() ?: "NORMAL"
        val template = action.params["messageTemplate"]?.toString() ?: "${version.name}触发"
        val message = render(template, evidence.facts).take(255)
        val alarmId = ids.generate(null)
        database.transaction { connection ->
            connection.execute(
                """INSERT INTO iot_fault_alarm(id,create_time,deleted,tenant_id,device_id,rule_code,rule_name,alarm_level,alarm_status,
                       alarm_type,trigger_source,alarm_content,alarm_time,process_status)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                alarmId,
                Instant.now().utc(),
                0,
                database.tenantId,
                evidence.rootObjectId.toLongOrNull(),
                version.ruleCode,
                version.name,
                level,
                "ACTIVE",
                "RULE_ENGINE",
                key,
                message,
                Instant.now().utc(),
                "PENDING",
            )
        }
        // 落库成功后再广播：订阅端收到事件即可按 id 查详情，不会看到半条记录。
        val alarmTime = Instant.now().utc().toString()
        alarmEvents?.publish(
            IotAlarmEvent(
                id = alarmId,
                tenantId = database.tenantId,
                eventType = IotAlarmEvent.CREATED,
                alarmLevel = level,
                alarmStatus = "ACTIVE",
                alarmType = "RULE_ENGINE",
                triggerSource = "RULE_ENGINE",
                ruleCode = version.ruleCode,
                ruleName = version.name,
                deviceId = evidence.rootObjectId.toLongOrNull(),
                alarmContent = message,
                alarmTime = alarmTime,
                processStatus = "PENDING",
            ),
        )
        return RuleActionResultView(action.id, action.action, key, "SUCCEEDED", "已创建告警 $alarmId")
    }

    private fun materializeIdempotency(action: CompiledActionPlan, episode: RuleEpisodeView): String =
        action.idempotencyKey
            .replace("{tenantId}", (database.tenantId ?: 0).toString())
            .replace("{episodeId}", episode.id)

    private fun render(template: String, facts: Map<String, Any?>): String {
        var result = template
        facts.forEach { (key, value) -> result = result.replace("\${$key}", value?.toString().orEmpty()) }
        return result
    }

    private fun String.toLongId(): Long = toLongOrNull() ?: throw ValidationException("规则编号不合法")
}
