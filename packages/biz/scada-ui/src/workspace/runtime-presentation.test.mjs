import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  designQuery,
  isRuntimePresentation,
  normalizeRuntimeQuery,
  runtimeLinkQuery
} from './runtime-presentation.mjs'

test('运行态由 mode=run 表达，带不带 standalone 都是独立运行态', () => {
  assert.equal(isRuntimePresentation({ mode: 'run' }), true)
  assert.equal(isRuntimePresentation({ mode: 'run', standalone: '1' }), true)
  assert.equal(isRuntimePresentation({ mode: 'run', standalone: '0' }), true)
  assert.equal(isRuntimePresentation({ mode: 'edit' }), false)
  assert.equal(isRuntimePresentation({ standalone: '1' }), false)
  assert.equal(isRuntimePresentation({ mode: 'run', standalone: ['1'] }), true)
})

test('缺少或非法查询参数时不进入独立运行态', () => {
  assert.equal(isRuntimePresentation(undefined), false)
  assert.equal(isRuntimePresentation(null), false)
  assert.equal(isRuntimePresentation('mode=run'), false)
})

test('运行链接参数保留业务上下文并统一补上 mode 与 standalone', () => {
  const query = runtimeLinkQuery(
    { project: '2109229664762134528', view: 'v_8ced77c2', mode: 'edit', standalone: '0' },
    { tool: 'drawing' }
  )
  assert.deepEqual(query, {
    project: '2109229664762134528',
    view: 'v_8ced77c2',
    tool: 'drawing',
    mode: 'run',
    standalone: '1'
  })
})

test('运行链接参数不被来源参数覆盖', () => {
  const query = runtimeLinkQuery({ mode: 'edit' }, { mode: 'edit', standalone: '0' })
  assert.equal(query.mode, 'run')
  assert.equal(query.standalone, '1')
})

test('旧运行链接缺 standalone 时补齐，其余情况不做改动', () => {
  assert.deepEqual(normalizeRuntimeQuery({ project: '1', mode: 'run', tool: 'dashboards' }), {
    project: '1',
    mode: 'run',
    tool: 'dashboards',
    standalone: '1'
  })
  assert.deepEqual(normalizeRuntimeQuery({ project: '1', mode: 'run', standalone: '0' }), {
    project: '1',
    mode: 'run',
    standalone: '1'
  })
  assert.equal(normalizeRuntimeQuery({ project: '1', mode: 'run', standalone: '1' }), null)
  assert.equal(normalizeRuntimeQuery({ project: '1', mode: 'edit' }), null)
  assert.equal(normalizeRuntimeQuery(undefined), null)
})

test('退出独立运行态回到设计态并移除 standalone', () => {
  const query = designQuery({
    project: '1',
    view: 'v2',
    tool: 'dashboards',
    mode: 'run',
    standalone: '1'
  })
  assert.deepEqual(query, { project: '1', view: 'v2', tool: 'dashboards', mode: 'edit' })
  assert.equal(isRuntimePresentation(query), false)
})

test('构造参数不修改入参对象', () => {
  const base = { project: '1', mode: 'run', standalone: '1' }
  runtimeLinkQuery(base, { tool: 'drawing' })
  normalizeRuntimeQuery({ project: '1', mode: 'run' })
  designQuery(base)
  assert.deepEqual(base, { project: '1', mode: 'run', standalone: '1' })
})
