package site.addzero.biz.iot.rule

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.rule.engine.CompiledRule
import site.addzero.biz.iot.rule.engine.RuleAggregateMetric
import site.addzero.biz.iot.rule.engine.RuleCompiler
import site.addzero.biz.iot.rule.engine.RuleConditionDsl
import site.addzero.biz.iot.rule.engine.RuleComparisonOperator
import site.addzero.biz.iot.rule.engine.RuleCounterScope
import site.addzero.biz.iot.rule.engine.RuleDsl
import site.addzero.biz.iot.rule.engine.RuleEvaluator
import site.addzero.biz.iot.rule.engine.RuleEvaluationContext
import site.addzero.biz.iot.rule.engine.RuleEvaluationItem
import site.addzero.biz.iot.rule.engine.RuleExpressionDsl
import site.addzero.biz.iot.rule.engine.RuleExpressionType
import site.addzero.biz.iot.rule.engine.RuleBaselineAggregate
import site.addzero.biz.iot.rule.engine.RuleBaselineDsl
import site.addzero.biz.iot.rule.engine.RuleBaselineKind
import site.addzero.biz.iot.rule.engine.RuleFactCatalog
import site.addzero.biz.iot.rule.engine.RuleHavingDsl
import site.addzero.biz.iot.rule.engine.RuleRepeatDsl
import site.addzero.biz.iot.rule.engine.RuleRepeatNext
import site.addzero.biz.iot.rule.engine.RuleScopeDsl
import site.addzero.biz.iot.rule.engine.RuleStopReason
import site.addzero.biz.iot.rule.engine.RuleWindowDsl
import site.addzero.biz.iot.rule.engine.RuleWindowType
import site.addzero.biz.iot.rule.engine.RuleWhenDsl
import site.addzero.biz.iot.rule.engine.RuleWhenType
import site.addzero.biz.iot.assembly.ObservationSample
import site.addzero.iot.runtime.PropertySample
import site.addzero.platform.web.platformObjectMapper
import java.time.Instant

class RuleCompilerTest {
    private val catalog = RuleFactCatalog(listOf(ExampleFactProvider()))
    private val compiler = RuleCompiler(catalog, platformObjectMapper())

    @Test
    fun `default catalog contains device and product scope sources`() {
        val snapshot = RuleFactCatalog(emptyList()).snapshot
        assertEquals(listOf("device", "product"), snapshot.sources.map { it.code })
        assertTrue(snapshot.facts.any { it.code == "device.status" })
        assertTrue(snapshot.facts.any { it.code == "product.name" })
        assertTrue(snapshot.facts.all { it.rootFact in setOf("device", "product") })
        assertTrue(snapshot.sources.single { it.code == "device" }.aggregateAllowed)
    }

    @Test
    fun `compiles aggregate DSL and estimates telemetry cost`() {
        val result = compiler.validate(ruleDsl())

        assertTrue(result.valid, result.issues.joinToString { it.message })
        assertEquals(10_000, result.queryPlan?.estimatedObjects)
        assertTrue(requireNotNull(result.queryPlan).telemetryFields.contains("example.value"))
        assertEquals(2, result.actionPlan.size)
        assertTrue(result.actionPlan.first().idempotencyKey.contains("episode"))
    }

    @Test
    fun `registers domain facts and rejects duplicate codes`() {
        val catalog = RuleFactCatalog(listOf(ExampleFactProvider()))
        val snapshot = catalog.snapshot

        assertTrue(snapshot.facts.any { it.code == "example.value" })
        assertTrue(snapshot.facts.any { it.code == "example.limit" })
        assertTrue(snapshot.sources.any { it.code == "example" })
        assertTrue(catalog.requireFact("example.value").unit == "unit")

        val duplicate = DuplicateFactProvider(catalog.requireFact("example.limit"))
        val failure = runCatching { RuleFactCatalog(listOf(ExampleFactProvider(), duplicate)) }
        assertTrue(failure.isFailure)
        assertTrue(failure.exceptionOrNull()!!.message!!.contains("事实字段编码重复"))
    }

    @Test
    fun `requires baseline for delta metrics and forbids it otherwise`() {
        val missing = compiler.validate(
            ratioRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = null,
            ),
        )
        assertFalse(missing.valid)
        assertTrue(missing.issues.any { it.code == "BASELINE_REQUIRED" })

        val notAllowed = compiler.validate(
            ratioRule(
                RuleHavingDsl(RuleAggregateMetric.MATCH_RATIO, RuleComparisonOperator.GE, 0.5),
                baseline = RuleBaselineDsl(RuleBaselineKind.PREVIOUS_PERIOD),
            ),
        )
        assertFalse(notAllowed.valid)
        assertTrue(notAllowed.issues.any { it.code == "BASELINE_NOT_ALLOWED" })

        val valid = compiler.validate(
            ratioRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = RuleBaselineDsl(RuleBaselineKind.PREVIOUS_PERIOD, aggregate = RuleBaselineAggregate.AVG),
            ),
        )
        assertTrue(valid.valid, valid.issues.joinToString { it.message })
        assertEquals(RuleBaselineKind.PREVIOUS_PERIOD, valid.queryPlan?.baseline?.kind)
        assertTrue(valid.issues.any { it.code == "BASELINE_COST" })
    }

    @Test
    fun `evaluates month over month ratio against baseline window`() {
        val compiled = compiler.compile(
            ratioRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = RuleBaselineDsl(RuleBaselineKind.PREVIOUS_PERIOD),
            ),
        )
        val current = listOf(
            exampleItem("1", usage = 130.0),
            exampleItem("2", usage = 130.0),
            exampleItem("3", usage = 130.0),
            exampleItem("4", usage = 130.0),
        )
        val baseline = listOf(
            exampleItem("1", usage = 100.0),
            exampleItem("2", usage = 100.0),
            exampleItem("3", usage = 0.0),
            exampleItem("4", usage = 0.0),
        )
        val context = RuleEvaluationContext(
            rootObjectId = "10",
            rootObjectName = "示例对象",
            facts = mapOf("example.name" to "示例对象"),
            items = current,
            baselineItems = baseline,
            baselineAvailable = true,
        )

        val result = RuleEvaluator().evaluate(compiled, context)
        assertTrue(result.matched)
        assertEquals(1.0, result.metricValue!!, 0.0001)
        assertEquals(1.0, (result.evidence.facts["matchRatio"] as Number).toDouble(), 0.0001)
        assertEquals(0.5, (result.evidence.facts["baselineRatio"] as Number).toDouble(), 0.0001)

        val quiet = RuleEvaluator().evaluate(compiled, context.copy(baselineItems = current))
        assertFalse(quiet.matched)
        assertEquals(0.0, quiet.metricValue!!, 0.0001)
    }

    @Test
    fun `does not trigger when baseline window is missing`() {
        val compiled = compiler.compile(
            ratioRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = RuleBaselineDsl(RuleBaselineKind.SAME_PERIOD_LAST_YEAR),
            ),
        )
        val context = RuleEvaluationContext(
            rootObjectId = "10",
            rootObjectName = "示例对象",
            facts = emptyMap(),
            items = listOf(exampleItem("1", usage = 130.0)),
            baselineItems = emptyList(),
            baselineAvailable = false,
        )

        val result = RuleEvaluator().evaluate(compiled, context)
        assertFalse(result.matched)
        assertEquals(false, result.evidence.facts["baselineAvailable"])
        assertTrue(result.evidence.reason!!.contains("基线"))
    }

    private fun ratioRule(having: RuleHavingDsl, baseline: RuleBaselineDsl?) = RuleDsl(
        ruleCode = "example_delta",
        name = "示例集合比例变化",
        scope = RuleScopeDsl(rootFact = "example"),
        `when` = RuleWhenDsl(
            type = RuleWhenType.AGGREGATE,
            source = "example.items",
            window = RuleWindowDsl(RuleWindowType.TUMBLING, "P1D"),
            predicate = RuleExpressionDsl(
                type = RuleExpressionType.CONDITION,
                left = "example.value",
                operator = RuleComparisonOperator.GT,
                right = 0,
            ),
            having = having,
            baseline = baseline,
        ),
        then = listOf(
            site.addzero.biz.iot.rule.engine.RuleActionDsl(
                id = "example_alarm",
                action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                params = mapOf("level" to "NORMAL", "messageTemplate" to "环比超限"),
            ),
        ),
    )

    private fun exampleItem(id: String, usage: Double): RuleEvaluationItem {
        val end = Instant.parse("2026-10-01T00:00:00Z")
        val samples = (0..96).map { step ->
            sample("value", usage, end.minusSeconds((96 - step) * 900L))
        }
        return RuleEvaluationItem(
            id = id,
            name = "示例项$id",
            facts = mapOf("example.value" to usage),
            samples = samples,
        )
    }

    @Test
    fun `rejects SQL-like fact names and unsupported operators`() {
        val invalid = ruleDsl().copy(
            `when` = RuleWhenDsl(
                type = RuleWhenType.CONDITION,
                source = RuleFactCatalog.DEVICE,
                predicate = RuleExpressionDsl(
                    type = RuleExpressionType.CONDITION,
                    left = "device.unknown",
                    operator = RuleComparisonOperator.CONTAINS,
                    right = "x",
                ),
            ),
        )

        val result = compiler.validate(invalid)
        assertFalse(result.valid)
        assertTrue(result.issues.any { it.code == "FACT_UNKNOWN" })
    }

    @Test
    fun `rejects self dependency and accepts prior action dependency`() {
        val base = ruleDsl()
        val selfDepends = base.copy(
            then = listOf(
                site.addzero.biz.iot.rule.engine.RuleActionDsl(
                    id = "first",
                    action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                    dependsOn = "first",
                    params = mapOf("messageTemplate" to "命中"),
                ),
            ),
        )
        val selfResult = compiler.validate(selfDepends)
        assertFalse(selfResult.valid)
        assertTrue(selfResult.issues.any { it.code == "ACTION_DEPENDENCY_SELF" })

        val valid = base.copy(
            then = listOf(
                site.addzero.biz.iot.rule.engine.RuleActionDsl(
                    id = "first",
                    action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                    params = mapOf("messageTemplate" to "命中"),
                ),
                site.addzero.biz.iot.rule.engine.RuleActionDsl(
                    id = "second",
                    action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_WORK_ORDER,
                    dependsOn = "first",
                    params = mapOf("title" to "待办"),
                ),
            ),
        )
        val validResult = compiler.validate(valid)
        assertTrue(validResult.valid, validResult.issues.joinToString { it.message })
        assertTrue(validResult.issues.none { it.code.startsWith("ACTION_DEPENDENCY") })
    }

    @Test
    fun `warns on unknown template variables and aggregate only variables in condition rules`() {
        val result = compiler.validate(
            ruleDsl().copy(
                `when` = RuleWhenDsl(
                    type = RuleWhenType.CONDITION,
                    source = RuleFactCatalog.DEVICE,
                    predicate = RuleExpressionDsl(
                        type = RuleExpressionType.CONDITION,
                        left = "device.status",
                        operator = RuleComparisonOperator.EQ,
                        right = "ONLINE",
                    ),
                ),
                then = listOf(
                    site.addzero.biz.iot.rule.engine.RuleActionDsl(
                        id = "alarm",
                        action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                        params = mapOf("messageTemplate" to "\${rootObjectName} \${notExists} \${matchedCount}"),
                    ),
                ),
            ),
        )
        assertTrue(result.issues.any { it.code == "TEMPLATE_VARIABLE_UNKNOWN" })
        assertTrue(result.issues.any { it.code == "TEMPLATE_VARIABLE_AGGREGATE_ONLY" })
    }

    @Test
    fun `evaluates aggregate per device continuity before ratio`() {
        val compiled: CompiledRule = compiler.compile(ruleDsl())
        val context = RuleEvaluationContext(
            rootObjectId = "100",
            rootObjectName = "示例对象",
            facts = mapOf(
                "example.name" to "示例对象",
                "example.enabled" to true,
            ),
            items = listOf(
                item("1", 10.0, 20.0),
                item("2", 11.0, 20.0),
                item("3", 30.0, 20.0),
            ),
        )

        val result = RuleEvaluator().evaluate(compiled, context)
        assertTrue(result.matched)
        assertEquals(2L, result.matchedCount)
        assertEquals(3L, result.totalCount)
    }

    private fun item(id: String, current: Double, base: Double): RuleEvaluationItem {
        val end = Instant.parse("2026-09-30T02:00:00Z")
        val samples = (0..240).map { step ->
            sample("value", current, end.minusSeconds((240 - step) * 30L))
        }
        return RuleEvaluationItem(
            id = id,
            name = "设备$id",
            facts = mapOf(
                "example.value" to current,
                "example.limit" to base,
            ),
            samples = samples,
        )
    }

    private fun sample(key: String, value: Any, at: Instant) = ObservationSample(
        id = "$key-${at.epochSecond}",
        sampledAt = at,
        sample = PropertySample(
            propertyId = key,
            key = key,
            value = value,
            rawValue = value,
            quality = "OK",
        ),
    )

    private fun ruleDsl() = RuleDsl(
        ruleCode = "example_ratio",
        name = "示例集合阈值",
        scope = RuleScopeDsl(
            rootFact = "example",
            filter = RuleConditionDsl("example.enabled", RuleComparisonOperator.EQ, true),
        ),
        `when` = RuleWhenDsl(
            type = RuleWhenType.AGGREGATE,
            source = "example.items",
            window = RuleWindowDsl(RuleWindowType.CONTINUOUS, "PT2H"),
            predicate = RuleExpressionDsl(
                type = RuleExpressionType.CONDITION,
                left = "example.value",
                operator = RuleComparisonOperator.LT,
                right = "example.limit",
            ),
            having = RuleHavingDsl(RuleAggregateMetric.MATCH_RATIO, RuleComparisonOperator.GE, 0.5),
        ),
        then = listOf(
            site.addzero.biz.iot.rule.engine.RuleActionDsl(
                id = "idle_alarm",
                action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                params = mapOf("level" to "NORMAL", "messageTemplate" to "命中"),
            ),
            site.addzero.biz.iot.rule.engine.RuleActionDsl(
                id = "idle_popup",
                action = site.addzero.biz.iot.rule.engine.RuleActionType.SHOW_POPUP,
                params = mapOf("alarmRef" to "idle_alarm.result"),
                repeat = RuleRepeatDsl(
                    total = 3,
                    next = RuleRepeatNext.AFTER_CLOSE,
                    delay = "PT5M",
                    counterScope = RuleCounterScope.RECIPIENT,
                    stopOn = setOf(RuleStopReason.RECOVERED, RuleStopReason.PROCESSED),
                ),
            ),
        ),
    )
}

private class DuplicateFactProvider(
    private val balance: site.addzero.biz.iot.rule.engine.RuleFactDefinition,
) : site.addzero.biz.iot.rule.engine.RuleFactProvider {
    override val domain: String = "duplicate"

    override fun facts() = listOf(balance)
}

/** 测试夹具只提供方程中的符号，不进入生产目录或设备查询。 */
private class ExampleFactProvider : site.addzero.biz.iot.rule.engine.RuleFactProvider {
    override val domain = "example"

    override fun sources() = listOf(
        site.addzero.biz.iot.rule.engine.RuleFactSourceDefinition("example", "示例对象", "测试对象", "example", "example"),
        site.addzero.biz.iot.rule.engine.RuleFactSourceDefinition("example.items", "示例集合", "测试集合", "example", "example", aggregateAllowed = true),
    )

    override fun facts() = listOf(
        fact("example.name", site.addzero.biz.iot.rule.engine.RuleFactDataType.STRING),
        fact("example.enabled", site.addzero.biz.iot.rule.engine.RuleFactDataType.BOOLEAN),
        fact("example.value", site.addzero.biz.iot.rule.engine.RuleFactDataType.NUMBER),
        fact("example.limit", site.addzero.biz.iot.rule.engine.RuleFactDataType.NUMBER),
    )

    private fun fact(code: String, type: site.addzero.biz.iot.rule.engine.RuleFactDataType) =
        site.addzero.biz.iot.rule.engine.RuleFactCatalogSupport.fact(
            code, code, "测试变量", type,
            site.addzero.biz.iot.rule.engine.RuleFactSourceType.TELEMETRY, "example", listOf(code),
            site.addzero.biz.iot.rule.engine.RuleFactCatalogSupport.ALL_COMPARISONS, unit = "unit",
        )
}
