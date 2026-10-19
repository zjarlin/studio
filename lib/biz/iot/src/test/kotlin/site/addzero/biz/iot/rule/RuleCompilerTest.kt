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
import site.addzero.biz.iot.rule.engine.MeteringRuleFactProvider
import site.addzero.biz.iot.rule.engine.PowerRuleFactProvider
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
    private val catalog = RuleFactCatalog(listOf(PowerRuleFactProvider(), MeteringRuleFactProvider()))
    private val compiler = RuleCompiler(catalog, platformObjectMapper())

    @Test
    fun `compiles aggregate DSL and estimates telemetry cost`() {
        val result = compiler.validate(ruleDsl())

        assertTrue(result.valid, result.issues.joinToString { it.message })
        assertEquals(10_000, result.queryPlan?.estimatedObjects)
        assertTrue(requireNotNull(result.queryPlan).telemetryFields.contains("device.currentAmpere"))
        assertEquals(2, result.actionPlan.size)
        assertTrue(result.actionPlan.first().idempotencyKey.contains("episode"))
    }

    @Test
    fun `registers domain facts and rejects duplicate codes`() {
        val catalog = RuleFactCatalog(listOf(PowerRuleFactProvider(), MeteringRuleFactProvider()))
        val snapshot = catalog.snapshot

        assertTrue(snapshot.facts.any { it.code == "meter.electricityUsage" })
        assertTrue(snapshot.facts.any { it.code == "account.balance" })
        assertTrue(snapshot.sources.any { it.code == "room" })
        assertTrue(catalog.requireFact("meter.waterUsage").unit == "m³")

        val duplicate = DuplicateBalanceFactProvider(catalog.requireFact("account.balance"))
        val failure = runCatching { RuleFactCatalog(listOf(MeteringRuleFactProvider(), duplicate)) }
        assertTrue(failure.isFailure)
        assertTrue(failure.exceptionOrNull()!!.message!!.contains("事实字段编码重复"))
    }

    @Test
    fun `requires baseline for delta metrics and forbids it otherwise`() {
        val missing = compiler.validate(
            meterRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = null,
            ),
        )
        assertFalse(missing.valid)
        assertTrue(missing.issues.any { it.code == "BASELINE_REQUIRED" })

        val notAllowed = compiler.validate(
            meterRule(
                RuleHavingDsl(RuleAggregateMetric.MATCH_RATIO, RuleComparisonOperator.GE, 0.5),
                baseline = RuleBaselineDsl(RuleBaselineKind.PREVIOUS_PERIOD),
            ),
        )
        assertFalse(notAllowed.valid)
        assertTrue(notAllowed.issues.any { it.code == "BASELINE_NOT_ALLOWED" })

        val valid = compiler.validate(
            meterRule(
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
            meterRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = RuleBaselineDsl(RuleBaselineKind.PREVIOUS_PERIOD),
            ),
        )
        val current = listOf(
            meterItem("1", usage = 130.0),
            meterItem("2", usage = 130.0),
            meterItem("3", usage = 130.0),
            meterItem("4", usage = 130.0),
        )
        val baseline = listOf(
            meterItem("1", usage = 100.0),
            meterItem("2", usage = 100.0),
            meterItem("3", usage = 0.0),
            meterItem("4", usage = 0.0),
        )
        val context = RuleEvaluationContext(
            rootObjectId = "10",
            rootObjectName = "101室",
            facts = mapOf("room.name" to "101室"),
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
            meterRule(
                RuleHavingDsl(RuleAggregateMetric.DELTA_RATIO, RuleComparisonOperator.GT, 0.2),
                baseline = RuleBaselineDsl(RuleBaselineKind.SAME_PERIOD_LAST_YEAR),
            ),
        )
        val context = RuleEvaluationContext(
            rootObjectId = "10",
            rootObjectName = "101室",
            facts = emptyMap(),
            items = listOf(meterItem("1", usage = 130.0)),
            baselineItems = emptyList(),
            baselineAvailable = false,
        )

        val result = RuleEvaluator().evaluate(compiled, context)
        assertFalse(result.matched)
        assertEquals(false, result.evidence.facts["baselineAvailable"])
        assertTrue(result.evidence.reason!!.contains("基线"))
    }

    private fun meterRule(having: RuleHavingDsl, baseline: RuleBaselineDsl?) = RuleDsl(
        ruleCode = "meter_mom",
        name = "房屋用电环比预警",
        scope = RuleScopeDsl(rootFact = "room"),
        `when` = RuleWhenDsl(
            type = RuleWhenType.AGGREGATE,
            source = "room.meterDevices",
            window = RuleWindowDsl(RuleWindowType.TUMBLING, "P1D"),
            predicate = RuleExpressionDsl(
                type = RuleExpressionType.CONDITION,
                left = "meter.electricityUsage",
                operator = RuleComparisonOperator.GT,
                right = 0,
            ),
            having = having,
            baseline = baseline,
        ),
        then = listOf(
            site.addzero.biz.iot.rule.engine.RuleActionDsl(
                id = "meter_alarm",
                action = site.addzero.biz.iot.rule.engine.RuleActionType.CREATE_ALARM,
                params = mapOf("level" to "NORMAL", "messageTemplate" to "环比超限"),
            ),
        ),
    )

    private fun meterItem(id: String, usage: Double): RuleEvaluationItem {
        val end = Instant.parse("2026-10-01T00:00:00Z")
        val samples = (0..96).map { step ->
            sample("electricityUsage", usage, end.minusSeconds((96 - step) * 900L))
        }
        return RuleEvaluationItem(
            id = id,
            name = "电表$id",
            facts = mapOf("meter.electricityUsage" to usage),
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
    fun `evaluates aggregate per device continuity before ratio`() {
        val compiled: CompiledRule = compiler.compile(ruleDsl())
        val context = RuleEvaluationContext(
            rootObjectId = "100",
            rootObjectName = "1#低压受总",
            facts = mapOf(
                "power.lowVoltageNode.name" to "1#低压受总",
                "power.lowVoltageNode.enabled" to true,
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
            sample("currentAmpere", current, end.minusSeconds((240 - step) * 30L))
        }
        return RuleEvaluationItem(
            id = id,
            name = "设备$id",
            facts = mapOf(
                "device.currentAmpere" to current,
                "device.currentPlanBaseCurrentAmpere" to base,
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
        ruleCode = "low_voltage_idle",
        name = "低压受总疑似未生产提醒",
        scope = RuleScopeDsl(
            rootFact = RuleFactCatalog.POWER_NODE,
            filter = RuleConditionDsl("power.lowVoltageNode.enabled", RuleComparisonOperator.EQ, true),
        ),
        `when` = RuleWhenDsl(
            type = RuleWhenType.AGGREGATE,
            source = RuleFactCatalog.PRODUCTION_DEVICES,
            window = RuleWindowDsl(RuleWindowType.CONTINUOUS, "PT2H"),
            predicate = RuleExpressionDsl(
                type = RuleExpressionType.CONDITION,
                left = "device.currentAmpere",
                operator = RuleComparisonOperator.LT,
                right = "device.currentPlanBaseCurrentAmpere",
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

private class DuplicateBalanceFactProvider(
    private val balance: site.addzero.biz.iot.rule.engine.RuleFactDefinition,
) : site.addzero.biz.iot.rule.engine.RuleFactProvider {
    override val domain: String = "duplicate"

    override fun facts() = listOf(balance)
}
