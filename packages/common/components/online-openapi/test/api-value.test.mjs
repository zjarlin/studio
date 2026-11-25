import test from 'node:test'
import assert from 'node:assert/strict'
import {
  API_ROOT_PATH,
  apiScriptValue,
  chartValueFrom,
  evaluateApiBinding,
  flattenPaths,
  parseValuePath,
  readValuePath,
  runApiScript
} from '../frontend/api-value.mjs'

// 取值路径与字段摊平是纯函数，不依赖宿主；脚本相关用例用一个最小解释器桩，
// 真正的 VB 风格解释器由宿主注入（组态宿主注入 scada-ui 的 runtime/script.mjs）。
const runStub = (source, sandbox, options) => {
  calls.push({ source, sandbox, options })
  return { variables: { value: 3, total: 6 } }
}
let calls = []
test.beforeEach(() => {
  calls = []
})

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
  assert.equal(readValuePath(body, 'data.trend[9].value'), undefined)
  assert.equal(readValuePath(body, 'data.missing.value'), undefined)
})

test('图表数据归一：数组直接用，常见包裹字段取内层数组', () => {
  assert.deepEqual(chartValueFrom([1, 2]), [1, 2])
  assert.deepEqual(chartValueFrom({ code: 0, data: [3] }), [3])
  assert.deepEqual(chartValueFrom({ list: [4] }), [4])
  assert.equal(chartValueFrom(42), 42)
})

test('接口取值脚本：作用域只暴露 data 与 body，产出原样返回', () => {
  const variables = runApiScript(runStub, 'value = 1', { rows: [1] }, '{"rows":[1]}', { maxSteps: 100 })
  assert.deepEqual(variables, { value: 3, total: 6 })
  assert.deepEqual(calls[0].sandbox.objects, {
    data: { rows: [1] },
    body: '{"rows":[1]}'
  })
  assert.deepEqual(calls[0].options, { maxSteps: 100 })
})

test('脚本为空时视为未配置，不调用解释器', () => {
  assert.deepEqual(runApiScript(runStub, '   ', { a: 1 }, ''), {})
  assert.equal(calls.length, 0)
})

test('脚本产出的展示值：value 优先，其次 text，再次首个标量', () => {
  assert.equal(apiScriptValue({ value: 0 }), 0)
  assert.equal(apiScriptValue({ text: 'ok' }), 'ok')
  assert.equal(apiScriptValue({ other: true }), true)
  assert.equal(apiScriptValue({ obj: { a: 1 } }), undefined)
})

test('单条取值：脚本优先于路径，缺配置直接报错', () => {
  const data = { rows: [{ value: 1 }], total: 42 }
  // 同时给 path 与 script：脚本结果胜出，path 不参与。
  assert.equal(evaluateApiBinding({ code: 'a', path: 'total', script: 'value = 1' }, data, '', runStub).value, 3)
  // 只给 path：按路径取值。
  assert.equal(evaluateApiBinding({ code: 'a', path: 'total' }, data, '', runStub).value, 42)
  // 都缺：报错而不是静默 undefined。
  assert.throws(() => evaluateApiBinding({ code: 'a' }, data, '', runStub), /缺少字段路径或取值脚本/)
})

test('响应体摊平为可绑定字段路径', () => {
  const entries = flattenPaths({
    code: 0,
    data: { rows: [{ value: 3, tag: 'a' }], ok: true },
    extra: null
  })
  assert.deepEqual(
    entries.map((item) => item.path),
    ['code', 'data.rows[0].value', 'data.rows[0].tag', 'data.ok', 'extra']
  )
  assert.equal(entries.find((item) => item.path === 'extra').type, 'null')
  assert.equal(entries.find((item) => item.path === 'data.ok').type, 'boolean')
})

test('根为标量时路径是 $（整个响应体），undefined 返回空表', () => {
  assert.deepEqual(flattenPaths(42), [{ path: '$', type: 'number', preview: '42' }])
  assert.deepEqual(flattenPaths(undefined), [])
  assert.equal(API_ROOT_PATH, '$')
})

test('设备点位接口返回裸标量：$ 直接取回整个响应体', () => {
  // 后端 /iot/device/assembly/thing/properties/{key} 的响应体就是 777 / true 本身。
  assert.equal(readValuePath(777, '$'), 777)
  assert.equal(readValuePath(true, '$'), true)
  assert.equal(readValuePath(0, '$'), 0)
  assert.equal(readValuePath(null, '$'), null)
  assert.deepEqual(parseValuePath('$'), [])
  assert.equal(evaluateApiBinding({ code: 'a', path: '$' }, 777, '777', runStub).value, 777)
  // $ 是整个响应体：对象响应原样返回，仍要按字段路径继续下钻才拿得到一段。
  assert.deepEqual(readValuePath({ data: 1 }, '$'), { data: 1 })
  assert.equal(readValuePath({ data: 1 }, 'data'), 1)
  // `$.` 前缀等价于直接写字段，两种写法不该读出不同层级。
  assert.equal(readValuePath({ data: 1 }, '$.data'), 1)
  assert.deepEqual(readValuePath({ data: { trend: [{ value: 5 }] } }, '$.data.trend[0].value'), 5)
})

test('响应根是数组时路径从下标开始，与根前缀写法等价', () => {
  // 列表类接口（`/users` 这类）的响应体本身就是数组，字段路径天然从 `[0]` 开始。
  const rows = [{ name: 'Ada' }, { name: null }]
  assert.deepEqual(parseValuePath('[0].name'), [0, 'name'])
  assert.deepEqual(parseValuePath('[0]'), [0])
  assert.equal(readValuePath(rows, '[0].name'), 'Ada')
  assert.deepEqual(readValuePath(rows, '[0]'), { name: 'Ada' })
  // `$` 是「根」而不是一个字面键：`$[0]` 必须与 `[0]` 读同一处。
  // 只剥 `$.` 不剥 `$[` 时，`$[0]` 会通过校验、运行时永远读不到。
  assert.deepEqual(parseValuePath('$[0].name'), [0, 'name'])
  assert.equal(readValuePath(rows, '$[0].name'), 'Ada')
  assert.equal(readValuePath(rows, '[1].name'), null)
  assert.equal(readValuePath(rows, '[2].name'), undefined)
})

test('根数组的字段摊平带上行下标', () => {
  // 摊平只描述「路径长什么样」，不替调用方决定语义；
  // 试读面板会把它拆成「整包 + 行模板」两层，这里守住路径本身。
  const entries = flattenPaths([{ id: 1, name: 'Ada' }])
  assert.deepEqual(
    entries.map((entry) => entry.path),
    ['[0].id', '[0].name']
  )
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
