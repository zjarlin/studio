/**
 * 回归：旧 JVM 草稿里可选字段会被序列化成 null（scope.filter / when.window /
 * when.having / action.repeat）。编译器与求值器必须按「未配置」处理，否则
 * `PUT /iot/general-rule-engine/update` 在解引用 null 时直接 500。
 */
import { describe, expect, test } from 'bun:test'
import { compilerCatalogView } from '../backend/service/rule-catalog.ts'
import { RuleCompiler } from '../backend/service/rule-compiler.ts'
import { evaluate, type EvaluationContext } from '../backend/service/rule-evaluator.ts'
import type { RuleDsl } from '../shared/index.ts'

const catalog = {
  ...compilerCatalogView(),
  facts: [
    ...compilerCatalogView().facts,
    {
      code: 'device.telemetry.temperature',
      name: '温度',
      dataType: 'NUMBER' as const,
      sourceType: 'TELEMETRY',
      rootFact: 'device',
      operators: ['EQ', 'NE', 'GT', 'GE', 'LT', 'LE'] as const,
    },
  ],
}
const compiler = new RuleCompiler(catalog)

/** 与线上 PUT 请求体一致的形状：可选键显式为 null。 */
function legacyDsl(): RuleDsl {
  return {
    dslVersion: '1.0',
    ruleCode: 'scode',
    name: 'sname',
    description: '',
    scope: {
      filter: null,
      targets: { deviceIds: [], productIds: [] },
      rootFact: 'device',
      filterExpression: null,
    },
    when: {
      type: 'CONDITION',
      having: null,
      source: 'device',
      window: null,
      baseline: null,
      predicate: {
        left: null,
        type: 'GROUP',
        right: null,
        values: [],
        children: [{
          left: 'device.telemetry.temperature',
          type: 'CONDITION',
          right: 22,
          values: [],
          children: [],
          operator: 'EQ',
          groupOperator: null,
        }],
        operator: null,
        groupOperator: 'AND',
      },
    },
    then: [{
      id: 'create_alarm',
      action: 'CREATE_ALARM',
      params: {
        level: 'NORMAL',
        messageTemplate: '${rootObjectName}满足规则 ${name}，命中 ${matchedCount}/${totalCount}',
      },
      repeat: null,
      dependsOn: null,
    }],
    triggerModes: ['SCHEDULE'],
    testSamples: [],
  } as unknown as RuleDsl
}

describe('旧规则草稿的 null 可选字段', () => {
  test('编译器不抛异常，校验通过；聚合模板变量只给 WARNING', () => {
    const dsl = legacyDsl()
    const result = compiler.validate(dsl)
    expect(result.valid).toBe(true)
    expect(result.issues.filter((issue) => issue.severity === 'ERROR')).toHaveLength(0)
    expect(result.issues.some((issue) =>
      issue.severity === 'WARNING' && issue.code === 'TEMPLATE_VARIABLE_AGGREGATE_ONLY')).toBe(true)
    expect(result.queryPlan?.fields).toContain('device.telemetry.temperature')
    expect(() => compiler.compile(dsl)).not.toThrow()
  })

  test('求值器跳过 null 的 scope.filter 并正常命中条件', () => {
    const context: EvaluationContext = {
      rootObjectId: '1001',
      rootObjectName: '1号反应池',
      facts: { 'device.telemetry.temperature': 22 },
      items: [],
      baselineItems: [],
      baselineAvailable: false,
    }
    const result = evaluate(compiler.compile(legacyDsl()), context)
    expect(result.matched).toBe(true)
  })
})
