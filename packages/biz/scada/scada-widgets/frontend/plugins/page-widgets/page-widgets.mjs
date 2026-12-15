// 页面控件的数据契约：只做纯计算，不访问网络、不引用 Vue 或宿主状态。
// 宿主负责鉴权、取数和错误提示；控件只消费 data 并上抛 request。

export const PAGE_WIDGET_SYMBOLS = {
  categoryTree: 'page-category-tree',
  // 筛选栏：页面顶部那一行「分类级联 + 关键词搜索 + 分类维护入口」。
  // 它是独立图元而不是查询栏的样式变体：查询栏是「字段表单 + 查询按钮」，
  // 筛选栏是「边输边筛 + 分类下拉」，两者的取值时机与提交形态都不同。
  filterBar: 'page-filter-bar',
  queryBar: 'page-query-bar',
  actionButton: 'page-action-button',
  assetTable: 'page-asset-table',
  assetForm: 'page-asset-form',
  // 布局图元：把「左树右表」「查询 + 分页表格」这类常见结构做成可拖拽的页面骨架。
  splitLayout: 'page-split-layout',
  screenTabs: 'page-screen-tabs',
  crudLayout: 'page-crud-layout'
}

export const PAGE_WIDGET_CODES = Object.values(PAGE_WIDGET_SYMBOLS)

/** 布局图元：内部组合其他页面控件，但请求仍走同一套宿主协议。 */
export const PAGE_LAYOUT_CODES = [
  PAGE_WIDGET_SYMBOLS.splitLayout,
  PAGE_WIDGET_SYMBOLS.crudLayout
]

/** 布局图元内部的区域；请求与数据都按区域区分。 */
export const PAGE_LAYOUT_PARTS = ['tree', 'filter', 'query', 'table', 'form']

/** CRUD 布局可以把画布上已有的节点放进固定区域，节点自身仍负责数据和动作。 */
export const CRUD_LAYOUT_REGIONS = {
  search: { property: 'searchNode', symbol: PAGE_WIDGET_SYMBOLS.queryBar },
  toolbar: { property: 'toolbarNode', symbol: PAGE_WIDGET_SYMBOLS.actionButton },
  content: { property: 'contentNode', symbol: PAGE_WIDGET_SYMBOLS.assetTable }
}

export function usesCrudLayoutRegions(config) {
  return Object.values(CRUD_LAYOUT_REGIONS).some(({ property }) => text(config?.[property]) !== '')
}

/** 只接收同一画面上类型匹配的节点；每个节点只由第一个引用它的布局渲染。 */
export function resolveCrudLayoutRegions(nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const used = new Set()
  const layouts = new Map()
  for (const layout of nodes) {
    if (layout.symbol !== PAGE_WIDGET_SYMBOLS.crudLayout || !usesCrudLayoutRegions(layout.config)) {
      continue
    }
    const regions = {}
    for (const [region, { property, symbol }] of Object.entries(CRUD_LAYOUT_REGIONS)) {
      const id = text(layout.config?.[property])
      if (!used.has(id) && byId.get(id)?.symbol === symbol) {
        regions[region] = id
        used.add(id)
      }
    }
    layouts.set(layout.id, regions)
  }
  return { layouts, used }
}

/**
 * 请求种类。
 *
 * `category` 只用于筛选栏的「重新取分类树」：分类树不属于列表查询条件，
 * 也不能复用 `select`（`select` 在设备来源下代表「选中的产品」）。
 */
export const PAGE_DATA_KINDS = ['query', 'refresh', 'select', 'reset', 'submit', 'action', 'category']

/**
 * 筛选栏关键词落到哪个查询字段：页面上的「搜索设备名称」对应的是设备名称列，
 * 而不是设备实体主键 `name`。映射写在契约里，控件与宿主用同一份。
 */
export const PAGE_FILTER_KEYWORD_FIELDS = {
  product: 'name',
  device: 'deviceName'
}

/**
 * 有分类维度的来源：只有 `iot-*` 那两条有分类树端点。
 *
 * 通用资源（`runtime-crud/<code>`）没有分类维度，所以它既不能出现在这个名单里，
 * 也不能被 `resolveFilterBarConfig` 当成「有分类」。名单就是判据，不另引一份常量。
 */
export const PAGE_FILTER_CATEGORY_SOURCES = ['product', 'device', 'none']

/**
 * 页面数据来源的**内置**清单：属性面板的下拉建议 + 「没配来源」时的默认值。
 *
 * 可编排的来源不止这两个 —— 任何登记在 `runtime_resource` 里的资源都能当来源。
 * 所以属性面板用文本框接收任意标识，这张表只负责给内置项一个中文名。
 */
export const PAGE_BUILTIN_SOURCES = ['product', 'device']

/** 内置来源以外的标识按「有分类维度」之外的规则处理：没有左树、没有分类下拉。 */
export function isBuiltinPageSource(source) {
  return PAGE_BUILTIN_SOURCES.includes(text(source))
}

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
    // 标识不要求用户填写（后端按名称派生），所以必填表里只有名称。
    requiredFields: ['name'],
    fields: [
      { key: 'name', label: '产品名称', type: 'text', required: true, maxLength: 64 },
      // 标识由后端按名称派生、落库后不可改：表单只读展示，不让画布侧写一个不同的值。
      { key: 'productKey', label: '产品标识', type: 'text', maxLength: 64, readonly: true },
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
    requiredFields: ['name'],
    fields: [
      { key: 'name', label: '设备名称', type: 'text', required: true, maxLength: 64 },
      // 同产品：标识由后端按名称派生，表单只读。
      { key: 'deviceKey', label: '设备唯一标识', type: 'text', maxLength: 64, readonly: true },
      // 启用状态默认 1：后端该列非空，留空会直接写失败，默认值必须在表单侧给出。
      { key: 'status', label: '设备状态', type: 'number', defaultValue: 1 },
      { key: 'remark', label: '备注', type: 'text', maxLength: 255 }
    ]
  }
}

/** 资产表单动作：与表格行内动作、工具按钮共用同一套名字。 */
export const PAGE_ASSET_ACTIONS = ['create', 'edit', 'delete', 'submit', 'cancel']

/**
 * 内联开关的**内置**动作名：走宿主已有的 `update`，不用每个页面另写一个处理器。
 *
 * 载荷是 `{ row, field, value }`，宿主把它翻成 `{ id, [field]: value }` 发一次更新再刷新列表。
 * 需要更复杂语义（带审计、走别的端点）时把 `switchAction` 写成自己的动作名，
 * 请求就落到宿主 `onAction`，与既有扩展点完全一致。
 */
export const PAGE_SWITCH_ACTION = 'page-switch'

export const DEFAULT_PAGE_SIZE = 10
export const MAX_PAGE_SIZE = 200

/** 资产未声明任何来源描述时的空来源，字段/列/查询都为空的合法起点。 */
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
    const type = ['text', 'password', 'number', 'boolean', 'select', 'date', 'datetime'].includes(item?.type)
      ? item.type
      : 'text'
    const maxLength = Math.trunc(Number(item?.maxLength))
    const defaultValue = item?.defaultValue
    fields.push({
      key,
      label: text(item?.label, key),
      type,
      required: item?.required === true,
      // 只读字段（如按名称派生的标识）由服务端决定值，表单只展示。
      readonly: item?.readonly === true,
      addDisplay: item?.addDisplay !== false,
      editDisplay: item?.editDisplay !== false,
      addDisabled: item?.addDisabled === true,
      editDisabled: item?.editDisabled === true,
      writeProp: text(item?.writeProp),
      ...(item?.emptyValue === null ? { emptyValue: null } : {}),
      maxLength: Number.isFinite(maxLength) && maxLength > 0 ? maxLength : undefined,
      options: type === 'select' ? normalizeFieldOptions(item?.options) : [],
      // 默认值只透传显式声明，交给 formDefaults 决定空值回落。
      ...(defaultValue === undefined ? {} : { defaultValue })
    })
  }
  return fields
}

/**
 * 静态过滤归一：登记里的 `option.base`（典型是 `{"deleted": 0}`）。
 *
 * ## 为什么这一位必须存在
 *
 * Avue 那条渲染路径早就消费它（`runtime-crud/frontend/controller.mjs` 的 `select()`：
 * `state.base = cleanFilter(metadata.option.base)`，随后每次查询都带上、新建时并进
 * 提交体）。画布这条路此前把它整条丢掉，于是同一份登记在两条渲染路径上**结果不同**：
 *
 * | 场景 | Avue 页 | 画布页（改前） |
 * | --- | --- | --- |
 * | 列表 | 只见 `deleted = 0` | **连已删的也列出来** |
 * | 删除 | 逻辑删（`deleted = 1`） | 行删完了还赖在列表里 |
 * | 新建 | 提交体带 `deleted: 0` | 靠库默认值；库没默认值时 409 |
 *
 * 39 张表有 `deleted` 列，其中 20 张是「`NOT NULL` 且无库默认值」——
 * 任何一张做成画布页都会踩到。这一位不是新语义，是把**已有**的登记声明接上。
 *
 * ## 只认「普通对象」
 *
 * 数组 / 字符串 / 数字 / `null` 一律当没有：它们套进查询串只会造出无意义的条件，
 * 而静默接受一个坏 `base` 比忽略它更难查（条件生效了，但生效的不是登记人想的那个）。
 * 返回新对象，不改调用方的 `option`。
 */
export function normalizeSourceBase(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined
  }
  const result = {}
  for (const [key, value] of Object.entries(raw)) {
    const name = text(key)
    // 只收标量：对象/数组作为等值过滤在两种方言上的语义完全不同（jsonb vs text），
    // 不在这里猜，交回登记人用具体列表达。
    if (!name) continue
    if (value === undefined || value === null) continue
    if (typeof value === 'object') continue
    result[name] = value
  }
  return Object.keys(result).length ? result : undefined
}

/**
 * 写路径归一：**只认站内绝对路径**，动词只认宿主 `RequestClient` 真有的三个。
 *
 * 与 `scada-runtime/shared/page-source.mjs` 的 `normalizeWritePath()` 同一判据，
 * 但那一边是**发送端**（要拼 URL），这一边只做「值合法吗」的归一 —— 两份判据
 * 不能互相 import（`page-widgets.mjs` 要给 sidecar / 桌面共用，不能反向依赖
 * scada-runtime），所以形状在这里收敛，URL 拼接只在发送端做一次。
 */
export function normalizeSourceWritePath(raw) {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const result = {}
  const defaults = { create: 'POST', update: 'PUT', remove: 'DELETE' }
  for (const action of ['create', 'update', 'remove']) {
    const entry = raw[action]
    const path = text(entry !== null && typeof entry === 'object' ? entry?.path : entry)
    // 协议相对与带 scheme 的一律丢：静默接受会让宿主的鉴权头与租户头一起丢掉。
    if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
      continue
    }
    const declared = entry !== null && typeof entry === 'object' ? String(entry?.method ?? '') : ''
    const method = (declared || defaults[action]).toUpperCase()
    if (!['POST', 'PUT', 'DELETE'].includes(method)) {
      continue
    }
    result[action] = { path, method }
  }
  return Object.keys(result).length ? result : undefined
}

/**
 * 由资产声明的来源描述归一化。
 *
 * 页面资产可以在节点 `config.sourceDescriptor` 里自行描述来源（标题、查询字段、列、表单字段），
 * 这样「页面形态」由资产决定，而不是只能从控件内置的来源里挑。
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
    requiredFields: Array.isArray(raw.requiredFields)
      ? raw.requiredFields.map((item) => text(item)).filter(Boolean)
      : [],
    fields: normalizeSourceFields(raw.fields),
    // 写路径跟着来源走：登记表里 `option.writePath` 是**这张表**的事实（哪几个业务端点
    // 带着不变量），不是某张画布的选择。放进描述里，任何消费这个来源的控件都一致。
    ...(normalizeSourceWritePath(raw.writePath) ? { writePath: normalizeSourceWritePath(raw.writePath) } : {})
  }
  const empty =
    descriptor.label === '' &&
    descriptor.categoryTitle === '' &&
    descriptor.listTitle === '' &&
    descriptor.queryFields.length === 0 &&
    descriptor.columns.length === 0 &&
    descriptor.requiredFields.length === 0 &&
    descriptor.fields.length === 0 &&
    descriptor.writePath === undefined
  return empty ? undefined : descriptor
}

/**
 * 解析控件来源描述：内置来源与资产声明合并。
 *
 * 资产声明优先——同一个来源既可能是控件内置来源，也可能是插件自定义来源。
 *
 * ## 两者都没有时**不能抛**
 *
 * 通用资源的声明（`runtime-crud/<code>/metadata`）是**异步**到货的：画面挂载后
 * `seedPageWidgets` 才去拉，而控件在它到货前必然先渲染一帧。那一帧里
 * `builtin` 与 `declared` 都为空 —— 这里一抛，异常就从 `QueryBar` 的 `setup`
 * 冒出去，**整棵画布树**（连同与这个来源无关的图元）一起白屏。
 * 实测症状：十张画布页打开全空白，控制台是
 * `Unhandled error during execution of setup function at <QueryBar>` 加
 * `Maximum recursive updates exceeded in component <DrawingCanvas>`。
 *
 * 所以这里回落到一份**空来源**：列/查询字段为空，表格显示空表；声明到货后
 * `withMetaConfig()` 会整份接管，用户看到的就是登记里的列。
 *
 * 「拼错的来源」这个错误也因此不再在这里报 —— 它会变成「表格取数 404、错误显示在
 * 表格自身的 error 区」，比整屏白屏更容易定位。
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
  const base = builtin ?? BLANK_SOURCE
  return {
    // 内置来源的其他字段（树标题、树来源等）原样保留，避免新增来源描述后丢字段。
    ...base,
    key,
    label: declared?.label || base.label || key,
    categoryTitle: declared?.categoryTitle || base.categoryTitle || '',
    treeTitle: base.treeTitle || declared?.categoryTitle || declared?.label || base.label || '',
    treeSource: base.treeSource || key,
    listTitle: declared?.listTitle || base.listTitle || '',
    // 资产声明的字段/列/查询一旦给出就整体接管，避免与内置来源混出半套定义。
    queryFields: declared?.queryFields.length ? declared.queryFields : base.queryFields,
    columns: declared?.columns.length ? declared.columns : base.columns,
    requiredFields: declared?.requiredFields.length ? declared.requiredFields : base.requiredFields,
    fields: declared?.fields.length ? declared.fields : base.fields
  }
}

/**
 * Avue 渲染类型 → 本控件契约的字段类型。
 *
 * 登记里的 `type` 是**渲染词表**（`input` / `select` / `datetime` / `dynamic`…），
 * 契约里的是**语义词表**（`text` / `number` / `select` / `date` / `datetime` / `boolean`）。
 * 两者只共享 `datetime` 一个词，所以必须显式翻译：把 `input` 原样塞进 `fields[].type`
 * 会让表单把那列退回成文本框 ——
 * 编号列写成文本框还能接受，`date` 列写成文本框就再也改不回来了。
 */
const AVUE_FIELD_TYPES = {
  input: 'text',
  textarea: 'text',
  password: 'password',
  number: 'number',
  inputNumber: 'number',
  rate: 'number',
  slider: 'number',
  select: 'select',
  radio: 'select',
  checkbox: 'select',
  switch: 'boolean',
  date: 'date',
  datetime: 'datetime',
  time: 'text',
  // 结构化列（动态表单 / JSON 子表）没有对应的单控件实现：按只读文本展示，
  // 让它至少看得见，而不是从表格里整列消失。
  dynamic: 'text',
  json: 'text',
  upload: 'text',
  color: 'text',
  icon: 'text'
}

/** 一列的渲染类型 → 字段类型；认不出的按文本。 */
function fieldTypeOf(column) {
  const declared = text(column?.type)
  return AVUE_FIELD_TYPES[declared] ?? 'text'
}

/** `dicData` / `options` 两种枚举写法都收敛成 `{ value, label }`。 */
function dicOptionsOf(column) {
  const raw = Array.isArray(column?.dicData) ? column.dicData : column?.options
  return normalizeFieldOptions(
    (Array.isArray(raw) ? raw : []).map((item) =>
      item !== null && typeof item === 'object' ? { value: item.value, label: item.label } : { value: item, label: item }
    )
  )
}

const RESOURCE_SEARCH_OPERATORS = new Set(['like', 'gte', 'lte', 'in'])

/** 只在发送时给查询键附加登记的操作符，表单仍以原字段名保存查询值。 */
export function resourcePageSearch(query = {}, descriptor) {
  const operators = new Map(
    (Array.isArray(descriptor?.queryFields) ? descriptor.queryFields : [])
      .filter((field) => RESOURCE_SEARCH_OPERATORS.has(field?.searchOperator))
      .map((field) => [field.key, field.searchOperator])
  )
  return Object.fromEntries(Object.entries(query).flatMap(([key, raw]) => {
    const value = typeof raw === 'string' ? raw.trim() : raw
    if (value === '' || value === undefined || value === null) {
      return []
    }
    const operator = operators.get(key)
    return [[operator ? `${key}__${operator}` : key, value]]
  }))
}

/**
 * 运行期资源的 `option` → 页面控件的来源描述。
 *
 * 这条函数把「任何登记在 `runtime_resource` 里的资源都能当页面来源」从一句话
 * 变成可渲染的列与表单：登记表里已经有 30 多列的中文名、枚举、必填与只读位，
 * 让用户在每个画布节点上再手抄一遍列定义，等于把低代码又改回手写。
 *
 * 判据全部来自 `option.column`（`/runtime-crud/<code>/metadata` 已经剥掉了 `storage`，
 * 所以这里认的是协议字段 `addDisabled` / `editDisabled`，不是登记内部形状）：
 *
 * | 列上的键 | 落到哪里 | 为什么 |
 * | --- | --- | --- |
 * | `display: false` / `hide: true` | 不进表格列 | 逻辑删除位、口令列不该占一列 |
 * | `search: true` | 进查询字段 | 登记人已经声明了「这列可搜」 |
 * | `addDisplay` / `editDisplay` / `addDisabled` / `editDisabled` | 新增、编辑分别控制显隐与只读 | 主键与派生标识由服务端决定 |
 * | `rules[].required` | 表单必填 | 登记侧的必填是唯一可信来源 |
 * | `dicData` | 枚举选项 | 表格翻译人话、表单渲染下拉 |
 */
export function descriptorFromResourceOption(option, fallbackLabel = '') {
  const columns = []
  const queryFields = []
  const fields = []
  const requiredFields = []
  const list = Array.isArray(option?.column) ? option.column : []
  for (const item of list.slice(0, MAX_LIST_ITEMS)) {
    const key = text(item?.prop)
    if (!key) {
      continue
    }
    const label = text(item?.label, key)
    const options = dicOptionsOf(item)
    const type = fieldTypeOf(item)
    const hidden = item?.hide === true || item?.display === false || type === 'password'
    if (!hidden) {
      columns.push({
        key,
        label,
        width: Math.max(0, Math.trunc(Number(item?.width)) || 0),
        ...(options.length ? { options } : {}),
        // 空值文案跟着列走；登记里没写就用契约默认的破折号。
        ...(text(item?.emptyText) ? { emptyText: text(item.emptyText) } : {})
      })
    }
    if (item?.search === true) {
      queryFields.push({
        key,
        label,
        placeholder: '请输入' + label,
        type: options.length ? 'select' : 'text',
        options,
        ...(RESOURCE_SEARCH_OPERATORS.has(item.searchOperator) ? { searchOperator: item.searchOperator } : {})
      })
    }
    const required = Array.isArray(item?.rules) && item.rules.some((rule) => rule?.required === true)
    if (required) {
      requiredFields.push(key)
    }
    fields.push({
      key,
      label,
      type,
      ...(required ? { required: true } : {}),
      addDisplay: item?.addDisplay !== false,
      editDisplay: item?.editDisplay !== false,
      addDisabled: item?.addDisabled === true || item?.disabled === true,
      editDisabled: item?.editDisabled === true || item?.disabled === true,
      ...(item?.value === undefined ? {} : { defaultValue: item.value }),
      ...(text(item?.writeProp) ? { writeProp: text(item.writeProp) } : {}),
      ...(item?.emptyValue === null ? { emptyValue: null } : {}),
      ...(options.length ? { options } : {})
    })
  }
  const writePath = normalizeSourceWritePath(option?.writePath)
  const base = normalizeSourceBase(option?.base)
  const descriptor = {
    label: text(option?.title, fallbackLabel),
    listTitle: text(option?.title, fallbackLabel),
    queryFields,
    columns,
    requiredFields,
    fields,
    ...(writePath ? { writePath } : {}),
    ...(base ? { base } : {})
  }
  // 一列都没有的登记（`option.column` 为空）不算描述：交给调用方按「没配」处理，
  // 否则空描述会占住「资产声明的来源描述」这个位置，把回落顺序整条堵死。
  return columns.length || fields.length ? descriptor : undefined
}

/**
 * 把运行期元数据合进节点配置，供控件在「没手抄列定义」时用登记里的列。
 *
 * 优先级：元数据规则（`metaRules` 命中）> 节点手写配置 > 资源登记 > 内置来源。
 * 这是**同一条**回落顺序在三个控件里的唯一实现 —— 表格、查询栏、表单各写一遍
 * 就是三份会分叉的判据。
 */
export function withMetaConfig(config = {}, meta) {
  const result = { ...config }
  if (Array.isArray(meta?.columns) && meta.columns.length && !(Array.isArray(config?.columns) && config.columns.length)) {
    result.columns = meta.columns
  }
  if (
    Array.isArray(meta?.queryFields) &&
    meta.queryFields.length &&
    !(Array.isArray(config?.queryFields) && config.queryFields.length)
  ) {
    result.queryFields = meta.queryFields
  }
  if (meta?.sourceDescriptor && config?.sourceDescriptor === undefined) {
    result.sourceDescriptor = meta.sourceDescriptor
  }
  // 写路径：登记声明是「没手写时才用」的同一层。节点显式配了就尊重节点
  // （同一张表可能有两张画布，其中一张要走另一个端点）。
  if (config?.writePath === undefined) {
    const declared = normalizeSourceWritePath(meta?.sourceDescriptor?.writePath)
    if (declared) result.writePath = declared
  }
  // 静态过滤与写路径同一层：节点显式配了就尊重节点（同一张表可能有一页要看回收站，
  // 即 `base: {deleted: 1}`），没配才用登记里那一条。
  //
  // 不接这一位时画布页与 Avue 页看到的是**不同的行**，而两边都显示「成功」。
  if (config?.base === undefined) {
    const declared = normalizeSourceBase(meta?.sourceDescriptor?.base)
    if (declared) result.base = declared
  }
  return result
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
    type: field.type ?? 'text',
    options: field.options ?? []
  }))
}

/**
 * 列的语义类型。`text` 是默认值：不声明就是「显示原值」。
 *
 * `selection` / `expand` 是 Element Plus 的**功能列**，它们不取行字段，
 * 所以不参与行归一化取值的键（`columnKeyOf` 判据）。
 */
export const COLUMN_TYPES = ['text', 'selection', 'expand']

/** 内联开关列的比较值：机器值可能是布尔、数字或字符串，统一按文本比。 */
function switchValueOf(value) {
  if (typeof value === 'boolean') return value ? '1' : '0'
  return text(value)
}

/**
 * 表格列归一化：键唯一，宽度取非负整数，0 表示自适应；选项与空值文案按列声明。
 *
 * 本版新增的四项都是**列级**能力，因为它们在 Element Plus 里本来就挂在列上：
 *   * `type: 'selection'` / `'expand'` 功能列（多选、展开行）；
 *   * `sortable` 排序（交由后端 `orderBy` 走真正排序，见 `resolveSortQuery`）；
 *   * `switch` 内联开关（`switchAction` 声明提交到哪个动作）。
 *
 * 功能列的 `key` 仍然必填：图上要能选中它、面板要能按 key 删它，
 * 但 `columnKeyOf` 会把它们排除在「行归一化要取值」之外。
 */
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
    const type = COLUMN_TYPES.includes(text(item?.type)) ? text(item?.type) : 'text'
    // 内联开关的两个取值：`switchOn` / `switchOff` 是「行字段的哪两个值算开/关」。
    // 缺省按 1/0 —— 后端布尔位多数是 `status` / `enabled` 这类 0/1 列。
    const switchOn = text(item?.switchOn, '1')
    const switchOff = text(item?.switchOff, '0')
    const column = {
      key,
      label: text(item?.label, key),
      width: Number.isFinite(width) && width > 0 ? width : 0,
      options,
      emptyText: text(item?.emptyText, '—'),
      // 功能列不是「字段」，取值、排序、格式化对它都没有意义，单独归一化。
      ...(type === 'text' ? {} : { type })
    }
    if (type === 'text') {
      const switchAction = text(item?.switchAction)
      // 内联开关是「列 + 动作」：没声明动作的开关无处提交，按普通文本列渲染。
      if (switchAction) {
        column.switchAction = switchAction
        column.switchOn = switchOn
        column.switchOff = switchOff
        // 禁用判据：这个字段为真（`1`/`true`/`on`）时开关不可点。
        // 用来表达「已归档的行不许再改状态」这类单向规则，判据写在列上而不是控件里。
        const disabledFrom = text(item?.switchDisabledFrom)
        if (disabledFrom) column.switchDisabledFrom = disabledFrom
      }
      if (item?.sortable === true) {
        column.sortable = true
      }
    }
    columns.push(column)
  }
  return columns
}

/** 这一列要不要参与「行归一化时按 key 取值」：功能列不取字段。 */
export function columnKeyOf(column) {
  return column?.type === 'selection' || column?.type === 'expand' ? '' : text(column?.key)
}

/**
 * 排序请求参数：Element Plus 的 `sort-change` 给的是 `{ prop, order }`
 * （`'ascending'` / `'descending'` / `null`），后端认的是 `orderBy` / `orderDirection`。
 *
 * 取消排序（`order: null`）**不能**发一个空 `orderBy`：那会因为「排序字段非法」报 400。
 * 这里返回空对象，由调用方回落默认顺序。
 */
export function resolveSortQuery(prop, order, columns = []) {
  const key = text(prop)
  if (!key) {
    return {}
  }
  // 只允许排声明了 `sortable` 的列：后端对任意字段名都会判「排序字段非法」，
  // 前端先拦一次，免得点一下表头换来一条报错。
  const column = (Array.isArray(columns) ? columns : []).find((item) => text(item?.key) === key)
  if (!column?.sortable) {
    return {}
  }
  if (order !== 'ascending' && order !== 'descending') {
    return {}
  }
  return { orderBy: key, orderDirection: order === 'ascending' ? 'asc' : 'desc' }
}

/**
 * 内联开关的当前状态：只有「等于 switchOn」才算开。
 *
 * 认不出的值一律按关处理 —— 反过来（认不出就当开）会把一条脏数据展示成
 * 「已启用」，用户点一下就把本来不是这个语义的值改掉了。
 */
export function isColumnSwitchOn(column, row) {
  const current = switchValueOf(row?.[column?.key])
  return current !== '' && current === text(column?.switchOn, '1')
}

/** 开关是否应该禁用：`switchDisabledFrom` 指到的字段为真就是「不许再改」。 */
export function isColumnSwitchDisabled(column, row) {
  const field = text(column?.switchDisabledFrom)
  if (!field) {
    return false
  }
  const path = field.startsWith('row.') ? field.slice('row.'.length) : field
  const raw = readPath(row, path)
  if (raw === undefined || raw === null) {
    return false
  }
  const value = switchValueOf(raw).toLowerCase()
  return value !== '' && value !== '0' && value !== 'false' && value !== 'off'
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

/**
 * 列的展示值：直接用归一化后的列声明取标签，未命中或未配置时回落原值。
 * 空值按列声明决定是否显示占位符；空串保持空，避免把「没填」显示成「—」。
 */
export function columnDisplayValue(column, value) {
  if (value === undefined || value === null || value === '') {
    return ''
  }
  return formatColumnValue(value, column?.options, column?.emptyText ?? String(value))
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
    const permission = text(item?.permission)
    actions.push({
      action,
      label: text(item?.label, action),
      ...(navigate ? { navigate } : {}),
      ...(confirm ? { confirm } : {}),
      ...(request ? { request } : {}),
      // 权限码原样透传：判定在渲染层（宿主 `checkPermi`），配置层不做任何猜测。
      ...(permission ? { permission } : {})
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

/** 行内按钮超过这个数量就折进「更多」下拉：一行里挤六个链接按钮会挤掉列宽。 */
export const MAX_INLINE_ACTIONS = 2

/**
 * 行内动作分两段：前 `maxInline` 个直接显示，其余折进「更多」下拉。
 *
 * 折叠阈值可配（`actionInline`），但受上限约束：配成 0 会让操作列只剩一个
 * 「更多」按钮，配成 50 又会把表格撑破，两端都夹到 [1, MAX_LIST_ITEMS]。
 */
export function splitRowActions(actions, config = {}) {
  const list = Array.isArray(actions) ? actions : []
  const configured = Math.trunc(Number(config?.actionInline))
  const inline = Number.isFinite(configured) && configured >= 0
    ? Math.min(configured, MAX_LIST_ITEMS)
    : MAX_INLINE_ACTIONS
  return {
    inline: list.slice(0, inline),
    more: list.slice(inline)
  }
}

/**
 * 按权限码过滤动作。
 *
 * `check` 是宿主注入的判定函数（`checkPermi(values: string[]) => boolean`），
 * 契约层只负责「哪些动作带权限码、哪些无条件显示」，不做任何角色推断：
 * 没配 `permission` 的动作一律显示（等于「这个按钮不需要额外权限」）。
 * 多个权限码用逗号或空格分隔，任一命中即可 —— 与 `checkPermi` 的语义一致。
 */
export function filterActionsByPermission(actions, check) {
  const list = Array.isArray(actions) ? actions : []
  if (typeof check !== 'function') {
    return list
  }
  return list.filter((action) => {
    const codes = String(action?.permission ?? '')
      .split(/[\s,]+/)
      .map((item) => item.trim())
      .filter(Boolean)
    if (!codes.length) {
      return true
    }
    return check(codes)
  })
}

/** 画布「按钮」图元的 Element Plus 类型白名单（含空串＝默认按钮）。 */
export const ACTION_BUTTON_TYPES = ['', 'default', 'primary', 'success', 'warning', 'danger', 'info']

/**
 * 解析按钮图元的 `ElButton` 类型：已存的画面配置里不会有这一项（它是在
 * 「按钮必须是真 `el-button`」之后才有的配置），缺失时回落 `primary`，
 * 与 CRUD 布局内置的「新增」一致；白名单外的脏值同样回落，不把任意字符串
 * 当成类型传给 Element Plus。
 */
export function resolveActionButtonType(config = {}) {
  const value = String(config?.buttonType ?? 'primary')
  return ACTION_BUTTON_TYPES.includes(value) ? value : 'primary'
}

/** 单个权限码（可能是逗号/空格分隔的一串）是否放行；`check` 缺席时一律放行。 */
export function allowsPermission(permission, check) {
  const codes = String(permission ?? '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (!codes.length) {
    return true
  }
  if (typeof check !== 'function') {
    return true
  }
  return check(codes)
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

/**
 * 分类树选项归一化：接口的 `{ id, name, children }` → 级联器的 `{ value, label, children }`。
 *
 * 级联器的契约只认 value/label，宿主不应该在每个调用点各写一遍映射；
 * 空 children 不输出（Element Plus 会把空数组当成「可展开但没内容」，出现死箭头）。
 */
export function normalizeCategoryTreeOptions(list) {
  if (!Array.isArray(list)) {
    return []
  }
  const options = []
  for (const node of list.slice(0, MAX_LIST_ITEMS)) {
    if (!node || typeof node !== 'object') {
      continue
    }
    const value = node.id ?? node.value ?? node.key
    if (value === undefined || value === null || String(value).trim() === '') {
      continue
    }
    const label = String(node.label ?? node.name ?? value)
    const children = normalizeCategoryTreeOptions(node.children ?? node.childList)
    options.push({
      value: String(value),
      label,
      ...(children.length ? { children } : {})
    })
  }
  return options
}

/**
 * 筛选栏配置：一次算齐控件要用的全部取值，组件里不再散落默认值。
 * `categorySource` 独立于 `source`：设备页筛的是设备分类，产品页筛的是产品分类，
 * 但同一个筛选栏也可能被配成「搜设备、按产品分类收窄」这种组合。
 */
export function resolveFilterBarConfig(config = {}) {
  const source = text(config?.source, 'device')
  // 关键词字段默认跟来源走：产品搜 `name`、设备搜 `deviceName`，
  // 其余来源（通用资源）回落 `name`——不能沿用设备的 `deviceName`，
  // 那会让一个「按名称搜索」的通用列表永远查不到东西。
  const keywordField = text(
    config?.keywordField,
    PAGE_FILTER_KEYWORD_FIELDS[source] ?? 'name'
  )
  const categorySource = text(config?.categorySource, source)
  const debounce = Math.trunc(Number(config?.debounce))
  return {
    source,
    keywordField,
    /**
     * 分类来源只在「有分类维度」的名单里才成立；非法值回落到数据来源本身。
     *
     * 早先这里的回落是无条件取 `source`，于是 `source: 'system_user'` 会让
     * `categorySource === 'system_user'`，面板据此渲染一个永远空着的分类下拉
     * （宿主的 `categories()` 对通用资源返回空数组）。回落前先判来源有没有分类维度，
     * 没有就落到 `none` —— 这才是「这张页面不需要分类」的真实语义。
     */
    categorySource: PAGE_FILTER_CATEGORY_SOURCES.includes(categorySource)
      ? categorySource
      : isBuiltinPageSource(source)
        ? source
        : 'none',
    keywordPlaceholder: text(
      config?.keywordPlaceholder,
      '搜索' +
        ({ product: '产品', device: '设备' }[source] ?? '') +
        '名称'
    ),
    showKeyword: config?.showKeyword !== false,
    showCategory: config?.showCategory !== false && categorySource !== 'none',
    showManage: config?.showManage !== false && categorySource !== 'none',
    manageAction: text(config?.manageAction, 'category-manage'),
    manageLabel: text(config?.manageLabel, '管理分类'),
    // 防抖只在「边输边查」时用：0 表示每次输入都立即查询，不夹取成负数。
    debounce: Number.isFinite(debounce) ? Math.min(2000, Math.max(0, debounce)) : 300
  }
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
    // 行对象保留原始字段（id、关联对象等），列只是「要显示哪些」，
    // 否则 product.name 这类展示列会渲染空单元格，行内动作也拿不到原始数据。
    for (const [key, value] of Object.entries(row ?? {})) {
      normalized[key] = value
    }
    for (const column of effective) {
      // 功能列（多选 / 展开）不取字段：`columnKeyOf` 回空串时跳过。
      const key = columnKeyOf(column)
      if (!key || key in normalized) continue
      normalized[key] = readPath(row, key)
    }
    normalized.id = row?.id ?? row?.value ?? ''
    return normalized
  })
}

/**
 * 树形行：把扁平列表按 `parentKey → key` 收成父子结构。
 *
 * 后端 `page` 不会替我们算树，而「部门 / 菜单 / 分类」这些资源本来就是自引用表。
 * 判据只有一条：某个行的 `parentKey` 落在**同一批行**里，它就是孩子；
 * 落不进来（父在别的分页里 / 父已被删）的行当根，否则这些行会整片消失。
 *
 * `childrenKey` 与 Element Plus 的 `row-key` / `children` 对齐，所以渲染层不用再转。
 */
export function nestRowsByParent(rows, keyField = 'id', parentKey = 'parentId', childrenKey = 'children') {
  const list = Array.isArray(rows) ? rows : []
  const keyOf = (row) => {
    const value = row?.[keyField]
    return value === undefined || value === null ? '' : String(value).trim()
  }
  const present = new Set(list.map(keyOf).filter(Boolean))
  // 每个节点先按值复制：输出是「同一份行 + 挂上的 children」，不改入参对象。
  // 入参是 computed 的产物，就地改写会让「树」这一层把「行」那一层也一起改掉。
  const nodes = new Map()
  for (const row of list) {
    const key = keyOf(row)
    if (!key) continue
    nodes.set(key, { ...row })
  }
  const roots = []
  for (const row of list) {
    const key = keyOf(row)
    const parent = String(row?.[parentKey] ?? '').trim()
    // 空父、父不在本页、父是自己 —— 三种都当根，避免出现环或断链的孤儿。
    const orphan = !parent || parent === key || !present.has(parent)
    if (orphan) {
      roots.push(key && nodes.has(key) ? nodes.get(key) : { ...row })
      continue
    }
    const target = nodes.get(parent)
    if (!target) {
      // `present` 里有的键理论上必有节点；真出现说明 key 不唯一，此时把这行当根，
      // 让它仍然可见，而不是静默吞掉。
      roots.push(key && nodes.has(key) ? nodes.get(key) : { ...row })
      continue
    }
    const existing = Array.isArray(target[childrenKey]) ? target[childrenKey] : []
    target[childrenKey] = [...existing, nodes.get(key) ?? { ...row }]
  }
  return roots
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
 * 当前操作允许填写或查看的字段（默认全量）。
 *
 * `requiredOnly` **不再在这里过滤**：它只决定表单初次展开时哪些字段收在「更多字段」
 * 折叠区（见 {@link assetFormFieldGroups}）。数据契约（默认值 / 校验 / 提交体）必须始终
 * 按全量字段算 —— 否则用户展开后填了非必填项，保存时也会被静默丢掉。
 *
 * 这是**节点级开关**而不是全局默认：部门 / 岗位表单不打开时仍按登记原样展示。
 */
export function assetFormFields(source, config = {}, mode = 'create') {
  const edit = mode === 'edit'
  return resolvePageSource(source, config).fields
    .filter((field) => (edit ? field.editDisplay : field.addDisplay) !== false)
    .map((field) => ({
      ...field,
      readonly: field.readonly === true || (edit ? field.editDisabled : field.addDisabled) === true
    }))
}

/**
 * 把当前字段分成「主字段」与「更多字段（折叠区）」。
 *
 * - `requiredOnly: true`：主字段 = 登记 `rules[].required`，其余进折叠区；
 * - 未打开：全部是主字段，折叠区为空（既有页面不多一个「更多字段」）。
 *
 * 只影响渲染分组，不改变默认值 / 校验 / 提交体的字段集合。
 */
export function assetFormFieldGroups(source, config = {}, mode = 'create') {
  const fields = assetFormFields(source, config, mode)
  if (config?.requiredOnly !== true) {
    return { fields, moreFields: [] }
  }
  return {
    fields: fields.filter((field) => field.required === true),
    moreFields: fields.filter((field) => field.required !== true)
  }
}

const NULLABLE_CONTROLS = new Set(['number', 'select', 'date', 'datetime'])

function assetFormValue(field, raw) {
  if (field.type === 'boolean') {
    return raw === true || raw === 'true' || raw === 1 || raw === '1'
  }
  const value = String(raw ?? '').trim()
  if (value === '' && (NULLABLE_CONTROLS.has(field.type) || field.emptyValue === null)) {
    return null
  }
  if (field.type === 'number' && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return value
}

/** 表单只保留当前操作声明的键；数字、日期和枚举的空值统一用 null。 */
export function normalizeFormValues(source, values = {}, config = {}, mode = 'create') {
  return Object.fromEntries(assetFormFields(source, config, mode).map((field) => [
    field.key,
    assetFormValue(field, values?.[field.key])
  ]))
}

export function validateAssetFormField(field, raw) {
  if (field.readonly) {
    return ''
  }
  const value = assetFormValue(field, raw)
  if (value === '' || value === null) {
    return field.required ? field.label + '不能为空' : ''
  }
  if (field.type === 'number' && typeof value !== 'number') {
    return field.label + '必须是数字'
  }
  if (field.maxLength && String(value).length > field.maxLength) {
    return field.label + '长度不能超过 ' + field.maxLength
  }
  return ''
}

/** 表单校验：必填与长度约束，返回中文错误列表（空数组表示通过）。 */
export function validateFormValues(source, values = {}, config = {}, mode = 'create') {
  return assetFormFields(source, config, mode)
    .map((field) => validateAssetFormField(field, values?.[field.key]))
    .filter(Boolean)
}

/** 新建时采用登记值，保留 0 与 false。 */
export function formDefaults(source, config = {}) {
  return Object.fromEntries(assetFormFields(source, config).map((field) => [
    field.key,
    assetFormValue(field, field.defaultValue)
  ]))
}

/** 从列表行提取表单值：只取该来源声明的字段。 */
export function formValuesFromRow(source, row = {}, config = {}) {
  return normalizeFormValues(source, row, config, 'edit')
}

/**
 * 只提交当前操作的可写字段。登记列名与业务接口不同的，在配置了业务写路径时才翻译。
 */
export function assetFormWriteBody(source, values, config, mode) {
  const action = mode === 'edit' ? 'update' : 'create'
  const businessWrite = normalizeSourceWritePath(config?.writePath)?.[action]
  return Object.fromEntries(assetFormFields(source, config, mode)
    .filter((field) => !field.readonly && Object.hasOwn(values, field.key))
    .map((field) => {
      const key = (businessWrite && field.writeProp) || field.key
      const raw = assetFormValue(field, values[field.key])
      // 接口收本地日期时间，T 分隔也能保留库读回的秒小数。
      const value = field.type === 'datetime' && typeof raw === 'string' ? raw.replace(' ', 'T') : raw
      return [key, value]
    }))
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
    code: PAGE_WIDGET_SYMBOLS.screenTabs, name: '子画面页签', category: '页面', width: 960, height: 600, ports: [],
    parts: [{ id: 'frame', d: 'M 1 1 H 959 V 599 H 1 Z M 1 40 H 959', fill: 'body', stroke: 'outline', strokeWidth: 2 }]
  },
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
    // 筛选栏：左起「分类级联」、中间「关键词搜索」、右端「分类维护」齿轮。
    // 外框与一行三个块的比例和真实组件一致，缩略图/SVG 导出不用挂载 Vue 也能看出是筛选条。
    // 高度 48 而不是 44：Element Plus 输入框默认 32px，加上面板内边距与 1px 边框，
    // 44 会把输入框裁成半行。
    code: PAGE_WIDGET_SYMBOLS.filterBar,
    name: '筛选栏',
    category: '页面',
    width: 520,
    height: 48,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 518 V 46 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'category', d: 'M 12 11 H 132 V 37 H 12 Z', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'keyword', d: 'M 142 11 H 452 V 37 H 142 Z', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'manage', d: 'M 486 24 m -7 0 a 7 7 0 1 0 14 0 a 7 7 0 1 0 -14 0', fill: 'none', stroke: 'outline', strokeWidth: 1 }
    ]
  },
  {
    code: PAGE_WIDGET_SYMBOLS.queryBar,
    name: '查询栏',
    category: '页面',
    // 760×140 是**实测**的下限，不是随手填的：一个查询栏最少是
    // 「两个字段（标签 + 输入框）+ 查询 + 重置」，Element Plus 一行放不下的部分会换行，
    // 520×96 时按钮被裁成半截（画布上看得见、点不着）。
    // 宽度再窄就要自己改宽度；高度不再自动长，因为图元尺寸是画布上的显式几何。
    width: 760,
    height: 140,
    ports: [],
    parts: [
      { id: 'frame', d: 'M 2 2 H 758 V 138 H 2 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 },
      { id: 'fields', d: 'M 14 44 H 210 M 226 44 H 430 M 446 44 H 690', fill: 'none', stroke: 'outline', strokeWidth: 1 },
      { id: 'actions', d: 'M 500 96 H 592 M 600 96 H 690', fill: 'none', stroke: 'outline', strokeWidth: 1 }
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
