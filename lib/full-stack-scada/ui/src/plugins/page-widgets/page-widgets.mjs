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

/** 查询参数只保留该来源的字段，并归一化分页与空白值。 */
export function normalizeQuery(source, params = {}) {
  const descriptor = resolvePageSource(source)
  const allowed = new Set([
    ...descriptor.queryFields.map((field) => field.key),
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
export function normalizeRows(source, rows) {
  const descriptor = resolvePageSource(source)
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.map((row, index) => {
    const normalized = { __index: index }
    for (const column of descriptor.columns) {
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
export function normalizePagePayload(source, payload) {
  const list = payload?.list ?? payload?.records ?? payload?.rows ?? payload?.data ?? []
  const total = payload?.total ?? payload?.totalCount ?? (Array.isArray(list) ? list.length : 0)
  return {
    rows: normalizeRows(source, Array.isArray(list) ? list : []),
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

/** 新建表单的初始值：所有字段为空串，保证受控输入不出现 undefined。 */
export function formDefaults(source) {
  const descriptor = resolvePageSource(source)
  return Object.fromEntries(descriptor.fields.map((field) => [field.key, '']))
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

/** 控件与宿主的请求协议：只传来源、种类与参数。 */
export function buildPageRequest(nodeId, source, kind, params = {}) {
  if (!PAGE_DATA_KINDS.includes(kind)) {
    throw new Error('页面控件请求种类不受支持：' + kind)
  }
  const descriptor = resolvePageSource(source)
  return {
    nodeId,
    kind,
    params: {
      source: descriptor.key,
      ...normalizeQuery(descriptor.key, params)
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
