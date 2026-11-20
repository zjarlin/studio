package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import tools.jackson.databind.ObjectMapper
import java.time.Duration

@Single
class RuleCompiler(
    private val catalog: RuleFactCatalog,
    private val mapper: ObjectMapper,
) {
    fun compile(dsl: RuleDsl): CompiledRule {
        val result = validate(dsl)
        if (!result.valid) {
            throw IllegalArgumentException(result.issues.first { it.severity == RuleCompileSeverity.ERROR }.message)
        }
        return CompiledRule(
            dsl = dsl.copy(dslVersion = RULE_DSL_VERSION),
            queryPlan = requireNotNull(result.queryPlan),
            actionPlan = result.actionPlan,
            issues = result.issues,
        )
    }

    fun validate(dsl: RuleDsl): RuleCompileResult {
        val issues = mutableListOf<RuleCompileIssue>()
        if (dsl.dslVersion != RULE_DSL_VERSION) {
            error(issues, "DSL_VERSION_UNSUPPORTED", "仅支持规则 DSL $RULE_DSL_VERSION", "dslVersion")
        }
        if (!RULE_CODE.matches(dsl.ruleCode)) {
            error(issues, "RULE_CODE_INVALID", "规则编码只能包含小写字母、数字和下划线，且不能以数字开头", "ruleCode")
        }
        if (dsl.name.isBlank() || dsl.name.length > 80) {
            error(issues, "RULE_NAME_INVALID", "规则名称不能为空且不能超过 80 个字符", "name")
        }
        if (dsl.triggerModes.isEmpty()) {
            error(issues, "TRIGGER_MODE_REQUIRED", "至少选择一种触发模式", "triggerModes")
        }
        val source = resolveSource(dsl.`when`.source, issues, "when.source")
        val rootFact = source?.rootFact
        if (dsl.scope.rootFact.isBlank()) {
            error(issues, "SCOPE_REQUIRED", "必须选择根业务对象", "scope.rootFact")
        } else if (rootFact != null && !compatibleRoot(dsl.scope.rootFact, rootFact, dsl.`when`.type)) {
            error(
                issues,
                "SCOPE_MISMATCH",
                "事实来源 ${dsl.`when`.source} 不能用于根对象 ${dsl.scope.rootFact}",
                "when.source",
            )
        }
        val dependencies = linkedSetOf<String>()
        val rootSource = resolveSource(dsl.scope.rootFact, issues, "scope.rootFact")
        dsl.scope.filter?.let { condition -> validateCondition(condition, issues, "scope.filter", rootSource, dependencies) }
        dsl.scope.filterExpression?.let { expression ->
            validateExpression(expression, issues, "scope.filterExpression", rootSource, dependencies)
        }
        validateExpression(dsl.`when`.predicate, issues, "when.predicate", source, dependencies)
        dsl.scope.targets?.let { validateTargets(it, dependencies, issues) }
        when (dsl.`when`.type) {
            RuleWhenType.CONDITION -> {
                if (dsl.`when`.window != null || dsl.`when`.having != null) {
                    error(issues, "CONDITION_WINDOW_INVALID", "单事实条件不能配置窗口或聚合阈值", "when")
                }
            }
            RuleWhenType.AGGREGATE -> {
                if (source != null && !source.aggregateAllowed) {
                    error(issues, "AGGREGATE_SOURCE_UNSUPPORTED", "该事实来源不支持集合聚合", "when.source")
                }
                val window = dsl.`when`.window
                if (window == null) {
                    error(issues, "WINDOW_REQUIRED", "聚合事实必须配置时间窗口", "when.window")
                } else {
                    validateWindow(window, issues)
                }
                if (dsl.`when`.having == null) {
                    error(issues, "HAVING_REQUIRED", "聚合事实必须配置 having 阈值", "when.having")
                } else if (window != null) {
                    validateHaving(requireNotNull(dsl.`when`.having), issues, "when.having")
                }
                validateBaseline(dsl.`when`.baseline, dsl.`when`.having, issues, "when.baseline")
            }
        }

        val actionIds = mutableSetOf<String>()
        val actions = dsl.then.mapIndexed { index, action ->
            validateAction(action, index, dsl.`when`.type, actionIds, issues)
        }
        if (actions.isEmpty()) {
            error(issues, "ACTION_REQUIRED", "规则至少需要一个动作", "then")
        }
        dsl.testSamples.forEachIndexed { index, sample -> validateSample(sample, index, issues) }

        val queryPlan = buildQueryPlan(dsl, source, dependencies, issues)
        val canonical = if (issues.none { it.severity == RuleCompileSeverity.ERROR }) {
            mapper.writeValueAsString(dsl.copy(dslVersion = RULE_DSL_VERSION))
        } else {
            null
        }
        return RuleCompileResult(
            valid = issues.none { it.severity == RuleCompileSeverity.ERROR },
            issues = issues,
            queryPlan = queryPlan,
            actionPlan = actions,
            canonicalDsl = canonical,
        )
    }

    private fun validateExpression(
        expression: RuleExpressionDsl,
        issues: MutableList<RuleCompileIssue>,
        path: String,
        source: RuleFactSourceDefinition?,
        dependencies: MutableSet<String> = linkedSetOf(),
    ) {
        when (expression.type) {
            RuleExpressionType.CONDITION -> {
                val left = expression.left
                val operator = expression.operator
                if (left.isNullOrBlank()) {
                    error(issues, "FACT_REQUIRED", "条件左侧必须选择事实字段", "$path.left")
                } else {
                    dependencies += left
                    val fact = resolveFact(left, issues, "$path.left")
                    if (fact != null && source != null && !compatibleFact(fact, source)) {
                        error(issues, "FACT_SOURCE_MISMATCH", "事实字段 $left 不属于来源 ${source.code}", "$path.left")
                    }
                    if (operator == null) {
                        error(issues, "OPERATOR_REQUIRED", "条件必须选择操作符", "$path.operator")
                    } else if (fact != null && operator !in fact.operators) {
                        error(issues, "OPERATOR_UNSUPPORTED", "事实字段 $left 不支持操作符 ${operator.name}", "$path.operator")
                    } else if (fact != null) {
                        validateRightValue(expression.right, expression.values, fact, operator, issues, path)
                    }
                }
            }
            RuleExpressionType.GROUP -> {
                if (expression.groupOperator == null) {
                    error(issues, "GROUP_OPERATOR_REQUIRED", "条件组必须选择组合方式", "$path.operator")
                }
                if (expression.children.isEmpty()) {
                    error(issues, "GROUP_CHILDREN_REQUIRED", "条件组至少需要一个子条件", "$path.children")
                }
                if (expression.groupOperator == RuleGroupOperator.NOT && expression.children.size != 1) {
                    error(issues, "NOT_ARITY_INVALID", "非运算必须且只能包含一个子条件", "$path.children")
                }
                expression.children.forEachIndexed { index, child ->
                    validateExpression(child, issues, "$path.children[$index]", source, dependencies)
                }
            }
        }
    }

    /** 校验作用对象编号与遥测属性归属，避免"选了 A 的属性却对 B 求值"。 */
    private fun validateTargets(
        targets: RuleScopeTargetsDsl,
        dependencies: Set<String>,
        issues: MutableList<RuleCompileIssue>,
    ) {
        val selectedIds = targets.productIds + targets.deviceIds
        val invalid = selectedIds.filter { it.toLongOrNull() == null }
        if (invalid.isNotEmpty()) {
            error(issues, "SCOPE_TARGET_INVALID", "作用对象编号必须是长整型字符串：${invalid.joinToString()}", "scope.targets")
            return
        }
        if (selectedIds.isEmpty()) return
        val selected = catalog.snapshot.targets.filter { it.id in selectedIds }
        val missing = selectedIds - selected.map { it.id }.toSet()
        if (missing.isNotEmpty()) {
            warning(issues, "SCOPE_TARGET_UNKNOWN", "部分作用对象不在当前目录中：${missing.joinToString()}", "scope.targets")
        }
        if (selected.isEmpty()) {
            warning(issues, "SCOPE_TARGET_UNVERIFIED", "作用对象目录暂无数据，无法校验属性归属", "scope.targets")
            return
        }
        val availableProperties = selected.flatMap { it.properties }.toSet()
        dependencies.mapNotNull { runCatching { catalog.findFact(it) }.getOrNull() }
            .filter { it.sourceType == RuleFactSourceType.TELEMETRY && it.code !in availableProperties }
            .forEach { fact ->
                error(issues, "FACT_TARGET_MISMATCH", "遥测属性 ${fact.code} 不属于所选作用对象", "scope.targets")
            }
    }

    private fun validateCondition(
        condition: RuleConditionDsl,
        issues: MutableList<RuleCompileIssue>,
        path: String,
        source: RuleFactSourceDefinition?,
        dependencies: MutableSet<String> = linkedSetOf(),
    ) {
        validateExpression(
            RuleExpressionDsl(
                type = RuleExpressionType.CONDITION,
                left = condition.left,
                operator = condition.operator,
                right = condition.right,
                values = condition.values,
            ),
            issues,
            path,
            source,
            dependencies,
        )
    }

    private fun validateRightValue(
        right: Any?,
        values: List<Any?>,
        fact: RuleFactDefinition,
        operator: RuleComparisonOperator,
        issues: MutableList<RuleCompileIssue>,
        path: String,
    ) {
        when (operator) {
            RuleComparisonOperator.IS_NULL,
            RuleComparisonOperator.IS_NOT_NULL,
            -> if (right != null || values.isNotEmpty()) {
                error(issues, "VALUE_NOT_ALLOWED", "空值判断不能配置比较值", path)
            }
            RuleComparisonOperator.IN,
            RuleComparisonOperator.NOT_IN,
            -> {
                if (values.isEmpty()) {
                    error(issues, "VALUES_REQUIRED", "集合操作符至少需要一个比较值", "$path.values")
                }
                values.forEachIndexed { index, value -> validateLiteral(fact, value, issues, "$path.values[$index]") }
            }
            else -> {
                if (right == null) {
                    error(issues, "VALUE_REQUIRED", "该操作符必须配置比较值", "$path.right")
                } else {
                    validateLiteral(fact, right, issues, "$path.right")
                }
            }
        }
    }

    private fun validateLiteral(
        fact: RuleFactDefinition,
        value: Any?,
        issues: MutableList<RuleCompileIssue>,
        path: String,
    ) {
        if (value == null) return
        if (value is String && value.contains('.') && catalog.snapshot.facts.any { it.code == value }) return
        val compatible = when (fact.dataType) {
            RuleFactDataType.NUMBER -> value is Number || value is String && value.toDoubleOrNull() != null
            RuleFactDataType.BOOLEAN -> value is Boolean || value is String && value.toBooleanStrictOrNull() != null
            RuleFactDataType.STRING, RuleFactDataType.ENUM, RuleFactDataType.DATETIME -> value is String || value is Number
        }
        if (!compatible) {
            error(issues, "VALUE_TYPE_MISMATCH", "比较值与字段 ${fact.code} 的 ${fact.dataType.name} 类型不匹配", path)
        }
        if (fact.dataType == RuleFactDataType.ENUM && fact.enumValues.isNotEmpty() && value !in fact.enumValues) {
            error(issues, "ENUM_VALUE_INVALID", "字段 ${fact.code} 不支持值 $value", path)
        }
        if (fact.dataType == RuleFactDataType.NUMBER && value is Number && !value.toDouble().isFinite()) {
            error(issues, "NUMBER_VALUE_INVALID", "数值必须是有限数", path)
        }
    }

    private fun validateWindow(window: RuleWindowDsl, issues: MutableList<RuleCompileIssue>, path: String = "when.window") {
        val duration = runCatching { Duration.parse(window.duration) }.getOrNull()
        if (duration == null || duration.isZero || duration.isNegative) {
            error(issues, "WINDOW_DURATION_INVALID", "窗口时长必须是正 ISO-8601 Duration", "when.window.duration")
        } else if (duration > MAX_WINDOW) {
            error(issues, "WINDOW_TOO_LARGE", "窗口时长不能超过 $MAX_WINDOW", "when.window.duration")
        }
        if (window.type == RuleWindowType.SLIDING && window.step == null) {
            error(issues, "WINDOW_STEP_REQUIRED", "滑动窗口必须配置 step", "when.window.step")
        }
        window.step?.let { step ->
            val parsed = runCatching { Duration.parse(step) }.getOrNull()
            if (parsed == null || parsed.isZero || parsed.isNegative) {
                error(issues, "WINDOW_STEP_INVALID", "窗口步长必须是正 ISO-8601 Duration", "when.window.step")
            } else if (duration != null && parsed > duration) {
                error(issues, "WINDOW_STEP_TOO_LARGE", "窗口步长不能大于窗口时长", "when.window.step")
            }
        }
    }

    private fun validateBaseline(
        baseline: RuleBaselineDsl?,
        having: RuleHavingDsl?,
        issues: MutableList<RuleCompileIssue>,
        path: String,
    ) {
        val requiresBaseline = having?.requiresBaseline == true
        if (requiresBaseline && baseline == null) {
            error(issues, "BASELINE_REQUIRED", "差值或变化率指标必须配置 baseline 基线窗口", path)
            return
        }
        if (!requiresBaseline && baseline != null) {
            error(issues, "BASELINE_NOT_ALLOWED", "只有差值或变化率指标才能配置 baseline", path)
            return
        }
        if (baseline == null) return
        if (baseline.kind == RuleBaselineKind.FIXED_PERIOD && baseline.offset.isNullOrBlank()) {
            error(issues, "BASELINE_OFFSET_REQUIRED", "固定基线必须提供 offset 区间", "$path.offset")
        }
        if (baseline.kind != RuleBaselineKind.FIXED_PERIOD && baseline.offset != null) {
            error(issues, "BASELINE_OFFSET_NOT_ALLOWED", "环比和同比的 offset 由引擎推导，不需要手工配置", "$path.offset")
        }
        baseline.window?.let { validateWindow(it, issues, "$path.window") }
    }

    private fun validateHaving(having: RuleHavingDsl, issues: MutableList<RuleCompileIssue>, path: String) {
        val value = (having.value as? Number)?.toDouble()
        if (value == null || !value.isFinite()) {
            error(issues, "HAVING_VALUE_INVALID", "聚合阈值必须是有限数值", "$path.value")
            return
        }
        if (having.metric == RuleAggregateMetric.MATCH_RATIO && value !in 0.0..1.0) {
            error(issues, "HAVING_RATIO_INVALID", "聚合比例必须在 0 到 1 之间", "$path.value")
        }
        if (having.metric == RuleAggregateMetric.MATCHED_COUNT || having.metric == RuleAggregateMetric.TOTAL_COUNT) {
            if (value < 0) {
                error(issues, "HAVING_COUNT_INVALID", "聚合计数不能为负数", "$path.value")
            }
        }
        if (having.metric == RuleAggregateMetric.DELTA_RATIO && value !in -1.0..MAX_DELTA_RATIO) {
            error(issues, "HAVING_DELTA_RATIO_INVALID", "变化率必须在 -100% 到 $MAX_DELTA_RATIO 之间", "$path.value")
        }
        if (having.operator !in setOf(
                RuleComparisonOperator.EQ,
                RuleComparisonOperator.NE,
                RuleComparisonOperator.GT,
                RuleComparisonOperator.GE,
                RuleComparisonOperator.LT,
                RuleComparisonOperator.LE,
            )
        ) {
            error(issues, "HAVING_OPERATOR_INVALID", "聚合阈值只支持数值比较操作符", "$path.operator")
        }
    }

    private fun validateAction(
        action: RuleActionDsl,
        index: Int,
        whenType: RuleWhenType,
        actionIds: MutableSet<String>,
        issues: MutableList<RuleCompileIssue>,
    ): CompiledActionPlan {
        val path = "then[$index]"
        // 依赖只允许指向"之前"声明的动作：先校验依赖，再把自身加入集合，
        // 否则动作依赖自身会因为自身已在集合中而被误判为合法。
        if (action.dependsOn != null && action.dependsOn !in actionIds) {
            error(issues, "ACTION_DEPENDENCY_INVALID", "动作依赖 ${action.dependsOn} 不存在或尚未声明", "$path.dependsOn")
        }
        if (action.dependsOn == action.id) {
            error(issues, "ACTION_DEPENDENCY_SELF", "动作不能依赖自身", "$path.dependsOn")
        }
        if (!ACTION_ID.matches(action.id)) {
            error(issues, "ACTION_ID_INVALID", "动作 ID 只能包含字母、数字、下划线和短横线", "$path.id")
        } else if (!actionIds.add(action.id)) {
            error(issues, "ACTION_ID_DUPLICATE", "动作 ID ${action.id} 重复", "$path.id")
        }
        val definition = catalog.snapshot.actions.firstOrNull { it.type == action.action }
        if (definition == null) {
            error(issues, "ACTION_UNSUPPORTED", "不支持动作 ${action.action}", "$path.action")
        }
        if (action.repeat != null && definition?.supportsRepeat != true) {
            error(issues, "ACTION_REPEAT_UNSUPPORTED", "动作 ${action.action} 不支持 repeat 配置", "$path.repeat")
        }
        // 检测规则只描述告警本身（级别/内容），不再持有收件人、渠道、模板编码——
        // 这些由通知策略统一定义。对历史 DSL  tolerate 旧字段但给出告警，不阻断编译。
        val templateKeys = when (action.action) {
            RuleActionType.CREATE_ALARM -> listOf("messageTemplate")
            RuleActionType.CREATE_WORK_ORDER -> listOf("title", "description")
            RuleActionType.DEVICE_ACTION -> listOf("value")
            else -> emptyList()
        }
        templateKeys.forEach { key ->
            val template = action.params[key]?.toString()
            if (!template.isNullOrBlank()) validateTemplateVariables(template, whenType, issues, "$path.params.$key")
        }
        if (action.action == RuleActionType.CREATE_ALARM) {
            val notificationOnly = action.params.keys.filter { it in setOf("recipient", "channel", "templateCode") }
            if (notificationOnly.isNotEmpty()) {
                warning(issues, "ACTION_NOTIFICATION_PARAM_DEPRECATED",
                    "参数 ${notificationOnly.joinToString()} 已由通知策略承载，规则侧不再生效", "$path.params")
            }
            val template = action.params["messageTemplate"]?.toString()
            if (template.isNullOrBlank()) {
                warning(issues, "ACTION_TEMPLATE_EMPTY",
                    "未提供消息模板，将使用默认告警内容；消息内容由通知策略模板最终决定", "$path.params.messageTemplate")
            }
        }
        action.repeat?.let { repeat ->
            repeat.total?.let { total ->
                if (total !in 1..MAX_REPEAT_TOTAL) {
                    error(issues, "REPEAT_TOTAL_INVALID", "repeat.total 必须在 1 到 $MAX_REPEAT_TOTAL 之间", "$path.repeat.total")
                }
            }
            val delay = runCatching { Duration.parse(repeat.delay) }.getOrNull()
            if (delay == null || delay.isZero || delay.isNegative || delay > MAX_REPEAT_DELAY) {
                error(issues, "REPEAT_DELAY_INVALID", "repeat.delay 必须是 0 到 $MAX_REPEAT_DELAY 之间的正 Duration", "$path.repeat.delay")
            }
            if (repeat.stopOn.isEmpty()) {
                error(issues, "REPEAT_STOP_REQUIRED", "repeat.stopOn 至少需要一个停止条件", "$path.repeat.stopOn")
            }
        }

        val idempotency = "tenant:{tenantId}:episode:{episodeId}:action:${action.id}"
        return CompiledActionPlan(
            id = action.id,
            action = action.action,
            dependsOn = action.dependsOn,
            params = action.params,
            repeat = action.repeat,
            idempotencyKey = idempotency,
        )
    }

    /**
     * 模板占位符静态校验：未知变量在编译期告警，避免运行时原样输出 `${xxx}` 才发现配错。
     * 聚合专有变量用于单条件规则时也告警——此类变量不会注入上下文，渲染结果会是空串。
     */
    private fun validateTemplateVariables(
        template: String,
        whenType: RuleWhenType,
        issues: MutableList<RuleCompileIssue>,
        path: String,
    ) {
        val declared = catalog.snapshot.templateVariables.associateBy { it.code }
        val used = extractTemplateVariables(template)
        val unknown = used - declared.keys
        if (unknown.isNotEmpty()) {
            warning(issues, "TEMPLATE_VARIABLE_UNKNOWN",
                "模板变量 ${unknown.joinToString()} 不在可用变量清单中，将按空串渲染", path)
        }
        if (whenType != RuleWhenType.AGGREGATE) {
            val aggregateOnly = used.filter { declared[it]?.scope == RuleTemplateVariableScope.AGGREGATE }
            if (aggregateOnly.isNotEmpty()) {
                warning(issues, "TEMPLATE_VARIABLE_AGGREGATE_ONLY",
                    "模板变量 ${aggregateOnly.joinToString()} 仅聚合规则可用，当前为单条件规则", path)
            }
        }
    }

    private fun validateSample(sample: RuleTestSampleDsl, index: Int, issues: MutableList<RuleCompileIssue>) {
        val path = "testSamples[$index]"
        if (sample.name.isBlank()) {
            error(issues, "TEST_SAMPLE_NAME_REQUIRED", "测试样例名称不能为空", "$path.name")
        }
        sample.facts.forEach { (field, _) -> resolveFact(field, issues, "$path.facts.$field") }
    }

    private fun buildQueryPlan(
        dsl: RuleDsl,
        source: RuleFactSourceDefinition?,
        dependencies: Set<String>,
        issues: MutableList<RuleCompileIssue>,
    ): FactQueryPlan? {
        if (issues.any { it.severity == RuleCompileSeverity.ERROR }) return null
        val facts = dependencies.map(catalog::requireFact)
        val paths = facts.map { it.path }
        val telemetry = facts.filter { it.sourceType == RuleFactSourceType.TELEMETRY }.mapTo(linkedSetOf()) { it.code }
        val window = dsl.`when`.window
        val points = if (window != null && telemetry.isNotEmpty()) {
            val duration = Duration.parse(window.duration)
            ((duration.seconds / 30).coerceAtLeast(1) * MAX_PLAN_OBJECTS).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        } else {
            0
        }
        val cost = when {
            points > 100_000 || facts.any { it.costLevel == RuleCostLevel.HIGH } -> RuleCostLevel.HIGH
            points > 10_000 || facts.any { it.costLevel == RuleCostLevel.MEDIUM } -> RuleCostLevel.MEDIUM
            else -> RuleCostLevel.LOW
        }
        if (cost == RuleCostLevel.HIGH) {
            warning(issues, "COST_BUDGET_HIGH", "规则查询成本较高，发布后请监控扫描量和评估耗时", "when")
        }
        val baseline = dsl.`when`.baseline
        val baselinePoints = if (baseline != null && telemetry.isNotEmpty()) {
            val baselineWindow = baseline.window?.duration ?: window?.duration
            val duration = baselineWindow?.let(Duration::parse) ?: Duration.ZERO
            ((duration.seconds / 30).coerceAtLeast(1) * MAX_PLAN_OBJECTS).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        } else {
            0
        }
        val totalPoints = (points.toLong() + baselinePoints).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        val totalCost = when {
            totalPoints > 100_000 || facts.any { it.costLevel == RuleCostLevel.HIGH } -> RuleCostLevel.HIGH
            totalPoints > 10_000 || facts.any { it.costLevel == RuleCostLevel.MEDIUM } -> RuleCostLevel.MEDIUM
            else -> RuleCostLevel.LOW
        }
        if (baseline != null) {
            warning(issues, "BASELINE_COST", "规则包含基线窗口，需要同时读取当前周期和历史周期数据", "when.baseline")
        }
        if (totalCost == RuleCostLevel.HIGH && cost != RuleCostLevel.HIGH) {
            warning(issues, "COST_BUDGET_HIGH", "规则查询成本较高，发布后请监控扫描量和评估耗时", "when")
        }
        return FactQueryPlan(
            rootFact = requireNotNull(source).rootFact,
            fields = dependencies,
            relationPaths = paths,
            telemetryFields = telemetry,
            window = window,
            aggregate = dsl.`when`.having?.metric,
            baseline = baseline,
            estimatedObjects = MAX_PLAN_OBJECTS,
            estimatedTelemetryPoints = totalPoints,
            estimatedCost = totalCost,
        )
    }

    private fun resolveSource(code: String, issues: MutableList<RuleCompileIssue>, path: String): RuleFactSourceDefinition? =
        runCatching { catalog.requireSource(code) }.getOrElse {
            error(issues, "SOURCE_UNKNOWN", it.message ?: "未知事实来源", path)
            null
        }

    private fun resolveFact(code: String, issues: MutableList<RuleCompileIssue>, path: String): RuleFactDefinition? =
        runCatching { catalog.requireFact(code) }.getOrElse {
            error(issues, "FACT_UNKNOWN", it.message ?: "未知事实字段", path)
            null
        }

    /**
     * 产品根对象没有自己的遥测值：条件语义为"任一成员设备命中"，聚合语义为"成员设备比例"，
     * 两者都由设备来源取数，因此产品作用域允许搭配 device 来源。
     */
    private fun compatibleRoot(scopeRoot: String, sourceRoot: String, whenType: RuleWhenType): Boolean =
        scopeRoot == sourceRoot || (scopeRoot == RuleFactCatalog.PRODUCT && sourceRoot == RuleFactCatalog.DEVICE)

    private fun compatibleFact(fact: RuleFactDefinition, source: RuleFactSourceDefinition): Boolean {
        if (fact.rootFact == source.code) return true
        if (fact.rootFact == source.itemFactType) return true
        return false
    }

    private fun error(issues: MutableList<RuleCompileIssue>, code: String, message: String, path: String? = null) {
        if (issues.none { it.code == code && it.path == path }) {
            issues += RuleCompileIssue(RuleCompileSeverity.ERROR, code, message, path)
        }
    }

    private fun warning(issues: MutableList<RuleCompileIssue>, code: String, message: String, path: String? = null) {
        if (issues.none { it.code == code && it.path == path }) {
            issues += RuleCompileIssue(RuleCompileSeverity.WARNING, code, message, path)
        }
    }

    companion object {
        private val RULE_CODE = Regex("^[a-z][a-z0-9_]{2,63}$")
        private val ACTION_ID = Regex("^[A-Za-z][A-Za-z0-9_-]{0,63}$")

        /** 提取 ${name} 形式的占位符名称，名字只含字母数字点下划线。 */
        internal fun extractTemplateVariables(template: String): Set<String> {
            val result = linkedSetOf<String>()
            var cursor = 0
            while (true) {
                val start = template.indexOf("\${", cursor)
                if (start < 0) break
                val end = template.indexOf('}', start + 2)
                if (end < 0) break
                val name = template.substring(start + 2, end)
                if (name.isNotEmpty() && name.all { it.isLetterOrDigit() || it == '_' || it == '.' }) result += name
                cursor = end + 1
            }
            return result
        }
        private val MAX_WINDOW = Duration.ofDays(31)
        private val MAX_REPEAT_DELAY = Duration.ofDays(7)
        private const val MAX_REPEAT_TOTAL = 100
        private const val MAX_PLAN_OBJECTS = 10_000
        private const val MAX_DELTA_RATIO = 100.0
    }
}
