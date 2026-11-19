package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.ObservationSample
import java.time.Duration
import java.time.Instant
import kotlin.math.roundToLong

data class RuleEvaluationContext(
    val rootObjectId: String,
    val rootObjectName: String,
    val facts: Map<String, Any?>,
    val samples: List<ObservationSample> = emptyList(),
    val items: List<RuleEvaluationItem> = emptyList(),
    val baselineItems: List<RuleEvaluationItem> = emptyList(),
    val baselineAvailable: Boolean = false,
)

data class RuleEvaluationItem(
    val id: String,
    val name: String,
    val facts: Map<String, Any?>,
    val samples: List<ObservationSample> = emptyList(),
)

data class RuleEvaluationResult(
    val matched: Boolean,
    val evidence: RuleEvidenceView,
    val metricValue: Double? = null,
    val matchedCount: Long? = null,
    val totalCount: Long? = null,
)

@Single
class RuleEvaluator {
    fun evaluate(compiled: CompiledRule, context: RuleEvaluationContext): RuleEvaluationResult {
        val dsl = compiled.dsl
        val filterMatched = dsl.scope.filter?.let { matchesCondition(it, context.facts) } ?: true
        val expressionMatched = dsl.scope.filterExpression?.let { evaluateExpression(it, context.facts) } ?: true
        if (!filterMatched || !expressionMatched) {
            return result(false, context, dsl.scope.rootFact, reason = "未满足根对象过滤条件")
        }

        return when (dsl.`when`.type) {
            RuleWhenType.CONDITION -> {
                val leaf = singleLeaf(dsl.`when`.predicate)
                val matched = evaluateExpression(dsl.`when`.predicate, context.facts)
                result(
                    matched = matched,
                    context = context,
                    rootFact = dsl.scope.rootFact,
                    reason = if (matched) "条件满足" else "条件不满足",
                    actualValue = leaf?.left?.let(context.facts::get),
                    expectedValue = leaf?.right,
                )
            }
            RuleWhenType.AGGREGATE -> evaluateAggregate(compiled, context)
        }
    }

    private fun evaluateAggregate(compiled: CompiledRule, context: RuleEvaluationContext): RuleEvaluationResult {
        val source = compiled.dsl.`when`
        val totalCount = context.items.size.toLong()
        if (totalCount == 0L) {
            return result(false, context, compiled.dsl.scope.rootFact, reason = "聚合来源为空，不触发")
        }
        val duration = source.window?.duration?.let(Duration::parse) ?: Duration.ZERO
        val requiresContinuity = source.window?.type == RuleWindowType.CONTINUOUS
        val matchedItems = context.items.filter { item ->
            evaluateExpression(source.predicate, item.facts) && evidenceHolds(item, duration, requiresContinuity)
        }
        val matchedCount = matchedItems.size.toLong()
        val ratio = matchedCount.toDouble() / totalCount.toDouble()
        val having = requireNotNull(source.having)
        val currentValue = currentAggregate(having.metric, matchedItems, context.items, ratio)
        if (having.requiresBaseline) {
            return evaluateBaseline(compiled, context, source, having, matchedCount, totalCount, ratio)
        }
        val metricValue = currentValue
        val matched = compare(metricValue, (having.value as Number).toDouble(), having.operator)
        val evidence = RuleEvidenceView(
            rootObjectId = context.rootObjectId,
            rootObjectName = context.rootObjectName,
            matched = matched,
            actualValue = metricValue,
            expectedValue = having.value,
            facts = context.facts + mapOf(
                "matchedCount" to matchedCount,
                "totalCount" to totalCount,
                "matchRatio" to ratio,
                "windowHours" to duration.toHours(),
            ),
            reason = if (matched) {
                "命中 $matchedCount/$totalCount，比例 ${(ratio * 100).roundToLong()}%"
            } else {
                "未达到聚合阈值，命中 $matchedCount/$totalCount"
            },
        )
        return RuleEvaluationResult(matched, evidence, metricValue, matchedCount, totalCount)
    }

    private fun currentAggregate(
        metric: RuleAggregateMetric,
        matchedItems: List<RuleEvaluationItem>,
        allItems: List<RuleEvaluationItem>,
        ratio: Double,
    ): Double = when (metric) {
        RuleAggregateMetric.MATCHED_COUNT -> matchedItems.size.toDouble()
        RuleAggregateMetric.TOTAL_COUNT -> allItems.size.toDouble()
        RuleAggregateMetric.MATCH_RATIO -> ratio
        RuleAggregateMetric.DELTA_ABS, RuleAggregateMetric.DELTA_RATIO -> ratio
    }

    private fun evaluateBaseline(
        compiled: CompiledRule,
        context: RuleEvaluationContext,
        source: RuleWhenDsl,
        having: RuleHavingDsl,
        matchedCount: Long,
        totalCount: Long,
        ratio: Double,
    ): RuleEvaluationResult {
        val baseline = requireNotNull(source.baseline)
        if (!context.baselineAvailable || context.baselineItems.isEmpty()) {
            return baselineMissing(context, compiled.dsl.scope.rootFact, having, baseline, matchedCount, totalCount, ratio)
        }
        val duration = source.window?.duration?.let(Duration::parse) ?: Duration.ZERO
        val requiresContinuity = source.window?.type == RuleWindowType.CONTINUOUS
        val baselineMatched = context.baselineItems.filter { item ->
            evaluateExpression(source.predicate, item.facts) && evidenceHolds(item, duration, requiresContinuity)
        }
        val baselineTotal = context.baselineItems.size.toLong()
        val baselineRatio = baselineMatched.size.toDouble() / baselineTotal.toDouble()
        val current = ratio
        val baselineValue = baselineRatio
        val metricValue = when (having.metric) {
            RuleAggregateMetric.DELTA_ABS -> current - baselineValue
            RuleAggregateMetric.DELTA_RATIO -> if (baselineValue == 0.0) Double.NaN else (current - baselineValue) / baselineValue
            else -> current
        }
        if (metricValue.isNaN()) {
            return result(
                false,
                context,
                compiled.dsl.scope.rootFact,
                reason = "基线值为 0，无法计算变化率，本次不触发",
                actualValue = current,
                expectedValue = having.value,
            )
        }
        val matched = compare(metricValue, (having.value as Number).toDouble(), having.operator)
        val evidence = RuleEvidenceView(
            rootObjectId = context.rootObjectId,
            rootObjectName = context.rootObjectName,
            matched = matched,
            actualValue = metricValue,
            expectedValue = having.value,
            facts = context.facts + mapOf(
                "matchedCount" to matchedCount,
                "totalCount" to totalCount,
                "matchRatio" to ratio,
                "baselineRatio" to baselineValue,
                "baselineKind" to baseline.kind.name,
                "baselineAvailable" to true,
                "windowHours" to duration.toHours(),
            ),
            reason = if (matched) {
                "当前 ${(current * 100).roundToLong()}%，基线 ${(baselineValue * 100).roundToLong()}%，变化 ${(metricValue * 100).roundToLong()}%"
            } else {
                "变化 ${(metricValue * 100).roundToLong()}%，未达到阈值"
            },
        )
        return RuleEvaluationResult(matched, evidence, metricValue, matchedCount, totalCount)
    }

    private fun baselineMissing(
        context: RuleEvaluationContext,
        rootFact: String,
        having: RuleHavingDsl,
        baseline: RuleBaselineDsl,
        matchedCount: Long,
        totalCount: Long,
        ratio: Double,
    ): RuleEvaluationResult {
        val base = result(
            false,
            context,
            rootFact,
            reason = "基线窗口缺少数据，本次不触发",
            actualValue = ratio,
            expectedValue = having.value,
        )
        val evidence = base.evidence.copy(
            facts = context.facts + mapOf(
                "matchedCount" to matchedCount,
                "totalCount" to totalCount,
                "matchRatio" to ratio,
                "baselineAvailable" to false,
                "baselineKind" to baseline.kind.name,
            ),
        )
        return base.copy(evidence = evidence)
    }

    /** 连续窗口要求采样连续；滚动和滚动聚合窗口只按事实条件判定。 */
    private fun evidenceHolds(item: RuleEvaluationItem, window: Duration, requiresContinuity: Boolean): Boolean =
        !requiresContinuity || continuousEvidence(item.samples, window)

    private fun continuousEvidence(samples: List<ObservationSample>, window: Duration): Boolean {
        if (window.isZero) return true
        if (samples.isEmpty()) return false
        val ordered = samples
            .filter { it.sample.quality == "OK" && (it.sample.value as? Number) != null }
            .sortedBy { it.sampledAt }
        if (ordered.isEmpty()) return false
        val end = ordered.last().sampledAt
        val start = end.minus(window)
        if (ordered.first().sampledAt > start) return false
        var previous = ordered.first().sampledAt
        ordered.drop(1).forEach { sample ->
            if (Duration.between(previous, sample.sampledAt) > MAX_SAMPLE_GAP) return false
            previous = sample.sampledAt
        }
        return Duration.between(previous, end) <= MAX_SAMPLE_GAP
    }

    private fun evaluateExpression(expression: RuleExpressionDsl, facts: Map<String, Any?>): Boolean = when (expression.type) {
        RuleExpressionType.CONDITION -> {
            val left = requireNotNull(expression.left)
            val operator = requireNotNull(expression.operator)
            evaluateCondition(left, operator, expression.right, expression.values, facts)
        }
        RuleExpressionType.GROUP -> when (requireNotNull(expression.groupOperator)) {
            RuleGroupOperator.AND -> expression.children.all { evaluateExpression(it, facts) }
            RuleGroupOperator.OR -> expression.children.any { evaluateExpression(it, facts) }
            RuleGroupOperator.NOT -> !evaluateExpression(expression.children.single(), facts)
        }
    }

    private fun matchesCondition(condition: RuleConditionDsl, facts: Map<String, Any?>): Boolean =
        evaluateCondition(condition.left, condition.operator, condition.right, condition.values, facts)

    private fun evaluateCondition(
        left: String,
        operator: RuleComparisonOperator,
        right: Any?,
        values: List<Any?>,
        facts: Map<String, Any?>,
    ): Boolean {
        val actual = resolveFact(left, facts)
        return when (operator) {
            RuleComparisonOperator.IS_NULL -> actual == null
            RuleComparisonOperator.IS_NOT_NULL -> actual != null
            RuleComparisonOperator.EQ -> compareEquality(actual, right)
            RuleComparisonOperator.NE -> !compareEquality(actual, right)
            RuleComparisonOperator.GT -> compareNumbers(actual, resolveRight(right, facts)) > 0
            RuleComparisonOperator.GE -> compareNumbers(actual, resolveRight(right, facts)) >= 0
            RuleComparisonOperator.LT -> compareNumbers(actual, resolveRight(right, facts)) < 0
            RuleComparisonOperator.LE -> compareNumbers(actual, resolveRight(right, facts)) <= 0
            RuleComparisonOperator.IN -> values.any { compareEquality(actual, it) }
            RuleComparisonOperator.NOT_IN -> values.none { compareEquality(actual, it) }
            RuleComparisonOperator.CONTAINS -> actual?.toString()?.contains(right?.toString().orEmpty()) == true
            RuleComparisonOperator.NOT_CONTAINS -> actual?.toString()?.contains(right?.toString().orEmpty()) != true
        }
    }

    private fun resolveFact(path: String, facts: Map<String, Any?>): Any? {
        if (path in facts) return facts[path]
        var current: Any? = facts
        path.split('.').forEach { segment ->
            current = when (current) {
                is Map<*, *> -> current[segment]
                is List<*> -> current.mapNotNull { item -> (item as? Map<*, *>)?.get(segment) }
                else -> null
            }
        }
        return current
    }

    private fun compareEquality(actual: Any?, expected: Any?): Boolean = when {
        actual == null || expected == null -> actual == expected
        actual is Number && expected is Number -> actual.toDouble() == expected.toDouble()
        actual is Number && expected is String -> actual.toDouble() == expected.toDoubleOrNull()
        actual is String && expected is Number -> actual.toDoubleOrNull() == expected.toDouble()
        else -> actual.toString() == expected.toString()
    }

    private fun compareNumbers(actual: Any?, expected: Any?): Int {
        if (actual == null || expected == null) return Int.MIN_VALUE
        val left = (actual as? Number)?.toDouble() ?: actual.toString().toDoubleOrNull()
        val right = (expected as? Number)?.toDouble() ?: expected.toString().toDoubleOrNull()
        if (left == null || right == null) return Int.MIN_VALUE
        return left.compareTo(right)
    }

    private fun resolveRight(value: Any?, facts: Map<String, Any?>): Any? {
        if (value !is String) return value
        if (value in facts) return facts[value]
        return if (value.contains('.')) resolveFact(value, facts) else value
    }

    private fun compare(actual: Double, expected: Double, operator: RuleComparisonOperator): Boolean = when (operator) {
        RuleComparisonOperator.EQ -> actual == expected
        RuleComparisonOperator.NE -> actual != expected
        RuleComparisonOperator.GT -> actual > expected
        RuleComparisonOperator.GE -> actual >= expected
        RuleComparisonOperator.LT -> actual < expected
        RuleComparisonOperator.LE -> actual <= expected
        else -> false
    }

    private fun singleLeaf(expression: RuleExpressionDsl): RuleExpressionDsl? = when (expression.type) {
        RuleExpressionType.CONDITION -> expression
        RuleExpressionType.GROUP -> expression.children.singleOrNull()?.let(::singleLeaf)
    }

    private fun result(
        matched: Boolean,
        context: RuleEvaluationContext,
        rootFact: String,
        reason: String,
        actualValue: Any? = null,
        expectedValue: Any? = null,
    ) = RuleEvaluationResult(
        matched = matched,
        evidence = RuleEvidenceView(
            rootObjectId = context.rootObjectId,
            rootObjectName = context.rootObjectName,
            matched = matched,
            actualValue = actualValue,
            expectedValue = expectedValue,
            facts = context.facts + mapOf("rootFact" to rootFact),
            reason = reason,
        ),
    )

    private companion object {
        val MAX_SAMPLE_GAP: Duration = Duration.ofSeconds(60)
    }
}
