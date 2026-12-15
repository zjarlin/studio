/**
 * 规则 DSL 编译与校验：`RuleCompiler` 的 TS 对应（S3 补全）。
 *
 * JVM 基线（javap 抽取，见台账）：
 * - `validate(RuleDsl)` 顺序：dslVersion → ruleCode → name → triggerModes →
 *   when.source/rootFact → 表达式字段 → when.type(CONDITION/AGGREGATE) →
 *   then 动作 → testSamples → queryPlan → valid = issues 无 ERROR。
 * - `compile()` 只对含 ERROR 的 DSL 抛错；WARNING 不阻断，canonical DSL 强制
 *   `dslVersion = '1.0'`。
 * - 常量：RULE_CODE `^[a-z][a-z0-9_]{2,63}$`、ACTION_ID `^[A-Za-z][A-Za-z0-9_-]{0,63}$`、
 *   MAX_WINDOW 31d、MAX_REPEAT_DELAY 7d、MAX_REPEAT_TOTAL 100、MAX_PLAN_OBJECTS 10000、
 *   DELTA_RATIO ∈ [-1,100]、MATCH_RATIO ∈ [0,1]。
 *
 * 编译产物 `CompiledRule` 是内部类型（不进 shared 契约）：dsl + queryPlan + actionPlan。
 * `RuleCompileResult` 按 shared 口径只暴露 valid/issues/queryPlan。
 */
import { compareDecimal, parseDecimal } from './rule-number.ts'
import { validateMessageScript } from './rule-message.ts'
import type {
  RuleActionDsl,
  RuleComparisonOperator,
  RuleCompileIssue,
  RuleCompileResult,
  RuleDsl,
  RuleExpressionDsl,
} from '../../shared/index.ts'

type FactField = {
  readonly code: string
  readonly dataType: string
  readonly sourceType: string
  readonly rootFact: string
  readonly operators: readonly string[]
  readonly enumValues?: readonly string[]
  readonly aggregatable?: boolean
}

export interface FactCatalogView {
  readonly dslVersion: string
  readonly facts: readonly FactField[]
  readonly sources: ReadonlyArray<{ readonly code: string; readonly rootFact: string; readonly aggregateAllowed: boolean }>
  readonly actions: readonly string[]
}

/**
 * 编译产物里的查询计划。
 *
 * 与 `RuleCompileResult.queryPlan` 同形，额外保留窗口与聚合指标：周期复判要按
 * `window` 回看历史采样，`scheduledJob` 不能只拿一份被裁掉窗口的投影再去猜。
 */
export interface CompiledQueryPlan {
  readonly rootFact: string
  readonly fields: readonly string[]
  readonly estimatedObjects: number
  readonly estimatedTelemetryPoints: number
  readonly estimatedCost: string
  readonly window: { readonly type: string; readonly duration: string; readonly step?: string } | null
  readonly aggregate: string | null
  readonly baseline: unknown
}

export interface CompiledRule {
  readonly dsl: RuleDsl
  readonly fields: readonly string[]
  readonly actionIds: readonly string[]
  readonly queryPlan: CompiledQueryPlan
}

const RULE_CODE = /^[a-z][a-z0-9_]{2,63}$/
const ACTION_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
const MAX_REPEAT_TOTAL = 100
const TEMPLATE_VAR = /\$\{([A-Za-z0-9_.-]+)\}/g

/**
 * 旧 JVM / JSON 序列化会把可选对象写成 null（`scope.filter`、`when.window`、
 * `action.repeat` 等）。它们和 undefined 一样表示「未配置」，不能当成已配置去解引用。
 */
function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined
}

/** ISO-8601 Duration 的轻量解析：只用到天/时/分/秒，足够做预算校验。 */
function durationMs(text: string): number {
  const match = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text)
  if (match === null) return Number.NaN
  const [days = 0, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((v) => v === undefined ? 0 : Number(v))
  return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000
}

export class RuleCompiler {
  constructor(private readonly catalog: FactCatalogView) {}

  /** 遥测事实来自数据库，编译/校验时必须换成当前目录快照，不能沿用构造时的静态视图。 */
  withCatalog(catalog: FactCatalogView): RuleCompiler {
    return new RuleCompiler(catalog)
  }

  compile(dsl: RuleDsl): CompiledRule {
    const result = this.validate(dsl)
    if (!result.valid) {
      const error = result.issues.find((issue) => issue.severity === 'ERROR')
      throw new Error(error?.message ?? '规则校验失败')
    }
    const queryPlan = result.queryPlan
    return {
      dsl: { ...dsl, dslVersion: '1.0' },
      fields: queryPlan?.fields ?? [],
      actionIds: dsl.then.map((action) => action.id),
      queryPlan: {
        rootFact: queryPlan?.rootFact ?? dsl.scope.rootFact ?? '',
        fields: queryPlan?.fields ?? [],
        estimatedObjects: queryPlan?.estimatedObjects ?? 0,
        estimatedTelemetryPoints: queryPlan?.estimatedTelemetryPoints ?? 0,
        estimatedCost: queryPlan?.estimatedCost ?? 'LOW',
        // 单事实条件规则没有窗口；聚合规则必须有。保留 null 而不是空对象，
        // 让周期执行能区分“未配置窗口”和“窗口时长为零”。
        window: present(dsl.when.window)
          ? {
            type: dsl.when.window.type,
            duration: dsl.when.window.duration,
            ...(present(dsl.when.window.step) ? { step: dsl.when.window.step } : {}),
          }
          : null,
        aggregate: present(dsl.when.having) ? dsl.when.having.metric : null,
        baseline: present(dsl.when.baseline) ? dsl.when.baseline : null,
      },
    }
  }

  validate(dsl: RuleDsl): RuleCompileResult {
    const issues: RuleCompileIssue[] = []
    const fields = new Set<string>()

    if (dsl.dslVersion !== '1.0') this.error(issues, 'DSL_VERSION_UNSUPPORTED', '仅支持规则 DSL 1.0', 'dslVersion')
    if (!RULE_CODE.test(dsl.ruleCode)) {
      this.error(issues, 'RULE_CODE_INVALID', '规则编码只能包含小写字母、数字和下划线，且不能以数字开头', 'ruleCode')
    }
    if (dsl.name.trim().length === 0 || dsl.name.length > 80) {
      this.error(issues, 'RULE_NAME_INVALID', '规则名称不能为空且不能超过 80 个字符', 'name')
    }
    if (!present(dsl.triggerModes) || dsl.triggerModes.length === 0) {
      this.error(issues, 'TRIGGER_MODE_REQUIRED', '至少选择一种触发模式', 'triggerModes')
    } else if (Array.isArray(dsl.triggerModes)) {
      // 历史草稿可能仍带 BACKFILL：保留可读可改，但不让它变成再次保存的 ERROR。
      for (const mode of dsl.triggerModes) {
        if (mode === 'BACKFILL') {
          this.warning(issues, 'TRIGGER_MODE_UNSUPPORTED', '历史回放（BACKFILL）已下线，不会执行', 'triggerModes')
        }
      }
    }

    const source = this.catalog.sources.find((item) => item.code === dsl.when.source)
    if (source === undefined) this.error(issues, 'SOURCE_UNKNOWN', '未知事实来源', 'when.source')
    const rootFact = present(dsl.scope.rootFact) ? dsl.scope.rootFact : ''
    if (rootFact.trim().length === 0) this.error(issues, 'SCOPE_REQUIRED', '必须选择根业务对象', 'scope.rootFact')
    if (source !== undefined && rootFact !== '' && source.rootFact !== rootFact && source.code !== rootFact) {
      this.error(issues, 'SCOPE_MISMATCH', '事实来源与根业务对象不匹配', 'when.source')
    }

    if (present(dsl.scope.filter)) {
      this.validateCondition(dsl.scope.filter, issues, 'scope.filter', fields)
    }
    if (present(dsl.scope.filterExpression)) {
      this.validateExpression(dsl.scope.filterExpression, issues, 'scope.filterExpression', fields)
    }
    if (present(dsl.when.predicate)) {
      this.validateExpression(dsl.when.predicate, issues, 'when.predicate', fields)
    } else {
      this.error(issues, 'PREDICATE_REQUIRED', '规则必须配置触发条件', 'when.predicate')
    }

    if (dsl.when.type === 'CONDITION') {
      if (present(dsl.when.window) || present(dsl.when.having)) {
        this.error(issues, 'CONDITION_WINDOW_INVALID', '单事实条件不能配置窗口或聚合阈值', 'when')
      }
    } else {
      if (source !== undefined && !source.aggregateAllowed) {
        this.error(issues, 'AGGREGATE_SOURCE_UNSUPPORTED', '该事实来源不支持集合聚合', 'when.source')
      }
      if (!present(dsl.when.window)) this.error(issues, 'WINDOW_REQUIRED', '聚合事实必须配置时间窗口', 'when.window')
      else this.validateWindow(dsl.when.window, issues, 'when.window')
      if (!present(dsl.when.having)) this.error(issues, 'HAVING_REQUIRED', '聚合事实必须配置 having 阈值', 'when.having')
      else this.validateHaving(dsl.when.having, issues)
      if (dsl.when.having?.metric === 'DELTA_ABS' || dsl.when.having?.metric === 'DELTA_RATIO') {
        if (!present(dsl.when.baseline)) {
          this.error(issues, 'BASELINE_REQUIRED', '差值或变化率指标必须配置 baseline 基线窗口', 'when.baseline')
        }
      } else if (present(dsl.when.baseline)) {
        this.error(issues, 'BASELINE_NOT_ALLOWED', '只有差值或变化率指标才能配置 baseline', 'when.baseline')
      }
    }

    const actions = present(dsl.then) ? dsl.then : []
    if (actions.length === 0) this.error(issues, 'ACTION_REQUIRED', '规则至少需要一个动作', 'then')
    const actionIds = new Set<string>()
    for (const [index, action] of actions.entries()) {
      this.validateAction(action, index, actionIds, issues)
    }
    for (const action of actions) {
      for (const match of action.params?.messageTemplate?.toString().matchAll(TEMPLATE_VAR) ?? []) {
        this.validateTemplateVariable(match[1] ?? '', dsl.when.type, issues, 'then.params.messageTemplate')
      }
      // 设备动作的写入值同样支持模板变量，按同一口径收窄未知/聚合专属变量。
      for (const match of action.params?.value?.toString().matchAll(TEMPLATE_VAR) ?? []) {
        this.validateTemplateVariable(match[1] ?? '', dsl.when.type, issues, 'then.params.value')
      }
    }

    const estimatedTelemetryPoints = !present(dsl.when.window)
      ? 0
      : Math.min(Math.max(Math.round(durationMs(dsl.when.window.duration) / 1000), 30), 10000)
    // 基线窗口的采样预算与冻结 Kotlin `RuleCompiler.plan()` 同口径：基线自己的
    // window 优先，没有就用当前窗口；两者都没有时按零时长计。编译产物必须保留
    // baseline，否则 `RuleQueryService.baselineRange()` 在运行期无从推导历史区间。
    const baseline = present(dsl.when.baseline) ? dsl.when.baseline : null
    const baselineDuration = baseline?.window?.duration ?? dsl.when.window?.duration
    const baselinePoints = baseline === null
      ? 0
      : Math.min(Math.max(Math.round(durationMs(baselineDuration ?? 'P0D') / 1000), 30), 10000)
    const totalTelemetryPoints = Math.min(estimatedTelemetryPoints + baselinePoints, 10_000)
    const fieldsList = [...fields].slice(0, 10000)
    return {
      valid: !issues.some((issue) => issue.severity === 'ERROR'),
      issues,
      queryPlan: {
        rootFact,
        fields: fieldsList,
        estimatedObjects: Math.min(Math.max(fieldsList.length * 10, 0), 10000),
        estimatedTelemetryPoints: totalTelemetryPoints,
        estimatedCost: totalTelemetryPoints > 5000 || fieldsList.length > 20 ? 'HIGH' : totalTelemetryPoints > 1000 ? 'MEDIUM' : 'LOW',
        baseline,
      },
    }
  }

  private validateExpression(
    expression: RuleExpressionDsl,
    issues: RuleCompileIssue[],
    path: string,
    fields: Set<string>,
  ): void {
    if (expression.type === 'GROUP') {
      if (!present(expression.groupOperator)) {
        this.error(issues, 'GROUP_OPERATOR_REQUIRED', '条件组必须选择组合方式', path)
      }
      const children = expression.children ?? []
      if (children.length === 0) this.error(issues, 'GROUP_CHILDREN_REQUIRED', '条件组至少需要一个子条件', path)
      if (expression.groupOperator === 'NOT' && children.length !== 1) {
        this.error(issues, 'NOT_ARITY_INVALID', '非运算必须且只能包含一个子条件', path)
      }
      children.forEach((child, index) => this.validateExpression(child, issues, `${path}.children[${index}]`, fields))
      return
    }
    this.validateCondition(expression, issues, path, fields)
  }

  private validateCondition(
    expression: {
      readonly left?: string
      readonly operator?: RuleComparisonOperator
      readonly right?: unknown
      readonly values?: readonly unknown[]
    },
    issues: RuleCompileIssue[],
    path: string,
    fields: Set<string>,
  ): void {
    const left = expression.left ?? ''
    if (left === '') {
      this.error(issues, 'FACT_REQUIRED', '条件左侧必须选择事实字段', path)
      return
    }
    fields.add(left)
    const fact = this.catalog.facts.find((item) =>
      item.code === left
      || `${item.rootFact}.${item.code}` === left
      || item.code.endsWith(`.${left}`))
    if (fact === undefined) {
      this.error(issues, 'FACT_SOURCE_MISMATCH', `未知事实字段：${left}`, path)
      return
    }
    const operator = expression.operator
    if (operator === undefined) {
      this.error(issues, 'OPERATOR_REQUIRED', '条件必须选择操作符', path)
      return
    }
    if (!fact.operators.includes(operator)) {
      this.error(issues, 'OPERATOR_UNSUPPORTED', `字段 ${left} 不支持操作符 ${operator}`, path)
    }
    if (fact.dataType === 'ENUM' && present(fact.enumValues) && fact.enumValues.length > 0) {
      const unary = operator === 'IS_NULL' || operator === 'IS_NOT_NULL'
      if (!unary) {
        const supplied = present(expression.values) && ['IN', 'NOT_IN'].includes(operator)
          ? expression.values
          : [expression.right]
        for (const value of supplied) {
          if (value === undefined || value === null || value === '') continue
          if (!fact.enumValues.includes(String(value))) {
            this.error(issues, 'ENUM_VALUE_INVALID', `字段 ${left} 的值 ${String(value)} 不在允许的枚举内`, `${path}.${Array.isArray(expression.values) ? 'values' : 'right'}`)
          }
        }
      }
    }
  }

  private validateWindow(
    window: { readonly type: string; readonly duration: string; readonly step?: string },
    issues: RuleCompileIssue[],
    path: string,
  ): void {
    const millis = durationMs(window.duration)
    if (!Number.isFinite(millis) || millis <= 0) {
      this.error(issues, 'WINDOW_DURATION_INVALID', '窗口时长必须是正 ISO-8601 Duration', `${path}.duration`)
      return
    }
    if (millis > 31 * 24 * 3600 * 1000) {
      this.error(issues, 'WINDOW_TOO_LARGE', '窗口时长不能超过 31 天', `${path}.duration`)
    }
    if (window.type === 'SLIDING') {
      if (!present(window.step)) {
        this.error(issues, 'WINDOW_STEP_REQUIRED', '滑动窗口必须配置 step', `${path}.step`)
        return
      }
      const step = durationMs(window.step)
      if (!Number.isFinite(step) || step <= 0) {
        this.error(issues, 'WINDOW_STEP_INVALID', '窗口步长必须是正 ISO-8601 Duration', `${path}.step`)
      } else if (step > millis) {
        this.error(issues, 'WINDOW_STEP_TOO_LARGE', '窗口步长不能大于窗口时长', `${path}.step`)
      }
    }
  }

  private validateHaving(
    having: { readonly metric: string; readonly operator: string; readonly value: number },
    issues: RuleCompileIssue[],
  ): void {
    // 读库后的聚合阈值可能是保真数字标记；范围判断继续走十进制比较，
    // 不让 19 位整数先经过 Number()。
    const value = parseDecimal(having.value)
    if (value === null) {
      this.error(issues, 'HAVING_VALUE_INVALID', '聚合阈值必须是有限数值', 'when.having.value')
      return
    }
    const zero = parseDecimal('0')
    const one = parseDecimal('1')
    const negativeOne = parseDecimal('-1')
    const hundred = parseDecimal('100')
    if (zero === null || one === null || negativeOne === null || hundred === null) {
      throw new Error('规则编译器的十进制常量初始化失败')
    }
    if (having.metric === 'MATCH_RATIO' && (compareDecimal(value, zero) < 0 || compareDecimal(value, one) > 0)) {
      this.error(issues, 'HAVING_RATIO_INVALID', '聚合比例必须在 0 到 1 之间', 'when.having.value')
    }
    if ((having.metric === 'MATCHED_COUNT' || having.metric === 'TOTAL_COUNT') && compareDecimal(value, zero) < 0) {
      this.error(issues, 'HAVING_COUNT_INVALID', '聚合计数不能为负数', 'when.having.value')
    }
    if (having.metric === 'DELTA_RATIO' && (compareDecimal(value, negativeOne) < 0 || compareDecimal(value, hundred) > 0)) {
      this.error(issues, 'HAVING_DELTA_RATIO_INVALID', '变化率必须在 -100% 到 100 之间', 'when.having.value')
    }
    if (!['EQ', 'NE', 'GT', 'GE', 'LT', 'LE'].includes(having.operator)) {
      this.error(issues, 'HAVING_OPERATOR_INVALID', '聚合阈值只支持数值比较操作符', 'when.having.operator')
    }
  }

  private validateAction(
    action: RuleActionDsl,
    index: number,
    actionIds: Set<string>,
    issues: RuleCompileIssue[],
  ): void {
    const path = `then[${index}]`
    if (!ACTION_ID.test(action.id)) {
      this.error(issues, 'ACTION_ID_INVALID', '动作 ID 只能包含字母、数字、下划线和短横线', `${path}.id`)
    }
    if (actionIds.has(action.id)) {
      this.error(issues, 'ACTION_ID_DUPLICATE', `动作 ID 重复：${action.id}`, `${path}.id`)
    }
    actionIds.add(action.id)
    if (action.dependsOn === action.id) {
      this.error(issues, 'ACTION_DEPENDENCY_SELF', '动作不能依赖自身', `${path}.dependsOn`)
    }
    if (!this.catalog.actions.includes(action.action)) {
      this.error(issues, 'ACTION_UNSUPPORTED', `不支持的动作：${action.action}`, `${path}.action`)
    }
    if (present(action.repeat)) {
      const total = action.repeat.total
      if (!present(total) || total < 1 || total > MAX_REPEAT_TOTAL) {
        this.error(issues, 'REPEAT_TOTAL_INVALID', `repeat.total 必须在 1 到 ${MAX_REPEAT_TOTAL} 之间`, `${path}.repeat.total`)
      }
      const delay = durationMs(action.repeat.delay)
      if (!Number.isFinite(delay) || delay < 0 || delay > 7 * 24 * 3600 * 1000) {
        this.error(issues, 'REPEAT_DELAY_INVALID', 'repeat.delay 必须是 0 到 7 天的 Duration', `${path}.repeat.delay`)
      }
      if (!present(action.repeat.stopOn) || action.repeat.stopOn.length === 0) {
        this.error(issues, 'REPEAT_STOP_REQUIRED', 'repeat.stopOn 至少需要一个停止条件', `${path}.repeat.stopOn`)
      }
    }
    if (action.action === 'SEND_NOTIFICATION'
      && (present(action.params?.recipient) || present(action.params?.channel) || present(action.params?.templateCode))) {
      this.warning(issues, 'ACTION_NOTIFICATION_PARAM_DEPRECATED', '发送通知已由通知策略承载，请在通知策略中配置接收人与渠道', `${path}.params`)
    }
    if (action.action === 'CREATE_ALARM' || action.action === 'SHOW_POPUP') {
      this.validateMessageAction(action, issues, path)
    }
    if (action.action === 'DEVICE_ACTION') {
      this.validateDeviceAction(action, issues, path)
    }
  }

  /**
   * 文案动作的消息来源：默认 `${变量}` 模板；切到 SCRIPT 时校验 TS 源码。
   *
   * 这里只编译、不执行用户代码：保存阶段不应该触发回调里的副作用或死循环。
   * 运行期错误由 `renderActionMessage()` 回退模板，并在动作回执里留痕。
   */
  private validateMessageAction(action: RuleActionDsl, issues: RuleCompileIssue[], path: string): void {
    const mode = action.params?.messageMode
    if (mode !== undefined && mode !== 'TEMPLATE' && mode !== 'SCRIPT') {
      this.error(issues, 'MESSAGE_MODE_INVALID', '消息来源只能是 TEMPLATE 或 SCRIPT', `${path}.params.messageMode`)
      return
    }
    if (mode !== 'SCRIPT') return
    const problem = validateMessageScript(action.params?.messageScript)
    if (problem !== null) {
      this.error(issues, 'MESSAGE_SCRIPT_INVALID', problem, `${path}.params.messageScript`)
    }
  }

  /**
   * 设备动作参数形状校验。
   *
   * 新子命令只认 `WRITE_PROPERTY` / `INVOKE_METHOD`：前者必须给属性标识，后者必须给
   * 方法标识。历史 DSL 里照搬自 SCADA 画面动作的旧命令（`WRITE_INPUT` 等）不阻断保存，
   * 只发 WARNING：运行时不会下发，避免存量规则编辑即 500。
   */
  private validateDeviceAction(action: RuleActionDsl, issues: RuleCompileIssue[], path: string): void {
    const params = action.params ?? {}
    const command = typeof params.command === 'string' ? params.command : ''
    const KNOWN_COMMANDS = new Set(['WRITE_PROPERTY', 'INVOKE_METHOD'])
    const LEGACY_COMMANDS = new Set([
      'WRITE_INPUT', 'WRITE_DEVICE', 'SET_VARIABLE', 'RUN_FLOW', 'RUN_SCRIPT', 'HTTP_REQUEST',
    ])
    if (!present(command)) {
      this.error(issues, 'DEVICE_COMMAND_REQUIRED', '设备动作必须选择子命令', `${path}.params.command`)
      return
    }
    if (!KNOWN_COMMANDS.has(command)) {
      if (LEGACY_COMMANDS.has(command)) {
        this.warning(issues, 'DEVICE_COMMAND_LEGACY', `历史命令 ${command} 未装配下发落点，不会真正执行`, `${path}.params.command`)
      } else {
        this.error(issues, 'DEVICE_COMMAND_UNSUPPORTED', `不支持的设备动作命令：${command}`, `${path}.params.command`)
      }
      return
    }
    const key = command === 'WRITE_PROPERTY' ? params.propertyKey : params.methodKey
    if (!present(key) || String(key).trim() === '') {
      const label = command === 'WRITE_PROPERTY' ? '属性标识' : '方法标识'
      this.error(issues, 'DEVICE_TARGET_KEY_REQUIRED', `设备动作必须填写${label}`, `${path}.params.${command === 'WRITE_PROPERTY' ? 'propertyKey' : 'methodKey'}`)
    }
    this.validateHour(params.startHour, issues, `${path}.params.startHour`)
    this.validateHour(params.endHour, issues, `${path}.params.endHour`)
  }

  /** 生效时段小时：空值或 0-23 的整数，其余报 ERROR。 */
  private validateHour(value: unknown, issues: RuleCompileIssue[], path: string): void {
    if (value === null || value === undefined) return
    const hour = Number(value)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      this.error(issues, 'DEVICE_WINDOW_HOUR_INVALID', '生效时段必须是 0 到 23 的整数', path)
    }
  }

  /**
   * JVM `RuleCompiler.validateTemplateVariables` 对未知变量与聚合专属变量都只发
   * WARNING（javap 里两处都调 `warning`），不是 ERROR。历史规则里普遍带着
   * `${matchedCount}/${totalCount}`，升级成 ERROR 会让任何一次编辑保存都 500。
   */
  private validateTemplateVariable(code: string, whenType: string, issues: RuleCompileIssue[], path: string): void {
    if (code === '' || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(code)) {
      this.warning(issues, 'TEMPLATE_VARIABLE_UNKNOWN', `未知模板变量：${code}`, path)
      return
    }
    const aggregateOnly = ['matchedCount', 'totalCount', 'matchRatio', 'baselineRatio']
    if (whenType === 'CONDITION' && aggregateOnly.includes(code)) {
      this.warning(issues, 'TEMPLATE_VARIABLE_AGGREGATE_ONLY', `模板变量 ${code} 仅可用于聚合规则`, path)
    }
  }

  private error(issues: RuleCompileIssue[], code: string, message: string, path: string): void {
    issues.push({ severity: 'ERROR', code, message, path })
  }

  private warning(issues: RuleCompileIssue[], code: string, message: string, path: string): void {
    issues.push({ severity: 'WARNING', code, message, path })
  }
}
