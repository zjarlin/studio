import assert from 'node:assert/strict'
import test from 'node:test'
import { detectDependencyCycle, validatePluginSet } from './validate.mjs'

const plugin = (id, requires = [], extra = {}) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  requires,
  assets: [],
  ...extra
})

test('依赖必须能拓扑排序，环形依赖被拒绝', () => {
  // 与 JVM 侧同一口径：契约明确要求校验「环」，此前前端只查依赖是否存在。
  assert.deepEqual(detectDependencyCycle([plugin('a', ['b']), plugin('b', ['a'])]), ['插件存在循环依赖：a -> b -> a'])
  assert.deepEqual(detectDependencyCycle([plugin('a', ['b']), plugin('b', ['c']), plugin('c', ['a'])]), [
    '插件存在循环依赖：a -> b -> c -> a'
  ])
  assert.deepEqual(detectDependencyCycle([plugin('a', ['a'])]), ['插件存在循环依赖：a -> a'])
})

test('无环依赖通过校验', () => {
  assert.deepEqual(detectDependencyCycle([plugin('a', ['b']), plugin('b', ['c']), plugin('c')]), [])
  assert.deepEqual(validatePluginSet([plugin('a', ['b']), plugin('b')]), [])
})

test('依赖缺失与环形依赖可以同时报出', () => {
  const errors = validatePluginSet([plugin('a', ['b', 'missing']), plugin('b', ['a'])])

  assert.ok(errors.includes('插件 a 缺少依赖：missing'), errors.join('; '))
  assert.ok(errors.some((error) => error.includes('循环依赖')), errors.join('; '))
})

test('同一环只报一次，不因多个入口重复', () => {
  const errors = validatePluginSet([plugin('a', ['b']), plugin('b', ['a']), plugin('c', ['a'])])

  assert.equal(errors.filter((error) => error.includes('循环依赖')).length, 1, errors.join('; '))
})

test('清单缺少必填字段时报中文错误', () => {
  assert.deepEqual(validatePluginSet([{ id: 'x', assets: [] }]).length > 0, true)
})
