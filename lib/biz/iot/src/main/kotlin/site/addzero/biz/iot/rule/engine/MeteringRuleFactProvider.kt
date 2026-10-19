package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.rule.engine.RuleFactCatalog.Companion.DEVICE

/**
 * 水电计量域事实：房屋（项目）、水电表计量值和账户余额。
 *
 * 统计口径（上月每日均值、去年同月均值）由周期对比 DSL 的 baseline 节点表达，
 * 这里只发布可被聚合的基础事实。
 */
@Single
class MeteringRuleFactProvider : RuleFactProvider {
    override val domain: String = "metering"

    override fun sources(): List<RuleFactSourceDefinition> = SOURCES

    override fun facts(): List<RuleFactDefinition> = FACTS

    private companion object {
        const val ROOM = "room"
        const val ROOM_METERS = "room.meterDevices"

        val SOURCES = listOf(
            RuleFactSourceDefinition(
                code = ROOM,
                name = "房屋",
                description = "项目下的房屋及其计量设备集合。",
                rootFact = ROOM,
                itemFactType = DEVICE,
                relationPath = listOf("project", "room.devices"),
                aggregateAllowed = true,
            ),
            RuleFactSourceDefinition(
                code = ROOM_METERS,
                name = "房屋计量设备",
                description = "房屋下参与水电统计的计量设备集合。",
                rootFact = ROOM,
                itemFactType = DEVICE,
                relationPath = listOf("room", "room.meterDevices"),
                aggregateAllowed = true,
            ),
        )

        val FACTS = listOf(
            RuleFactCatalogSupport.fact(
                "room.name", "房屋名称", "房屋展示名称。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, ROOM, listOf("name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "room.projectName", "所属项目名称", "房屋所属项目名称。", RuleFactDataType.STRING,
                RuleFactSourceType.RELATION_PROPERTY, ROOM, listOf("project", "name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "meter.electricityUsage", "用电量", "计量设备统计窗口内的用电量，单位 kWh。", RuleFactDataType.NUMBER,
                RuleFactSourceType.AGGREGATE_METRIC, DEVICE, listOf("meter", "electricityUsage"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "kWh", aggregatable = true, allowedWindows = setOf("P1D", "P1M", "P1Y"), costLevel = RuleCostLevel.MEDIUM,
            ),
            RuleFactCatalogSupport.fact(
                "meter.waterUsage", "用水量", "计量设备统计窗口内的用水量，单位 m³。", RuleFactDataType.NUMBER,
                RuleFactSourceType.AGGREGATE_METRIC, DEVICE, listOf("meter", "waterUsage"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "m³", aggregatable = true, allowedWindows = setOf("P1D", "P1M", "P1Y"), costLevel = RuleCostLevel.MEDIUM,
            ),
            RuleFactCatalogSupport.fact(
                "account.balance", "账户余额", "该用户水电账户余额，单位元。", RuleFactDataType.NUMBER,
                RuleFactSourceType.EXTERNAL_SERVICE, DEVICE, listOf("account", "balance"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "元", costLevel = RuleCostLevel.MEDIUM,
            ),
        )
    }
}
