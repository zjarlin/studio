/**
 * 元数据编辑器（`runtime_resource.definition`）的纯逻辑：definition 文本 ↔ 结构化文档。
 *
 * ## 为什么需要它
 *
 * `definition` 是一整份 Avue option。过去「元数据管理」页把它当 textarea 直接编辑，
 * 用户在 16 行 JSON 里找 `rules` / `storage` / `menu.parentPath`，任何一处拼错都要
 * 等保存时后端 400 才知道。这里把高频键抽成表单与列定义表格，低频键留在高级 JSON，
 * 但**不重建文档**：解析原文 → 只改已知键 → stringify，未知键（`dicData` / `children` /
 * `split` / `base` / `testSend` …）原样保留。
 *
 * ## 归一化只补「页面必须能读写」的层级
 *
 * 表单用 `v-model` 直接绑 `doc.option.title`、`column.storage.type` 这类路径，所以
 * `option` / `permissions` / `menu` / 每列的 `storage` 必须是对象。缺失的标量字段
 * （`title` / `label` …）**不补空串**：补了会让「打开看一眼再保存」把一堆空键写进
 * 登记，掩盖「这份登记本来没写它」的事实。只有空定义（新建）才由
 * {@link emptyDefinition} 给出完整骨架。
 *
 * 本文件是纯 `.mjs`：可以在 `node --test` 里直接回放，组件只负责画表与转发。
 */

/** Avue 渲染类型词表（与 `@zjarlin/tgm-ext` 的 `avueTypeOf()` 输出一致，另收常见组件）。 */
export const RENDER_TYPES = [
  'input', 'textarea', 'password', 'number', 'inputNumber', 'select', 'radio',
  'checkbox', 'switch', 'date', 'datetime', 'time', 'dynamic', 'json', 'upload',
  'color', 'icon', 'rate', 'slider'
]

/** `storage.type` 词表，与后端 `storageFieldType()` 逐字对应；写错保存时 400。 */
export const STORAGE_TYPES = ['string', 'long', 'decimal', 'boolean', 'json', 'datetime']

/** 查询操作符，与后端 `page()` 的后缀解析逐字对应；空串 = 等值。 */
export const SEARCH_OPERATORS = ['', 'like', 'gte', 'lte', 'in']

/** Element Plus / Avue 的校验触发时机。 */
export const RULE_TRIGGERS = ['blur', 'change']

/** 表名 / 列名 / 字段标识的唯一合法形状（`isDbIdentifier` 的前端镜像）。 */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

/** 菜单路由路径（后端 `parseResource()` 的同一判据）。 */
const MENU_PATH = /^[A-Za-z][A-Za-z0-9_-]*$/

const MENU_PARENT_SEGMENT = /^[A-Za-z0-9_-]+$/

/** `storage.defaultFrom` 词表，与后端 `defaultFromOf()` 逐字对应。 */
const DEFAULT_FROM = ['now', 'userId', 'visitTenantId']

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const textOf = (value) => (typeof value === 'string' ? value : '')

/**
 * 解析 definition 原文。
 *
 * 返回 `error` 而不是抛错：调用方要区分「空串（新建）」与「语法错误（需要修复）」
 * 两种状态，前者生成骨架，后者保留原文让用户改回来。
 *
 * @param {unknown} text
 * @returns {{ doc: Record<string, unknown> | null, error: '' | 'syntax' | 'shape' }}
 */
export function parseDefinition(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { doc: null, error: '' }
  }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { doc: null, error: 'syntax' }
  }
  if (!isPlainObject(value)) {
    return { doc: null, error: 'shape' }
  }
  return { doc: value, error: '' }
}

/** 新建资源时的空白骨架。`code` 为空也没关系：外层资源编码变化时组件会跟着同步。 */
export function emptyDefinition(code = '') {
  return {
    code,
    table: '',
    id: 'id',
    permissions: { read: '', create: '', update: '', delete: '' },
    menu: { name: '', path: '', parentPath: '', icon: '', sort: 0, visible: true },
    option: { title: '', rowKey: 'id', column: [] }
  }
}

/**
 * 把任意一份 definition 归一成表单能安全读写的形状。
 *
 * - 保留顶层与 `option` / `menu` / `permissions` / 列上的未知键（不重建文档）；
 * - `option.column` 保证是数组，每个元素是对象且 `storage` 是对象；
 * - `code` 缺失时用外层资源编码（编辑已有登记时两者必须一致）；
 * - `id` 缺失时取第一列的 prop；`option.rowKey` 允许缺失（读侧按 id 兜底）。
 *
 * **不改传入对象**：`structuredClone` 之后才动手，组件持有的是副本。
 *
 * @param {unknown} input
 * @param {string} code
 * @returns {import('./metadata-editor.d.mts').EditorDocument}
 */
export function normalizeDefinition(input, code = '') {
  const doc = isPlainObject(input) ? structuredClone(input) : {}

  // 只保证表单要绑的**容器**存在；`title` / `icon` / `visible` 这类标量不补空值，
  // 缺失就保持缺失（表单用 `model-value` + 写回函数表达缺省语义）。
  doc.permissions = isPlainObject(doc.permissions) ? doc.permissions : {}
  doc.menu = isPlainObject(doc.menu) ? doc.menu : {}
  const option = isPlainObject(doc.option) ? doc.option : {}
  const columns = Array.isArray(option.column) ? option.column.map(normalizeColumn) : []
  doc.option = { ...option, column: columns }

  doc.code = textOf(doc.code) || textOf(code)
  doc.table = textOf(doc.table)
  const id = textOf(doc.id) || columns.find((column) => column.prop !== '')?.prop || 'id'
  doc.id = id
  // `option.rowKey` 允许缺失：读侧（Avue）与后端 metadata() 都按 `id` 兜底。
  // 它写出来只说明「这一行用哪个键定位」，与 id 不同才值得落键（见 setDocumentId）。

  if (doc.tenantColumn === null || typeof doc.tenantColumn !== 'string'
    || doc.tenantColumn.trim() === '') {
    delete doc.tenantColumn
  }
  return doc
}

/** 列归一：只保证表单要绑的层级存在，不补业务默认值。 */
function normalizeColumn(value) {
  const column = isPlainObject(value) ? { ...value } : { prop: '' }
  column.prop = textOf(column.prop)
  const storage = isPlainObject(column.storage) ? { ...column.storage } : {}
  if (storage.column !== undefined) {
    storage.column = textOf(storage.column)
  }
  column.storage = storage
  if (Array.isArray(column.rules)) {
    column.rules = column.rules.map((rule) => (isPlainObject(rule) ? { ...rule } : rule))
  }
  return column
}

/** 序列化：编辑器所有写回都走这一句，缩进固定 2 空格，便于 diff。 */
export function definitionTextOf(doc) {
  return JSON.stringify(doc, null, 2)
}

/**
 * 读取「必填」这一条规则。
 *
 * `rules` 里可能还有非 required 的规则（邮箱格式等），这里只找 `required` 是布尔值
 * 的第一条；其它规则原样保留（见 {@link setRequired}）。
 *
 * @param {Record<string, unknown> | null | undefined} column
 * @returns {{ enabled: boolean, message: string, trigger: string }}
 */
export function requiredRuleOf(column) {
  const rules = Array.isArray(column?.rules) ? column.rules : []
  const rule = rules.find((item) => isPlainObject(item) && typeof item.required === 'boolean')
  return {
    enabled: rule?.required === true,
    message: textOf(rule?.message),
    trigger: textOf(rule?.trigger) || 'blur'
  }
}

/**
 * 开关「必填」：只增删 required 那条规则，其它校验规则保持原样。
 *
 * 关掉时如果 `rules` 空了就删键（不留 `[]`，避免保存后和原登记产生无意义 diff）。
 *
 * @param {Record<string, unknown>} column
 * @param {boolean} enabled
 * @param {{ message?: string, trigger?: string }} [defaults] 打开时补的默认提示与触发时机
 * @returns {Record<string, unknown>} 同一个 column（原地修改，调用方持有响应式引用）
 */
export function setRequired(column, enabled, defaults = {}) {
  const rules = Array.isArray(column.rules) ? [...column.rules] : []
  const index = rules.findIndex((item) => isPlainObject(item) && typeof item.required === 'boolean')
  if (!enabled) {
    if (index >= 0) {
      rules.splice(index, 1)
    }
    if (rules.length > 0) {
      column.rules = rules
    } else {
      delete column.rules
    }
    return column
  }
  const next = { ...(index >= 0 ? rules[index] : {}), required: true }
  if (textOf(next.message) === '' && textOf(defaults.message) !== '') {
    next.message = defaults.message
  }
  if (textOf(next.trigger) === '') {
    next.trigger = textOf(defaults.trigger) || 'blur'
  }
  if (index >= 0) {
    rules[index] = next
  } else {
    rules.push(next)
  }
  column.rules = rules
  return column
}

/** 改必填提示；没有 required 规则时什么也不做（表单只在必填打开时显示这个输入框）。 */
export function setRequiredMessage(column, message) {
  const rule = findRequiredRule(column)
  if (rule === undefined) {
    return column
  }
  if (textOf(message) === '') {
    delete rule.message
  } else {
    rule.message = message
  }
  return column
}

/** 改触发时机；空串删除该键（Element Plus 缺省 blur）。 */
export function setRequiredTrigger(column, trigger) {
  const rule = findRequiredRule(column)
  if (rule === undefined) {
    return column
  }
  if (textOf(trigger) === '') {
    delete rule.trigger
  } else {
    rule.trigger = trigger
  }
  return column
}

function findRequiredRule(column) {
  if (!Array.isArray(column?.rules)) {
    return undefined
  }
  return column.rules.find((item) => isPlainObject(item) && typeof item.required === 'boolean')
}

/**
 * 改字段标识（prop），并同步它的存储列名与主键引用。
 *
 * `storage.column` 是数据库列名：用户没单独改过它（仍是旧 prop 或空）时跟着 prop 走；
 * 一旦有人显式写成别的值（例如驼峰 prop 对下划线列），改 prop 不能把它覆盖掉。
 *
 * @param {Record<string, unknown>} column
 * @param {string} value
 * @returns {string} 修改前的 prop（调用方据此同步 `doc.id` / `option.rowKey`）
 */
export function renameColumnProp(column, value) {
  const previous = textOf(column.prop)
  column.prop = value
  if (!isPlainObject(column.storage)) {
    column.storage = {}
  }
  const storageColumn = column.storage.column
  if (storageColumn === undefined) {
    // 没写数据库列名时后端按 prop 取；保持「跟随」，改名不需要落一个显式键。
    return previous
  }
  if (storageColumn === '' || storageColumn === previous) {
    column.storage.column = value
  }
  return previous
}

/** 改主键字段，并让 `option.rowKey` 跟随（它已经在用别的字段时不动）。 */
export function setDocumentId(doc, value) {
  const previous = textOf(doc.id)
  doc.id = value
  if (!isPlainObject(doc.option)) {
    doc.option = { rowKey: value, column: [] }
    return doc
  }
  if (textOf(doc.option.rowKey) === '' || doc.option.rowKey === previous) {
    doc.option.rowKey = value
  }
  return doc
}

/**
 * 列表摘要：`definition` 列不再显示原文，而是一句「表名 · N 个字段」。
 *
 * 解析失败也要能渲染（坏登记在列表里必须仍然看得见），所以返回 `valid` 而不是抛错。
 *
 * @param {unknown} text
 * @returns {{ valid: boolean, table: string, fields: number }}
 */
export function definitionSummaryOf(text) {
  const parsed = parseDefinition(text)
  if (parsed.error !== '' || parsed.doc === null) {
    return { valid: parsed.error === '', table: '', fields: 0 }
  }
  const doc = parsed.doc
  const table = typeof doc.table === 'string' ? doc.table : ''
  const columns = isPlainObject(doc.option) && Array.isArray(doc.option.column) ? doc.option.column : []
  return { valid: true, table, fields: columns.length }
}

/** 主键 / rowKey 如果还指着旧 prop，跟着改名；已经在用别的字段时不动。 */
export function renameColumnReferences(doc, previous, next) {
  if (previous === '' || previous === next) {
    return doc
  }
  if (doc.id === previous) {
    doc.id = next
  }
  if (doc.option?.rowKey === previous) {
    doc.option.rowKey = next
  }
  return doc
}

/** 追加一列（字段标识留空，由用户填；`storage.type` 给最常见的 string）。 */
export function addColumn(doc) {
  const column = {
    prop: '',
    label: '',
    type: 'input',
    storage: { type: 'string' }
  }
  doc.option.column.push(column)
  return column
}

/**
 * 删除一列；删掉的如果是主键，把 `id` / `rowKey` 落到剩下的第一列。
 *
 * 不自动改 `permissions` / `rules`：列的删除是结构变更，其余语义留给用户确认。
 */
export function removeColumnAt(doc, index) {
  const columns = doc.option.column
  if (!Number.isInteger(index) || index < 0 || index >= columns.length) {
    return undefined
  }
  const [removed] = columns.splice(index, 1)
  const previous = textOf(removed?.prop)
  if (previous !== '' && doc.id === previous) {
    doc.id = columns.find((column) => textOf(column.prop) !== '')?.prop ?? 'id'
    if (doc.option.rowKey === previous || textOf(doc.option.rowKey) === '') {
      doc.option.rowKey = doc.id
    }
  }
  return removed
}

/**
 * 布尔开关写回：`defaultValue` 是「键缺失」时的语义，等于它就把键删掉。
 *
 * 登记表里 `search: false` 与「没有 search 键」在 Avue 与后端是同一件事；保存时
 * 不制造无意义的键，diff 才只包含用户真正改过的行。
 */
export function setFlag(target, key, value, defaultValue = false) {
  if (value === defaultValue) {
    delete target[key]
  } else {
    target[key] = value
  }
  return target
}

/**
 * 「缺省为 true」的开关（`showColumn` / `addDisplay` / `editDisplay`）：开 = 删键，关 = 写 `false`。
 *
 * 这几个键在 Avue / 后端里的缺省语义是「显示」，与 {@link setFlag} 的
 * 「缺省为 false」相反；用同一把尺子会把「打开」写成显式 `true`、把「关闭」删成缺省显示。
 */
export function setDefaultTrueFlag(target, key, enabled) {
  if (enabled) {
    delete target[key]
  } else {
    target[key] = false
  }
  return target
}

/** 文本键写回：空串删除该键（缺省语义由调用方与后端决定）。 */
export function setOptionalText(target, key, value) {
  const text = textOf(value).trim()
  if (text === '') {
    delete target[key]
  } else {
    target[key] = value
  }
  return target
}

/**
 * 一个权限点的**缺省值**：`<资源编码>:<动作>`。
 *
 * 与后端 `placeholderPermissionsOf()` 同一口径（编码还没填时只给动作名，与表单此前的
 * placeholder 一致）。勾选权限点时写它，取消时不写。
 *
 * @param {unknown} code 资源编码
 * @param {string} key 操作键（`read` / `create` / `update` / `delete`）
 * @returns {string}
 */
export function permissionPointOf(code, key) {
  const prefix = textOf(code).trim()
  return prefix === '' ? key : `${prefix}:${key}`
}

/**
 * 这一项权限点是否「提供」：非空串才算。
 *
 * 与后端 `allowed()` 的第一句同一判据：空串表示**这个操作不存在**，连 `*:*` 与
 * `super_admin` 都不放行 —— 勾选框的方向必须与它一致，不能把「有键」当「可用」。
 *
 * @param {unknown} permissions
 * @param {string} key
 * @returns {boolean}
 */
export function permissionEnabledOf(permissions, key) {
  return isPlainObject(permissions) && textOf(permissions[key]).trim() !== ''
}

/**
 * 勾选 / 取消一个权限点。
 *
 * - 勾选：优先恢复 `previous`（取消前那条值），其次保留字段上已有的值，最后才写缺省
 *   {@link permissionPointOf}；
 * - 取消：写空串，不删键 —— 四个键是固定词表，空串明确表达「不提供该操作」；
 *   也避开「打开登记、点了取消、再保存」把原文里显式的 `""` 变成缺键。
 *
 * 为什么要有 `previous`：权限点是**按值匹配**的。`system_login_log` 的 `read` 在线上是
 * 路由权限 `GET:/system/login-log/**`，误点两次勾选框不能把它换成本地拼出来的
 * `system_login_log:read` —— 那是静默改权限，保存后只在角色的授权行里对不上。
 *
 * @param {unknown} permissions
 * @param {string} key
 * @param {boolean} enabled
 * @param {unknown} code 资源编码（拼缺省权限点用）
 * @param {unknown} [previous] 取消勾选前的权限点
 * @returns {Record<string, unknown>} 同一个 `permissions` 对象（就地写回）
 */
export function setPermissionEnabled(permissions, key, enabled, code, previous = '') {
  const target = isPlainObject(permissions) ? permissions : {}
  if (!enabled) {
    target[key] = ''
    return target
  }
  const restored = textOf(previous).trim()
  if (restored !== '') {
    target[key] = previous
    return target
  }
  // 已经有值时只「保留」，绝不改写：登记里的权限点是角色按值授权的凭据，
  // 例如 `GET:/system/login-log/**` 不能因为一次勾选就被换成本地拼出来的缺省值。
  if (textOf(target[key]).trim() !== '') {
    return target
  }
  target[key] = permissionPointOf(code, key)
  return target
}

/** 数字键写回：`null` / `undefined` / 空串删除该键。 */
export function setOptionalNumber(target, key, value) {
  if (value === null || value === undefined || value === '') {
    delete target[key]
  } else {
    target[key] = value
  }
  return target
}

/** `storage.column` / `storage.type` 写回；空串删除该键。 */
export function setStorageText(column, key, value) {
  if (!isPlainObject(column.storage)) {
    column.storage = {}
  }
  return setOptionalText(column.storage, key, value)
}

/** 渲染类型写回：空串删除（后端按 `storage.type` 反推）。 */
export function setRenderType(column, value) {
  return setOptionalText(column, 'type', value)
}

/** 上移 / 下移一列；越界返回 false（按钮本身也按边界禁用）。 */
export function moveColumn(doc, index, delta) {
  const columns = doc.option.column
  const target = index + delta
  if (!Number.isInteger(index) || index < 0 || index >= columns.length) {
    return false
  }
  if (target < 0 || target >= columns.length) {
    return false
  }
  const [column] = columns.splice(index, 1)
  columns.splice(target, 0, column)
  return true
}

/**
 * 保存前能提前看出来的问题，与后端 `validateResourceRegistration()` 的 error 级判据一致。
 *
 * 只回答「一定会 400」的形状；`warning` 不挡保存（例如缺显示名称）。
 * 文案不在这里拼：返回 `code` + 参数，组件按 i18n 词条渲染。
 *
 * @param {import('./metadata-editor.d.mts').EditorDocument} doc
 * @param {string} [code] 外层资源编码（资源管理页的 `code` 字段）
 * @returns {import('./metadata-editor.d.mts').DefinitionProblem[]}
 */
export function definitionProblems(doc, code = '') {
  const problems = []
  const add = (severity, problemCode, params = {}) => {
    problems.push({ severity, code: problemCode, ...params })
  }

  if (textOf(doc.code) === '') {
    add('error', 'code-required')
  } else if (textOf(code) !== '' && doc.code !== code) {
    add('error', 'code-mismatch', { actual: doc.code })
  }
  if (textOf(doc.table) === '') {
    add('error', 'table-required')
  }

  const columns = Array.isArray(doc.option?.column) ? doc.option.column : []
  if (columns.length === 0) {
    add('error', 'columns-empty')
  }
  const props = new Set()
  const storageColumns = new Set()
  columns.forEach((column, index) => {
    const position = index + 1
    const prop = textOf(column.prop)
    if (prop === '') {
      add('error', 'prop-required', { index: position })
    } else if (!IDENTIFIER.test(prop)) {
      add('error', 'prop-invalid', { index: position, value: prop })
    } else if (props.has(prop)) {
      add('error', 'prop-duplicate', { index: position, value: prop })
    } else {
      props.add(prop)
    }

    const storage = isPlainObject(column.storage) ? column.storage : {}
    const storageColumn = storage.column === undefined ? prop : textOf(storage.column)
    if (storageColumn === '') {
      // 字段标识本身为空时已经报过 `prop-required`；缺省列名会跟随 prop，不重复报错。
      if (prop !== '') {
        add('error', 'column-required', { index: position })
      }
    } else if (!IDENTIFIER.test(storageColumn)) {
      add('error', 'column-invalid', { index: position, value: storageColumn })
    } else if (storageColumns.has(storageColumn)) {
      add('error', 'column-duplicate', { index: position, value: storageColumn })
    } else {
      storageColumns.add(storageColumn)
    }

    if (textOf(column.label).trim() === '') {
      add('warning', 'label-missing', { index: position, value: prop })
    }
    if (storage.type !== undefined && !STORAGE_TYPES.includes(storage.type)) {
      add('error', 'storage-type-invalid', { index: position, value: String(storage.type) })
    }
    if (storage.defaultFrom !== undefined && !DEFAULT_FROM.includes(storage.defaultFrom)) {
      add('error', 'storage-default-from-invalid', { index: position, value: String(storage.defaultFrom) })
    }
  })

  const id = textOf(doc.id)
  if (id === '') {
    add('error', 'id-missing')
  } else {
    const idColumn = columns.find((column) => column.prop === id)
    if (idColumn === undefined) {
      add('error', 'id-not-column', { value: id })
    } else {
      const type = isPlainObject(idColumn.storage) ? idColumn.storage.type : undefined
      if (type !== undefined && type !== 'string' && type !== 'long') {
        add('error', 'id-type-invalid', { value: String(type) })
      }
    }
  }

  const tenantColumn = textOf(doc.tenantColumn)
  if (tenantColumn !== '') {
    const registered = columns.some((column) => {
      const storage = isPlainObject(column.storage) ? column.storage : {}
      return (storage.column === undefined ? column.prop : storage.column) === tenantColumn
    })
    if (registered) {
      add('error', 'tenant-registered', { value: tenantColumn })
    }
  }

  const menuPath = textOf(doc.menu?.path)
  if (menuPath !== '' && !MENU_PATH.test(menuPath)) {
    add('error', 'menu-path-invalid', { value: menuPath })
  }
  // 与后端 `registrationProblemsOf()` 同一判据：`parentPath` 存在（含 null）就不再报
  // 旧键 `menu.parent`；null 是「显式顶层」，不是缺省值。
  const rawParentPath = doc.menu?.parentPath
  if (rawParentPath !== undefined && rawParentPath !== null) {
    if (typeof rawParentPath !== 'string' || !validParentPath(rawParentPath)) {
      add('error', 'menu-parent-invalid', { value: String(rawParentPath) })
    }
  }
  // 旧键 `menu.parent` 已退役：后端会直接 400（按目录中文名匹配会随改名全部掉到顶层）。
  if (rawParentPath === undefined && textOf(doc.menu?.parent).trim() !== '') {
    add('error', 'menu-parent-retired', { value: textOf(doc.menu?.parent) })
  }
  return problems
}

/** 与后端 `normalizeMenuParentPath()` 同判据：绝对路径、无重复斜杠、无空白/查询串。 */
function validParentPath(value) {
  if (!value.startsWith('/')) {
    return false
  }
  if (value.includes('//') || /[?#\\\s]/.test(value)) {
    return false
  }
  const segments = value.replace(/^\/+/, '').replace(/\/+$/, '').split('/')
  return segments.length > 0 && segments.every((part) => MENU_PARENT_SEGMENT.test(part))
}
