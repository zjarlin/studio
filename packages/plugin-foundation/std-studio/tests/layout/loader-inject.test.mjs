import assert from 'node:assert/strict'
import test from 'node:test'
import { declaredInjections, missingInjections } from '../../frontend/kernel/injections.ts'

test('静态 inject 支持数组与映射两种写法', () => {
  assert.deepEqual(declaredInjections({ inject: ['std:layout', 'std:router'] }), ['std:layout', 'std:router'])
  assert.deepEqual(declaredInjections({ inject: { 'std:layout': null, 'std:router': { required: true } } }), [
    'std:layout',
    'std:router',
  ])
  assert.deepEqual(declaredInjections({}), [])
  assert.deepEqual(declaredInjections(null), [])
})

test('宿主没有的服务会被识别出来，而不是静默停在 pending', () => {
  const provided = new Set(['std:layout', 'std:router'])
  assert.deepEqual(missingInjections(['std:layout', 'std:router'], (name) => provided.has(name)), [])
  assert.deepEqual(
    missingInjections(['std:layout', 'di', 'host:configuration'], (name) => provided.has(name)),
    ['di', 'host:configuration'],
  )
})
