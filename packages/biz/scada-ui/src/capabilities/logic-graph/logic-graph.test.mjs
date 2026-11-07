import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateGraph, NODE_TYPES, topoOrder, validateGraph } from './logic-graph.mjs'

const node = (id, type, extra = {}) => ({ id, type, ...extra })
const link = (from, to) => ({ from, to })

test('validateGraph 检查节点、连线端点与未知类型', () => {
  assert.deepEqual(validateGraph({ nodes: [node('a', NODE_TYPES.REALTIME_QUERY)], links: [] }), [])
  const dup = validateGraph({
    nodes: [node('a', NODE_TYPES.REALTIME_QUERY), node('a', NODE_TYPES.STATISTIC)]
  })
  assert.ok(dup.some((e) => e.includes('重复')))
  const badLink = validateGraph({
    nodes: [node('a', NODE_TYPES.REALTIME_QUERY)],
    links: [link('a', 'missing')]
  })
  assert.ok(badLink.some((e) => e.includes('连线终点不存在')))
  const badType = validateGraph({ nodes: [node('a', 'unknownType')] })
  assert.ok(badType.some((e) => e.includes('未知节点类型')))
})

test('validateGraph 检测环', () => {
  const errors = validateGraph({
    nodes: [node('a', NODE_TYPES.STATISTIC), node('b', NODE_TYPES.COMPARE)],
    links: [link('a', 'b'), link('b', 'a')]
  })
  assert.ok(errors.some((e) => e.includes('环')))
})

test('topoOrder 给出依赖顺序，含环时抛出', () => {
  const graph = {
    nodes: [
      node('src', NODE_TYPES.REALTIME_QUERY),
      node('sum', NODE_TYPES.STATISTIC),
      node('cmp', NODE_TYPES.COMPARE)
    ],
    links: [link('src', 'sum'), link('sum', 'cmp')]
  }
  assert.deepEqual(topoOrder(graph), ['src', 'sum', 'cmp'])
  assert.throws(
    () =>
      topoOrder({
        nodes: [node('a', NODE_TYPES.STATISTIC), node('b', NODE_TYPES.STATISTIC)],
        links: [link('a', 'b'), link('b', 'a')]
      }),
    /环/
  )
})

test('求值：实时取值 → 统计 → 比较 → 表格样式变换', () => {
  const graph = {
    nodes: [
      node('src', NODE_TYPES.REALTIME_QUERY, { key: 'temp' }),
      node('avg', NODE_TYPES.STATISTIC, { function: 'AVG' }),
      node('cmp', NODE_TYPES.COMPARE, { operator: 'GT', value: 60 }),
      node('style', NODE_TYPES.TABLE_RESTYLE, { target: 'table1', style: 'danger' })
    ],
    links: [link('src', 'avg'), link('avg', 'cmp'), link('cmp', 'style')]
  }
  const hot = evaluateGraph(graph, { samples: { temp: [70, 80, 90] } })
  assert.equal(hot.outputs.avg[0], 80)
  assert.equal(hot.outputs.cmp[0], true)
  assert.deepEqual(hot.actions, [
    { kind: 'restyle', target: 'table1', style: 'danger', active: true }
  ])

  const cool = evaluateGraph(graph, { samples: { temp: [10, 20, 30] } })
  assert.equal(cool.outputs.cmp[0], false)
  assert.deepEqual(cool.actions, [], '条件不成立时不应有动作')
})

test('求值：报警查询按级别过滤计数并驱动可见性', () => {
  const graph = {
    nodes: [
      node('alarm', NODE_TYPES.ALARM_QUERY, { level: 'SERIOUS' }),
      node('vis', NODE_TYPES.SET_VISIBILITY, { target: 'banner' })
    ],
    links: [link('alarm', 'vis')]
  }
  const result = evaluateGraph(graph, {
    alarms: [{ level: 'SERIOUS' }, { level: 'NORMAL' }, { level: 'SERIOUS' }]
  })
  assert.equal(result.outputs.alarm[0], 2)
  assert.deepEqual(result.actions, [{ kind: 'visibility', target: 'banner', visible: true }])
  const none = evaluateGraph(graph, { alarms: [{ level: 'NORMAL' }] })
  assert.equal(none.outputs.alarm[0], 0)
  assert.deepEqual(none.actions, [])
})

test('统计函数覆盖 SUM/AVG/MAX/MIN/COUNT/LAST，空输入返回 null', () => {
  const build = (fn) => ({
    nodes: [
      node('src', NODE_TYPES.REALTIME_QUERY, { key: 'v' }),
      node('agg', NODE_TYPES.STATISTIC, { function: fn })
    ],
    links: [link('src', 'agg')]
  })
  const context = { samples: { v: [1, 2, 3] } }
  assert.equal(evaluateGraph(build('SUM'), context).outputs.agg[0], 6)
  assert.equal(evaluateGraph(build('AVG'), context).outputs.agg[0], 2)
  assert.equal(evaluateGraph(build('MAX'), context).outputs.agg[0], 3)
  assert.equal(evaluateGraph(build('MIN'), context).outputs.agg[0], 1)
  assert.equal(evaluateGraph(build('COUNT'), context).outputs.agg[0], 3)
  assert.equal(evaluateGraph(build('LAST'), context).outputs.agg[0], 3)
  assert.equal(evaluateGraph(build('SUM'), { samples: { v: [] } }).outputs.agg[0], null)
})

test('比较运算符覆盖常规比较', () => {
  const build = (operator, value) => ({
    nodes: [
      node('src', NODE_TYPES.REALTIME_QUERY, { key: 'v' }),
      node('cmp', NODE_TYPES.COMPARE, { operator, value })
    ],
    links: [link('src', 'cmp')]
  })
  const context = { samples: { v: [5] } }
  assert.equal(evaluateGraph(build('GT', 3), context).outputs.cmp[0], true)
  assert.equal(evaluateGraph(build('LE', 5), context).outputs.cmp[0], true)
  assert.equal(evaluateGraph(build('EQ', 5), context).outputs.cmp[0], true)
  assert.equal(evaluateGraph(build('NE', 5), context).outputs.cmp[0], false)
  assert.equal(evaluateGraph(build('LT', 5), context).outputs.cmp[0], false)
})
