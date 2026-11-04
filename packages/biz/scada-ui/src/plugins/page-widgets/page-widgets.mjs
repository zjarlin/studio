// 页面控件的数据契约：只做纯计算，不访问网络、不引用 Vue 或宿主状态。
// 宿主负责鉴权、取数和错误提示；控件只消费 data 并上抛 request。

export const PAGE_WIDGET_SYMBOLS = {
  categoryTree: 'page-category-tree',
  queryBar: 'page-query-bar',
  actionButton: 'page-action-button',
  assetTable: 'page-asset-table',
  assetForm: 'page-asset-form',
  // 布局图元：把「左树右表」「查询 + 分页表格」这类常见结构做成可拖拽的页面骨架。
  splitLayout: 'page-split-layout',
  crudLayout: 'page-crud-layout'
}

export const PAGE_WIDGET_CODES = Object.values(PAGE_WIDGET_SYMBOLS)

/** 布局图元：内部组合其他页面控件，但请求仍走同一套宿主协议。 */
export const PAGE_LAYOUT_CODES = [
  PAGE_WIDGET_SYMBOLS.splitLayout,
  PAGE_WIDGET_SYMBOLS.crudLayout
]

/** 布局图元内部的区域；请求与数据都按区域区分。 */
export const PAGE_LAYOUT_PARTS = ['tree', 'query', 'table', 'form']

export const PAGE_DATA_KINDS = ['query', 'refresh', 'select', 'reset', 'submit', 'action']

/** 设备连接状态：库里的机器值翻译成人话，未知值按原文透出，不猜测成正常状态。 */
export const DEVICE_CONNECTION_OPTIONS = [
  { value: 'ONLINE', label: '在线' },
  { value: 'OFFLINE', label: '离线' },
  { value: 'HEARTBEAT_LOST', label: '心跳超时' },
  { value: 'DATA_ABNORMAL', label: '数据异常' },
  { value: 'UNKNOWN', label: '未知' },
  // 历史数据里出现过 '0'，语义等同未知，保留映射避免显示成裸数字。
  { value: '0', label: '未知' }
]

/** 设备启用状态：0 停用、1 启用。 */
export const DEVICE_STATUS_OPTIONS = [
  { value: '1', label: '启用' },
  { value: '0', label: '停用' }
]

export const PAGE_WIDGET_SOURCES = {
  product: {
    label: '产品',
    treeTitle: '产品',
    treeSource: 'product',
    listTitle: '产品列表',
    queryFields: [
      { key: 'name', label: '产品名称', placeholder: '请输入产品名称' },
      { key: 'manufacturer', label: '生产厂家', placeholder: '请输入生产厂家' },
      { key: 'model', label: '产品型号', placeholder: '请输入产品型号' }
    ],
    columns: [
      { key: 'name', label: '产品名称', width: 0 },
      { key: 'productKey', label: '产品标识', width: 160 },
      { key: 'model', label: '产品型号', width: 160 },
      { key: 'manufacturer', label: '生产厂家', width: 160 },
      { key: 'state', label: '产品状态', width: 120 }
    ],
    requiredFields: ['name', 'productKey'],
    fields: [
      { key: 'name', label: '产品名称', type: 'text', required: true, maxLength: 64 },
      { key: 'productKey', label: '产品标识', type: 'text', required: true, maxLength: 64 },
      { key: 'model', label: '产品型号', type: 'text', maxLength: 64 },
      { key: 'manufacturer', label: '生产厂家', type: 'text', maxLength: 64 },
      { key: 'state', label: '产品状态', type: 'number' },
      { key: 'description', label: '描述', type: 'text', maxLength: 255 }
    ]
  },
  device: {
    label: '设备',
    treeTitle: '产品',
    // 左侧树永远列业务产品本身（不引入分类概念）；选中产品后右表按 productId 收窄。
    treeSource: 'product',
    listTitle: '设备列表',
    queryFields: [
      { key: 'deviceName', label: '设备名称', placeholder: '请输入设备名称' },
      { key: 'serialNumber', label: '设备序列号', placeholder: '请输入设备序列号' }
    ],
    columns: [
      { key: 'name', label: '设备名称', width: 0 },
      { key: 'deviceKey', label: '设备唯一标识', width: 200 },
      { key: 'product.name', label: '所属产品', width: 180 },
      { key: 'deviceStatus', label: '连接状态', width: 140, options: DEVICE_CONNECTION_OPTIONS },
      { key: 'status', label: '设备状态', width: 120, options: DEVICE_STATUS_OPTIONS }
    ],
    requiredFields: ['name', 'deviceKey'],
    fields: [
      { key: 'name', label: '设备名称', type: 'text', required: true, maxLength: 64 },
      { key: 'deviceKey', label: '设备唯一标识', type: 'text', required: true, maxLength: 64 },
      // 启用状态默认 1：后端该列非空，留空会直接写失败，默认值必须在表单侧给出。
      { key: 'status', label: '设备状态', type: 'number', defaultValue: 1 },
      { key: 'remark', label: '备注', type: 'text', maxLength: 255 }
    ]
  }
}

/** 资产表单动作：与表格行内动作、工具按钮共用同一套名字。 */
export const PAGE_ASSET_ACTIONS = ['create', 'edit', 'delete', 'submit', 'cancel']

export const DEFAULT_PAGE_SIZE = 10
export const MAX_PAGE_SIZE = 200

/** 控件只认识这些来源；未知来源直接报错，避免静默取到错误数据。 */
export function resolvePageSource(source) {
  const key = String(source ?? '').trim()
  const descriptor = PAGE_WIDGET_SOURCES[key]
  if (!descriptor) {
    throw new Error('页面控件来源不受支持：' + key)
  }
  return { key, ...descriptor }
}

export function pageSourceOptions() {
  return Object.entries(PAGE_WIDGET_SOURCES).map(([value, item]) => ({
    value,
    label: item.label
  }))
}

/* ---------- 节点级配置：查询区域、左侧树、表格列与动作全部由配置驱动 ---------- */

/** 查询字段支持的控件类型；未识别的一律按文本框渲染。 */
export const QUERY_FIELD_TYPES = ['text', 'select']

/** 单个列表配置的上限，避免配置面板写出体量失控的图纸。 */
export const MAX_LIST_ITEMS = 50

/** 归一化用的文本读取：去首尾空白，空值回落到默认。 */
function text(value, fallback = '') {
  const result = String(value ?? '').trim()
  return result || fallback
}

/** 下拉字段选项归一化：去重、忽略空值，保留配置顺序。 */
export function normalizeFieldOptions(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const options = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const value = text(item?.value ?? item)
    if (!value || seen.has(value)) {
      continue
    }
    seen.add(value)
    options.push({ value, label: text(item?.label, value) })
  }
  return options
}

/**
 * 查询字段归一化：键唯一、补默认标签、未识别类型回落文本。
 * 返回空数组表示「没有配置」，交给 resolveQueryFields 回落到来源默认。
 */
export function normalizeQueryFields(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const fields = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const key = text(item?.key)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    const options = item?.type === 'select' ? normalizeFieldOptions(item?.options) : []
    fields.push({
      key,
      label: text(item?.label, key),
      placeholder: text(item?.placeholder),
      // 下拉没有选项时按文本框渲染，避免出现空下拉。
      type: options.length ? 'select' : 'text',
      options
    })
  }
  return fields
}

/** 查询区域：配置优先，未配置时按来源默认字段渲染（查询区域是配置出来的循环）。 */
export function resolveQueryFields(source, config = {}) {
  const configured = normalizeQueryFields(config?.queryFields)
  if (configured.length) {
    return configured
  }
  return resolvePageSource(source).queryFields.map((field) => ({
    key: field.key,
    label: field.label,
    placeholder: field.placeholder ?? '',
    type: 'text',
    options: []
  }))
}

/** 表格列归一化：键唯一，宽度取非负整数，0 表示自适应；选项与空值文案按列声明。 */
export function normalizeColumns(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const columns = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const key = text(item?.key)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    const width = Math.trunc(Number(item?.width))
    // 枚举列把机器值翻译成人话；没有选项的列按原值展示，不做任何隐式猜测。
    const options = normalizeFieldOptions(item?.options)
    columns.push({
      key,
      label: text(item?.label, key),
      width: Number.isFinite(width) && width > 0 ? width : 0,
      options,
      emptyText: text(item?.emptyText, '—')
    })
  }
  return columns
}

/**
 * 列值展示：命中选项显示标签，空值显示占位符，未知值原样透出。
 * 未知值不能回落成「未知」之类的正常状态，否则把脏数据伪装成合法状态。
 */
export function formatColumnValue(value, options = [], emptyText = '—') {
  if (value === null || value === undefined || String(value).trim() === '') {
    return emptyText
  }
  const raw = String(value)
  const hit = (Array.isArray(options) ? options : []).find((item) => String(item?.value) === raw)
  return hit ? String(hit.label) : raw
}

/** 表格列：配置优先，未配置时按来源默认列渲染。 */
export function resolveColumns(source, config = {}) {
  const configured = normalizeColumns(config?.columns)
  return configured.length ? configured : resolvePageSource(source).columns
}

/** 动作归一化：动作名必填且唯一，标签默认取动作名。 */
export function normalizeActions(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const actions = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const action = text(item?.action ?? item?.key)
    if (!action || seen.has(action)) {
      continue
    }
    seen.add(action)
    actions.push({ action, label: text(item?.label, action) })
  }
  return actions
}

/** 行内动作：未配置动作列表时不给操作列，保持既有画面行为不变。 */
export function resolveRowActions(config = {}) {
  return Array.isArray(config?.actions) ? normalizeActions(config.actions) : []
}

/** 配置化分类树：扁平项（id/label/parentId）归一化，保留配置顺序。 */
export function normalizeTreeItems(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const items = []
  const seen = new Set()
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const id = text(item?.id ?? item?.value)
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)
    items.push({ id, label: text(item?.label ?? item?.name, id), parentId: text(item?.parentId) })
  }
  return items
}

/** 从父引用判断成环：沿父链回溯命中自身即拒绝，避免渲染死循环。 */
function createsCycle(parentOf, id, parentId) {
  let cursor = parentId
  const guard = new Set()
  while (cursor && !guard.has(cursor)) {
    if (cursor === id) {
      return true
    }
    guard.add(cursor)
    cursor = parentOf.get(cursor) ?? ''
  }
  return false
}

/** 扁平项组装成嵌套树：父节点缺失、自引用或成环时上提为根，不丢配置项。 */
export function buildTreeFromItems(items) {
  const parentOf = new Map(items.map((item) => [item.id, item.parentId]))
  const nodes = new Map(items.map((item) => [item.id, { id: item.id, label: item.label, source: 'config', children: [] }]))
  const roots = []
  for (const item of items) {
    const node = nodes.get(item.id)
    const parent = item.parentId ? nodes.get(item.parentId) : undefined
    if (!parent || parent === node || createsCycle(parentOf, item.id, item.parentId)) {
      roots.push(node)
      continue
    }
    parent.children.push(node)
  }
  return roots
}

/** 左侧树：配置了 tree 就用配置数据，否则交给宿主按来源取数（左侧树是配的数据）。 */
export function resolveTreeNodes(config = {}) {
  const items = normalizeTreeItems(config?.tree)
  return items.length ? buildTreeFromItems(items) : []
}

/** 查询参数只保留该来源的字段，并归一化分页与空白值。 */
export function normalizeQuery(source, params = {}, extraFields = []) {
  const descriptor = resolvePageSource(source)
  // 额外字段来自节点配置的查询条件：配置出来的字段同样允许提交给宿主。
  const allowed = new Set([
    ...descriptor.queryFields.map((field) => field.key),
    ...(Array.isArray(extraFields) ? extraFields.map((key) => String(key)) : []),
    'categoryId',
    'pageNo',
    'pageSize'
  ])
  const query = {}
  for (const [key, value] of Object.entries(params ?? {})) {
    // 用户输入里出现的未知字段直接丢弃，避免控件因脏数据崩溃。
    if (!allowed.has(key)) {
      continue
    }
    if (value === undefined || value === null) {
      continue
    }
    if (typeof value === 'string') {
      const text = value.trim()
      if (!text) {
        continue
      }
      query[key] = text
      continue
    }
    query[key] = value
  }
  query.pageNo = normalizePageNo(query.pageNo)
  query.pageSize = normalizePageSize(query.pageSize)
  return query
}

export function normalizePageNo(value, fallback = 1) {
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return fallback
  }
  return Math.max(1, Math.trunc(number))
}

export function normalizePageSize(value, fallback = DEFAULT_PAGE_SIZE) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 1) {
    return fallback
  }
  return Math.min(MAX_PAGE_SIZE, Math.trunc(number))
}

/** 分页摘要：页码越界时按当前总数夹取，不返回负数范围。 */
export function pageSummary(total, pageNo, pageSize) {
  const size = normalizePageSize(pageSize)
  const count = Math.max(0, Math.trunc(Number(total) || 0))
  const pages = Math.max(1, Math.ceil(count / size))
  const page = Math.min(normalizePageNo(pageNo), pages)
  const from = count === 0 ? 0 : (page - 1) * size + 1
  const to = Math.min(count, page * size)
  return { total: count, pages, pageNo: page, pageSize: size, from, to }
}

/** 产品树节点：产品本身就是左侧树的一层节点，不再挂分类。 */
export function normalizeProductNodes(payload) {
  const list = Array.isArray(payload)
    ? payload
    : (payload?.list ?? payload?.records ?? payload?.rows ?? payload?.data ?? [])
  if (!Array.isArray(list)) {
    return []
  }
  return list
    .map((item) => {
      const id = item?.id ?? item?.value
      const count = Number(item?.deviceCount ?? item?.devices?.length ?? 0)
      return {
        id: id === undefined || id === null ? '' : id,
        label: String(item?.name ?? item?.label ?? id ?? ''),
        ...(Number.isFinite(count) && count > 0 ? { count } : {}),
        children: []
      }
    })
    .filter((item) => item.id !== '')
}

/** 分类树归一化：统一成 { id, label, children }，保留宿主返回的原始字段。 */
export function normalizeCategoryNodes(nodes) {
  if (!Array.isArray(nodes)) {
    return []
  }
  return nodes.map((node) => {
    const id = node?.id ?? node?.value ?? node?.key
    const children = normalizeCategoryNodes(node?.children ?? node?.childList ?? [])
    return {
      ...node,
      id: id === undefined || id === null ? '' : id,
      label: String(node?.label ?? node?.name ?? id ?? ''),
      children
    }
  })
}

/** 分类树筛选：按关键词匹配名称，命中子节点时保留父链。 */
export function filterCategoryNodes(nodes, keyword) {
  const text = String(keyword ?? '').trim().toLowerCase()
  if (!text) {
    return nodes
  }
  const walk = (list) =>
    list.flatMap((node) => {
      const children = walk(node.children ?? [])
      const hit = String(node.label ?? '').toLowerCase().includes(text)
      if (hit || children.length) {
        return [{ ...node, children }]
      }
      return []
    })
  return walk(nodes)
}

/** 表格行归一化：只保留列定义里出现的键，展示层不回写业务对象。 */
export function normalizeRows(source, rows, columns) {
  // 传入的列定义可能来自展示层（键名不同或已裁剪），归一化后为空就回落来源默认列，
  // 保证表格不会因为一层壳的字段名差异把整表渲染成空单元格。
  const provided = Array.isArray(columns) && columns.length ? normalizeColumns(columns) : []
  const effective = provided.length ? provided : resolvePageSource(source).columns
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.map((row, index) => {
    const normalized = { __index: index }
    // 行对象保留原始字段（id、关联对象等），列只是「要显示哪些」，
    // 否则 product.name 这类展示列会渲染空单元格，行内动作也拿不到原始数据。
    for (const [key, value] of Object.entries(row ?? {})) {
      normalized[key] = value
    }
    for (const column of effective) {
      if (column.key in normalized) continue
      normalized[column.key] = readPath(row, column.key)
    }
    normalized.id = row?.id ?? row?.value ?? ''
    return normalized
  })
}

/** 支持产品名等嵌套字段（如 product.name）。 */
export function readPath(value, path) {
  return String(path)
    .split('.')
    .reduce((target, key) => (target === undefined || target === null ? undefined : target[key]), value)
}

/** 宿主返回的分页结构兼容 list/records/rows 三种命名。 */
export function normalizePagePayload(source, payload, columns) {
  const list = payload?.list ?? payload?.records ?? payload?.rows ?? payload?.data ?? []
  const total = payload?.total ?? payload?.totalCount ?? (Array.isArray(list) ? list.length : 0)
  return {
    rows: normalizeRows(source, Array.isArray(list) ? list : [], columns),
    total: Math.max(0, Math.trunc(Number(total) || 0))
  }
}

/**
 * 表单值归一化：只保留该来源声明的字段，去空白并对数字字段做类型转换。
 * 未知字段直接丢弃，避免脏数据写进业务接口。
 */
export function normalizeFormValues(source, values = {}) {
  const descriptor = resolvePageSource(source)
  const normalized = {}
  for (const field of descriptor.fields) {
    const raw = values?.[field.key]
    if (raw === undefined || raw === null) {
      normalized[field.key] = ''
      continue
    }
    if (field.type === 'number') {
      const text = String(raw).trim()
      // 非法数字保留原文，交给校验报错；空值按未填写处理。
      if (text === '') {
        normalized[field.key] = ''
      } else {
        normalized[field.key] = Number.isFinite(Number(text)) ? Number(text) : text
      }
      continue
    }
    if (field.type === 'boolean') {
      normalized[field.key] = raw === true || raw === 'true' || raw === 1 || raw === '1'
      continue
    }
    normalized[field.key] = String(raw).trim()
  }
  return normalized
}

/** 表单校验：必填与长度约束，返回中文错误列表（空数组表示通过）。 */
export function validateFormValues(source, values = {}) {
  const descriptor = resolvePageSource(source)
  const normalized = normalizeFormValues(source, values)
  const errors = []
  for (const field of descriptor.fields) {
    const value = normalized[field.key]
    const empty = value === '' || value === undefined || value === null
    if (field.required && empty) {
      errors.push(field.label + '不能为空')
      continue
    }
    if (empty) {
      continue
    }
    if (field.type === 'number' && typeof value !== 'number') {
      errors.push(field.label + '必须是数字')
      continue
    }
    if (field.maxLength && String(value).length > field.maxLength) {
      errors.push(field.label + '长度不能超过 ' + field.maxLength)
    }
  }
  return errors
}

/** 新建表单的初始值：字段默认值优先，其余为空串，保证受控输入不出现 undefined。 */
export function formDefaults(source) {
  const descriptor = resolvePageSource(source)
  return Object.fromEntries(
    descriptor.fields.map((field) => [field.key, field.defaultValue ?? ''])
  )
}

/** 从列表行提取表单值：只取该来源声明的字段。 */
export function formValuesFromRow(source, row = {}) {
  const descriptor = resolvePageSource(source)
  return Object.fromEntries(
    descriptor.fields.map((field) => {
      const value = row?.[field.key]
      return [field.key, value === undefined || value === null ? '' : value]
    })
  )
}

/**
 * 画布表单控件使用 form-create 渲染。
 * 字段取来源契约，校验与提交仍由页面控件和宿主完成。
 */
export function formCreateRules(source) {
  return resolvePageSource(source).fields.map((field) => {
    const type = field.type === 'number'
      ? 'inputNumber'
      : field.type === 'select' || Array.isArray(field.options)
        ? 'select'
        : field.type === 'boolean'
          ? 'switch'
          : field.type === 'date' || field.type === 'datetime'
            ? 'datePicker'
            : 'input'
    const rule = {
      type,
      field: field.key,
      title: field.label,
      props: {
        placeholder:
          type === 'select'
            ? '请选择' + field.label
            : type === 'datePicker'
              ? '请选择' + field.label
              : '请输入' + field.label
      }
    }
    if (type === 'input') {
      rule.props.clearable = true
      if (field.maxLength) {
        rule.props.maxlength = field.maxLength
        rule.props.showWordLimit = true
      }
    }
    if (type === 'inputNumber') {
      rule.props.controlsPosition = 'right'
    }
    if (type === 'select') {
      rule.props.clearable = true
      rule.options = (field.options ?? []).map((option) => ({
        label: option.label,
        value: option.value
      }))
    }
    if (type === 'datePicker') {
      rule.props.type = field.type
      rule.props.valueFormat = field.type === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm:ss'
      rule.props.clearable = true
    }
    const validate = []
    if (field.required && type !== 'switch') {
      validate.push({ required: true, message: field.label + '不能为空', trigger: ['blur', 'change'] })
    }
    if (field.maxLength) {
      validate.push({
        max: field.maxLength,
        message: field.label + '长度不能超过 ' + field.maxLength,
        trigger: ['blur', 'change']
      })
    }
    if (validate.length) {
      rule.validate = validate
    }
    return rule
  })
}

/* ---------- 控件间绑定：把「谁触发谁、传什么值」做成配置 ---------- */

/**
 * 源控件的输出端口：控件在触发时按端口上抛值，绑定表按端口取用。
 * 端口是受限词表，配置不得自由发挥，否则绑定图会退化成脚本。
 */
export const PAGE_BINDING_PORTS = ['row', 'categoryId', 'query']

/** 目标端口：`params` 提交给接口并参与元数据选择，`meta` 只参与元数据选择。 */
export const PAGE_BINDING_INPUTS = ['params', 'meta']

/** 绑定表归一化：`{ port, to, input, map }`，map 是「目标字段 ← 取值表达式」。 */
export function normalizeBinds(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const binds = []
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const port = text(item?.port)
    const to = text(item?.to)
    if (!PAGE_BINDING_PORTS.includes(port) || !to) {
      continue
    }
    const input = PAGE_BINDING_INPUTS.includes(text(item?.input)) ? text(item?.input) : 'params'
    const map = normalizeBindMap(item?.map)
    if (!Object.keys(map).length) {
      continue
    }
    binds.push({ port, to, input, map })
  }
  return binds
}

/**
 * 取值映射归一化：面板写的是 `{ field, value }` 列表，手写配置可以直接给对象。
 * 两种写法都收敛成同一个对象，避免面板与配置文件出现两套口径。
 */
export function normalizeBindMap(value) {
  const entries = Array.isArray(value)
    ? value.map((item) => [text(item?.field ?? item?.key), text(item?.value)])
    : Object.entries(value ?? {}).map(([key, raw]) => [text(key), text(raw)])
  const map = {}
  for (const [field, expression] of entries.slice(0, MAX_LIST_ITEMS)) {
    if (!field || !expression || map[field] !== undefined) {
      continue
    }
    map[field] = expression
  }
  return map
}

/**
 * 取值表达式求值：`row.<路径>` 取行数据、`value` 取端口标量、其余按常量文本。
 * 与行内动作的 `row.<字段>` 是同一套方言，不另立表达式语言。
 */
export function resolveBindValue(expression, payload = {}) {
  const source = String(expression ?? '')
  if (!source) {
    return undefined
  }
  if (source === 'value') {
    return payload?.value
  }
  if (source.startsWith('row.')) {
    return readPath(payload?.row, source.slice('row.'.length))
  }
  return source
}

/**
 * 按端口值算出要写进各目标控件的参数补丁。
 * 取不到值的目标字段直接跳过，避免把空值当成一次「清空条件查询」。
 */
export function resolveBindPatches(binds, port, payload = {}) {
  const patches = []
  for (const bind of normalizeBinds(binds)) {
    if (bind.port !== port) {
      continue
    }
    const params = {}
    for (const [field, expression] of Object.entries(bind.map)) {
      const value = resolveBindValue(expression, payload)
      if (value === undefined || value === null || value === '') {
        continue
      }
      params[field] = value
    }
    if (!Object.keys(params).length) {
      continue
    }
    patches.push({ nodeId: bind.to, input: bind.input, params })
  }
  return patches
}

/* ---------- 元数据随值变化：设计期规则，首条命中生效 ---------- */

/**
 * 元数据规则：`{ when: [{ field, equals }], columns, queryFields }`。
 * 未配置或未命中时不返回元数据，控件回落到节点自己的配置——不配置就等于今天的行为。
 */
export function normalizeMetaRules(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const rules = []
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const when = []
    for (const condition of Array.isArray(item?.when) ? item.when.slice(0, MAX_LIST_ITEMS) : []) {
      const field = text(condition?.field)
      if (field) {
        when.push({ field, equals: text(condition?.equals) })
      }
    }
    if (!when.length) {
      continue
    }
    const columns = normalizeColumns(item?.columns)
    const queryFields = normalizeQueryFields(item?.queryFields)
    if (!columns.length && !queryFields.length) {
      continue
    }
    rules.push({
      when,
      ...(columns.length ? { columns } : {}),
      ...(queryFields.length ? { queryFields } : {})
    })
  }
  return rules
}

/** 按当前生效值选出元数据；没有规则或没命中都返回 undefined（回落节点配置）。 */
export function resolveEffectiveMeta(config = {}, values = {}) {
  for (const rule of normalizeMetaRules(config?.metaRules)) {
    const hit = rule.when.every(
      (condition) => String(values?.[condition.field] ?? '') === condition.equals
    )
    if (hit) {
      return {
        ...(rule.columns ? { columns: rule.columns } : {}),
        ...(rule.queryFields ? { queryFields: rule.queryFields } : {})
      }
    }
  }
  return undefined
}

/** 表格列：宿主下发的运行期元数据优先，未命中回落节点配置。 */
export function effectiveColumns(source, config = {}, meta) {
  const declared = meta?.columns
  return Array.isArray(declared) && declared.length ? declared : resolveColumns(source, config)
}

/** 查询区域字段：同上，运行期元数据优先。 */
export function effectiveQueryFields(source, config = {}, meta) {
  const declared = meta?.queryFields
  return Array.isArray(declared) && declared.length ? declared : resolveQueryFields(source, config)
}

/** 控件与宿主的请求协议：只传来源、种类与参数。 */
export function buildPageRequest(nodeId, source, kind, params = {}, config = {}) {
  if (!PAGE_DATA_KINDS.includes(kind)) {
    throw new Error('页面控件请求种类不受支持：' + kind)
  }
  const descriptor = resolvePageSource(source)
  const fields = resolveQueryFields(descriptor.key, config).map((field) => field.key)
  return {
    nodeId,
    kind,
    params: {
      source: descriptor.key,
      ...normalizeQuery(descriptor.key, params, fields)
    }
  }
}

/**
 * 页面控件的图元定义：纯数据，供前端插件与桌面/浏览器 sidecar 共用。
 * 前端插件在定义上挂 Vue 组件与属性面板；sidecar 只用来校验与导出 SVG。
 */
export const PAGE_WIDGET_DEFINITIONS = [
  {
    code: PAGE_WIDGET_SYMBOLS.categoryTree,
    name: '分类树',
    category: '页面',
    width: 240,
    height: 320,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 238 V 318 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'rows', d: 'M 12 34 H 228 M 12 60 H 228 M 12 86 H 228', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.queryBar,
    name: '查询栏',
    category: '页面',
    width: 520,
    height: 96,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 518 V 94 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'fields', d: 'M 14 40 H 190 M 206 40 H 382 M 398 40 H 506', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.actionButton,
    name: '按钮',
    category: '页面',
    width: 96,
    height: 40,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 94 V 38 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'label', text: '按钮', y: 26, fontSize: 14, fill: 'outline' }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.assetTable,
    name: '数据表格',
    category: '页面',
    width: 720,
    height: 360,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 718 V 358 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'head', d: 'M 12 36 H 708', fill: 'none', stroke: 'outline', strokeWidth: 2 },
      { id: 'rows', d: 'M 12 66 H 708 M 12 96 H 708 M 12 126 H 708 M 12 156 H 708', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.assetForm,
    name: '资产表单',
    category: '页面',
    width: 420,
    height: 300,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 418 V 298 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'fields', d: 'M 14 44 H 404 M 14 84 H 404 M 14 124 H 404 M 14 164 H 404', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'actions', d: 'M 250 250 H 320 M 334 250 H 404', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.splitLayout,
    name: '左树右表',
    category: '页面',
    width: 1400,
    height: 840,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 1358 V 818 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'split', d: 'M 296 10 V 810', fill: 'none', stroke: 'outline', strokeWidth: 2 },
      { id: 'tree', d: 'M 20 44 H 276 M 20 76 H 276 M 20 108 H 276', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'main', d: 'M 316 44 H 1340 M 316 84 H 1340 M 316 150 H 1340', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.crudLayout,
    name: '查询分页表格',
    category: '页面',
    width: 1040,
    height: 640,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 1038 V 698 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'toolbar', d: 'M 12 40 H 1028', fill: 'none', stroke: 'outline', strokeWidth: 2 },
      { id: 'query', d: 'M 12 64 H 1028 M 12 96 H 1028', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'table', d: 'M 12 150 H 1028 M 12 190 H 1028 M 12 230 H 1028 M 12 270 H 1028', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
]
