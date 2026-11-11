import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chartValueFrom,
  evaluateApiBinding,
  flattenPaths,
  parseValuePath,
  readValuePath,
  runApiScript
} from './api-value.mjs'
import { run } from '../runtime/script.mjs'
import { validateBinding } from './scene.mjs'

const base = { unit: '', decimals: 1, maxAgeMillis: 15000, runningValue: '', alarmValue: '' }

test('取值路径只用点号与下标，不执行表达式', () => {
  assert.deepEqual(parseValuePath('data.trend[0].value'), ['data', 'trend', 0, 'value'])
  assert.deepEqual(parseValuePath('items[12]'), ['items', 12])
  assert.equal(parseValuePath('a..b'), null)
  assert.equal(parseValuePath('a.b()'), null)
  assert.equal(parseValuePath('a[b]'), null)
  assert.equal(parseValuePath(''), null)
  assert.equal(parseValuePath('x'.repeat(201)), null)
})

test('按路径取值：缺失返回 undefined，不伪造 0', () => {
  const body = { data: { trend: [{ value: 5 }, { value: 7 }] }, enabled: true }
  assert.equal(readValuePath(body, 'data.trend[1].value'), 7)
  assert.equal(readValuePath(body, 'enabled'), true)
  assert.equal(readValuePath(body, 'data.missing'), undefined)
  assert.equal(readValuePath(body, 'data.trend[5].value'), undefined)
  assert.equal(readValuePath(body, 'data.trend.value'), undefined)
  assert.equal(readValuePath(null, 'a'), undefined)
})

test('图表数据归一：数组直接用，常见包裹字段取内层数组', () => {
  assert.deepEqual(chartValueFrom([1, 2]), [1, 2])
  assert.deepEqual(chartValueFrom({ code: 0, data: [3] }), [3])
  assert.deepEqual(chartValueFrom({ list: [4] }), [4])
  assert.equal(chartValueFrom(42), 42)
})

test('图元绑定的接口取值与位号/点位互斥，路径非法直接拒绝', () => {
  const api = validateBinding({
    api: { code: 'api_trend', path: 'data.trend[0].value', maxAgeMillis: 5000 },
    ...base
  })
  assert.equal(api.api.code, 'api_trend')
  assert.equal(api.api.path, 'data.trend[0].value')
  assert.equal(api.variableId, undefined)
  assert.throws(
    () =>
      validateBinding({
        api: { code: 'api_trend', path: 'data..value', maxAgeMillis: 5000 },
        ...base
      }),
    /invalidBinding/
  )
  assert.throws(
    () =>
      validateBinding({
        api: { code: 'api_trend', path: 'data', maxAgeMillis: 5000 },
        variableId: '12',
        ...base
      }),
    /invalidBinding/
  )
  assert.throws(
    () => validateBinding({ api: { code: 'api-trend', path: 'data', maxAgeMillis: 5000 }, ...base }),
    /invalidBinding/
  )
})

test('脚本可以遍历接口返回的数组并聚合', () => {
  const data = { rows: [{ value: 1 }, { value: 2 }, { value: 3 }], name: '总览' }
  const variables = runApiScript(
    run,
    [
      'total = 0',
      'for i = 0 to Count(data.rows) - 1',
      '  total = total + data.rows[i].value',
      'next',
      'label = data.name & "：" & total'
    ].join('\n'),
    data,
    JSON.stringify(data)
  )
  assert.equal(variables.total, 6)
  assert.equal(variables.label, '总览：6')
})

test('下标越界返回 null 供判空，取值本身仍严格报错', () => {
  // 越界读取返回 null，脚本可以用 IsNull 判空，不必先算长度。
  assert.deepEqual(runApiScript(run, 'missing = IsNull(data.rows[9])', { rows: [] }, ''), {
    missing: true
  })
  // 继续读成员说明配置写错了，抛错比静默给 0 更容易定位。
  assert.throws(() => runApiScript(run, 'x = data.rows[9].value', { rows: [] }, ''), /对象为空/)
})

test('脚本为空时视为未配置，返回空变量表', () => {
  assert.deepEqual(runApiScript(run, '   ', { a: 1 }, ''), {})
})

test('接口取值脚本的配置通过校验：path 与 script 至少一个', () => {
  const script = validateBinding({
    api: { code: 'api_rows', script: 'total = Count(data.rows)', maxAgeMillis: 5000 },
    ...base
  })
  assert.equal(script.api.script, 'total = Count(data.rows)')
  assert.equal(script.api.path, undefined)

  // 两者都给：脚本优先，但 path 仍要合法，避免「看着配了却没生效」。
  const both = validateBinding({
    api: { code: 'api_rows', path: 'data.rows', script: 'n = 1', maxAgeMillis: 5000 },
    ...base
  })
  assert.equal(both.api.path, 'data.rows')
  assert.equal(both.api.script, 'n = 1')

  assert.throws(
    () => validateBinding({ api: { code: 'api_rows', maxAgeMillis: 5000 }, ...base }),
    /invalidBinding/
  )
  assert.throws(
    () =>
      validateBinding({
        api: { code: 'api_rows', script: 'x'.repeat(8193), maxAgeMillis: 5000 },
        ...base
      }),
    /invalidBinding/
  )
})

test('单条取值：脚本优先于路径，缺配置直接报错', () => {
  const data = { rows: [{ value: 1 }, { value: 2 }], total: 3 }
  const script = 'value = 0\nfor i = 0 to Count(data.rows) - 1\n  value = value + data.rows[i].value\nnext'
  // 同时给 path 与 script：脚本结果胜出，path 不参与。
  assert.deepEqual(evaluateApiBinding({ code: 'a', path: 'total', script }, data, '', run).value, 3)
  // 只给 path：直接按路径取值（path 是相对响应根的）。
  assert.equal(evaluateApiBinding({ code: 'a', path: 'total' }, data, '', run).value, 3)
  // 都缺：报错而不是静默 undefined。
  assert.throws(() => evaluateApiBinding({ code: 'a' }, data, '', run), /缺少字段路径或取值脚本/)
})

test('响应体摊平为可绑定字段路径', () => {
  const entries = flattenPaths({
    code: 0,
    data: { rows: [{ value: 3, tag: 'a' }], ok: true },
    extra: null
  })
  const paths = entries.map((item) => item.path)
  assert.deepEqual(paths, ['code', 'data.rows[0].value', 'data.rows[0].tag', 'data.ok', 'extra'])
  assert.equal(entries.find((item) => item.path === 'extra').type, 'null')
  assert.equal(entries.find((item) => item.path === 'data.ok').type, 'boolean')
})

test('根为标量时路径是 $（整个响应体），undefined 返回空表', () => {
  assert.deepEqual(flattenPaths(42), [{ path: '$', type: 'number', preview: '42' }])
  assert.deepEqual(flattenPaths(undefined), [])
})

test('设备点位接口返回裸标量：$ 直接取回整个响应体', () => {
  // 后端 /iot/device/assembly/thing/properties/{key} 的响应体就是 777 / true 本身。
  assert.equal(readValuePath(777, '$'), 777)
  assert.equal(readValuePath(true, '$'), true)
  assert.equal(readValuePath(0, '$'), 0)
  assert.equal(readValuePath(null, '$'), null)
  assert.deepEqual(parseValuePath('$'), [])
  assert.equal(evaluateApiBinding({ code: 'a', path: '$' }, 777, '777', run).value, 777)
  // $ 是整个响应体：对象响应原样返回，仍要按字段路径继续下钻才拿得到一段。
  assert.deepEqual(readValuePath({ data: 1 }, '$'), { data: 1 })
  assert.equal(readValuePath({ data: 1 }, 'data'), 1)
  // `$.` 前缀等价于直接写字段，两种写法不该读出不同层级。
  assert.equal(readValuePath({ data: 1 }, '$.data'), 1)
  assert.deepEqual(readValuePath({ data: { trend: [{ value: 5 }] } }, '$.data.trend[0].value'), 5)
})

test('maxEntries 截断而不抛错，最多只收集到上限', () => {
  const wide = Object.fromEntries(Array.from({ length: 50 }, (_, index) => ['k' + index, index]))
  assert.equal(flattenPaths(wide, { maxEntries: 10 }).length, 10)
  const deep = { a: { b: { c: { d: 1 } } } }
  assert.deepEqual(flattenPaths(deep, { maxDepth: 1 }), [
    { path: 'a.b', type: 'object', preview: '{"c":{"d":1}}' }
  ])
})

test('字段预览截断到 60 字以内', () => {
  const entries = flattenPaths({ text: 'x'.repeat(200) })
  assert.equal(entries[0].path, 'text')
  assert.ok(entries[0].preview.length <= 60)
})
