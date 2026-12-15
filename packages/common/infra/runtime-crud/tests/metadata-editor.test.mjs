import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addColumn,
  definitionProblems,
  definitionSummaryOf,
  definitionTextOf,
  emptyDefinition,
  isPlainObject,
  moveColumn,
  normalizeDefinition,
  parseDefinition,
  permissionEnabledOf,
  permissionPointOf,
  removeColumnAt,
  renameColumnProp,
  renameColumnReferences,
  requiredRuleOf,
  setDefaultTrueFlag,
  setDocumentId,
  setFlag,
  setOptionalNumber,
  setOptionalText,
  setPermissionEnabled,
  setRenderType,
  setRequired,
  setRequiredMessage,
  setRequiredTrigger,
  setStorageText
} from '../frontend/metadata-editor.mjs'

/** 线上登记的最小形状：`runtime_resource` 自己（列最少、无 tenantColumn、主键是 string）。 */
const registry = {
  id: 'code',
  code: 'runtime_resource',
  table: 'runtime_resource',
  menu: { name: '元数据管理', path: 'runtime-resource', parentPath: '/infra', sort: 10, visible: true },
  permissions: { read: 'a:read', create: 'a:create', update: 'a:update', delete: 'a:delete' },
  option: {
    title: '元数据管理',
    rowKey: 'code',
    column: [
      { prop: 'code', type: 'input', label: '资源编码', search: true, storage: { type: 'string', column: 'code' } },
      { prop: 'definition', type: 'textarea', label: '资源定义', span: 24, storage: { type: 'string', column: 'definition' } }
    ]
  }
}

/** 带低频键的一条：`dicData` / `rules` 的 email / `split` / `base` 都必须原样保留。 */
const rich = {
  id: 'id',
  code: 'mail_account',
  table: 'system_mail_account',
  tenantColumn: 'tenant_id',
  menu: { name: '邮件账号', path: 'mail-account', parentPath: '/system/messages/mail', sort: 2100 },
  permissions: { read: 'mail:read', create: 'mail:create', update: 'mail:update', delete: 'mail:delete' },
  option: {
    title: '邮件账号',
    rowKey: 'id',
    split: { resource: 'mail_type', filterProp: 'type' },
    base: { deleted: 0 },
    column: [
      { prop: 'id', type: 'input', label: '编号', storage: { type: 'long', column: 'id', generate: true } },
      {
        prop: 'mail',
        type: 'input',
        label: '邮箱',
        search: true,
        rules: [{ message: '邮箱必填', required: true }, { type: 'email', message: '请填写正确的邮箱' }],
        storage: { type: 'string', column: 'mail', nullable: false }
      },
      {
        prop: 'type',
        type: 'select',
        label: '类型',
        dicData: [{ label: '内置', value: 1 }],
        storage: { type: 'long', column: 'type', defaultFrom: 'userId' }
      }
    ]
  }
}

test('parseDefinition: 空 / 语法错 / 非对象 / 合法对象', () => {
  assert.deepEqual(parseDefinition(''), { doc: null, error: '' })
  assert.deepEqual(parseDefinition('   '), { doc: null, error: '' })
  assert.deepEqual(parseDefinition(undefined), { doc: null, error: '' })
  assert.deepEqual(parseDefinition('{'), { doc: null, error: 'syntax' })
  assert.deepEqual(parseDefinition('[]'), { doc: null, error: 'shape' })
  assert.deepEqual(parseDefinition('null'), { doc: null, error: 'shape' })
  const parsed = parseDefinition('{"a":1}')
  assert.equal(parsed.error, '')
  assert.deepEqual(parsed.doc, { a: 1 })
})

test('isPlainObject 排除数组与 null', () => {
  assert.equal(isPlainObject({}), true)
  assert.equal(isPlainObject(Object.create(null)), true)
  assert.equal(isPlainObject([]), false)
  assert.equal(isPlainObject(null), false)
  assert.equal(isPlainObject('x'), false)
})

test('emptyDefinition 是新登记的最小骨架', () => {
  const doc = emptyDefinition('demo')
  assert.equal(doc.code, 'demo')
  assert.equal(doc.table, '')
  assert.equal(doc.id, 'id')
  assert.deepEqual(doc.option.column, [])
  assert.deepEqual(Object.keys(doc.permissions), ['read', 'create', 'update', 'delete'])
})

test('normalizeDefinition 不丢未知键（split / base / dicData / email 规则 / children）', () => {
  const doc = normalizeDefinition(rich, 'mail_account')
  assert.equal(doc.code, 'mail_account')
  assert.equal(doc.tenantColumn, 'tenant_id')
  assert.deepEqual(doc.option.split, { resource: 'mail_type', filterProp: 'type' })
  assert.deepEqual(doc.option.base, { deleted: 0 })
  const mail = doc.option.column[1]
  assert.deepEqual(mail.dicData, undefined)
  assert.deepEqual(mail.rules[1], { type: 'email', message: '请填写正确的邮箱' })
  assert.equal(doc.option.column[2].storage.defaultFrom, 'userId')
  // 序列化再解析回来仍逐字相同：编辑器只改已知键，未知键原样写出。
  assert.deepEqual(JSON.parse(definitionTextOf(doc)), rich)
})

test('normalizeDefinition 只补表单必须绑的层级，不补空标量', () => {
  const doc = normalizeDefinition({ code: 'x', table: 't', option: { column: [{ prop: 'id' }] } }, 'x')
  assert.deepEqual(doc.option.column[0].storage, {})
  // 缺的 `title` / `rowKey` / `label` / `width` 不被补成空键：
  // 打开一条老登记、只看一眼就保存，definition 必须逐字不变。
  assert.equal('title' in doc.option, false)
  assert.equal('rowKey' in doc.option, false)
  assert.equal('label' in doc.option.column[0], false)
  assert.equal('width' in doc.option.column[0], false)
  assert.deepEqual(doc.menu, {})
  assert.deepEqual(doc.permissions, {})
})

test('normalizeDefinition 用外层 code 填缺省，并清理非法 tenantColumn', () => {
  assert.equal(normalizeDefinition({ table: 't', option: { column: [{ prop: 'id' }] } }, 'demo').code, 'demo')
  assert.equal('tenantColumn' in normalizeDefinition({ ...registry, tenantColumn: '' }), false)
  assert.equal('tenantColumn' in normalizeDefinition({ ...registry, tenantColumn: 3 }), false)
  assert.equal('tenantColumn' in normalizeDefinition({ ...registry, tenantColumn: null }), false)
})

test('normalizeDefinition 不改传入对象', () => {
  const input = structuredClone(rich)
  const snapshot = structuredClone(input)
  normalizeDefinition(input, 'mail_account')
  assert.deepEqual(input, snapshot)
})

test('requiredRuleOf / setRequired: 开关只动 required 那一条，其它规则保留', () => {
  const column = structuredClone(rich.option.column[1])
  assert.deepEqual(requiredRuleOf(column), { enabled: true, message: '邮箱必填', trigger: 'blur' })

  setRequired(column, false)
  assert.deepEqual(column.rules, [{ type: 'email', message: '请填写正确的邮箱' }])
  assert.equal(requiredRuleOf(column).enabled, false)

  setRequired(column, true, { message: '邮箱不能为空' })
  assert.equal(column.rules.length, 2)
  assert.equal(column.rules[1].required, true)
  assert.equal(column.rules[1].message, '邮箱不能为空')
  assert.equal(column.rules[1].trigger, 'blur')
  assert.deepEqual(column.rules[0], { type: 'email', message: '请填写正确的邮箱' })

  // 关掉最后一条 required 之后 `rules` 空了就删键，不留 `[]`。
  const only = { prop: 'x', rules: [{ required: true }], storage: {} }
  setRequired(only, false)
  assert.equal('rules' in only, false)
})

test('setRequired 不覆盖已有的提示与触发时机', () => {
  const column = { prop: 'x', rules: [{ required: true, message: '旧提示', trigger: 'change' }], storage: {} }
  setRequired(column, true, { message: '新提示', trigger: 'blur' })
  assert.equal(column.rules[0].message, '旧提示')
  assert.equal(column.rules[0].trigger, 'change')
})

test('setRequiredMessage / setRequiredTrigger：空串删键，无 required 规则时不动', () => {
  const column = { prop: 'x', rules: [{ required: true, message: 'm', trigger: 'blur' }], storage: {} }
  setRequiredMessage(column, '')
  setRequiredTrigger(column, 'change')
  assert.deepEqual(column.rules[0], { required: true, trigger: 'change' })
  setRequiredTrigger(column, '')
  assert.deepEqual(column.rules[0], { required: true })

  const untouched = { prop: 'x', storage: {} }
  setRequiredMessage(untouched, 'm')
  setRequiredTrigger(untouched, 'change')
  assert.equal('rules' in untouched, false)
})

test('renameColumnProp: 三种 storage.column 情形', () => {
  // ① 没写 storage.column：保持缺失，跟随 prop。
  const a = { prop: 'old', storage: {} }
  assert.equal(renameColumnProp(a, 'next'), 'old')
  assert.equal('column' in a.storage, false)

  // ② storage.column 就是旧 prop：一起改。
  const b = { prop: 'old', storage: { column: 'old' } }
  renameColumnProp(b, 'next')
  assert.equal(b.storage.column, 'next')

  // ③ 显式写成别的列（驼峰 prop 对下划线列）：不覆盖。
  const c = { prop: 'createTime', storage: { column: 'create_time' } }
  renameColumnProp(c, 'createdAt')
  assert.equal(c.storage.column, 'create_time')
})

test('setDocumentId / renameColumnReferences：只在引用还是旧值时跟随', () => {
  const doc = normalizeDefinition(rich, 'mail_account')
  setDocumentId(doc, 'mail')
  assert.equal(doc.id, 'mail')
  assert.equal(doc.option.rowKey, 'mail')

  // rowKey 已在用别的字段：不动它。
  const fixed = normalizeDefinition({ ...registry, option: { ...registry.option, rowKey: 'definition' } }, 'runtime_resource')
  setDocumentId(fixed, 'code')
  assert.equal(fixed.option.rowKey, 'definition')

  renameColumnReferences(doc, 'mail', 'mailbox')
  assert.equal(doc.id, 'mailbox')
  assert.equal(doc.option.rowKey, 'mailbox')
})

test('addColumn / removeColumnAt / moveColumn 的边界', () => {
  const doc = normalizeDefinition(registry, 'runtime_resource')
  const added = addColumn(doc)
  assert.equal(added.prop, '')
  assert.deepEqual(added.storage, { type: 'string' })
  assert.equal(doc.option.column.length, 3)

  // 删掉主键：落到剩下第一列上。
  assert.equal(removeColumnAt(doc, 0)?.prop, 'code')
  assert.equal(doc.id, 'definition')
  assert.equal(doc.option.rowKey, 'definition')
  assert.equal(removeColumnAt(doc, 9), undefined)
  assert.equal(removeColumnAt(doc, -1), undefined)

  const two = normalizeDefinition(registry, 'runtime_resource')
  assert.equal(moveColumn(two, 0, 1), true)
  assert.deepEqual(two.option.column.map((column) => column.prop), ['definition', 'code'])
  assert.equal(moveColumn(two, 0, -1), false)
  assert.equal(moveColumn(two, 1, 1), false)
  assert.equal(moveColumn(two, 5, 0), false)
})

test('setFlag / setDefaultTrueFlag：显式值与缺省语义互不混淆', () => {
  const column = { prop: 'x' }
  setFlag(column, 'search', false)
  assert.equal('search' in column, false)
  setFlag(column, 'search', true)
  assert.equal(column.search, true)
  setFlag(column, 'search', false)
  assert.equal('search' in column, false)

  // `showColumn` / `addDisplay` / `editDisplay` 的缺省是「显示」。
  const view = { prop: 'x' }
  setDefaultTrueFlag(view, 'addDisplay', true)
  assert.equal('addDisplay' in view, false)
  setDefaultTrueFlag(view, 'addDisplay', false)
  assert.equal(view.addDisplay, false)
  setDefaultTrueFlag(view, 'addDisplay', true)
  assert.equal('addDisplay' in view, false)

  // `hide` 用 setFlag 的正确姿势。
  const hidden = { prop: 'x' }
  setFlag(hidden, 'hide', true)
  assert.equal(hidden.hide, true)
})

test('setOptionalText / setOptionalNumber / setStorageText / setRenderType 空值删键', () => {
  const column = { prop: 'x', type: 'input', storage: { type: 'string', column: 'x' } }
  setOptionalText(column, 'searchOperator', 'like')
  setOptionalText(column, 'searchOperator', '')
  assert.equal('searchOperator' in column, false)

  setOptionalNumber(column, 'width', 120)
  assert.equal(column.width, 120)
  setOptionalNumber(column, 'width', null)
  assert.equal('width' in column, false)

  setStorageText(column, 'column', 'x_col')
  assert.equal(column.storage.column, 'x_col')
  setStorageText(column, 'column', '')
  assert.equal('column' in column.storage, false)

  setRenderType(column, '')
  assert.equal('type' in column, false)

  // storage 缺失时也能写。
  const bare = { prop: 'y' }
  setStorageText(bare, 'type', 'long')
  assert.deepEqual(bare.storage, { type: 'long' })
})

test('permissionPointOf / permissionEnabledOf：缺省权限点与「提供」判据', () => {
  assert.equal(permissionPointOf('system_login_log', 'read'), 'system_login_log:read')
  // 编码还没填：只给动作名（与表单此前的 placeholder 同口径）。
  assert.equal(permissionPointOf('', 'delete'), 'delete')
  assert.equal(permissionPointOf('  system_login_log  ', 'create'), 'system_login_log:create')

  // 空串（含只有空白的串）= 不提供：后端 `allowed()` 对空串恒假，
  // 勾选框不能把「有这个键」当成「这个操作可用」。
  assert.equal(permissionEnabledOf({ read: '', create: 'a:create' }, 'read'), false)
  assert.equal(permissionEnabledOf({ read: '  ', create: 'a:create' }, 'read'), false)
  assert.equal(permissionEnabledOf({ create: 'a:create' }, 'create'), true)
  assert.equal(permissionEnabledOf(undefined, 'read'), false)
  assert.equal(permissionEnabledOf({ read: 1 }, 'read'), false)
})

test('setPermissionEnabled：勾选写缺省值、保留原有权限点，取消写空串而不是删键', () => {
  const permissions = { read: 'GET:/system/login-log/**', create: '', update: '', delete: '' }

  // 空着的那项：勾选写 `<code>:<action>`。
  setPermissionEnabled(permissions, 'create', true, 'system_login_log')
  assert.equal(permissions.create, 'system_login_log:create')

  // 已经有权限点（路由形式）：勾选不覆盖 —— 那是角色按值授权的凭据。
  setPermissionEnabled(permissions, 'read', true, 'system_login_log')
  assert.equal(permissions.read, 'GET:/system/login-log/**')

  // 取消：写空串，四个键都还在（不删键）。
  setPermissionEnabled(permissions, 'create', false, 'system_login_log')
  assert.deepEqual(Object.keys(permissions), ['read', 'create', 'update', 'delete'])
  assert.equal(permissions.create, '')

  // 取消 → 再勾选：调用方把取消前的值当 previous 传回来，恢复原值而不是缺省值。
  setPermissionEnabled(permissions, 'delete', true, 'system_login_log', 'handmade:delete')
  assert.equal(permissions.delete, 'handmade:delete')

  // 归一之前 `permissions` 不是对象也不抛（就地写回不可能，返回新对象）。
  assert.deepEqual(setPermissionEnabled(undefined, 'read', true, 'demo'), { read: 'demo:read' })
})

test('definitionProblems：合法登记没有 error', () => {
  const doc = normalizeDefinition(registry, 'runtime_resource')
  assert.deepEqual(definitionProblems(doc, 'runtime_resource'), [])
})

test('definitionProblems：接口层会 400 的形状都是 error', () => {
  const codesOf = (doc, code) => definitionProblems(doc, code).map((problem) => problem.code)

  assert.ok(codesOf(normalizeDefinition({}, ''), '').includes('code-required'))
  assert.ok(codesOf(normalizeDefinition({ ...registry, code: 'other' }, 'runtime_resource'), 'runtime_resource').includes('code-mismatch'))
  assert.ok(codesOf(normalizeDefinition({ ...registry, table: '' }, 'runtime_resource'), 'runtime_resource').includes('table-required'))
  assert.ok(codesOf(normalizeDefinition({ ...registry, option: { column: [] } }, 'runtime_resource'), 'runtime_resource').includes('columns-empty'))

  const broken = normalizeDefinition(registry, 'runtime_resource')
  broken.option.column.push({ prop: '1bad', label: 'x', storage: { type: 'nope' } })
  broken.option.column.push({ prop: 'code', label: 'dup', storage: {} })
  broken.option.column.push({ prop: 'noLabel', storage: { column: 'bad-col' } })
  const problems = definitionProblems(broken, 'runtime_resource')
  const codes = problems.map((problem) => problem.code)
  assert.ok(codes.includes('prop-invalid'))
  assert.ok(codes.includes('prop-duplicate'))
  assert.ok(codes.includes('column-invalid'))
  assert.ok(codes.includes('storage-type-invalid'))
  assert.ok(codes.includes('label-missing'))

  const badId = normalizeDefinition({ ...registry, id: 'nope' }, 'runtime_resource')
  assert.ok(codesOf(badId, 'runtime_resource').includes('id-not-column'))
  const badType = normalizeDefinition(registry, 'runtime_resource')
  badType.option.column[0].storage.type = 'decimal'
  assert.ok(codesOf(badType, 'runtime_resource').includes('id-type-invalid'))
})

test('definitionProblems：租户列 / 菜单 / defaultFrom / 退役的 menu.parent', () => {
  const tenant = normalizeDefinition({ ...rich, tenantColumn: 'mail' }, 'mail_account')
  // `tenantColumn` 是列名：mail 列的 storage.column 就是 `mail`。
  assert.ok(definitionProblems(tenant, 'mail_account').some((problem) => problem.code === 'tenant-registered'))

  const badMenu = normalizeDefinition({ ...registry, menu: { ...registry.menu, path: '/x', parentPath: 'infra' } }, 'runtime_resource')
  const codes = definitionProblems(badMenu, 'runtime_resource').map((problem) => problem.code)
  assert.ok(codes.includes('menu-path-invalid'))
  assert.ok(codes.includes('menu-parent-invalid'))

  const retired = normalizeDefinition(registry, 'runtime_resource')
  delete retired.menu.parentPath
  retired.menu.parent = '基础设施'
  assert.ok(definitionProblems(retired, 'runtime_resource').some((problem) => problem.code === 'menu-parent-retired'))

  // 空串是「非法路径」，不是「没写」：与后端 `parentPath !== undefined` 的判据一致，
  // 不能再顺着旧键 `parent` 报退役；`null` 是显式顶层，同样不报退役。
  const emptyPath = normalizeDefinition(registry, 'runtime_resource')
  emptyPath.menu.parentPath = ''
  emptyPath.menu.parent = '基础设施'
  const emptyCodes = definitionProblems(emptyPath, 'runtime_resource').map((problem) => problem.code)
  assert.ok(emptyCodes.includes('menu-parent-invalid'))
  assert.equal(emptyCodes.includes('menu-parent-retired'), false)

  const explicitTop = normalizeDefinition(registry, 'runtime_resource')
  explicitTop.menu.parentPath = null
  explicitTop.menu.parent = '基础设施'
  assert.equal(
    definitionProblems(explicitTop, 'runtime_resource').some((problem) => problem.code === 'menu-parent-retired'),
    false
  )

  const from = normalizeDefinition(rich, 'mail_account')
  from.option.column[2].storage.defaultFrom = 'uuid'
  assert.ok(definitionProblems(from, 'mail_account').some((problem) => problem.code === 'storage-default-from-invalid'))
})

test('definitionProblems：新加的空行只报 prop-required（不重复报列名）', () => {
  const doc = normalizeDefinition(registry, 'runtime_resource')
  addColumn(doc)
  const codes = definitionProblems(doc, 'runtime_resource').map((problem) => problem.code)
  assert.ok(codes.includes('prop-required'))
  assert.equal(codes.includes('column-required'), false)
})

test('definitionSummaryOf：列表摘要容忍坏 JSON', () => {
  assert.deepEqual(definitionSummaryOf(definitionTextOf(registry)), { valid: true, table: 'runtime_resource', fields: 2 })
  assert.deepEqual(definitionSummaryOf(''), { valid: true, table: '', fields: 0 })
  assert.deepEqual(definitionSummaryOf('{'), { valid: false, table: '', fields: 0 })
  assert.deepEqual(definitionSummaryOf('[]'), { valid: false, table: '', fields: 0 })
})
