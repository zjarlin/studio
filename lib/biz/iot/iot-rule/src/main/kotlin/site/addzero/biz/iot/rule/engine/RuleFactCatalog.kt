package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory

/**
 * 合并事实来源适配器提供的目录，不通过反射扫描数据库实体。
 *
 * 内核只提供设备基础事实；扩展目录由 [RuleFactProvider] 提供，
 * 编码冲突时直接报错，不允许后注册者静默覆盖。
 *
 * [providers] 不能带默认值：Koin 编译器配置了 skipDefaultValues=true，
 * 带默认值的构造参数会被直接跳过而不做集合注入，导致所有 provider 静默消失。
 */
@Single
class RuleFactCatalog(
    private val providers: List<RuleFactProvider>,
) {
    private val logger = LoggerFactory.getLogger(javaClass)
    /**
     * 目录原先只在构造时合并一次：provider 在启动期查库失败（例如表尚未迁移）会被
     * runCatching 退化为空列表并永久固化，导致触发条件下拉始终缺少物模型属性。
     * 改为可刷新，打开规则编辑器时重取，新增物模型属性也无需重启。
     */
    @Volatile
    var snapshot: RuleFactCatalogView = merge(providers)
        private set

    @Volatile
    private var factsByCode: Map<String, RuleFactDefinition> = snapshot.facts.associateBy { it.code }

    @Volatile
    private var sourcesByCode: Map<String, RuleFactSourceDefinition> = snapshot.sources.associateBy { it.code }

    /** 重新合并所有 provider；目录较小且 provider 内部已隔离异常，重复刷新无副作用。 */
    fun refresh() {
        val next = merge(providers)
        snapshot = next
        factsByCode = next.facts.associateBy { it.code }
        sourcesByCode = next.sources.associateBy { it.code }
    }

    fun requireFact(code: String): RuleFactDefinition = factsByCode[code]
        ?: throw IllegalArgumentException("未知事实字段：$code")

    /** 供运行时取数按事实编码反查路径，不存在时返回 null，不能抛错中断求值。 */
    fun findFact(code: String): RuleFactDefinition? = factsByCode[code]

    fun requireSource(code: String): RuleFactSourceDefinition = sourcesByCode[code]
        ?: throw IllegalArgumentException("未知事实来源：$code")

    private fun merge(providers: List<RuleFactProvider>): RuleFactCatalogView {
        // 逐 provider 隔离异常：一个来源查库失败不再拖垮整个目录，并把失败显示在 /catalog 探针里。
        val contributions = providers.map { provider ->
            val sourcesResult = runCatching { provider.sources() }
            val factsResult = runCatching { provider.facts() }
            val actionsResult = runCatching { provider.actions() }
            val targetsResult = runCatching { provider.targets() }
            val failures = listOfNotNull(
                sourcesResult.exceptionOrNull(),
                factsResult.exceptionOrNull(),
                actionsResult.exceptionOrNull(),
                targetsResult.exceptionOrNull(),
            )
            failures.forEach { logger.warn("事实来源 {} 目录读取失败，已忽略失败部分", provider.domain, it) }
            ProviderContribution(
                sources = sourcesResult.getOrDefault(emptyList()),
                facts = factsResult.getOrDefault(emptyList()),
                actions = actionsResult.getOrDefault(emptyList()),
                targets = targetsResult.getOrDefault(emptyList()),
                diagnostics = RuleFactProviderDiagnostics(
                    domain = provider.domain,
                    sourceCount = sourcesResult.getOrDefault(emptyList()).size,
                    factCount = factsResult.getOrDefault(emptyList()).size,
                    actionCount = actionsResult.getOrDefault(emptyList()).size,
                    targetCount = targetsResult.getOrDefault(emptyList()).size,
                    error = failures.joinToString("; ") { it.message ?: it.javaClass.simpleName }.takeIf { it.isNotEmpty() },
                    details = runCatching { provider.diagnostics() }.getOrDefault(emptyMap()),
                ),
            )
        }
        val registeredSources = COMMON_SOURCES + contributions.flatMap { it.sources }
        val registeredFacts = COMMON_FACTS + contributions.flatMap { it.facts }
        val duplicateSources = registeredSources.groupBy { it.code }.filterValues { it.size > 1 }.keys
        val duplicateFacts = registeredFacts.groupBy { it.code }.filterValues { it.size > 1 }.keys
        check(duplicateSources.isEmpty()) { "事实来源编码重复：${duplicateSources.joinToString()}" }
        check(duplicateFacts.isEmpty()) { "事实字段编码重复：${duplicateFacts.joinToString()}" }
        val actions = (ACTIONS + contributions.flatMap { it.actions }).distinctBy { it.type }
        return RuleFactCatalogView(
            sources = registeredSources,
            facts = registeredFacts,
            actions = actions,
            targets = contributions.flatMap { it.targets },
            diagnostics = RuleCatalogDiagnostics(
                providerCount = providers.size,
                commonFactCount = COMMON_FACTS.size,
                providerFactCount = contributions.sumOf { it.facts.size },
                targetCount = contributions.sumOf { it.targets.size },
                providers = contributions.map { it.diagnostics },
            ),
            templateVariables = templateVariables(registeredFacts),
        )
    }

    private data class ProviderContribution(
        val sources: List<RuleFactSourceDefinition>,
        val facts: List<RuleFactDefinition>,
        val actions: List<RuleActionDefinition>,
        val targets: List<RuleCatalogTarget>,
        val diagnostics: RuleFactProviderDiagnostics,
    )

    /**
     * 模板变量清单，包含固定上下文字段、聚合专有字段，以及目录中注册的遥测事实编码。
     * 必须与 RuleEngineService.actionRenderContext 注入的 context 键保持一致。
     */
    private fun templateVariables(facts: List<RuleFactDefinition>): List<RuleTemplateVariableDefinition> {
        val context = listOf(
            RuleTemplateVariableDefinition("rootObjectName", "作用对象名称", "命中的设备或产品名称", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("name", "规则名称", "当前规则的名称", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("ruleCode", "规则编码", "当前规则的稳定编码", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("device.name", "设备名称", "设备展示名称", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("device.code", "设备编码", "设备稳定业务编码", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("device.status", "设备状态", "ONLINE / OFFLINE / UNKNOWN", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("device.product.name", "所属产品", "设备所属产品名称", RuleTemplateVariableScope.CONTEXT),
            RuleTemplateVariableDefinition("rootFact", "根对象类型", "device 或 product", RuleTemplateVariableScope.CONTEXT),
        )
        val dynamic = facts
            .filter { it.sourceType == RuleFactSourceType.TELEMETRY }
            .map { RuleTemplateVariableDefinition(it.code, it.name, it.description, RuleTemplateVariableScope.CONTEXT) }
        val aggregate = listOf(
            RuleTemplateVariableDefinition("matchedCount", "命中数", "聚合窗口内命中的成员数，仅聚合规则可用", RuleTemplateVariableScope.AGGREGATE),
            RuleTemplateVariableDefinition("totalCount", "总数", "聚合窗口内的成员总数，仅聚合规则可用", RuleTemplateVariableScope.AGGREGATE),
            RuleTemplateVariableDefinition("matchRatio", "命中比例", "命中数 / 总数，仅聚合规则可用", RuleTemplateVariableScope.AGGREGATE),
            RuleTemplateVariableDefinition("windowHours", "窗口小时数", "聚合窗口换算的小时数，仅聚合规则可用", RuleTemplateVariableScope.AGGREGATE),
            RuleTemplateVariableDefinition("baselineRatio", "基线比例", "历史周期命中比例，仅差值/变化率规则可用", RuleTemplateVariableScope.AGGREGATE),
            RuleTemplateVariableDefinition("baselineKind", "基线类型", "PREVIOUS_PERIOD / SAME_PERIOD_LAST_YEAR / FIXED_PERIOD", RuleTemplateVariableScope.AGGREGATE),
        )
        return context + dynamic + aggregate
    }

    companion object {
        const val DEVICE = "device"
        const val PRODUCT = "product"

        private val COMMON_SOURCES = listOf(
            RuleFactSourceDefinition(
                code = DEVICE,
                name = "设备",
                description = "单台设备及其装配、分类和产品事实。",
                rootFact = DEVICE,
                itemFactType = DEVICE,
                // 聚合取数已落地：RuleQueryService 为每个成员设备填充 items/having 统计所需事实。
                aggregateAllowed = true,
            ),
            RuleFactSourceDefinition(
                code = PRODUCT,
                name = "产品",
                description = "产品及其下设备成员；单条件表示任一成员命中，聚合表示成员比例。",
                rootFact = PRODUCT,
                itemFactType = DEVICE,
                aggregateAllowed = true,
            ),
        )

        private val COMMON_FACTS = listOf(
            RuleFactCatalogSupport.fact(
                "device.name", "设备名称", "设备展示名称。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "device.code", "设备编码", "设备稳定业务编码。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("deviceKey"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "device.status", "设备状态", "设备连接或业务状态。", RuleFactDataType.ENUM,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("status"), RuleFactCatalogSupport.ALL_COMPARISONS,
                enumValues = listOf("ONLINE", "OFFLINE", "UNKNOWN"),
            ),
            RuleFactCatalogSupport.fact(
                "device.product.name", "所属产品名称", "设备所属产品名称。", RuleFactDataType.STRING,
                RuleFactSourceType.RELATION_PROPERTY, DEVICE, listOf("product", "name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "device.product.category", "所属产品分类", "设备所属产品分类名称。", RuleFactDataType.STRING,
                RuleFactSourceType.RELATION_PROPERTY, DEVICE, listOf("product", "category", "name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "product.name", "产品名称", "产品展示名称。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, PRODUCT, listOf("product.name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "product.key", "产品编码", "产品稳定业务编码。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, PRODUCT, listOf("product.key"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "product.category", "产品分类", "产品所属分类名称。", RuleFactDataType.STRING,
                RuleFactSourceType.RELATION_PROPERTY, PRODUCT, listOf("product.category"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
        )

        private val ACTIONS = listOf(
            RuleActionDefinition(
                RuleActionType.CREATE_ALARM, "创建告警", "在当前触发周期内创建唯一故障告警。",
                highRisk = false, supportsRepeat = false,
                parameterSchema = mapOf("level" to "告警等级", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.SHOW_POPUP, "弹窗提醒（已弃用）", "已弃用：弹窗提醒由通知策略的站内信/WebSocket 渠道承载，历史规则运行时跳过。",
                highRisk = false, supportsRepeat = true,
                parameterSchema = mapOf("alarmRef" to "关联告警结果", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.CREATE_WORK_ORDER, "创建工单", "在当前触发周期内创建唯一工单。",
                highRisk = false, supportsRepeat = false,
                parameterSchema = mapOf(
                    "title" to "标题模板", "description" to "描述模板", "priority" to "优先级",
                ),
            ),
            RuleActionDefinition(
                RuleActionType.SEND_NOTIFICATION, "发送通知（已弃用）", "已弃用：发送通知由通知策略承载，历史规则运行时跳过。",
                highRisk = false, supportsRepeat = true,
                parameterSchema = mapOf("channel" to "通知渠道", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.DEVICE_ACTION, "设备动作", "经时段/在线/确认门禁后委托 SCADA 下发。",
                highRisk = true, supportsRepeat = false,
                parameterSchema = mapOf(
                    "target" to "目标设备（默认作用对象）", "command" to "动作标识（默认 WRITE_INPUT）",
                    "value" to "写入值（支持模板）", "highRisk" to "高风险需确认", "confirmed" to "已人工确认",
                    "requireOnline" to "要求设备在线", "startHour" to "生效起始小时(UTC)", "endHour" to "生效结束小时(UTC)",
                ),
            ),
        )
    }
}

/** 事实目录的公共构造工具，供内核和各业务域 provider 复用。 */
object RuleFactCatalogSupport {
    val ALL_COMPARISONS = setOf(
        RuleComparisonOperator.EQ,
        RuleComparisonOperator.NE,
        RuleComparisonOperator.GT,
        RuleComparisonOperator.GE,
        RuleComparisonOperator.LT,
        RuleComparisonOperator.LE,
        RuleComparisonOperator.IN,
        RuleComparisonOperator.NOT_IN,
        RuleComparisonOperator.CONTAINS,
        RuleComparisonOperator.NOT_CONTAINS,
        RuleComparisonOperator.IS_NULL,
        RuleComparisonOperator.IS_NOT_NULL,
    )

    val NUMBER_COMPARISONS = setOf(
        RuleComparisonOperator.EQ,
        RuleComparisonOperator.NE,
        RuleComparisonOperator.GT,
        RuleComparisonOperator.GE,
        RuleComparisonOperator.LT,
        RuleComparisonOperator.LE,
        RuleComparisonOperator.IN,
        RuleComparisonOperator.NOT_IN,
        RuleComparisonOperator.IS_NULL,
        RuleComparisonOperator.IS_NOT_NULL,
    )

    val EQUALITY_COMPARISONS = setOf(
        RuleComparisonOperator.EQ,
        RuleComparisonOperator.NE,
        RuleComparisonOperator.IN,
        RuleComparisonOperator.NOT_IN,
        RuleComparisonOperator.IS_NULL,
        RuleComparisonOperator.IS_NOT_NULL,
    )

    fun fact(
        code: String,
        name: String,
        description: String,
        dataType: RuleFactDataType,
        sourceType: RuleFactSourceType,
        rootFact: String,
        path: List<String>,
        operators: Set<RuleComparisonOperator>,
        unit: String? = null,
        aggregatable: Boolean = false,
        allowedWindows: Set<String> = emptySet(),
        enumValues: List<String> = emptyList(),
        costLevel: RuleCostLevel = RuleCostLevel.LOW,
    ) = RuleFactDefinition(
        code = code,
        name = name,
        description = description,
        dataType = dataType,
        unit = unit,
        sourceType = sourceType,
        rootFact = rootFact,
        path = path,
        operators = operators,
        aggregatable = aggregatable,
        allowedWindows = allowedWindows,
        nullable = true,
        sensitive = false,
        costLevel = costLevel,
        enumValues = enumValues,
    )
}
