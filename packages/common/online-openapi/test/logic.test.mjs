import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  LOGIC_MAX_CALLS,
  LOGIC_RESULT_MAX_BYTES,
  LOGIC_SOURCE_MAX,
  logicCallArguments,
  logicResultVariables,
  logicScope,
  logicVariables,
  parseApiLogic
} from '../frontend/logic.mjs'
import { LOGIC_CSP, logicDocument } from '../frontend/logic-sandbox.mjs'
import { createLogicCompiler } from '../frontend/logic-transpile.mjs'

// 调用逻辑的规则全部是纯函数：形状校验、作用域、返回值归一都在这里钉住，
// 沙箱与 TypeScript 只在浏览器/宿主侧，Node 里只验证协议与文案。

const throws = (fn, pattern) => assert.throws(fn, pattern)

test('parseApiLogic：没有声明返回 null，合法声明原样归一', () => {
  assert.equal(parseApiLogic(undefined), null)
  assert.equal(parseApiLogic(null), null)
  assert.deepEqual(parseApiLogic({ language: 'ts', source: '  return {}  ' }), {
    language: 'ts',
    source: 'return {}'
  })
})

test('parseApiLogic：五种非法形状的文案逐条固定', () => {
  throws(() => parseApiLogic('x'), /调用逻辑应为对象/)
  throws(() => parseApiLogic([]), /调用逻辑应为对象/)
  throws(() => parseApiLogic({ language: 'ts', source: 'a', extra: 1 }), /调用逻辑包含未支持字段/)
  throws(() => parseApiLogic({ language: 'js', source: 'a' }), /调用逻辑只支持 TypeScript/)
  throws(() => parseApiLogic({ language: 'ts', source: '   ' }), /调用逻辑源码不能为空/)
  throws(
    () => parseApiLogic({ language: 'ts', source: 'x'.repeat(LOGIC_SOURCE_MAX + 1) }),
    new RegExp(`调用逻辑不能超过 ${LOGIC_SOURCE_MAX} 个字符`)
  )
})

test('logicScope：缺省值稳定，不接受数组变量', () => {
  assert.deepEqual(logicScope(undefined, undefined, undefined), { data: null, body: '', vars: {} })
  assert.deepEqual(logicScope({ a: 1 }, 'raw', ['x']), { data: { a: 1 }, body: 'raw', vars: {} })
})

test('logicVariables：对象即变量表，标量/数组归一成 value', () => {
  assert.deepEqual(logicVariables(undefined), {})
  assert.deepEqual(logicVariables(7), { value: 7 })
  assert.deepEqual(logicVariables([1, 2]), { value: [1, 2] })
  assert.deepEqual(logicVariables({ total: 3, rows: [] }), { total: 3, rows: [] })
  // 字面量里的 `__proto__` 会设原型而不是自有键，必须用 JSON.parse 造出真正的保留字段。
  throws(() => logicVariables(JSON.parse('{"__proto__": 1}')), /保留字段/)
  throws(() => logicVariables({ 'bad-name': 1 }), /字段名不合法/)
})

test('logicResultVariables：先按字节数拒绝，再解析、再查层级', () => {
  throws(() => logicResultVariables(undefined), /没有返回结果/)
  throws(() => logicResultVariables('x'.repeat(LOGIC_RESULT_MAX_BYTES + 1)), /不能超过/)
  throws(() => logicResultVariables('{oops'), /不是合法 JSON/)
  assert.deepEqual(logicResultVariables('{"total":3}'), { total: 3 })
  // 深度 9 层：根算第 0 层，超过上限即报错，避免模板图元把变量摊成超大字段表。
  let deep = { v: 1 }
  for (let index = 0; index < 12; index += 1) deep = { child: deep }
  throws(() => logicResultVariables(JSON.stringify(deep)), /层级过深/)
  const wide = {}
  for (let index = 0; index < 201; index += 1) wide['k' + index] = index
  throws(() => logicResultVariables(JSON.stringify(wide)), /不能超过 200 项/)
})

test('logicCallArguments：标识与变量都要过同一套规则', () => {
  throws(() => logicCallArguments('bad code', {}), /接口标识/)
  throws(() => logicCallArguments('ok', [1]), /第二个参数需要是对象/)
  assert.deepEqual(logicCallArguments('ok', undefined), {})
  const cyclic = {}
  cyclic.self = cyclic
  throws(() => logicCallArguments('ok', cyclic), /可序列化为 JSON/)
  assert.deepEqual(logicCallArguments('ok', { id: 1 }), { id: 1 })
})

test('logicDocument：CSP 关掉网络，握手脚本自带 ready 与调用上限', () => {
  const doc = logicDocument('probe-channel')
  assert.ok(doc.includes(LOGIC_CSP))
  assert.match(doc, /default-src 'none'/)
  assert.match(doc, /script-src 'unsafe-inline' 'unsafe-eval'/)
  assert.match(doc, /probe-channel/)
  assert.match(doc, /kind: 'ready'/)
  assert.match(doc, new RegExp(`"maxCalls":${LOGIC_MAX_CALLS}`))
  // 沙箱文档自己绝不能出现 allow-same-origin：那是执行器写在 iframe 属性上的，
  // 一旦写进文档就等于把宿主源交给作者代码。
  assert.ok(!doc.includes('allow-same-origin'))
})

// TypeScript 由宿主提供（ui 的 6.x）；本包不声明依赖，所以按宿主 node_modules 解析。
const TYPESCRIPT = fileURLToPath(
  new URL('../../../../../ui/node_modules/typescript/lib/typescript.js', import.meta.url)
)
const skip = existsSync(TYPESCRIPT) ? false : '未找到宿主 TypeScript（本包独立使用）'

test('createLogicCompiler：去类型后可执行，语法错误与 import/export 明确拒绝', { skip }, async () => {
  const typescript = await import(TYPESCRIPT)
  const compile = createLogicCompiler(typescript.default ?? typescript)
  const code = compile('const total: number = 1 + 2\nreturn { total }')
  assert.ok(!code.includes(': number'), '类型标注应被去掉')
  assert.ok(!code.includes('import '))
  throws(() => compile('return {'), /调用逻辑语法错误/)
  throws(() => compile("import x from 'y'\nreturn {}"), /不能使用 import 或 export/)
  throws(() => compile('   '), /源码不能为空/)
  // 同一段源码第二次走缓存：返回的是同一个字符串值，且不再报错。
  assert.equal(compile('return { total: 1 }'), compile('return { total: 1 }'))
})
