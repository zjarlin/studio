/**
 * S3 规则引擎核心逻辑单测：编译器（DSL 校验）与求值器（12 算子 + 聚合）。
 *
 * 不依赖 DB / HTTP / Bun.serve：直接 import backend 的纯函数模块，
 * 这样本机 `bun test` 就能证明「规则触发」这部分的算法是对的。
 */
import { describe, expect, test } from 'bun:test'
import { renderTemplate, normalizeControlValue } from '../backend/service/rule-engine-service.ts'
import { ruleFactCatalog } from '../backend/service/rule-catalog.ts'
import { compilerCatalogView } from '../backend/service/rule-catalog.ts'
import { RuleCompiler, type FactCatalogView } from '../backend/service/rule-compiler.ts'
import { DefaultDeviceControlPort } from '../backend/service/device-control-port.ts'
import {
  evaluate,
  evaluateCondition,
  evaluateExpression,
  type EvaluationContext,
} from '../backend/service/rule-evaluator.ts'
import type { RuleDsl } from '../shared/index.ts'

/** 模拟库里存在一个真实的「温度」物模型属性，而不是静态写死的假字段。 */
const catalog: FactCatalogView = {
  ...compilerCatalogView(),
  facts: [
    ...compilerCatalogView().facts,
    {
      code: 'device.telemetry.temperature',
      dataType: 'NUMBER',
      sourceType: 'TELEMETRY',
      rootFact: 'device',
      operators: ['EQ', 'NE', 'GT', 'GE', 'LT', 'LE'],
    },
  ],
}
const compiler = new RuleCompiler(catalog)

function conditionDsl(operator: 'GT' | 'EQ' | 'IN' | 'CONTAINS', right: unknown): RuleDsl {
  return {
    dslVersion: '1.0',
    ruleCode: 'temp_high',
    name: '温度过高',
    scope: { rootFact: 'device' },
    when: {
      type: 'CONDITION',
      source: 'device',
      predicate: { type: 'CONDITION', left: 'device.telemetry.temperature', operator, right },
    },
    then: [{ id: 'alarm', action: 'CREATE_ALARM', params: { messageTemplate: '温度 ${device.telemetry.temperature}' } }],
    triggerModes: ['SCHEDULE'],
    testSamples: [],
  }
}

function context(facts: Record<string, unknown>): EvaluationContext {
  return {
    rootObjectId: '1001',
    rootObjectName: '1号反应池',
    facts,
    items: [],
    baselineItems: [],
    baselineAvailable: false,
  }
}

describe('S3 规则编译器：DSL 校验', () => {
  test('编译产物保留窗口与聚合指标，供周期复判构造回看窗口', () => {
    const aggregate: RuleDsl = {
      dslVersion: '1.0',
      ruleCode: 'agg_rule',
      name: '聚合规则',
      scope: { rootFact: 'device' },
      when: {
        type: 'AGGREGATE',
        source: 'device',
        predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: 'ONLINE' },
        window: { type: 'TUMBLING', duration: 'PT15M' },
        having: { metric: 'MATCH_RATIO', operator: 'GT', value: 0.5 },
      },
      then: [{ id: 'alarm', action: 'CREATE_ALARM', params: {} }],
      triggerModes: ['SCHEDULE'],
      testSamples: [],
    }
    const compiled = new RuleCompiler(compilerCatalogView()).compile(aggregate)
    expect(compiled.queryPlan.window).toEqual({ type: 'TUMBLING', duration: 'PT15M' })
    expect(compiled.queryPlan.aggregate).toBe('MATCH_RATIO')
    // 单事实条件规则没有窗口，编译产物里保留 null，不能被当成 0 时长。
    expect(compiler.compile(conditionDsl('GT', 80)).queryPlan.window).toBeNull()
  })

  test('编译产物保留基线声明，并把基线窗口计入遥测预算', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_RATIO', operator: 'GT', value: 0.2 },
      baseline: { kind: 'FIXED_PERIOD', offset: 'P7D', aggregate: 'AVG' },
    }
    const result = compiler.compile(dsl)
    // 运行期 `baselineRangeOf()` 从这里读 kind / offset；旧实现只保留 aggregate，
    // 基线区间永远推导不出来。
    expect(result.queryPlan.baseline).toEqual({ kind: 'FIXED_PERIOD', offset: 'P7D', aggregate: 'AVG' })
    // 当前窗口与基线窗口各 300 秒（PT5M），预算相加而不是只算一边。
    expect(result.queryPlan.estimatedTelemetryPoints).toBe(600)
  })

  test('合法 CONDITION 规则编译通过，queryPlan 含引用字段', () => {
    const result = compiler.validate(conditionDsl('GT', 80))
    expect(result.valid).toBe(true)
    expect(result.issues.filter((issue) => issue.severity === 'ERROR')).toHaveLength(0)
    expect(result.queryPlan?.fields).toContain('device.telemetry.temperature')
  })

  test('设备状态枚举与设备列表共用 ONLINE/OFFLINE/HEARTBEAT_LOST/DATA_ABNORMAL', () => {
    const statusFact = catalog.facts.find((fact) => fact.code === 'device.status')
    expect(statusFact?.enumValues).toEqual(['ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL'])
  })

  test('ENUM 事实只接受目录声明的枚举值', () => {
    for (const status of ['ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL']) {
      const dsl: RuleDsl = {
        ...conditionDsl('EQ', status),
        when: { type: 'CONDITION', source: 'device', predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: status } },
      }
      expect(compiler.validate(dsl).valid).toBe(true)
    }

    for (const bad of ['在线', '1', 'RUNNING', 'UNKNOWN']) {
      const dsl: RuleDsl = {
        ...conditionDsl('EQ', bad),
        when: { type: 'CONDITION', source: 'device', predicate: { type: 'CONDITION', left: 'device.status', operator: 'EQ', right: bad } },
      }
      const result = compiler.validate(dsl)
      expect(result.valid).toBe(false)
      expect(result.issues.some((issue) => issue.code === 'ENUM_VALUE_INVALID')).toBe(true)
    }

    const multi: RuleDsl = {
      ...conditionDsl('IN', undefined),
      when: { type: 'CONDITION', source: 'device', predicate: { type: 'CONDITION', left: 'device.status', operator: 'IN', values: ['ONLINE', 'OFFLINE'] } },
    }
    expect(compiler.validate(multi).valid).toBe(true)
  })

  test('非法 ruleCode / 不支持的算子 / 缺动作都报 ERROR', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.ruleCode = 'Bad Code'
    dsl.when.predicate.operator = 'NOPE' as never
    dsl.then = []
    const result = compiler.validate(dsl)
    const codes = result.issues.filter((issue) => issue.severity === 'ERROR').map((issue) => issue.code)
    expect(result.valid).toBe(false)
    expect(codes).toContain('RULE_CODE_INVALID')
    expect(codes).toContain('OPERATOR_UNSUPPORTED')
    expect(codes).toContain('ACTION_REQUIRED')
  })

  test('CONDITION 规则配 window 被拒；AGGREGATE 缺 having 被拒', () => {
    const condition = conditionDsl('EQ', 1)
    condition.when.window = { type: 'CONTINUOUS', duration: 'PT5M' }
    expect(compiler.validate(condition).issues.some((issue) => issue.code === 'CONDITION_WINDOW_INVALID')).toBe(true)

    const aggregate = conditionDsl('EQ', 1)
    aggregate.when.type = 'AGGREGATE'
    const result = compiler.validate(aggregate)
    const codes = result.issues.map((issue) => issue.code)
    expect(codes).toContain('WINDOW_REQUIRED')
    expect(codes).toContain('HAVING_REQUIRED')
  })

  test('重复 action id 与未知动作被拒', () => {
    const dsl = conditionDsl('GT', 1)
    dsl.then = [
      { id: 'a', action: 'CREATE_ALARM', params: {} },
      { id: 'a', action: 'SEND_NOTIFICATION', params: {} },
      { id: 'b', action: 'NOT_AN_ACTION' as never, params: {} },
    ]
    const codes = compiler.validate(dsl).issues.map((issue) => issue.code)
    expect(codes).toContain('ACTION_ID_DUPLICATE')
    expect(codes).toContain('ACTION_UNSUPPORTED')
  })

  test('WebSocket 弹窗动作接受消息模板，并与入告警库可同时出现', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.then = [
      { id: 'popup', action: 'SHOW_POPUP', params: { level: 5, messageTemplate: '${rootObjectName}温度 ${device.telemetry.temperature}' } },
      { id: 'alarm', action: 'CREATE_ALARM', params: { level: 3, messageTemplate: '${rootObjectName}超过阈值' } },
    ]
    const result = compiler.validate(dsl)
    expect(result.valid).toBe(true)
    expect(result.issues.map((issue) => issue.code)).not.toContain('ACTION_NOTIFICATION_PARAM_DEPRECATED')
  })

  test('消息 TypeScript 回调：保存前拦截语法错误与缺少导出', () => {
    const scriptDsl = (source: string): RuleDsl => ({
      ...conditionDsl('GT', 80),
      then: [{
        id: 'alarm',
        action: 'CREATE_ALARM',
        params: { messageMode: 'SCRIPT', messageScript: source, messageTemplate: '兜底' },
      }],
    })
    expect(compiler.validate(scriptDsl(
      'export default (datas: RuleMessageDatas): string => `${datas.rootObjectName}`',
    )).valid).toBe(true)

    const noExport = compiler.validate(scriptDsl('const x = 1'))
    expect(noExport.valid).toBe(false)
    expect(noExport.issues.some((issue) => issue.code === 'MESSAGE_SCRIPT_INVALID')).toBe(true)

    const syntax = compiler.validate(scriptDsl('export default ('))
    expect(syntax.valid).toBe(false)
    expect(syntax.issues.some((issue) => issue.code === 'MESSAGE_SCRIPT_INVALID')).toBe(true)
  })

  test('读库后的保真数字阈值仍能通过聚合 DSL 校验', () => {
    const exact = Object.assign(Object.create(null) as Record<string, unknown>, { rawJSON: '9007199254740993' })
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'device.telemetry.temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCHED_COUNT', operator: 'GE', value: exact as unknown as number },
    }
    const result = compiler.validate(dsl)
    expect(result.valid).toBe(true)
    expect(result.issues.map((issue) => issue.code)).not.toContain('HAVING_VALUE_INVALID')
  })
})

describe('S3 规则求值器：比较算子与表达式组', () => {
  test('12 个比较算子按 JVM 语义工作', () => {
    expect(evaluateCondition('a', 'IS_NULL', undefined, undefined, {})).toBe(true)
    expect(evaluateCondition('a', 'IS_NOT_NULL', null, undefined, { a: 1 })).toBe(true)
    expect(evaluateCondition('a', 'EQ', 2, undefined, { a: 2 })).toBe(true)
    expect(evaluateCondition('a', 'NE', 2, undefined, { a: 2 })).toBe(false)
    expect(evaluateCondition('a', 'GT', '2', undefined, { a: 3 })).toBe(true)
    expect(evaluateCondition('a', 'GE', 3, undefined, { a: 3 })).toBe(true)
    expect(evaluateCondition('a', 'LT', 3, undefined, { a: 2 })).toBe(true)
    expect(evaluateCondition('a', 'LE', 2, undefined, { a: 2 })).toBe(true)
    expect(evaluateCondition('a', 'IN', null, [1, 2, 3], { a: 2 })).toBe(true)
    expect(evaluateCondition('a', 'NOT_IN', null, [1, 2, 3], { a: 9 })).toBe(true)
    expect(evaluateCondition('a', 'CONTAINS', 'err', undefined, { a: 'error-500' })).toBe(true)
    expect(evaluateCondition('a', 'NOT_CONTAINS', 'err', undefined, { a: 'ok' })).toBe(true)
  })

  test("字段路径与字面量的 '.' 区分：right 含点按字段引用解析", () => {
    const facts = { device: { temperature: 90, threshold: 80 }, 'device.temperature': 90 }
    // JVM 口径：right 是含 '.' 的字符串时按字段路径解析，否则当字面量。
    expect(evaluateCondition('device.temperature', 'GT', 'device.threshold', undefined, facts)).toBe(true)
    expect(evaluateCondition('device.temperature', 'GT', 80, undefined, facts)).toBe(true)
  })

  test('AND 空组为 true、OR 空组为 false、NOT 必须单子', () => {
    expect(evaluateExpression({ type: 'GROUP', groupOperator: 'AND', children: [] }, {})).toBe(true)
    expect(evaluateExpression({ type: 'GROUP', groupOperator: 'OR', children: [] }, {})).toBe(false)
    expect(evaluateExpression({
      type: 'GROUP',
      groupOperator: 'NOT',
      children: [{ type: 'CONDITION', left: 'a', operator: 'EQ', right: 1 }],
    }, { a: 2 })).toBe(true)
    expect(() => evaluateExpression({ type: 'GROUP', groupOperator: 'NOT', children: [] }, {})).toThrow()
  })

  test('数值比较不经 Number()：19 位整数、浮点误差与科学计数法保持精确', () => {
    // 两个相邻 19 位整数在双精度里相等；精确比较必须区分。
    expect(evaluateCondition('a', 'GT', '9007199254740992', undefined, { a: '9007199254740993' })).toBe(true)
    expect(evaluateCondition('a', 'EQ', '9007199254740992', undefined, { a: '9007199254740993' })).toBe(false)
    expect(evaluateCondition('a', 'LT', '9223372036854775807', undefined, { a: '9223372036854775806' })).toBe(true)
    // 0.1 + 0.2 的双精度结果确实大于 0.3；精确比较保留这个事实。
    expect(evaluateCondition('a', 'GT', 0.3, undefined, { a: 0.1 + 0.2 })).toBe(true)
    expect(evaluateCondition('a', 'EQ', '0.30', undefined, { a: '0.3000' })).toBe(true)
    // 指数形式与定点形式是同一个值；前导零、正号与 -0 也按数值规范化。
    expect(evaluateCondition('a', 'EQ', '1e3', undefined, { a: '1000.000' })).toBe(true)
    expect(evaluateCondition('a', 'EQ', '+2', undefined, { a: '002' })).toBe(true)
    expect(evaluateCondition('a', 'EQ', 0, undefined, { a: '-0.0' })).toBe(true)
    // 非十进制文本仍不参与数值比较，避免把 'ONLINE' 当成 0 或无穷。
    expect(evaluateCondition('a', 'GT', 1, undefined, { a: 'ONLINE' })).toBe(false)
    expect(evaluateCondition('a', 'GT', 1, undefined, { a: '12px' })).toBe(false)
    // 读库后的阈值是 `JSON.rawJSON` 标记，比较仍要取标记里的十进制原文。
    const exact = Object.assign(Object.create(null) as Record<string, unknown>, { rawJSON: '9007199254740993' })
    expect(evaluateCondition('a', 'GT', exact, undefined, { a: '9007199254740994' })).toBe(true)
    expect(evaluateCondition('a', 'EQ', exact, undefined, { a: '9007199254740993' })).toBe(true)
  })

  test('条件命中的精确值进入 facts，供告警列保留原文', () => {
    const compiled = compiler.compile(conditionDsl('GT', '9007199254740992'))
    const matched = evaluate(compiled, context({ 'device.telemetry.temperature': '9007199254740993' }))
    expect(matched.matched).toBe(true)
    // 顶层是旧数值投影（双精度）；告警写侧读取的是 facts 里的精确文本。
    expect(matched.facts.actualValue).toBe('9007199254740993')
    expect(matched.facts.expectedValue).toBe('9007199254740992')
    expect(matched.actualValue).toBe(9007199254740992)
  })

  test('聚合阈值比较按精确十进制，不用浮点差误判', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCH_RATIO', operator: 'EQ', value: 0.1 },
    }
    const compiled = compiler.compile(dsl)
    const result = evaluate(compiled, {
      ...context({}),
      items: [
        // 命中 1 / 总 10；JS 里 1 / 10 仍为 0.1，这里锁定规范化的十进制表示。
        { id: '1', name: 'a', facts: { temperature: 90 }, samples: [] },
        ...Array.from({ length: 9 }, (_, index) => ({
          id: String(index + 2),
          name: `b${index}`,
          facts: { temperature: 60 },
          samples: [],
        })),
      ],
    })
    expect(result.matched).toBe(true)
    expect(result.facts.actualValue).toBe('0.1')
    expect(result.facts.expectedValue).toBe('0.1')
  })

  test('完整 evaluate：CONDITION 命中/未命中与 reason', () => {
    const compiled = compiler.compile(conditionDsl('GT', 80))
    expect(evaluate(compiled, context({ 'device.telemetry.temperature': 95 })).matched).toBe(true)
    const miss = evaluate(compiled, context({ 'device.telemetry.temperature': 60 }))
    expect(miss.matched).toBe(false)
    expect(miss.reason).toBe('条件不满足')
  })

  test('聚合：MATCH_RATIO 阈值命中，空来源不触发', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
    }
    const compiled = compiler.compile(dsl)
    const empty = evaluate(compiled, context({}))
    expect(empty.matched).toBe(false)
    expect(empty.reason).toBe('聚合来源为空，不触发')
    const matched = evaluate(compiled, {
      ...context({}),
      items: [
        { id: '1', name: 'a', facts: { temperature: 90 }, samples: [] },
        { id: '2', name: 'b', facts: { temperature: 60 }, samples: [] },
      ],
    })
    expect(matched.matched).toBe(true)
    expect(matched.facts.matchRatio).toBe(0.5)
  })

  test('聚合：缺基线数据不触发', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_RATIO', operator: 'GT', value: 10 },
      baseline: { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' },
    }
    const compiled = compiler.compile(dsl)
    const result = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: [] }],
    })
    expect(result.matched).toBe(false)
    expect(result.reason).toBe('基线窗口缺少数据，本次不触发')
    // 缺基线时也必须带出基线种类，执行记录靠它区分“未配置”和“没有数据”。
    expect(result.facts.baselineAvailable).toBe(false)
    expect(result.facts.baselineKind).toBe('PREVIOUS_PERIOD')
  })

  test('流式聚合摘要与内存 items 使用同一组 MATCH_RATIO 计数', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCH_RATIO', operator: 'GE', value: 0.5 },
    }
    const compiled = compiler.compile(dsl)
    const inMemory = evaluate(compiled, {
      ...context({}),
      items: [
        { id: '1', name: 'a', facts: { temperature: 90 }, samples: [] },
        { id: '2', name: 'b', facts: { temperature: 60 }, samples: [] },
      ],
    })
    const streamed = evaluate(compiled, {
      ...context({}),
      items: [],
      aggregateSummary: {
        totalCount: 2,
        matchedCount: 1,
        baselineItemCount: 0,
        baselineTotalCount: 0,
        baselineMatchedCount: 0,
      },
    })
    expect(streamed.matched).toBe(inMemory.matched)
    expect(streamed.facts.matchRatio).toBe(inMemory.facts.matchRatio)
    expect(streamed.facts.actualValue).toBe(inMemory.facts.actualValue)
  })

  test('流式摘要保留基线原始数量，零个连续证据仍按基线比例为 0 处理', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_RATIO', operator: 'GT', value: 0.2 },
      baseline: { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' },
    }
    const compiled = compiler.compile(dsl)
    const result = evaluate(compiled, {
      ...context({}),
      items: [],
      baselineAvailable: true,
      aggregateSummary: {
        totalCount: 3,
        matchedCount: 1,
        // 基线成员存在，但没有一条满足连续窗口；这与“完全没有基线成员”不同。
        baselineItemCount: 2,
        baselineTotalCount: 0,
        baselineMatchedCount: 0,
      },
    })
    expect(result.matched).toBe(false)
    expect(result.reason).toBe('基线值为 0，无法计算变化率，本次不触发')
    expect(result.facts.baselineAvailable).toBe(true)
    expect(result.facts.baselineRatio).toBe(0)
  })

  /**
   * 差值运算的两条语义钉死：
   *
   * 1. `DELTA_ABS` 比较的是当前命中比例减基线命中比例，基线比例为 0 仍有意义；
   * 2. `DELTA_RATIO` 是比例差，冻结 Kotlin 里 100% 对 50% 得 1.0，不是 100。
   */
  test('聚合差值：基线为零时 DELTA_ABS 正常比较，DELTA_RATIO 拒绝变化率', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_ABS', operator: 'GT', value: 0.2 },
      baseline: { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' },
    }
    const compiled = compiler.compile(dsl)
    const base = {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: [] }],
      baselineAvailable: true,
      baselineItems: [{ id: '1', name: 'a', facts: { temperature: 60 }, samples: [] }],
    }
    const delta = evaluate(compiled, base)
    expect(delta.matched).toBe(true)
    expect(delta.actualValue).toBe(1)
    expect(delta.facts.baselineAvailable).toBe(true)

    dsl.when.having = { metric: 'DELTA_RATIO', operator: 'GT', value: 0.2 }
    const ratio = evaluate(compiler.compile(dsl), base)
    expect(ratio.matched).toBe(false)
    expect(ratio.reason).toBe('基线值为 0，无法计算变化率，本次不触发')
    expect(ratio.facts.baselineAvailable).toBe(true)
  })

  test('聚合差值：DELTA_RATIO 是比例差而非百分数', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'TUMBLING', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_RATIO', operator: 'GT', value: 0.5 },
      baseline: { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' },
    }
    const compiled = compiler.compile(dsl)
    const result = evaluate(compiled, {
      ...context({}),
      items: [
        { id: '1', name: 'a', facts: { temperature: 90 }, samples: [] },
        { id: '2', name: 'b', facts: { temperature: 90 }, samples: [] },
      ],
      baselineAvailable: true,
      baselineItems: [
        { id: '1', name: 'a', facts: { temperature: 90 }, samples: [] },
        { id: '2', name: 'b', facts: { temperature: 60 }, samples: [] },
      ],
    })
    // 当前 2/2 = 1.0，基线 1/2 = 0.5，变化率 (1 - 0.5) / 0.5 = 1.0。
    expect(result.matched).toBe(true)
    expect(result.actualValue).toBe(1)
    expect(result.facts.baselineRatio).toBe(0.5)
  })

  test('聚合差值：基线样本同样要过连续窗口判定', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'DELTA_ABS', operator: 'GT', value: 0.2 },
      baseline: { kind: 'PREVIOUS_PERIOD', aggregate: 'AVG' },
    }
    const compiled = compiler.compile(dsl)
    const dense = (value: unknown) => ({
      id: '1',
      name: 'a',
      facts: { temperature: value },
      samples: ['2026-01-01T00:00:00Z', '2026-01-01T00:01:00Z', '2026-01-01T00:02:00Z',
        '2026-01-01T00:03:00Z', '2026-01-01T00:04:00Z', '2026-01-01T00:05:00Z']
        .map((sampledAt) => ({ sampledAt, quality: 'OK', value })),
    })
    // 基线只有两条相隔很远的样本：事实条件成立，但连续窗口不成立，不能算进基线命中。
    const gapped = {
      id: '1',
      name: 'a',
      facts: { temperature: 60 },
      samples: [
        { sampledAt: '2026-01-01T00:00:00Z', quality: 'OK', value: 60 },
        { sampledAt: '2026-01-01T00:10:00Z', quality: 'OK', value: 60 },
      ],
    }
    const result = evaluate(compiled, {
      ...context({}),
      items: [dense(90)],
      baselineAvailable: true,
      baselineItems: [gapped],
    })
    // 当前连续命中 1/1，基线连续命中 0/1，DELTA_ABS = 1 > 0.2。
    expect(result.matched).toBe(true)
    expect(result.facts.baselineRatio).toBe(0)
  })

  /**
   * CONTINUOUS 窗口的连续证据判定。
   *
   * 基线是冻结 Kotlin `RuleEvaluator.continuousEvidence()`：质量码必须精确等于
   * `OK`、值必须是数值、窗口锚在最后一条样本，且任一相邻间隔超过 60 秒即判否。
   * 四条断言各自钉住一处旧实现偏离，任何一条回退都会让这里变红。
   */
  test('聚合 CONTINUOUS 窗口：样本连续才计入命中', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCHED_COUNT', operator: 'EQ', value: 1 },
    }
    const compiled = compiler.compile(dsl)
    /** 每秒一条、覆盖 5 分钟的连续样本。 */
    const continuous = Array.from({ length: 301 }, (_, index) => ({
      sampledAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      quality: 'OK',
      value: 90,
    }))

    const matched = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: continuous }],
    })
    expect(matched.matched).toBe(true)

    // ① 质量码缺省不算 OK：整段样本没有质量码时，连续证据不成立。
    const missingQuality = continuous.map(({ sampledAt, value }) => ({ sampledAt, value }))
    const withoutQuality = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: missingQuality }],
    })
    expect(withoutQuality.matched).toBe(false)

    // ② 非数值样本同样不计入：字符串状态不能延长连续区间。
    const nonNumeric = continuous.map((sample) => ({ ...sample, value: 'RUNNING' }))
    const withText = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: nonNumeric }],
    })
    expect(withText.matched).toBe(false)

    // ③ 中间出现 61 秒空档即判否，后面的样本不能把空档「接上」。
    const gapped = continuous.filter((_, index) => index < 100 || index > 160)
    const withGap = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: gapped }],
    })
    expect(withGap.matched).toBe(false)
  })

  test('聚合 CONTINUOUS 窗口：跨度按末条样本锚定，不按首条样本锚定', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT5M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCHED_COUNT', operator: 'EQ', value: 1 },
    }
    const compiled = compiler.compile(dsl)
    const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()
    // 首条样本到末条只隔 60 秒，远小于 5 分钟窗口；旧实现按首条锚定会误判通过。
    const short = [
      { sampledAt: at(0), quality: 'OK', value: 90 },
      { sampledAt: at(30), quality: 'OK', value: 90 },
      { sampledAt: at(60), quality: 'OK', value: 90 },
    ]
    const result = evaluate(compiled, {
      ...context({}),
      items: [{ id: '1', name: 'a', facts: { temperature: 90 }, samples: short }],
    })
    expect(result.matched).toBe(false)
  })

  test('聚合 CONTINUOUS 窗口：数值判定与 JVM 的 Number 同口径', () => {
    const dsl = conditionDsl('GT', 80)
    dsl.when = {
      type: 'AGGREGATE',
      source: 'device',
      window: { type: 'CONTINUOUS', duration: 'PT2M' },
      predicate: { type: 'CONDITION', left: 'temperature', operator: 'GT', right: 80 },
      having: { metric: 'MATCHED_COUNT', operator: 'EQ', value: 1 },
    }
    const compiled = compiler.compile(dsl)
    const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString()
    const evaluateWith = (value: unknown) => evaluate(compiled, {
      ...context({}),
      items: [{
        id: '1',
        name: 'a',
        facts: { temperature: 90 },
        samples: [at(0), at(60), at(120)].map((sampledAt) => ({ sampledAt, quality: 'OK', value })),
      }],
    }).matched

    // 19 位整数在 TS 侧是 `JSON.rawJSON` 标记（typeof 是 object），仍算数值样本。
    const exact = Object.assign(Object.create(null) as Record<string, unknown>, { rawJSON: '9007199254740993' })
    expect(evaluateWith(exact)).toBe(true)
    // 字符串 `"90"` 在 JVM 的 `as? Number` 下不是数值；放宽会与基线分叉。
    expect(evaluateWith('90')).toBe(false)
    expect(evaluateWith(true)).toBe(false)
    expect(evaluateWith(null)).toBe(false)
  })
})

describe('规则告警内容模板', () => {
  const context: EvaluationContext = {
    rootObjectId: '2001',
    rootObjectName: '1号泵',
    tenantId: null,
    facts: { 'device.telemetry.temperature': 95 },
    items: [],
    baselineItems: [],
    baselineAvailable: false,
  }

  test('ruleCode / ruleName 是合法占位符，不再原样落库', () => {
    expect(renderTemplate(
      '${rootObjectName}发现${ruleCode}发生告警，${ruleName}，当前${device.telemetry.temperature}',
      context,
      context.facts,
      { ruleCode: 'temp_high', ruleName: '温度过高' },
    )).toBe('1号泵发现temp_high发生告警，温度过高，当前95')
  })

  test('默认模板带规则编码；未知占位符保持原样', () => {
    const text = renderTemplate(undefined, context, context.facts, { ruleCode: 'temp_high' })
    expect(text).toBe('1号泵 触发告警：temp_high')
    expect(renderTemplate('${unknown}', context, context.facts, null)).toBe('${unknown}')
  })

  test('事实码含连字符（组件键带 -）也能替换，与目录插入的占位符一致', () => {
    const facts = { 'device.telemetry.modbus-tcp-model-a.instance1.temperature': 22 }
    expect(renderTemplate(
      '设备 ${rootObjectName} 满足规则 ${ruleName}，温度 ${device.telemetry.modbus-tcp-model-a.instance1.temperature}',
      context,
      facts,
      { ruleCode: 'sname', ruleName: 'sname' },
    )).toBe('设备 1号泵 满足规则 sname，温度 22')
    // 没提供值的事实仍整段原样保留，不能把连字符截断后部分匹配。
    expect(renderTemplate(
      '${device.telemetry.modbus-tcp-model-a.instance1.ph}',
      context,
      facts,
      null,
    )).toBe('${device.telemetry.modbus-tcp-model-a.instance1.ph}')
  })
})

describe('模板变量目录', () => {
  test('后端实际支持的变量都在清单里，且都带中文名与说明', () => {
    const codes = (ruleFactCatalog().templateVariables ?? []).map((item) => item.code)
    for (const code of ['rootObjectId', 'rootObjectName', 'ruleCode', 'ruleName']) {
      expect(codes).toContain(code)
    }
    for (const item of ruleFactCatalog().templateVariables ?? []) {
      expect(item.label.length).toBeGreaterThan(0)
      expect(item.description.length).toBeGreaterThan(0)
    }
  })
})

describe('设备动作参数校验', () => {
  const deviceActionDsl = (params: Record<string, unknown>): RuleDsl => ({
    ...conditionDsl('GT', 80),
    then: [{ id: 'act1', action: 'DEVICE_ACTION', params }],
  })

  test('写属性必须填属性标识，调方法必须填方法标识', () => {
    const noProperty = compiler.validate(deviceActionDsl({ command: 'WRITE_PROPERTY' }))
    expect(noProperty.valid).toBe(false)
    expect(noProperty.issues.some((i) => i.code === 'DEVICE_TARGET_KEY_REQUIRED')).toBe(true)

    const noMethod = compiler.validate(deviceActionDsl({ command: 'INVOKE_METHOD' }))
    expect(noMethod.valid).toBe(false)
    expect(noMethod.issues.some((i) => i.code === 'DEVICE_TARGET_KEY_REQUIRED')).toBe(true)
  })

  test('合法的写属性 / 调方法规则校验通过', () => {
    const write = compiler.validate(deviceActionDsl({ command: 'WRITE_PROPERTY', propertyKey: 'pumpSpeed', value: '1' }))
    expect(write.valid).toBe(true)
    const invoke = compiler.validate(deviceActionDsl({ command: 'INVOKE_METHOD', methodKey: 'startPump', value: '' }))
    expect(invoke.valid).toBe(true)
  })

  test('历史照搬命令只告警不阻断；未知命令报错', () => {
    const legacy = compiler.validate(deviceActionDsl({ command: 'WRITE_DEVICE' }))
    expect(legacy.issues.some((i) => i.code === 'DEVICE_COMMAND_LEGACY' && i.severity === 'WARNING')).toBe(true)

    const unknown = compiler.validate(deviceActionDsl({ command: 'NOPE' }))
    expect(unknown.valid).toBe(false)
    expect(unknown.issues.some((i) => i.code === 'DEVICE_COMMAND_UNSUPPORTED')).toBe(true)
  })

  test('生效时段小时必须在 0-23 整数区间', () => {
    const bad = compiler.validate(deviceActionDsl({
      command: 'WRITE_PROPERTY', propertyKey: 'k', startHour: 25, endHour: -1,
    }))
    expect(bad.issues.some((i) => i.code === 'DEVICE_WINDOW_HOUR_INVALID')).toBe(true)
  })
})

describe('设备控制端口 holder', () => {
  test('未装配 delegate 回执 NOT_CONFIGURED，不抛异常', async () => {
    const holder = new DefaultDeviceControlPort()
    const result = await holder.control({
      tenantId: null,
      deviceId: '1001',
      command: 'WRITE_PROPERTY',
      key: 'pumpSpeed',
      value: 1,
      requireOnline: true,
      requestKey: 'rule:x:act1',
    })
    expect(result.state).toBe('NOT_CONFIGURED')
  })

  test('setDelegate 后走真实现回执', async () => {
    const holder = new DefaultDeviceControlPort()
    holder.setDelegate({
      async control() { return { state: 'SUCCEEDED', externalRef: 'op-1' } },
    })
    const result = await holder.control({
      tenantId: null,
      deviceId: '1001',
      command: 'INVOKE_METHOD',
      key: 'startPump',
      value: null,
      requireOnline: true,
      requestKey: 'rule:x:act2',
    })
    expect(result.state).toBe('SUCCEEDED')
    expect(result.externalRef).toBe('op-1')
  })
})

describe('设备动作写入值归一', () => {
  test('数字 / 布尔字符串还原成标量，其余保持原样', () => {
    expect(normalizeControlValue('26')).toBe(26)
    expect(normalizeControlValue('-5.5')).toBe(-5.5)
    expect(normalizeControlValue('1e3')).toBe(1000)
    expect(normalizeControlValue('true')).toBe(true)
    expect(normalizeControlValue('false')).toBe(false)
  })

  test('已是标量原样保留，非数字文本不强行转换', () => {
    expect(normalizeControlValue(26)).toBe(26)
    expect(normalizeControlValue(true)).toBe(true)
    expect(normalizeControlValue('RUNNING')).toBe('RUNNING')
    expect(normalizeControlValue('')).toBe('')
    expect(normalizeControlValue(null)).toBeNull()
  })
})
