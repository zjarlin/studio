package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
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
    // 非告警动作的落点；未装配时明确标记 PLANNED，不静默丢弃。
    private val actionSink: RuleActionSink? = null,
    // 设备动作必须走宿主网关（委托 ScadaActionService）；未装配时禁止直连设备。
    private val deviceActions: RuleDeviceActionGateway? = null,
) {
    private val ids = SnowflakeIdGenerator()
    private val logger = LoggerFactory.getLogger(javaClass)

    /** 每次取目录都重新合并动态 provider，使新增物模型属性无需重启即可出现在下拉。 */
    fun catalog(): RuleFactCatalogView {
        // 刷新失败时退回上一次成功快照，保证规则编辑器仍可打开；失败必须留痕。
        runCatching { catalog.refresh() }.onFailure { logger.warn("规则事实目录刷新失败，继续使用上次快照", it) }
        return catalog.snapshot
    }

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

    suspend fun run(versionId: String, from: Instant? = null, to: Instant? = null, triggerMode: RuleTriggerMode = RuleTriggerMode.MANUAL): List<RuleExecutionView> {
        val version = store.version(versionId.toLongId())
        val compiled = compiler.compile(version.dsl)
        val end = to ?: Instant.now()
        val start = from ?: end.minusSeconds(60)
        val batch = queries.load(compiled, start, end, 10_000)
        return buildList {
            batch.contexts.forEach { context ->
                add(evaluateAndRecord(version, compiled, context, triggerMode, end))
            }
        }
    }

    internal suspend fun runPublished(version: RuleVersionView, evaluatedAt: Instant): List<RuleExecutionView> {
        val compiled = compiler.compile(version.dsl)
        val lookback = version.queryPlan.window?.duration?.let { java.time.Duration.parse(it) } ?: java.time.Duration.ofMinutes(5)
        val batch = queries.load(compiled, evaluatedAt.minus(lookback), evaluatedAt, 10_000)
        return buildList {
            batch.contexts.forEach { context ->
                add(evaluateAndRecord(version, compiled, context, RuleTriggerMode.SCHEDULE, evaluatedAt))
            }
        }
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

    private suspend fun evaluateAndRecord(
        version: RuleVersionView,
        compiled: CompiledRule,
        evaluationContext: RuleEvaluationContext,
        triggerMode: RuleTriggerMode,
        evaluatedAt: Instant,
    ): RuleExecutionView {
        val started = System.nanoTime()
        val evaluation = evaluator.evaluate(compiled, evaluationContext)
        val transition = store.updateEpisode(
            version,
            evaluation.evidence,
            evaluation.matched,
            evaluation.matchedCount,
            evaluation.totalCount,
            evaluation.metricValue,
            evaluatedAt,
        )
        val episode = transition.episode
        val actionContext = buildActionContext(version, evaluation)
        val actions = if (evaluation.matched) {
            executeActions(version, compiled, episode, evaluation.evidence, actionContext)
        } else {
            emptyList()
        }
        // episode 真正从 ACTIVE 翻到 RECOVERED 时才关告警；后续未命中只刷时间戳，不能重复发恢复事件。
        val recovery = if (transition.justRecovered && episode != null) {
            listOf(recoverAlarms(version, episode, evaluation.evidence, evaluatedAt))
        } else {
            emptyList()
        }
        return store.saveExecution(
            version = version,
            episode = episode,
            triggerMode = triggerMode,
            matched = evaluation.matched,
            evaluatedAt = evaluatedAt,
            durationMillis = (System.nanoTime() - started) / 1_000_000,
            evidence = evaluation.evidence,
            actionResults = actions + recovery,
        )
    }

    /**
     * 按 dependsOn 拓扑顺序执行动作。编译器已保证依赖只指向更早声明的动作，因此
     * [actionPlan] 本身即是合法拓扑序；这里仍按 id 维护已完成的动作状态，前序未成功时
     * 后续动作标记 BLOCKED 而不执行，避免"告警没建成却已经下发设备动作"这类级联副作用。
     */
    private suspend fun executeActions(
        version: RuleVersionView,
        compiled: CompiledRule,
        episode: RuleEpisodeView?,
        evidence: RuleEvidenceView,
        actionContext: Map<String, Any?>,
    ): List<RuleActionResultView> {
        if (episode == null) return emptyList()
        val results = mutableListOf<RuleActionResultView>()
        val stateById = mutableMapOf<String, String>()
        for (action in compiled.actionPlan) {
            val key = materializeIdempotency(action, episode)
            val dependency = action.dependsOn
            if (dependency != null && stateById[dependency] !in successfulActionStates) {
                val upstreamState = stateById[dependency] ?: "NOT_EXECUTED"
                val blocked = RuleActionResultView(
                    action.id, action.action, key, "BLOCKED",
                    "依赖动作 $dependency 未成功（$upstreamState），本动作未执行",
                )
                results += blocked
                stateById[action.id] = blocked.state
                continue
            }
            val result = when (action.action) {
                RuleActionType.CREATE_ALARM -> createAlarm(version, action, episode, evidence, actionContext)
                RuleActionType.SHOW_POPUP, RuleActionType.SEND_NOTIFICATION ->
                    skippedNotification(action, key)
                RuleActionType.CREATE_WORK_ORDER -> createWorkOrder(version, action, episode, evidence, actionContext, key)
                RuleActionType.DEVICE_ACTION -> executeDeviceAction(version, action, episode, evidence, actionContext, key)
            }
            results += result
            stateById[action.id] = result.state
        }
        return results
    }

    /**
     * 弹窗提醒与发送通知已弃用：收件人、渠道与模板统一由通知策略承载。
     * 历史规则仍可编译发布，但运行时不再写 iot_rule_notification，明确记 SKIPPED，
     * 避免"配置成功却永远不投递"的误导。存量 PENDING 记录由后续数据迁移任务评估处置。
     */
    private fun skippedNotification(
        action: CompiledActionPlan,
        key: String,
    ): RuleActionResultView = RuleActionResultView(
        action.id,
        action.action,
        key,
        "SKIPPED",
        "弹窗/通知动作已由通知策略承载，请在通知策略中配置接收人与渠道",
    )

    private fun createWorkOrder(
        version: RuleVersionView,
        action: CompiledActionPlan,
        episode: RuleEpisodeView,
        evidence: RuleEvidenceView,
        actionContext: Map<String, Any?>,
        key: String,
    ): RuleActionResultView {
        val sink = actionSink ?: return RuleActionResultView(action.id, action.action, key, "PLANNED", "未装配工单落点")
        val title = render(action.params["title"]?.toString() ?: "${version.name}待办", actionContext).take(255)
        // 历史 DSL 用 messageTemplate 承载工单描述，继续兼容读取。
        val descriptionTemplate = action.params["description"]?.toString()
            ?: action.params["messageTemplate"]?.toString().orEmpty()
        val description = render(descriptionTemplate, actionContext).take(2000)
        val id = sink.createWorkOrder(
            RuleWorkOrderInput(
                tenantId = database.tenantId,
                ruleCode = version.ruleCode,
                episodeId = episode.id,
                actionId = action.id,
                deviceId = evidence.rootObjectId.toLongOrNull(),
                title = title,
                description = description,
                priority = action.params["priority"]?.toString(),
            ),
        )
        return RuleActionResultView(action.id, action.action, key, "SUCCEEDED", "已创建待办工单 $id")
    }

    private suspend fun executeDeviceAction(
        version: RuleVersionView,
        action: CompiledActionPlan,
        episode: RuleEpisodeView,
        evidence: RuleEvidenceView,
        actionContext: Map<String, Any?>,
        key: String,
    ): RuleActionResultView {
        val gateway = deviceActions ?: return RuleActionResultView(
            action.id, action.action, key, "NOT_CONFIGURED", "未装配设备动作网关，未执行",
        )
        // 条件门控：动作前检查生效时段与设备状态，避免在不允许的时刻/离线设备上执行。
        if (!actionTimeAllowed(action)) {
            return RuleActionResultView(action.id, action.action, key, "GATED", "当前时段不允许执行该动作")
        }
        if (action.params["requireOnline"] == true) {
            val status = evidence.facts["device.status"]?.toString()
            if (status == "OFFLINE" || status == "UNKNOWN") {
                return RuleActionResultView(action.id, action.action, key, "GATED", "设备不在线（$status），动作未执行")
            }
        }
        val highRisk = action.params["highRisk"] as? Boolean ?: true
        val confirmed = action.params["confirmed"] as? Boolean ?: false
        if (highRisk && !confirmed) {
            return RuleActionResultView(action.id, action.action, key, "PLANNED", "高风险动作需确认后执行")
        }
        val rawValue = action.params["value"] ?: evidence.facts["value"]
        // 写入值可以是字符串模板（例如 ${device.telemetry.foo}），渲染后再下发。
        val value = if (rawValue is String) render(rawValue, actionContext) else rawValue
        val result = gateway.execute(
            RuleDeviceActionInput(
                target = action.params["target"]?.toString() ?: evidence.rootObjectId,
                action = action.params["command"]?.toString() ?: "WRITE_INPUT",
                value = value,
                highRisk = highRisk,
                confirmed = confirmed,
            ),
        )
        return RuleActionResultView(
            action.id, action.action, key,
            if (result.accepted) "SUCCEEDED" else "FAILED",
            result.message,
        )
    }

    /** 动作生效时段：startHour/endHour 为 UTC 小时（半开区间），跨零点用 startHour>endHour 表示。 */
    private fun actionTimeAllowed(action: CompiledActionPlan): Boolean {
        val start = (action.params["startHour"] as? Number)?.toInt()
        val end = (action.params["endHour"] as? Number)?.toInt()
        // 只填一端视为未配置时段，避免"填了起始小时却全天可执行"的错觉。
        if (start == null || end == null) return true
        val hour = java.time.Instant.now().atZone(java.time.ZoneOffset.UTC).hour
        return if (start <= end) hour in start until end else hour >= start || hour < end
    }

    private fun createAlarm(
        version: RuleVersionView,
        action: CompiledActionPlan,
        episode: RuleEpisodeView,
        evidence: RuleEvidenceView,
        actionContext: Map<String, Any?>,
    ): RuleActionResultView {
        val key = materializeIdempotency(action, episode)
        val existing = database.read { connection ->
            connection.rows(
                "SELECT id FROM iot_fault_alarm WHERE trigger_source=? AND rule_code=? AND device_id=? AND alarm_status='ACTIVE' AND deleted=0 LIMIT 1",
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
        val message = render(template, actionContext).take(255)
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

    /**
     * episode 从 ACTIVE 翻到 RECOVERED 时关闭同一规则+设备下仍处于 ACTIVE 的告警。
     * 反复跨越阈值只产生一条 ACTIVE 告警和一次 RECOVERED 事件；抖动抑制由
     * SCADA 变量运行时的死区回差负责，这里只负责终态闭环。
     */
    private fun recoverAlarms(
        version: RuleVersionView,
        episode: RuleEpisodeView,
        evidence: RuleEvidenceView,
        evaluatedAt: Instant,
    ): RuleActionResultView {
        val deviceId = evidence.rootObjectId.toLongOrNull()
        val key = "recovery:${episode.id}"
        val alarmIds = database.read { connection ->
            connection.rows(
                """SELECT id FROM iot_fault_alarm
                   WHERE rule_code=? AND alarm_status='ACTIVE' AND deleted=0
                     AND (CAST(? AS BIGINT) IS NULL OR device_id=CAST(? AS BIGINT))""",
                version.ruleCode,
                deviceId,
                deviceId,
            ) { it.getLong("id") }
        }
        if (alarmIds.isEmpty()) {
            return RuleActionResultView("recovery", RuleActionType.CREATE_ALARM, key, "IDEMPOTENT", "没有处于告警中的记录")
        }
        database.transaction { connection ->
            alarmIds.forEach { id ->
                connection.execute(
                    "UPDATE iot_fault_alarm SET alarm_status='RECOVERED',recover_time=?,update_time=? WHERE id=?",
                    evaluatedAt.utc(),
                    evaluatedAt.utc(),
                    id,
                )
            }
        }
        // 与创建告警一致：落库提交后再广播，订阅端按 id 查到的是最终状态。
        alarmIds.forEach { id ->
            alarmEvents?.publish(
                IotAlarmEvent(
                    id = id,
                    tenantId = database.tenantId,
                    eventType = IotAlarmEvent.RECOVERED,
                    alarmLevel = null,
                    alarmStatus = "RECOVERED",
                    alarmType = "RULE_ENGINE",
                    triggerSource = "RULE_ENGINE",
                    ruleCode = version.ruleCode,
                    ruleName = version.name,
                    deviceId = deviceId,
                    alarmContent = "规则条件已恢复：${version.name}",
                    alarmTime = evaluatedAt.utc().toString(),
                    processStatus = "PENDING",
                ),
            )
        }
        return RuleActionResultView("recovery", RuleActionType.CREATE_ALARM, key, "SUCCEEDED", "已恢复 ${alarmIds.size} 条告警")
    }

    /**
     * 构造动作模板的渲染上下文。事实目录里的设备/遥测字段直接来自 evidence.facts，
     * 这里补齐 evidence 与规则自身的上下文字段——此前 rootObjectName / name 不在 facts 中，
     * 导致默认模板输出原样占位符；单条件规则没有 matchedCount/totalCount，也在此兜底为 1/1。
     */
    private fun buildActionContext(
        version: RuleVersionView,
        evaluation: RuleEvaluationResult,
    ): Map<String, Any?> = buildMap {
        putAll(evaluation.evidence.facts)
        put("rootObjectName", evaluation.evidence.rootObjectName)
        put("rootObjectId", evaluation.evidence.rootObjectId)
        put("name", version.name)
        put("ruleCode", version.ruleCode)
        put("matchedCount", evaluation.matchedCount ?: 1L)
        put("totalCount", evaluation.totalCount ?: 1L)
    }

    private fun materializeIdempotency(action: CompiledActionPlan, episode: RuleEpisodeView): String =
        action.idempotencyKey
            .replace("{tenantId}", (database.tenantId ?: 0).toString())
            .replace("{episodeId}", episode.id)

    /** 依赖判定：SKIPPED 是弃用动作的主动跳过，视为已满足；PLANNED/GATED/FAILED/BLOCKED 都会阻断后续动作。 */
    private val successfulActionStates = setOf("SUCCEEDED", "IDEMPOTENT", "SKIPPED")

    private fun render(template: String, facts: Map<String, Any?>): String {
        var result = template
        facts.forEach { (key, value) -> result = result.replace("\${$key}", value?.toString().orEmpty()) }
        return result
    }

    private fun String.toLongId(): Long = toLongOrNull() ?: throw ValidationException("规则编号不合法")
}
