// 页面控件的数据契约：只做纯计算，不访问网络、不引用 Vue 或宿主状态。
// 宿主负责鉴权、取数和错误提示；控件只消费 data 并上抛 request。

export const PAGE_WIDGET_SYMBOLS = {
  categoryTree: 'page-category-tree',
  queryBar: 'page-query-bar',
  actionButton: 'page-action-button',
  assetTable: 'page-asset-table',
  assetForm: 'page-asset-form'
}

export const PAGE_WIDGET_CODES = Object.values(PAGE_WIDGET_SYMBOLS)

export const PAGE_DATA_KINDS = ['query', 'refresh', 'select', 'reset', 'submit', 'action']

export const PAGE_WIDGET_SOURCES = {
  product: {
    label: '产品',
    categoryTitle: '产品分类',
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
    categoryTitle: '设备分类',
    listTitle: '设备列表',
    queryFields: [
      { key: 'name', label: '设备名称', placeholder: '请输入设备名称' },
      { key: 'deviceKey', label: '设备唯一标识', placeholder: '请输入设备唯一标识' },
      { key: 'deviceStatus', label: '设备连接状态', placeholder: '请输入设备连接状态' }
    ],
    columns: [
      { key: 'name', label: '设备名称', width: 0 },
      { key: 'deviceKey', label: '设备唯一标识', width: 200 },
      { key: 'productName', label: '所属产品', width: 180 },
      { key: 'deviceStatus', label: '连接状态', width: 140 },
      { key: 'status', label: '设备状态', width: 120 }
    ],
    requiredFields: ['name', 'deviceKey'],
    fields: [
      { key: 'name', label: '设备名称', type: 'text', required: true, maxLength: 64 },
      { key: 'deviceKey', label: '设备唯一标识', type: 'text', required: true, maxLength: 64 },
      { key: 'status', label: '设备状态', type: 'number' },
      { key: 'remark', label: '备注', type: 'text', maxLength: 255 }
    ]
  }
}

/** 资产表单动作：与表格行内动作、工具按钮共用同一套名字。 */
export const PAGE_ASSET_ACTIONS = ['create', 'edit', 'delete', 'submit', 'cancel']

export const DEFAULT_PAGE_SIZE = 10
export const MAX_PAGE_SIZE = 200

/** 资产未声明任何描述时的空来源，字段/列/查询都为空的合法起点。 */
const BLANK_SOURCE = {
  label: '',
  categoryTitle: '',
  listTitle: '',
  queryFields: [],
  columns: [],
  requiredFields: [],
  fields: []
}

function normalizeSourceFields(list) {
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
    const type = ['text', 'number', 'boolean'].includes(item?.type) ? item.type : 'text'
    fields.push({
      key,
      label: text(item?.label, key),
      type,
      required: item?.required === true,
      maxLength: Number.isFinite(Number(item?.maxLength)) && Number(item?.maxLength) > 0 ? Math.trunc(Number(item.maxLength)) : undefined
    })
  }
  return fields
}

/**
 * 由资产声明的来源描述归一化。
 *
 * 页面资产可以在节点 `config.sourceDescriptor` 里自行描述来源（标题、查询字段、列、表单字段），
 * 这样「页面形态」由资产决定，而不是只能从控件内置的 product/device 两套来源里挑。
 */
export function normalizeSourceDescriptor(raw) {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const descriptor = {
    label: text(raw.label),
    categoryTitle: text(raw.categoryTitle),
    listTitle: text(raw.listTitle),
    queryFields: normalizeQueryFields(raw.queryFields),
    columns: normalizeColumns(raw.columns),
    requiredFields: Array.isArray(raw.requiredFields) ? raw.requiredFields.map((item) => text(item)).filter(Boolean) : [],
    fields: normalizeSourceFields(raw.fields)
  }
  const empty =
    descriptor.label === '' &&
    descriptor.categoryTitle === '' &&
    descriptor.listTitle === '' &&
    descriptor.queryFields.length === 0 &&
    descriptor.columns.length === 0 &&
    descriptor.requiredFields.length === 0 &&
    descriptor.fields.length === 0
  return empty ? undefined : descriptor
}

/**
 * 解析控件来源描述：内置来源与资产声明合并。
 *
 * 资产声明优先——同一个来源既可能是控件内置的 product/device，也可能是插件自定义来源。
 * 两者都没有时直接报错，避免静默取到错误数据。
 */
export function resolvePageSource(source, config = {}) {
  const key = String(source ?? '').trim()
  const builtin = PAGE_WIDGET_SOURCES[key]
  // 节点自己的 columns/queryFields 同样是资产声明：没有显式 sourceDescriptor 时把它们提升为
  // 来源描述，避免「列能用、来源却未声明」的两套口径。显式声明仍然优先。
  const declared =
    normalizeSourceDescriptor(config?.sourceDescriptor) ??
    normalizeSourceDescriptor({
      label: config?.sourceLabel,
      listTitle: config?.title,
      queryFields: config?.queryFields,
      columns: config?.columns
    })
  if (!builtin && !declared) {
    throw new Error('页面控件来源不受支持：' + key)
  }
  const base = builtin ?? BLANK_SOURCE
  return {
    key,
    label: declared?.label || base.label || key,
    categoryTitle: declared?.categoryTitle || base.categoryTitle || '',
    listTitle: declared?.listTitle || base.listTitle || '',
    // 资产声明的字段/列/查询一旦给出就整体接管，避免与内置来源混出半套定义。
    queryFields: declared?.queryFields.length ? declared.queryFields : base.queryFields,
    columns: declared?.columns.length ? declared.columns : base.columns,
    requiredFields: declared?.requiredFields.length ? declared.requiredFields : base.requiredFields,
    fields: declared?.fields.length ? declared.fields : base.fields
  }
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
  return resolvePageSource(source, config).queryFields.map((field) => ({
    key: field.key,
    label: field.label,
    placeholder: field.placeholder ?? '',
    type: 'text',
    options: []
  }))
}

/** 表格列归一化：键唯一，宽度取非负整数，0 表示自适应。 */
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
    // 列的取值映射由资产声明：枚举码值（如 PENDING）在表格里直接显示中文标签，
    // 不依赖宿主字典，保证「页面形态」自包含。
    const options = normalizeFieldOptions(item?.options)
    columns.push({
      key,
      label: text(item?.label, key),
      width: Number.isFinite(width) && width > 0 ? width : 0,
      ...(options.length ? { options } : {})
    })
  }
  return columns
}

/**
 * 列的展示值：配置了取值映射时按映射显示标签，未命中或未配置时回落原值。
 */
export function columnDisplayValue(column, value) {
  if (value === undefined || value === null || value === '') {
    return ''
  }
  const options = column?.options
  if (!Array.isArray(options) || options.length === 0) {
    return String(value)
  }
  const matched = options.find((option) => String(option.value) === String(value))
  return matched ? matched.label : String(value)
}

/** 表格列：配置优先，未配置时按来源默认列渲染。 */
export function resolveColumns(source, config = {}) {
  const configured = normalizeColumns(config?.columns)
  return configured.length ? configured : resolvePageSource(source, config).columns
}

/**
 * 动作归一化：动作名必填且唯一，标签默认取动作名。
 *
 * 动作可以声明 `navigate`：目标路由与查询参数由资产给出，内核只按声明跳转，
 * 不把「查看详情」这类业务语义写进控件代码。查询参数值支持 `row.<字段路径>`，
 * 由宿主在动作发生时按行数据取值。
 */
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
    const navigate = normalizeNavigate(item?.navigate)
    const request = normalizeActionRequest(item?.request)
    // 只有配置了写操作按钮的动作才带 confirm/request，避免把纯跳转动作变成写操作。
    const confirm = text(item?.confirm)
    actions.push({
      action,
      label: text(item?.label, action),
      ...(navigate ? { navigate } : {}),
      ...(confirm ? { confirm } : {}),
      ...(request ? { request } : {})
    })
  }
  return actions
}

/**
 * 行内动作的声明式写请求：`{ url, method, data }`。
 *
 * `data` 的值支持 `row.<字段路径>` 与 `input`（用户输入）两种来源，由宿主在动作发生时解析；
 * 控件与内核都不认识业务语义，只按资产声明发起请求。
 */
export function normalizeActionRequest(value) {
  const url = text(value?.url)
  if (!url) {
    return undefined
  }
  const method = text(value?.method, 'post').toLowerCase()
  const data = {}
  for (const [key, raw] of Object.entries(value?.data ?? {})) {
    const name = text(key)
    const source = text(raw)
    if (name && source) {
      data[name] = source
    }
  }
  return { url, method, data }
}

/**
 * 按行数据与用户输入解析写请求的数据体。
 *
 * 值形如 `row.id` 从行取值、`input` 取用户输入；取不到的键直接忽略，
 * 避免把 `undefined` 发给后端。
 */
export function resolveActionRequestData(request, row, input) {
  const result = {}
  if (!request) {
    return result
  }
  for (const [key, source] of Object.entries(request.data ?? {})) {
    if (source === 'input') {
      if (input !== undefined && input !== null && input !== '') {
        result[key] = input
      }
      continue
    }
    if (source.startsWith('row.')) {
      const value = readPath(row, source.slice('row.'.length))
      if (value !== undefined && value !== null && value !== '') {
        result[key] = value
      }
      continue
    }
    result[key] = source
  }
  return result
}

/** 导航声明归一化：`{ path, query }`；path 为空表示不导航。 */
export function normalizeNavigate(value) {
  const path = text(value?.path)
  if (!path) {
    return undefined
  }
  const query = {}
  for (const [key, raw] of Object.entries(value?.query ?? {})) {
    const name = text(key)
    const source = text(raw)
    if (name && source) {
      query[name] = source
    }
  }
  return { path, query }
}

/**
 * 按行数据解析导航查询参数。
 *
 * 值形如 `row.id` / `row.device.id`，从行里按路径取值；取不到时忽略该参数，
 * 避免把 `undefined` 拼进地址。
 */
export function resolveNavigateQuery(navigate, row) {
  const result = {}
  if (!navigate?.path) {
    return result
  }
  for (const [key, source] of Object.entries(navigate.query ?? {})) {
    const path = String(source).replace(/^row\./, '')
    const value = readPath(row, path)
    if (value === undefined || value === null || value === '') {
      continue
    }
    result[key] = value
  }
  return result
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
export function normalizeQuery(source, params = {}, extraFields = [], config = {}) {
  const descriptor = resolvePageSource(source, config)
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
export function normalizeRows(source, rows, columns, config = {}) {
  // 传入的列定义可能来自展示层（键名不同或已裁剪），归一化后为空就回落来源默认列，
  // 保证表格不会因为一层壳的字段名差异把整表渲染成空单元格。
  const provided = Array.isArray(columns) && columns.length ? normalizeColumns(columns) : []
  const effective = provided.length ? provided : resolvePageSource(source, config).columns
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.map((row, index) => {
    const normalized = { __index: index }
    for (const column of effective) {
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
export function normalizePagePayload(source, payload, columns, config = {}) {
  const list = payload?.list ?? payload?.records ?? payload?.rows ?? payload?.data ?? []
  const total = payload?.total ?? payload?.totalCount ?? (Array.isArray(list) ? list.length : 0)
  return {
    rows: normalizeRows(source, Array.isArray(list) ? list : [], columns, config),
    total: Math.max(0, Math.trunc(Number(total) || 0))
  }
}

/**
 * 表单值归一化：只保留该来源声明的字段，去空白并对数字字段做类型转换。
 * 未知字段直接丢弃，避免脏数据写进业务接口。
 */
export function normalizeFormValues(source, values = {}, config = {}) {
  const descriptor = resolvePageSource(source, config)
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
export function validateFormValues(source, values = {}, config = {}) {
  const descriptor = resolvePageSource(source, config)
  const normalized = normalizeFormValues(source, values, config)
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

/** 新建表单的初始值：所有字段为空串，保证受控输入不出现 undefined。 */
export function formDefaults(source, config = {}) {
  const descriptor = resolvePageSource(source, config)
  return Object.fromEntries(descriptor.fields.map((field) => [field.key, '']))
}

/** 从列表行提取表单值：只取该来源声明的字段。 */
export function formValuesFromRow(source, row = {}, config = {}) {
  const descriptor = resolvePageSource(source, config)
  return Object.fromEntries(
    descriptor.fields.map((field) => {
      const value = row?.[field.key]
      return [field.key, value === undefined || value === null ? '' : value]
    })
  )
}

/**
 * 选取表单字段的来源描述。
 *
 * 表单字段的归属者是表单控件本身：表格行内按钮或工具按钮只声明「怎么取数/怎么操作」，
 * 不负责定义表单字段。因此优先取同来源的表单节点声明，找不到时才回落到触发节点，
 * 兼容只有一个节点声明来源的既有资产。
 */
export function resolveFormConfig(nodes, source, triggerNodeId) {
  const key = String(source ?? '')
  for (const node of nodes ?? []) {
    if (node?.symbol !== PAGE_WIDGET_SYMBOLS.assetForm) continue
    if (String(node.config?.source ?? 'product') !== key) continue
    if (node.config?.sourceDescriptor) {
      return node.config
    }
  }
  const trigger = (nodes ?? []).find((node) => node?.id === triggerNodeId)
  return trigger?.config ?? {}
}

/** 控件与宿主的请求协议：只传来源、种类与参数。 */
export function buildPageRequest(nodeId, source, kind, params = {}, config = {}) {
  if (!PAGE_DATA_KINDS.includes(kind)) {
    throw new Error('页面控件请求种类不受支持：' + kind)
  }
  const descriptor = resolvePageSource(source, config)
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
]
