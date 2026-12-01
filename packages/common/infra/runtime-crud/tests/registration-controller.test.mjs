import test from 'node:test'
import assert from 'node:assert/strict'
import {
  codeProblemOf, createRegistrationController, definitionOf, initialRegistrationState, submitBlockerOf,
} from '../frontend/registration-controller.mjs'

/**
 * 桩服务：形状就是 `shared/index.ts` 的 `RuntimeRegistrationService`。
 *
 * 控制器只认契约，所以这里不造 HTTP 客户端 —— 换数据源（HTTP / 测试桩）不用改控制器。
 */
function stubService(overrides = {}) {
  const calls = []
  const service = {
    async listTables() { calls.push({ call: 'listTables' }); return [] },
    async draft(table) { calls.push({ call: 'draft', table }); return draftOf(table) },
    async register(code, definition) { calls.push({ call: 'register', code, definition }) },
    async unregister(code) { calls.push({ call: 'unregister', code }) },
    ...overrides
  }
  const state = initialRegistrationState()
  const controller = createRegistrationController(service, state, { conflict: '登记失败', failed: 'failed', codeRequired: '资源编码不能为空' })
  return { calls, service, state, controller }
}

const draftOf = (table = 'iot_notify_group', problems = []) => ({
  code: table,
  definition: { code: table, table, id: 'id', tenantColumn: 'tenant_id', permissions: { read: '', create: '', update: '', delete: '' }, option: { rowKey: 'id', column: [] } },
  schema: { table, columns: [] },
  excluded: ['tenant_id'],
  problems,
})

test('`error` 挡住提交；`warning` 与 `info` 不挡', () => {
  assert.equal(submitBlockerOf([{ code: 'w', severity: 'warning', message: 'x' }]), undefined)
  assert.equal(submitBlockerOf([{ code: 'i', severity: 'info', message: 'x' }]), undefined)
  const blocked = submitBlockerOf([
    { code: 'w', severity: 'warning', message: 'warn' },
    { code: 'e', severity: 'error', message: '复合主键' },
  ])
  // 返回的必须**就是**那条 error 本身（它的 message 要原样显示给用户）。
  assert.equal(blocked?.message, '复合主键')
  assert.equal(submitBlockerOf(undefined), undefined)
})

test('`definitionOf` 用表单编码覆盖草案编码，别的字段一个不裁', () => {
  const draft = draftOf('iot_notify_group')
  const definition = definitionOf(draft, '  zz_probe  ')
  assert.equal(definition.code, 'zz_probe')
  assert.equal(definition.table, 'iot_notify_group')
  assert.equal(definition.tenantColumn, 'tenant_id')
  // 权限点原样带上：裁掉它们而不说，用户会在提交后发现「我填的权限点没了」。
  assert.deepEqual(definition.permissions, { read: '', create: '', update: '', delete: '' })
})

test('`definitionOf` 在编码为空时保留草案原来的 code（不写空串进去）', () => {
  const definition = definitionOf(draftOf('iot_notify_group'), '   ')
  assert.equal(definition.code, 'iot_notify_group')
})

test('编码的形状判据只挡空与空白', () => {
  assert.equal(codeProblemOf(''), 'code')
  assert.equal(codeProblemOf('   '), 'code')
  // 别的都交给后端：前端判据一旦比后端严，用户会撞上「页面填不进去、curl 却可以」。
  assert.equal(codeProblemOf('任意 中文 ok'), undefined)
})

test('选表 → 草案回填编码 → 提交，三步都落到服务上', async () => {
  const { controller, state, calls } = stubService()
  await controller.selectTable('iot_notify_group')
  // 草案没有顶层 `table`：表名在 `code` 与 `schema.table` 里（与真端点同形）。
  assert.equal(state.draft?.schema.table, 'iot_notify_group')
  assert.equal(state.code, 'iot_notify_group')
  const ok = await controller.register()
  assert.equal(ok, true)
  const registered = calls.find((call) => call.call === 'register')
  assert.equal(registered?.code, 'iot_notify_group')
  assert.equal(registered?.definition.code, 'iot_notify_group')
  // 提交成功后清单要重读一遍 —— 用户要看的是「它现在是已登记」。
  assert.equal(calls.at(-1)?.call, 'listTables')
})

test('有 error 的草案不发请求（不能让用户以为「点了就算登记了」）', async () => {
  const { controller, state, calls } = stubService({
    async draft(table) {
      return draftOf(table, [{ code: 'key-composite', severity: 'error', message: '表 X 是复合主键' }])
    },
  })
  await controller.selectTable('role_menu_mapping')
  const ok = await controller.register()
  assert.equal(ok, false)
  assert.equal(calls.some((call) => call.call === 'register'), false)
  assert.equal(state.draftError, '表 X 是复合主键')
})

test('编码为空不发请求', async () => {
  const { controller, state, calls } = stubService()
  await controller.selectTable('iot_notify_group')
  state.code = '   '
  const ok = await controller.register()
  assert.equal(ok, false)
  assert.equal(calls.some((call) => call.call === 'register'), false)
})

test('登记冲突的文案要能读：本地化前缀 + 服务端原文', async () => {
  const { controller, state } = stubService({
    async register() { throw new Error('资源编码已存在') },
  })
  await controller.selectTable('iot_notify_group')
  await controller.register()
  assert.match(state.draftError, /^登记失败：/)
  assert.match(state.draftError, /资源编码已存在/)
})

test('撤销走服务，并把清单刷新一遍', async () => {
  const { controller, calls } = stubService()
  const ok = await controller.unregister('iot_notify_group')
  assert.equal(ok, true)
  assert.deepEqual(calls.map((call) => call.call), ['unregister', 'listTables'])
  assert.equal(calls[0].code, 'iot_notify_group')
})

test('连点两张表时，先发的响应后到也不能覆盖（代数判据）', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const { controller, state } = stubService({
    async draft(table) {
      // A 慢、B 快：A 的响应在 B 之后才回来。
      if (table === 'slow_table') await gate
      return draftOf(table)
    },
  })
  const slow = controller.selectTable('slow_table')
  await controller.selectTable('fast_table')
  release()
  await slow
  // 先点的是 slow，后点的是 fast：页面必须显示 fast。
  assert.equal(state.table, 'fast_table')
  assert.equal(state.draft?.schema.table, 'fast_table')
  assert.equal(state.code, 'fast_table')
})
