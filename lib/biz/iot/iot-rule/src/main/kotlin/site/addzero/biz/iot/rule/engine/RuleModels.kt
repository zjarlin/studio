package site.addzero.biz.iot.rule.engine

import java.time.Duration
import java.time.Instant

const val RULE_DSL_VERSION = "1.0"

enum class RuleLifecycleState {
    DRAFT,
    VALIDATED,
    PUBLISHED,
    DISABLED,
    ARCHIVED,
}

enum class RuleTriggerMode {
    EVENT,
    SCHEDULE,
    MANUAL,
    BACKFILL,
}

enum class RuleFactDataType {
    STRING,
    NUMBER,
    BOOLEAN,
    DATETIME,
    ENUM,
}

enum class RuleFactSourceType {
    ENTITY_PROPERTY,
    RELATION_PROPERTY,
    TELEMETRY,
    AGGREGATE_METRIC,
    EXTERNAL_SERVICE,
}

enum class RuleCostLevel {
    LOW,
    MEDIUM,
    HIGH,
}

enum class RuleWindowType {
    CONTINUOUS,
    TUMBLING,
    SLIDING,
}

enum class RuleAggregateMetric {
    MATCHED_COUNT,
    TOTAL_COUNT,
    MATCH_RATIO,
    DELTA_ABS,
    DELTA_RATIO,
}

enum class RuleBaselineKind {
    PREVIOUS_PERIOD,
    SAME_PERIOD_LAST_YEAR,
    FIXED_PERIOD,
}

enum class RuleBaselineAggregate {
    AVG,
    SUM,
    MAX,
    MIN,
    LAST,
}

enum class RuleActionType {
    CREATE_ALARM,

    /**
     * 已弃用：弹窗提醒由通知策略的站内/WebSocket 渠道承载，不再是规则动作。
     * 保留枚举值仅为兼容历史 DSL；运行时不再投递，执行结果记 SKIPPED。
     */
    SHOW_POPUP,

    CREATE_WORK_ORDER,

    /**
     * 已弃用：发送通知由通知策略承载，不再是规则动作。
     * 保留枚举值仅为兼容历史 DSL；运行时不再投递，执行结果记 SKIPPED。
     */
    SEND_NOTIFICATION,

    DEVICE_ACTION,
}

enum class RuleRepeatNext {
    AFTER_CLOSE,
}

enum class RuleCounterScope {
    RECIPIENT,
    TERMINAL,
    PAGE,
}

enum class RuleStopReason {
    RECOVERED,
    PROCESSED,
    RULE_DISABLED,
    OBJECT_DELETED,
}

enum class RuleOnExhausted {
    WAIT_FOR_NEW_EPISODE,
}

/**
 * 作用对象：保存界面选中的产品/设备节点编号（字符串，避免前端精度丢失）。
 * 两者都为空表示全部；同时填写时取并集。节点编号由 /catalog 的 targets 提供。
 */
data class RuleScopeTargetsDsl(
    val productIds: List<String> = emptyList(),
    val deviceIds: List<String> = emptyList(),
)

data class RuleScopeDsl(
    val rootFact: String,
    val filter: RuleConditionDsl? = null,
    val filterExpression: RuleExpressionDsl? = null,
    val targets: RuleScopeTargetsDsl? = null,
)

data class RuleWhenDsl(
    val type: RuleWhenType,
    val source: String,
    val window: RuleWindowDsl? = null,
    val predicate: RuleExpressionDsl,
    val having: RuleHavingDsl? = null,
    val baseline: RuleBaselineDsl? = null,
)

data class RuleBaselineDsl(
    val kind: RuleBaselineKind,
    val offset: String? = null,
    val aggregate: RuleBaselineAggregate = RuleBaselineAggregate.AVG,
    val window: RuleWindowDsl? = null,
)

enum class RuleWhenType {
    CONDITION,
    AGGREGATE,
}

data class RuleWindowDsl(
    val type: RuleWindowType,
    val duration: String,
    val step: String? = null,
)

data class RuleHavingDsl(
    val metric: RuleAggregateMetric,
    val operator: RuleComparisonOperator,
    val value: Any,
) {
    val requiresBaseline: Boolean get() = metric == RuleAggregateMetric.DELTA_ABS || metric == RuleAggregateMetric.DELTA_RATIO
}

data class RuleConditionDsl(
    val left: String,
    val operator: RuleComparisonOperator,
    val right: Any? = null,
    val values: List<Any?> = emptyList(),
)

enum class RuleComparisonOperator {
    EQ,
    NE,
    GT,
    GE,
    LT,
    LE,
    IN,
    NOT_IN,
    CONTAINS,
    NOT_CONTAINS,
    IS_NULL,
    IS_NOT_NULL,
}

data class RuleExpressionDsl(
    val type: RuleExpressionType,
    val left: String? = null,
    val operator: RuleComparisonOperator? = null,
    val right: Any? = null,
    val values: List<Any?> = emptyList(),
    val groupOperator: RuleGroupOperator? = null,
    val children: List<RuleExpressionDsl> = emptyList(),
)

enum class RuleExpressionType {
    CONDITION,
    GROUP,
}

enum class RuleGroupOperator {
    AND,
    OR,
    NOT,
}

data class RuleActionDsl(
    val id: String,
    val action: RuleActionType,
    val dependsOn: String? = null,
    val params: Map<String, Any?> = emptyMap(),
    val repeat: RuleRepeatDsl? = null,
)

data class RuleRepeatDsl(
    val total: Int? = null,
    val next: RuleRepeatNext = RuleRepeatNext.AFTER_CLOSE,
    val delay: String,
    val counterScope: RuleCounterScope,
    val stopOn: Set<RuleStopReason>,
    val onExhausted: RuleOnExhausted = RuleOnExhausted.WAIT_FOR_NEW_EPISODE,
    val recheckBeforeDelivery: Boolean = true,
) {
    val totalOrNull: Int? get() = total
}

data class RuleDsl(
    val dslVersion: String = RULE_DSL_VERSION,
    val ruleCode: String,
    val name: String,
    val description: String? = null,
    val scope: RuleScopeDsl,
    val `when`: RuleWhenDsl,
    val then: List<RuleActionDsl>,
    val triggerModes: Set<RuleTriggerMode> = setOf(RuleTriggerMode.SCHEDULE),
    val testSamples: List<RuleTestSampleDsl> = emptyList(),
)

data class RuleDslDocument(
    val dslVersion: String = RULE_DSL_VERSION,
    val ruleCode: String,
    val name: String,
    val description: String? = null,
    val scope: RuleScopeDsl,
    val `when`: RuleWhenDsl,
    val then: List<RuleActionDsl>,
    val triggerModes: Set<RuleTriggerMode> = setOf(RuleTriggerMode.SCHEDULE),
    val testSamples: List<RuleTestSampleDsl> = emptyList(),
)

fun RuleDsl.toDocument(): RuleDslDocument = RuleDslDocument(
    dslVersion = dslVersion,
    ruleCode = ruleCode,
    name = name,
    description = description,
    scope = scope,
    `when` = `when`,
    then = then,
    triggerModes = triggerModes,
    testSamples = testSamples,
)

fun RuleDslDocument.toDsl(): RuleDsl = RuleDsl(
    dslVersion = dslVersion,
    ruleCode = ruleCode,
    name = name,
    description = description,
    scope = scope,
    `when` = `when`,
    then = then,
    triggerModes = triggerModes,
    testSamples = testSamples,
)

data class RuleTestSampleDsl(
    val name: String,
    val facts: Map<String, Any?> = emptyMap(),
    val expectedMatched: Boolean? = null,
)

data class RuleFactDefinition(
    val code: String,
    val name: String,
    val description: String,
    val dataType: RuleFactDataType,
    val unit: String? = null,
    val sourceType: RuleFactSourceType,
    val rootFact: String,
    val path: List<String> = emptyList(),
    val operators: Set<RuleComparisonOperator>,
    val aggregatable: Boolean = false,
    val allowedWindows: Set<String> = emptySet(),
    val nullable: Boolean = true,
    val sensitive: Boolean = false,
    val costLevel: RuleCostLevel = RuleCostLevel.LOW,
    val enumValues: List<String> = emptyList(),
)

/**
 * 事实来源适配器注册事实目录与动作的扩展点。
 *
 * 目录声明不等于运行时取数；扩展来源必须配套取数实现，不能依赖设备查询兜底。
 */
interface RuleFactProvider {
    val domain: String

    fun sources(): List<RuleFactSourceDefinition> = emptyList()

    fun facts(): List<RuleFactDefinition> = emptyList()

    fun actions(): List<RuleActionDefinition> = emptyList()

    /** 可选的作用对象树：产品/设备节点及其挂载的属性事实编码。 */
    fun targets(): List<RuleCatalogTarget> = emptyList()

    /** 运行时探针：暴露 provider 内部读取行数/最近错误，便于区分"未注册"与"查不到数据"。 */
    fun diagnostics(): Map<String, Any?> = emptyMap()
}

/** 规则作用对象：id 为 iot_node.id（字符串），products 与 devices 两级。 */
data class RuleCatalogTarget(
    val id: String,
    val type: String,
    val name: String,
    val parentId: String? = null,
    val properties: List<String> = emptyList(),
)

/** 单个 provider 的目录加载结果，供 /catalog 直接观察，避免异常被吞后无法定位。 */
data class RuleFactProviderDiagnostics(
    val domain: String,
    val sourceCount: Int = 0,
    val factCount: Int = 0,
    val actionCount: Int = 0,
    val targetCount: Int = 0,
    val error: String? = null,
    val details: Map<String, Any?> = emptyMap(),
)

data class RuleCatalogDiagnostics(
    val providerCount: Int = 0,
    val commonFactCount: Int = 0,
    val providerFactCount: Int = 0,
    val targetCount: Int = 0,
    val providers: List<RuleFactProviderDiagnostics> = emptyList(),
)

data class RuleFactCatalogView(
    val facts: List<RuleFactDefinition>,
    val sources: List<RuleFactSourceDefinition>,
    val actions: List<RuleActionDefinition>,
    val dslVersion: String = RULE_DSL_VERSION,
    val targets: List<RuleCatalogTarget> = emptyList(),
    val diagnostics: RuleCatalogDiagnostics = RuleCatalogDiagnostics(),
    val templateVariables: List<RuleTemplateVariableDefinition> = emptyList(),
)

/**
 * 消息模板可用占位符的声明，随 /catalog 返回给界面展示与提示。
 *
 * [code] 不含 `${}` 包裹；渲染时以 `${code}` 精确匹配。[scope] 区分通用上下文与
 * 仅聚合规则可用的变量，前端据此提示，避免用户填了永不生效的占位符。
 */
data class RuleTemplateVariableDefinition(
    val code: String,
    val label: String,
    val description: String,
    val scope: RuleTemplateVariableScope,
)

enum class RuleTemplateVariableScope {
    CONTEXT,
    AGGREGATE,
}

data class RuleFactSourceDefinition(
    val code: String,
    val name: String,
    val description: String,
    val rootFact: String,
    val itemFactType: String,
    val relationPath: List<String> = emptyList(),
    val aggregateAllowed: Boolean = false,
)

data class RuleActionDefinition(
    val type: RuleActionType,
    val name: String,
    val description: String,
    val highRisk: Boolean,
    val supportsRepeat: Boolean,
    val parameterSchema: Map<String, String>,
)

data class RuleCompileIssue(
    val severity: RuleCompileSeverity,
    val code: String,
    val message: String,
    val path: String? = null,
)

enum class RuleCompileSeverity {
    ERROR,
    WARNING,
}

data class FactQueryPlan(
    val rootFact: String,
    val fields: Set<String>,
    val relationPaths: List<List<String>>,
    val telemetryFields: Set<String>,
    val window: RuleWindowDsl? = null,
    val aggregate: RuleAggregateMetric? = null,
    val baseline: RuleBaselineDsl? = null,
    val estimatedObjects: Int = 1,
    val estimatedTelemetryPoints: Int = 0,
    val estimatedCost: RuleCostLevel = RuleCostLevel.LOW,
)

data class CompiledActionPlan(
    val id: String,
    val action: RuleActionType,
    val dependsOn: String? = null,
    val params: Map<String, Any?>,
    val repeat: RuleRepeatDsl? = null,
    val idempotencyKey: String,
)

data class CompiledRule(
    val dsl: RuleDsl,
    val queryPlan: FactQueryPlan,
    val actionPlan: List<CompiledActionPlan>,
    val issues: List<RuleCompileIssue> = emptyList(),
)

data class RuleCompileResult(
    val valid: Boolean,
    val issues: List<RuleCompileIssue>,
    val queryPlan: FactQueryPlan? = null,
    val actionPlan: List<CompiledActionPlan> = emptyList(),
    val canonicalDsl: String? = null,
)

data class RuleDraftInput(
    val dsl: RuleDsl,
    val expectedVersion: Long? = null,
)

data class RuleDraftView(
    val id: String,
    val ruleCode: String,
    val name: String,
    val description: String?,
    val status: RuleLifecycleState,
    val version: Long,
    val dsl: RuleDsl,
    val validation: RuleCompileResult?,
    val publishedVersion: Long?,
    val createTime: Instant,
    val updateTime: Instant,
)

data class RuleVersionView(
    val id: String,
    val ruleId: String,
    val version: Long,
    val ruleCode: String,
    val name: String,
    val dsl: RuleDsl,
    val queryPlan: FactQueryPlan,
    val actionPlan: List<CompiledActionPlan>,
    val publishedBy: Long?,
    val publishedAt: Instant,
)

data class RuleSimulationInput(
    val dsl: RuleDsl? = null,
    val ruleId: String? = null,
    val from: Instant,
    val to: Instant,
    val limit: Int = 1000,
)

data class RuleSimulationView(
    val evaluatedObjects: Int,
    val matchedObjects: Int,
    val matchedNames: List<String>,
    val evidence: List<RuleEvidenceView>,
    val estimatedTelemetryPoints: Int,
    val durationMillis: Long,
    val queryPlan: FactQueryPlan,
)

data class RuleEvidenceView(
    val rootObjectId: String,
    val rootObjectName: String,
    val matched: Boolean,
    val actualValue: Any? = null,
    val expectedValue: Any? = null,
    val facts: Map<String, Any?> = emptyMap(),
    val reason: String? = null,
)

data class RuleEpisodeView(
    val id: String,
    val ruleVersionId: String,
    val scopeObjectId: String,
    val scopeObjectName: String,
    val state: String,
    val startedAt: Instant,
    val lastEvaluatedAt: Instant,
    val endedAt: Instant? = null,
    val endReason: String? = null,
    val matchRatio: Double? = null,
    val matchedCount: Long? = null,
    val totalCount: Long? = null,
)

/**
 * episode 更新结果。[justRecovered] 只在本次评估确实把 ACTIVE 翻成 RECOVERED 时为真，
 * 用于驱动告警关闭；后续未命中评估只刷新 last_evaluated_at，不能重复发恢复事件。
 */
data class EpisodeTransition(
    val episode: RuleEpisodeView?,
    val justStarted: Boolean = false,
    val justRecovered: Boolean = false,
)

data class RuleExecutionView(
    val id: String,
    val ruleVersionId: String,
    val episodeId: String?,
    val triggerMode: RuleTriggerMode,
    val matched: Boolean,
    val evaluatedAt: Instant,
    val durationMillis: Long,
    val rootObjectName: String,
    val facts: Map<String, Any?>,
    val evidence: List<RuleEvidenceView>,
    val actionResults: List<RuleActionResultView>,
)

data class RuleActionResultView(
    val actionId: String,
    val action: RuleActionType,
    val idempotencyKey: String,
    val state: String,
    val message: String? = null,
)

data class RulePage<T>(
    val list: List<T>,
    val total: Long,
)

internal fun RuleWindowDsl.durationValue(): Duration = try {
    Duration.parse(duration)
} catch (_: Exception) {
    throw IllegalArgumentException("窗口时长必须是 ISO-8601 Duration，例如 PT2H")
}
