import { describe, expect, test } from 'bun:test'
import { defaultParamsFor, defaultRule } from '../frontend/views/iot/rule/engine/rule-defaults.mjs'

describe('规则编辑器默认动作', () => {
  test('默认告警模板只使用条件规则可用变量，不预埋聚合统计占位符', () => {
    const template = defaultParamsFor('CREATE_ALARM').messageTemplate
    expect(template).toBe('${rootObjectName}满足规则 ${ruleName}')
    expect(template).not.toContain('${matchedCount}')
    expect(template).not.toContain('${totalCount}')
  })

  test('新规则默认动作使用同一份条件规则模板', () => {
    const action = defaultRule().then[0]
    expect(action).toEqual({
      id: 'create_alarm',
      action: 'CREATE_ALARM',
      params: defaultParamsFor('CREATE_ALARM'),
    })
  })
})
