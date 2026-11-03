package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.rule.engine.RuleFactCatalog.Companion.DEVICE
import site.addzero.biz.iot.rule.engine.RuleFactCatalog.Companion.POWER_NODE
import site.addzero.biz.iot.rule.engine.RuleFactCatalog.Companion.PRODUCTION_DEVICES

/** 电力调度域事实：设备电流、低压受总和拓扑限值。 */
@Single
class PowerRuleFactProvider : RuleFactProvider {
    override val domain: String = "power"

    override fun sources(): List<RuleFactSourceDefinition> = SOURCES

    override fun facts(): List<RuleFactDefinition> = FACTS

    private companion object {
        val SOURCES = listOf(
            RuleFactSourceDefinition(
                code = POWER_NODE,
                name = "低压受总",
                description = "低压受总节点及其末端生产设备。",
                rootFact = POWER_NODE,
                itemFactType = DEVICE,
                relationPath = listOf("topology.enabled", "topology.devices"),
                aggregateAllowed = true,
            ),
            RuleFactSourceDefinition(
                code = PRODUCTION_DEVICES,
                name = "低压受总末端生产设备",
                description = "按设备拓扑关系查询的低压受总下游生产设备集合。",
                rootFact = POWER_NODE,
                itemFactType = DEVICE,
                relationPath = listOf("power.lowVoltageNode", "topology.productionDevices"),
                aggregateAllowed = true,
            ),
        )

        val FACTS = listOf(
            RuleFactCatalogSupport.fact(
                "device.nodeType", "设备节点类型", "设备在供电拓扑中的节点类型。", RuleFactDataType.ENUM,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("nodeType"), RuleFactCatalogSupport.ALL_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "device.ratedCurrent", "设备额定电流", "设备额定电流，单位 A。", RuleFactDataType.NUMBER,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("ratedCurrent"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "A", aggregatable = false,
            ),
            RuleFactCatalogSupport.fact(
                "device.topologyLimitCurrent", "设备拓扑限值电流", "设备在拓扑方案中的限值电流，单位 A。", RuleFactDataType.NUMBER,
                RuleFactSourceType.ENTITY_PROPERTY, DEVICE, listOf("topologyLimitCurrent"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "A",
            ),
            RuleFactCatalogSupport.fact(
                "device.currentAmpere", "设备实时电流", "设备最近一次有效电流采样，单位 A。", RuleFactDataType.NUMBER,
                RuleFactSourceType.TELEMETRY, DEVICE, listOf("telemetry", "currentAmpere"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "A", aggregatable = true, allowedWindows = setOf("PT1H", "PT2H", "PT6H", "PT24H"), costLevel = RuleCostLevel.MEDIUM,
            ),
            RuleFactCatalogSupport.fact(
                "device.currentPlanBaseCurrentAmpere", "当前方案基础电流", "当前有效方案中设备的基准电流，单位 A。", RuleFactDataType.NUMBER,
                RuleFactSourceType.RELATION_PROPERTY, DEVICE, listOf("plan", "baseCurrentAmpere"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                unit = "A", aggregatable = true, allowedWindows = setOf("PT1H", "PT2H", "PT6H", "PT24H"), costLevel = RuleCostLevel.MEDIUM,
            ),
            RuleFactCatalogSupport.fact(
                "power.lowVoltageNode.name", "低压受总名称", "低压受总展示名称。", RuleFactDataType.STRING,
                RuleFactSourceType.ENTITY_PROPERTY, POWER_NODE, listOf("name"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "power.lowVoltageNode.enabled", "低压受总启用状态", "低压受总是否启用。", RuleFactDataType.BOOLEAN,
                RuleFactSourceType.RELATION_PROPERTY, POWER_NODE, listOf("topology", "enabled"), RuleFactCatalogSupport.EQUALITY_COMPARISONS,
            ),
            RuleFactCatalogSupport.fact(
                "lowVoltage.productionDeviceCount", "末端生产设备数", "低压受总下参与规则计算的末端生产设备数量。", RuleFactDataType.NUMBER,
                RuleFactSourceType.AGGREGATE_METRIC, POWER_NODE, listOf("topology", "productionDevices", "count"), RuleFactCatalogSupport.NUMBER_COMPARISONS,
                aggregatable = true, allowedWindows = setOf("PT1H", "PT2H", "PT6H", "PT24H"), costLevel = RuleCostLevel.MEDIUM,
            ),
        )
    }
}
