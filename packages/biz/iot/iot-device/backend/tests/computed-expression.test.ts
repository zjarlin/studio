import { describe, expect, test } from 'bun:test'
import {
  COMPUTED_MAX_DEPTH,
  type ComputedExpression,
} from '../../shared/computed-point.ts'
import {
  evaluateComputedExpression,
  parseComputedExpression,
  roundToPrecision,
} from '../service/computed-expression.ts'

/**
 * 表达式求值器与写侧解析器。
 *
 * 这两处都是「配错了也照样保存成功、但曲线永远是空的」的来源，所以用例按两条线写：
 * 求值只关心数学与失败语义，解析只关心「什么样的 JSON 不许进来」。
 */
const values = (entries: Record<string, number | null>): ReadonlyMap<string, number | null> =>
  new Map(Object.entries(entries))

describe('evaluateComputedExpression', () => {
  test('四则运算按树结构求值', () => {
    const expression: ComputedExpression = {
      op: 'DIV',
      left: { op: 'POINT', key: 'energy' },
      right: { op: 'MUL', left: { op: 'POINT', key: 'flow' }, right: { op: 'NUMBER', value: 2 } },
    }
    expect(evaluateComputedExpression(expression, values({ energy: 100, flow: 10 })).value).toBe(5)
  })

  test('除零返回空值而不是 Infinity', () => {
    const expression: ComputedExpression = {
      op: 'DIV',
      left: { op: 'NUMBER', value: 1 },
      right: { op: 'POINT', key: 'flow' },
    }
    const result = evaluateComputedExpression(expression, values({ flow: 0 }))
    expect(result.value).toBeNull()
    expect(result.error).toBe('除数为 0')
  })

  test('引用没有值的点位时给出键名', () => {
    const result = evaluateComputedExpression({ op: 'POINT', key: 'flow' }, values({}))
    expect(result.value).toBeNull()
    expect(result.error).toContain('flow')
  })

  test('Min / Max / Round / If / Abs / Sqrt', () => {
    const call = (fn: 'Abs' | 'Sqrt' | 'Min' | 'Max' | 'Round' | 'If', args: ComputedExpression[]): ComputedExpression =>
      ({ op: 'CALL', fn, args })
    expect(evaluateComputedExpression(call('Abs', [{ op: 'NUMBER', value: -3 }]), values({})).value).toBe(3)
    expect(evaluateComputedExpression(call('Sqrt', [{ op: 'NUMBER', value: 9 }]), values({})).value).toBe(3)
    expect(evaluateComputedExpression(call('Min', [{ op: 'NUMBER', value: 4 }, { op: 'NUMBER', value: 1 }]), values({})).value).toBe(1)
    expect(evaluateComputedExpression(call('Max', [{ op: 'NUMBER', value: 4 }, { op: 'NUMBER', value: 1 }]), values({})).value).toBe(4)
    expect(evaluateComputedExpression(
      call('Round', [{ op: 'NUMBER', value: 1.2345 }, { op: 'NUMBER', value: 2 }]),
      values({}),
    ).value).toBe(1.23)
    expect(evaluateComputedExpression(
      call('If', [{ op: 'NUMBER', value: 0 }, { op: 'NUMBER', value: 1 }, { op: 'NUMBER', value: 2 }]),
      values({}),
    ).value).toBe(2)
  })

  test('负数开方是数据问题，返回空值', () => {
    const result = evaluateComputedExpression({
      op: 'CALL',
      fn: 'Sqrt',
      args: [{ op: 'NUMBER', value: -1 }],
    }, values({}))
    expect(result.value).toBeNull()
    expect(result.error).toContain('负数')
  })

  test('NULL 常量等同于「不出数」', () => {
    expect(evaluateComputedExpression({ op: 'NULL' }, values({})).value).toBeNull()
  })
})

describe('parseComputedExpression', () => {
  test('接受合法树并按原结构还原', () => {
    const parsed = parseComputedExpression({
      op: 'ADD',
      left: { op: 'POINT', key: 'a' },
      right: { op: 'NUMBER', value: 1 },
    })
    expect(parsed).toEqual({ op: 'ADD', left: { op: 'POINT', key: 'a' }, right: { op: 'NUMBER', value: 1 } })
  })

  test('拒绝不认识的节点与函数', () => {
    expect(() => parseComputedExpression({ op: 'EXEC', script: 'rm -rf /' })).toThrow('不支持的表达式节点')
    expect(() => parseComputedExpression({ op: 'CALL', fn: 'Exec', args: [] })).toThrow('不支持的函数')
  })

  test('拒绝参数个数不对的函数调用', () => {
    expect(() => parseComputedExpression({ op: 'CALL', fn: 'If', args: [{ op: 'NULL' }] })).toThrow('3 个参数')
    expect(() => parseComputedExpression({ op: 'CALL', fn: 'Round', args: [] })).toThrow()
  })

  test('拒绝缺字段的二元节点', () => {
    expect(() => parseComputedExpression({ op: 'ADD', left: { op: 'NUMBER', value: 1 } })).toThrow('表达式节点必须是对象')
  })

  test('层级超过上限直接拒绝（防止病态树卡住采集线程）', () => {
    let node: Record<string, unknown> = { op: 'NUMBER', value: 1 }
    for (let index = 0; index < COMPUTED_MAX_DEPTH + 5; index += 1) {
      node = { op: 'NEG', value: node }
    }
    expect(() => parseComputedExpression(node)).toThrow('嵌套过深')
  })

  test('点位键为空不算合法引用', () => {
    expect(() => parseComputedExpression({ op: 'POINT', key: '  ' })).toThrow('缺少点位键')
  })
})

describe('roundToPrecision', () => {
  test('按小数位收口；非法精度原样返回', () => {
    expect(roundToPrecision(1.005, 2)).toBe(1)
    expect(roundToPrecision(1.2345, 2)).toBe(1.23)
    expect(roundToPrecision(1.2345, null)).toBe(1.2345)
    expect(roundToPrecision(1.2345, 9)).toBe(1.2345)
  })
})
