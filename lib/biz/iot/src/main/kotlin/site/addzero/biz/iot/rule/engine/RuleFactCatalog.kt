package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single

/**
 * 合并各业务域注册的事实、来源和动作，不通过反射扫描数据库实体。
 *
 * 内核提供通用来源和通用动作；行业字段由 [RuleFactProvider] 提供，
 * 编码冲突时直接报错，不允许后注册者静默覆盖。
 */
@Single
class RuleFactCatalog(
    providers: List<RuleFactProvider> = emptyList(),
) {
    val snapshot: RuleFactCatalogView = merge(providers)

    fun requireFact(code: String): RuleFactDefinition = factsByCode[code]
        ?: throw IllegalArgumentException("未知事实字段：$code")

    fun requireSource(code: String): RuleFactSourceDefinition = sourcesByCode[code]
        ?: throw IllegalArgumentException("未知事实来源：$code")

    private val factsByCode = snapshot.facts.associateBy { it.code }
    private val sourcesByCode = snapshot.sources.associateBy { it.code }

    private fun merge(providers: List<RuleFactProvider>): RuleFactCatalogView {
        val registeredSources = COMMON_SOURCES + providers.flatMap { it.sources() }
        val registeredFacts = COMMON_FACTS + providers.flatMap { it.facts() }
        val duplicateSources = registeredSources.groupBy { it.code }.filterValues { it.size > 1 }.keys
        val duplicateFacts = registeredFacts.groupBy { it.code }.filterValues { it.size > 1 }.keys
        check(duplicateSources.isEmpty()) { "事实来源编码重复：${duplicateSources.joinToString()}" }
        check(duplicateFacts.isEmpty()) { "事实字段编码重复：${duplicateFacts.joinToString()}" }
        val actions = (ACTIONS + providers.flatMap { it.actions() }).distinctBy { it.type }
        return RuleFactCatalogView(sources = registeredSources, facts = registeredFacts, actions = actions)
    }

    companion object {
        const val DEVICE = "device"
        const val PRODUCT = "product"
        const val POWER_NODE = "power.lowVoltageNode"
        const val PRODUCTION_DEVICES = "lowVoltage.productionDevices"

        private val COMMON_SOURCES = listOf(
            RuleFactSourceDefinition(
                code = DEVICE,
                name = "设备",
                description = "单台设备及其装配、分类和产品事实。",
                rootFact = DEVICE,
                itemFactType = DEVICE,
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
        )

        private val ACTIONS = listOf(
            RuleActionDefinition(
                RuleActionType.CREATE_ALARM, "创建告警", "在当前触发周期内创建唯一故障告警。",
                highRisk = false, supportsRepeat = false,
                parameterSchema = mapOf("level" to "告警等级", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.SHOW_POPUP, "弹窗提醒", "向指定接收人展示可重复的规则提醒。",
                highRisk = false, supportsRepeat = true,
                parameterSchema = mapOf("alarmRef" to "关联告警结果", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.CREATE_WORK_ORDER, "创建工单", "在当前触发周期内创建唯一工单。",
                highRisk = false, supportsRepeat = false,
                parameterSchema = mapOf("type" to "工单类型", "titleTemplate" to "标题模板"),
            ),
            RuleActionDefinition(
                RuleActionType.SEND_NOTIFICATION, "发送通知", "发送站内、短信或邮件通知。",
                highRisk = false, supportsRepeat = true,
                parameterSchema = mapOf("channel" to "通知渠道", "messageTemplate" to "消息模板"),
            ),
            RuleActionDefinition(
                RuleActionType.DEVICE_ACTION, "设备动作", "调用受控设备动作。",
                highRisk = true, supportsRepeat = false,
                parameterSchema = mapOf("deviceRef" to "目标设备", "action" to "动作标识", "params" to "动作参数"),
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
