import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PERMISSION_KEYS, codeProblemOf, createRegistrationController, definitionOf, emptyPermissions,
  initialRegistrationState, partialPermissionsHint, permissionsOf, submitBlockerOf, withPermissions,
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
    async definition(code) { calls.push({ call: 'definition', code }); return registeredOf(code) },
    async saveDefinition(code, definition) { calls.push({ call: 'saveDefinition', code, definition }) },
    ...overrides
  }
  const state = initialRegistrationState()
  const controller = createRegistrationController(service, state, {
    conflict: '登记失败', failed: 'failed', codeRequired: '资源编码不能为空',
    saveFailed: '保存失败', metadataInvalid: '元数据必须是 JSON 对象', metadataMissing: '没有找到登记',
  })
  return { calls, service, state, controller }
}

/** 一条已登记资源的回包形状（`definition` 是 JSON **原文**，不是对象）。 */
const registeredOf = (code = 'iot_notify_group', definition = null) => ({
  code,
  definition: JSON.stringify(definition ?? {
    code, table: code, id: 'id',
    permissions: { read: '', create: '', update: '', delete: '' },
    option: { rowKey: 'id', column: [{ prop: 'name' }] },
  }),
})

/**
 * 草案的权限点是 **`<code>:<动作>` 四条占位**，不是四个空串。
 *
 * 这与后端 `registrationDraftOf()` 现在的产物同形（`placeholderPermissionsOf()`）。
 * 桩曾经用四个空串 —— 那是改前的形状，于是桩与实现一起「过」而契约早就变了。
 */
const placeholderPermissions = (code) => ({
  read: `${code}:read`, create: `${code}:create`, update: `${code}:update`, delete: `${code}:delete`,
})

const draftOf = (table = 'iot_notify_group', problems = []) => ({
  code: table,
  definition: { code: table, table, id: 'id', tenantColumn: 'tenant_id', permissions: placeholderPermissions(table), option: { rowKey: 'id', column: [] } },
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
  // 草案给的是 `<code>:<动作>` 占位（后端 `placeholderPermissionsOf()`），
  // 所以这里带的是**草案自己那份**，前缀还是草案的编码 —— `renameCode()` 那一层
  // 才负责把它跟着表单编码改掉（`definitionOf()` 只换 `code` 这一个键）。
  assert.deepEqual(definition.permissions, placeholderPermissions('iot_notify_group'))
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

/**
 * 权限点提升成表单字段这一组：守的是**「照草案登记」的默认结果在界面上看得见**。
 *
 * 缺陷现场（真库 `wt_fresh_probe`，本轮实测）：
 *
 * ```
 * GET  /runtime-crud/registration/draft?table=base_node_relation
 *   → permissions = {"read":"","create":"","update":"","delete":""}   ← 草案故意留空
 * POST /runtime-crud/runtime_resource/create   → 200
 * GET  /runtime-crud/resources                 → 19 条，**没有 base_node_relation**
 * GET  /runtime-crud/base_node_relation/metadata → 403
 * ```
 *
 * 「登记成功、页面上看不见」的默认结果本身没错（空权限点 = 不提供该操作，
 * 这是已钉住的语义）。错的是**界面上没有填它的地方** —— 用户照草案提交之后
 * 只能去另一个页面的 JSON 对话框里手改，而那件事此前只有代码里知道。
 */
test('权限点：表单是唯一来源，草案那份只当初值读一次', () => {
  const definition = { code: 't', permissions: { read: 'draft:read', create: '', update: '', delete: '' } }
  assert.deepEqual(permissionsOf(definition), { read: 'draft:read', create: '', update: '', delete: '' })
  // 表单把 read 改成空、把 delete 填上 ⇒ 结果只认表单
  const merged = withPermissions(definition, { read: '', create: '', update: '', delete: 't:delete' })
  assert.deepEqual(merged.permissions, { read: '', create: '', update: '', delete: 't:delete' })
  // definition 里别的字段一个不丢
  assert.equal(merged.code, 't')
})

test('权限点：登记里是半份 / 类型不对时，四个键都补齐成字符串', () => {
  // 早期版本或人工改过的登记可能是半份：少一个键就绑不上 `v-model`，输入框会不受控。
  assert.deepEqual(permissionsOf({ permissions: { read: 'r' } }),
    { read: 'r', create: '', update: '', delete: '' })
  assert.deepEqual(permissionsOf({ permissions: { read: 1, create: null, update: {}, delete: 'd' } }),
    { read: '', create: '', update: '', delete: 'd' })
  assert.deepEqual(permissionsOf({}), emptyPermissions())
  assert.deepEqual(permissionsOf(null), emptyPermissions())
})

test('权限点：提交前 trim，空白串等于没填', () => {
  const merged = withPermissions({ code: 't' }, { read: '  t:read  ', create: '   ', update: '', delete: 't:delete' })
  assert.deepEqual(merged.permissions, { read: 't:read', create: '', update: '', delete: 't:delete' })
})

test('权限点：只填一部分只提示、不挡（只读资源是合法的）', () => {
  assert.equal(partialPermissionsHint(emptyPermissions()), undefined)
  assert.ok(Array.isArray(partialPermissionsHint({ read: 'r', create: '', update: '', delete: '' })))
  assert.deepEqual(partialPermissionsHint({ read: 'r', create: '', update: '', delete: '' }), ['read'])
  // 写权限不给读也是合法的：写接口的回包本来就只给主键。
  assert.deepEqual(partialPermissionsHint({ read: '', create: 'c', update: '', delete: '' }), ['create'])
  // 四个都填了就不提示
  assert.equal(partialPermissionsHint({ read: 'r', create: 'c', update: 'u', delete: 'd' }), undefined)
})

test('权限点：换表必须清掉上一张表的权限点（否则 B 表带着 A 表的前缀提交）', async () => {
  const { controller, state } = stubService()
  await controller.selectTable('table_a')
  state.permissions = { read: 'table_a:read', create: '', update: '', delete: '' }
  await controller.selectTable('table_b')
  // 换表的那一刻必须是 **B 表自己的**占位 —— 而 `permissionsOf(draft_b)` 给的就是
  // 草案里那份（`<code>:<动作>`）。改前这里是四个空串，那条断言守的是同一个事实：
  // 「B 表绝不能带着 A 表的前缀提交」。
  assert.deepEqual(state.permissions, placeholderPermissions('table_b'))
  assert.equal(state.placeholderCode, 'table_b')
})

/**
 * 改了编码之后，权限点前缀必须跟着走。
 *
 * ## 缺陷现场（本轮实测的**用户可见**形状）
 *
 * 草案缺省给的权限点是 `<code>:read` 等四条（后端 `placeholderPermissionsOf()`）。
 * 而 `state.code` 是可编辑的 —— 用户把 `zz_probe` 改成 `order_record` 之后，
 * 表单里那四个权限点还是 `zz_probe:read`。提交结果：
 *
 * ```
 * definition.code = "order_record"
 * definition.permissions.read = "zz_probe:read"   ← 指向一个不存在的资源前缀
 * ```
 *
 * 它**不会** 403（超管带 `*:*`），所以登记、列表、增删改查全绿 —— 只有真给某个
 * 角色配权限点的时候才会发现「这个串跟我以为的资源名对不上」。
 *
 * ## 为什么是「跟着改」而不是「清空」
 *
 * 清空会让 `state.permissions` 变成四个空串，那样提交出来的是**谁都进不去**的登记
 * （`allowed()` 对空串恒假）—— 等于把刚修好的缺陷从另一头重新引入。
 * 而权限点是没有语义的字符串，跟着编码走是唯一不丢用户输入又不出错的做法；
 * 用户显式改过的也就覆盖掉，因为那正是「我就是要用这个名字」的意思。
 */
test('权限点：改了编码之后，草案那套占位前缀跟着改（不留旧前缀）', async () => {
  const { controller, state, calls } = stubService()
  await controller.selectTable('table_a')
  // 草案给的是 `table_a:read` 那套（见 `draftOf()`）。
  assert.deepEqual(state.permissions, { read: 'table_a:read', create: 'table_a:create', update: 'table_a:update', delete: 'table_a:delete' })
  state.code = 'order_record'
  controller.renameCode('order_record')
  assert.deepEqual(state.permissions, {
    read: 'order_record:read', create: 'order_record:create',
    update: 'order_record:update', delete: 'order_record:delete',
  })
  await controller.register()
  const register = calls.find((call) => call.call === 'register')
  assert.equal(register.code, 'order_record')
  assert.deepEqual(register.definition.permissions, {
    read: 'order_record:read', create: 'order_record:create',
    update: 'order_record:update', delete: 'order_record:delete',
  })
})

test('权限点：手工改过的权限点不被改编码覆盖（用户的意图优先）', async () => {
  const { controller, state } = stubService()
  await controller.selectTable('table_a')
  // 用户把它换成了一条**别的**权限点（角色表里已有的那种）。
  state.permissions = { read: 'system:order:query', create: '', update: '', delete: '' }
  controller.renameCode('order_record')
  assert.deepEqual(state.permissions, { read: 'system:order:query', create: '', update: '', delete: '' })
})

test('权限点：登记时真的把表单填的权限点提交上去', async () => {
  const { controller, state, calls } = stubService()
  await controller.selectTable('iot_notify_group')
  state.permissions = { read: 'g:read', create: '', update: '', delete: 'g:delete' }
  await controller.register()
  const register = calls.find((call) => call.call === 'register')
  assert.deepEqual(register.definition.permissions, { read: 'g:read', create: '', update: '', delete: 'g:delete' })
})

test('权限点：一个字没改就提交 —— 提交的是草案那套占位，不是「没有 permissions 这个键」', async () => {
  const { controller, calls } = stubService()
  await controller.selectTable('iot_notify_group')
  await controller.register()
  const register = calls.find((call) => call.call === 'register')
  // 后端 `parseResource()` 的 `objectOf(value.permissions)` 对 `undefined` 报 400，
  // 所以这个键必须存在 —— 而它现在带的是 `<code>:<动作>` 四条占位。
  //
  // 改前这里是四个空串，那条断言的同一次运行里就藏着一个反例：空串在 `allowed()`
  // 里恒假（连 `*:*` 都不放行），于是「一个字没改就提交」等于登记了一张谁也进不去的表。
  assert.deepEqual(register.definition.permissions, placeholderPermissions('iot_notify_group'))
})

test('PERMISSION_KEYS 是四个、顺序固定（表单与 definition 靠它对齐）', () => {
  assert.deepEqual(PERMISSION_KEYS, ['read', 'create', 'update', 'delete'])
})

/**
 * 「编辑已有登记」这一组：守的是**登记成功但看不见**那一格的出口。
 *
 * 缺陷现场（本轮实测，真库 `wt_fresh_probe`）：
 *
 * ```
 * POST /runtime-crud/runtime_resource/create  → 200   （照草案，权限点全空）
 * GET  /runtime-crud/resources                → 19 条，没有它
 * GET  /runtime-crud/base_node_relation/metadata → 403
 * ```
 *
 * 此时「去数据页的元数据对话框里填权限点」这条补救**不可达**：那张表没有菜单项，
 * 没有可以点进去的数据页。所以出口必须留在登记页上。
 */
test('编辑已有登记：读回 definition → 权限点填进表单', async () => {
  const { controller, state, calls } = stubService({
    async definition(code) {
      return registeredOf(code, {
        code, table: code, id: 'id',
        permissions: { read: `${code}:read`, create: '', update: '', delete: '' },
        option: { rowKey: 'id', column: [] },
      })
    },
  })
  const ok = await controller.editRegistered('base_node_relation')
  assert.equal(ok, true)
  assert.equal(state.editing, 'base_node_relation')
  assert.equal(state.code, 'base_node_relation')
  // 这就是缺陷现场缺的那一步：把已有的空权限点读进表单，让人能改。
  assert.deepEqual(state.permissions, { read: 'base_node_relation:read', create: '', update: '', delete: '' })
})

test('编辑已有登记：登记里那份 JSON 坏了，说出是语法错而不是「读取失败」', async () => {
  const { controller, state } = stubService({
    async definition() { return { code: 'broken_table', definition: '{ 这不是 JSON' } },
  })
  const ok = await controller.editRegistered('broken_table')
  assert.equal(ok, false)
  assert.match(state.draftError, /元数据必须是 JSON 对象：/)   // metadataInvalid 前缀 + 语法错原文
  assert.equal(state.editing, '')
})

test('编辑已有登记：读回来的 code 与请求的不一致时拒绝（不把 A 的定义填进 B）', async () => {
  const { controller, state } = stubService({
    async definition() { return registeredOf('other_table') },
  })
  const ok = await controller.editRegistered('wanted_table')
  assert.equal(ok, false)
  assert.equal(state.editing, '')
})

test('编辑已有登记：保存走 saveDefinition，且带上表单里改过的权限点', async () => {
  const { controller, state, calls } = stubService()
  await controller.editRegistered('base_node_relation')
  state.permissions = { read: 'r', create: 'c', update: 'u', delete: 'd' }
  const ok = await controller.saveRegisteredDefinition()
  assert.equal(ok, true)
  const save = calls.find((call) => call.call === 'saveDefinition')
  assert.equal(save.code, 'base_node_relation')
  assert.deepEqual(save.definition.permissions, { read: 'r', create: 'c', update: 'u', delete: 'd' })
  // 保存后刷新清单（用户要看的是「它现在能看见了」），并退出编辑模式
  assert.deepEqual(calls.map((call) => call.call), ['definition', 'saveDefinition', 'listTables'])
  assert.equal(state.editing, '')
})

test('编辑已有登记：保存丢了别的字段算缺陷 —— definition 里非权限的键必须原样带上', async () => {
  const { controller, state, calls } = stubService({
    async definition(code) {
      return registeredOf(code, {
        code, table: code, id: 'code', tenantColumn: 'tenant_id',
        permissions: { read: '', create: '', update: '', delete: '' },
        menu: { name: '保养计划', path: 'm', parent: '/iot', sort: 3, visible: true },
        option: { rowKey: 'code', column: [{ prop: 'remark', type: 'textarea' }] },
      })
    },
  })
  await controller.editRegistered('base_node_relation')
  state.permissions = { read: 'r', create: '', update: '', delete: '' }
  await controller.saveRegisteredDefinition()
  const save = calls.find((call) => call.call === 'saveDefinition')
  assert.equal(save.definition.id, 'code')
  assert.equal(save.definition.tenantColumn, 'tenant_id')
  assert.deepEqual(save.definition.menu, { name: '保养计划', path: 'm', parent: '/iot', sort: 3, visible: true })
  assert.deepEqual(save.definition.option.column, [{ prop: 'remark', type: 'textarea' }])
})

test('编辑已有登记：换表就退出编辑模式（否则 A 的字段会写进 B）', async () => {
  const { controller, state } = stubService()
  await controller.editRegistered('base_node_relation')
  assert.equal(state.editing, 'base_node_relation')
  await controller.selectTable('another_table')
  assert.equal(state.editing, '')
  assert.equal(state.editingDefinition, null)
})

test('编辑已有登记：保存失败时留在编辑模式（用户可以改完再试）', async () => {
  const { controller, state } = stubService({
    async saveDefinition() { throw new Error('服务器内部错误') },
  })
  await controller.editRegistered('base_node_relation')
  const ok = await controller.saveRegisteredDefinition()
  assert.equal(ok, false)
  assert.match(state.draftError, /^保存失败：/)
  assert.equal(state.editing, 'base_node_relation')
})

test('cancelEditing 只清本地状态，不发请求', async () => {
  const { controller, state, calls } = stubService()
  await controller.editRegistered('base_node_relation')
  const before = calls.length
  controller.cancelEditing()
  assert.equal(state.editing, '')
  assert.equal(state.editingDefinition, null)
  assert.equal(calls.length, before)
})
