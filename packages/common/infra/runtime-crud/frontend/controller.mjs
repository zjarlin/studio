/** 清除 Avue 在主表与动态子表注入的内部字段，不修改表单引用。 */
import { writePathOf } from './write-path.mjs'

export function cleanRow(value) {
  if (Array.isArray(value)) {
    return value.map(cleanRow)
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !key.startsWith('$') && !['__proto__', 'constructor', 'prototype'].includes(key))
      .map(([key, entry]) => [key, cleanRow(entry)]))
  }
  return value
}

/**
 * 资源定义的 `option.defaultSort` 用后端口径 `{prop, order:'asc'|'desc'}`；
 * Avue 透传给 Element Plus 的 `default-sort` 只认 `ascending` / `descending`。
 *
 * 不能原样透传：`orderBy()` 的判据是 `reverse === 'descending' ? -1 : 1`，
 * `'desc'` 会落进 **1（升序）**，于是后端已按 createTime desc 排好的记录，
 * 在浏览器里被客户端又翻回 oldest-first —— 肉眼看起来就是「迁移没生效」。
 * 显式排序走 `sort-change`，不经过这里。
 */
export function avueDefaultSortOf(metadata) {
  const raw = metadata?.option?.defaultSort
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  if (typeof raw.prop !== 'string' || raw.prop === '') return undefined
  const order = raw.order === 'desc'
    ? 'descending'
    : raw.order === 'asc' ? 'ascending' : undefined
  return order === undefined ? undefined : { prop: raw.prop, order }
}

/**
 * Avue 在 `dicData` 里用 `===` 找字典项（`utils/util.mjs` 的 `findNode`），而后端
 * `long` 列经 `normalizeRow()` 回的是字符串（`database-runtime.ts` 的 `longText()`）。
 * 元数据里把 `dicData[].value` 写成数字时，`1 === '1'` 为假，列表单元格与编辑弹窗
 * 都会回退显示原始数字（`状态=0`、`模板类型=1`、`投递渠道=4`）。
 *
 * 权威修正在后端 `metadata()` 出口（`database-runtime.ts`）：那里有已解析的字段类型，
 * 且 `storage` 在下发前已被剥掉。这里是第二道防线——元数据若从仍带 `storage` 的路径
 * 直接喂给 Avue，同样按 long 列归一化。只改展示口径：提交值仍是字符串，
 * `parseWriteValue()` 的 `canonicalLong()` 本来就收；不改 `storage`，也不碰非 long 列
 * （字符串列里 `value:1` 可能真的是业务字符串）。不修改传入对象：编辑器持有同一份引用。
 */
export function avueLongDictionaries(option) {
  const columns = option?.column
  if (!Array.isArray(columns)) return option
  let touched = false
  const normalized = columns.map((column) => {
    if (!column || typeof column !== 'object' || column.storage?.type !== 'long') return column
    let next = column
    if (Array.isArray(column.dicData)) {
      let changed = false
      const dicData = column.dicData.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item
        if (typeof item.value === 'number' && Number.isFinite(item.value)) {
          changed = true
          return { ...item, value: String(item.value) }
        }
        return item
      })
      if (changed) {
        next = { ...next, dicData }
        touched = true
      }
    }
    if (typeof column.value === 'number' && Number.isFinite(column.value)) {
      next = { ...next, value: String(column.value) }
      touched = true
    }
    return next
  })
  return touched ? { ...option, column: normalized } : option
}

/**
 * 元数据/页面给的过滤条件：只丢掉空值，**保留 `0` 与 `false`**。
 *
 * 与 `cleanSearch` 同一条判据（空串/null 不成条件），但独立成函数：过滤条件
 * 里 `0` 是常见值（`deleted: 0`、`status: 0`），不能像搜索框那样被当空值丢掉。
 */
function cleanFilter(value) {
  const row = cleanRow(value)
  if (!row || typeof row !== 'object' || Array.isArray(row)) return {}
  return Object.fromEntries(Object.entries(row).filter(([, entry]) =>
    entry !== undefined && entry !== null && entry !== ''))
}

function cleanSearch(value) {
  return cleanFilter(value)
}

/**
 * 元数据里声明的查询操作符：`column[].searchOperator`。
 *
 * Avue 的 `search-change` 只给出 `{ name: '泵' }`，它不知道这一列该等值还是模糊。
 * 让页面去改 Avue 的行为会变成「每个资源都要写一段胶水」；这里按元数据把键改写成
 * `name__like`，后端 `page()` 的后缀解析接住它。没声明的一律保持等值，与既有资源
 * 语义完全一致 —— 升级不会悄悄改变任何已登记资源的查询结果。
 */
const SEARCH_OPERATORS = new Set(['like', 'gte', 'lte', 'in'])

/** 搜索列配置：`prop → { searchOperator, searchRange }`。 */
function searchColumns(metadata) {
  const columns = metadata?.option?.column
  if (!Array.isArray(columns)) return new Map()
  const result = new Map()
  for (const column of columns) {
    if (!column || typeof column !== 'object') continue
    const { prop, searchOperator, searchRange } = column
    if (typeof prop !== 'string') continue
    if (SEARCH_OPERATORS.has(searchOperator) || searchRange === true) {
      result.set(prop, {
        searchOperator: SEARCH_OPERATORS.has(searchOperator) ? searchOperator : undefined,
        searchRange: searchRange === true,
      })
    }
  }
  return result
}

/**
 * 把 Avue 的 `{ name: 'x' }` 按元数据改写成带操作符的查询键。
 *
 * - `searchOperator: 'like'` → `name__like`
 * - `searchRange: true` + 区间数组 → `createTime__gte` / `createTime__lte`
 *   （Avue 的日期区间/数值区间统一走这两个后缀；后端 `appendFilter` 已支持）
 * - 其余键原样保留，后端仍按等值处理，旧登记不需要任何改动。
 */
export function applySearchOperators(search, metadata) {
  const columns = searchColumns(metadata)
  if (columns.size === 0) return search
  const result = {}
  for (const [key, value] of Object.entries(search)) {
    const column = columns.get(key)
    if (column?.searchRange === true) {
      // 区间没填全 = 没有条件，不能把数组原样发给后端（会被拼成 `createTime=&createTime=`）。
      const [start, end] = Array.isArray(value) ? value : []
      if (start !== undefined && start !== null && start !== '' && end !== undefined && end !== null && end !== '') {
        result[`${key}__gte`] = start
        result[`${key}__lte`] = end
      }
      continue
    }
    result[column?.searchOperator ? `${key}__${column.searchOperator}` : key] = value
  }
  return result
}

/**
 * 后端分页计数收敛成 number。
 *
 * `page.total` 经 `avue-crud` 的 `defaultPage.total` 直接进 `ElPagination`，而 Element Plus
 * 用 `typeof total !== 'number'` 判「这个 prop 没传」：后端回的是 Kotlin `Long` 序列化出的
 * 字符串，透传下去不报错，只打一句「使用了一些已被废弃的用法」并把分页条渲染成空。
 * 计数只需要「够大、能算总页数」，超出安全整数的精确值仍由后端持有。
 */
function pageTotal(value) {
  const total = typeof value === 'string' ? Number(value.trim() || 0) : Number(value ?? 0)
  return Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0
}

/**
 * 登记成 `dynamic` 却没有配 `children.column` 的列，按 JSON 文本处理。
 *
 * Avue 的 dynamic 组件在弹窗挂载时执行 `initData()`，对 `modelValue` 的每个元素
 * `Object.assign` 写 `$cellEdit` / `$index`。存量 JSON 列（邮件/短信模板的 `params`、
 * 维保工单的 `itemChecklist` 等）是 JVM 时代的字符串数组，例如 `["code","name"]`；
 * 字符串不能挂属性，于是打开编辑弹窗就抛 `Cannot create property '$cellEdit' on
 * string 'code'`，Promise 没人接，弹窗卡在打开态。
 *
 * 这些列也都没有子列配置，dynamic 本身渲染不出可编辑的字段。统一退化成 JSON
 * 文本框：列表装载时 stringify 成文本，提交时 parse 回数组/对象，后端 `type:'json'`
 * 的写入口径不变（仍然 `JSON.stringify` 数组）。
 */
export function jsonTextColumns(metadata) {
  const columns = metadata?.option?.column
  if (!Array.isArray(columns)) return []
  return columns
    .filter((column) => column && typeof column === 'object'
      && column.type === 'dynamic' && !column.children?.column)
    .map((column) => column.prop)
    .filter((prop) => typeof prop === 'string' && prop.length > 0)
}

export function rowsForEditing(rows, props) {
  if (props.length === 0) return rows
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row
    let next = row
    for (const prop of props) {
      const value = row[prop]
      if (value === null || value === undefined || typeof value === 'string') continue
      if (next === row) next = { ...row }
      next[prop] = JSON.stringify(value)
    }
    return next
  })
}

export function valuesForSaving(row, props) {
  for (const prop of props) {
    const value = row[prop]
    if (typeof value !== 'string' || value.trim() === '') continue
    try {
      row[prop] = JSON.parse(value)
    } catch {
      // 保留原文，后端 json 字段会给出「必须是合法 JSON」的校验错误。
    }
  }
  return row
}

/**
 * 新增提交体：上下文（`option.base` + 左树范围）兜底，行里的值优先。
 *
 * 为什么需要兜底而不是简单 `{...context, ...row}`：Avue 是**整表单提交**，
 * `display: false` / `hide: true` 的列也会被塞进表单值，值是空串（实测
 * `dictType: ""`）。这类列用户根本看不见、也改不了，空串不代表「用户想清空」，
 * 而是「这一列没渲染」。如果让它盖掉左树范围，建出来的行就没有归属类型 ——
 * 症状比报错更难查：接口 201、列表里什么都不多。
 *
 * 判据与 `cleanFilter` 一致：空串 / null / undefined 视为「没填」，保留 `0` 与 `false`。
 */
function createBody(base, scope, row) {
  const context = { ...base, ...scope }
  const data = { ...context, ...row }
  for (const [key, value] of Object.entries(context)) {
    const current = data[key]
    if (current === undefined || current === null || current === '') { data[key] = value }
  }
  return data
}

/**
 * 把一页扁平行按 `parentKey` 折成 Avue 树表要的 `children` 结构。
 *
 * - 只复制节点，不修改入参；叶子保留空 `children` 数组（Avue 用它判断有没有展开箭头）。
 * - `null` / `undefined` / `''` / `0` / `'0'` 都当根；父节点不在当前页的行也当根
 *   （分页只取了 1000 条时，孤儿不能静默消失）。
 * - `rowKey` 的字符串化只用于建索引，节点里的原值不动（bigint 线格式可能是字符串）。
 */
export function treeRowsOf(rows, parentKey = 'parentId', rowKey = 'id') {
  const list = Array.isArray(rows) ? rows : []
  const nodes = new Map()
  for (const row of list) {
    if (row === null || typeof row !== 'object') continue
    nodes.set(String(row[rowKey]), { ...row, children: [] })
  }
  const roots = []
  for (const row of list) {
    const node = nodes.get(String(row[rowKey]))
    if (node === undefined) continue
    const parentId = row[parentKey]
    const isRoot = parentId === null || parentId === undefined || parentId === ''
      || parentId === 0 || parentId === '0'
    const parent = isRoot ? undefined : nodes.get(String(parentId))
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }
  return roots
}

/**
 * 提交前清掉「表单模型里有、但这一笔不该提交」的空值。
 *
 * Avue 的 `formInitVal()` 会给**所有**列一个初值：主键、创建/更新时间、引用 id
 * 在新增时是空串。直接发给业务端点会变成 `id=` / `parentId=`，后端按 long 解析
 * 回「请求参数 id 格式错误」——岗位端点对空 id 宽容，部门端点不宽容。
 *
 * 只删三类：新增时的空主键、空的创建/更新时间、空的 `xxxId` 引用。
 * 文本列的空串**保留**（用户可能就是要清空备注/电话）。
 */
export function writeValuesOf(metadata, action, data) {
  const rowKey = metadata?.option?.rowKey || 'id'
  const result = {}
  for (const [key, value] of Object.entries(data ?? {})) {
    // 审计时间由服务端维护：新增/编辑都不提交（编辑时行模型里带着旧值）。
    if (key === 'createTime' || key === 'updateTime') continue
    if (value !== '') {
      result[key] = value
      continue
    }
    if (action === 'create' && key === rowKey) continue
    if (/Id$/.test(key)) continue
    result[key] = value
  }
  return result
}

export const initialState = () => ({
  code: '', metadata: null, rows: [], loading: false, error: '',
  page: { currentPage: 1, pageSize: 10, total: 0 }, search: {}, sort: {},
  // `base`：元数据里声明的**静态**过滤（`option.base`，例如 `{"deleted": 0}`）；
  // `scope`：页面运行期给的**动态**过滤（左树选中的字典类型）。两者分开存，
  // 否则「取消选择」会把静态条件一起清掉。
  // `extra`：页面级动态条件（用户页的部门树 `{deptId}` 走这一位）。它与
  // `scope` 分开，因为后者绑定 `option.split` 的「新增归属」语义；`extra`
  // 只影响列表查询，不进入新增体（用户的新增部门由表单自己的 `deptIds` 表达）。
  // `rawSearch`：查询栏逐字输入的值（`{name:'泵'}`）。`search` 是翻译后的
  // 后端条件（`name__like`），而导出端点认的是业务参数名，不能拿后者去导。
  // `pick`：左树搜索命中某一条时，把右表**只留那一行**（主键等值）。
  // 它和上面两个刻意分开：`pick` 是「我现在想看这一行」，不是这一页的事实，
  // 所以它**不进**新增体 —— 否则新建的行会被钉上别人的主键。
  base: {}, scope: {}, extra: {}, pick: {}, rawSearch: {}
})

/**
 * 一次接好所有 Avue 事件，资源与请求代数共同防止旧响应覆盖新页面。
 *
 * `service` 是 `RuntimeCrudService` 契约（shared 里的抽象类）：控制器只知道
 * 「对哪个资源取元数据/取一页/增删改」，端点与传输形态由 backend 实现决定。
 * 这样控制器既能在应用里跑（HTTP 实现），也能在源码图元沙箱里跑（固定端点实现）。
 */
export function createController(service, state, messages, options = {}) {
  let resourceRevision = 0
  let queryRevision = 0
  const fail = (error) => { state.error = error instanceof Error ? error.message : messages.failed }
  async function load() {
    if (!state.metadata?.permissions.read) { return }
    const resource = resourceRevision
    const query = ++queryRevision
    state.loading = true
    state.error = ''
    try {
      const result = await service.page(state.code, {
        ...cleanRow(state.search), ...state.base, ...state.scope, ...state.extra, ...state.pick,
        ...state.sort, pageNo: state.page.currentPage, pageSize: state.page.pageSize
      })
      if (resource !== resourceRevision || query !== queryRevision) { return }
      state.rows = rowsForEditing(result.list, jsonTextColumns(state.metadata))
      // 后端 `total` 是 Kotlin Long 序列化出的字符串，`state.page.total` 会经 avue-crud
      // 直接进 `ElPagination`；Element Plus 用 `typeof total !== 'number'` 判「没传」，
      // 收到字符串就静默吞掉整条分页栏。`Number()` 对 `undefined` 给 NaN，也要挡掉。
      state.page.total = pageTotal(result.total)
    } catch (error) {
      if (resource === resourceRevision && query === queryRevision) { fail(error) }
    } finally {
      if (resource === resourceRevision && query === queryRevision) { state.loading = false }
    }
  }
  async function select(code) {
    const revision = ++resourceRevision
    ++queryRevision
    Object.assign(state, initialState(), { code, loading: Boolean(code) })
    if (options.pageSize !== undefined) { state.page.pageSize = options.pageSize }
    if (!code) { return }
    try {
      const metadata = await service.metadata(code)
      if (revision !== resourceRevision) { return }
      if (metadata.code !== code || !metadata.option || !metadata.permissions) { throw new Error(messages.invalid) }
      state.metadata = metadata
      state.base = cleanFilter(metadata.option.base)
      // 部门树这类页面级条件可能在元数据到达前就已经选中了：`select()` 重置
      // state 之后立刻补回去，避免首屏先按整表请求一次。
      state.extra = cleanFilter(options.initialExtra?.() ?? {})
      state.loading = false
      await load()
    } catch (error) {
      if (revision === resourceRevision) { fail(error); state.loading = false }
    }
  }
  async function mutate(action, row, done, stopLoading) {
    const revision = resourceRevision
    const code = state.code
    const permissions = state.metadata?.permissions
    try {
      if (!permissions?.[action]) { throw new Error(messages.denied) }
      state.error = ''
      // 静态/动态过滤也要进**新增**体：左树选中的字典类型不是「用户在这一行里填的」，
      // 而是这一页的上下文，新增时它必须落到库里（否则字典项变成没有归属的行）。
      // 行自己的值优先 —— 用户能改的字段以表单为准。更新不带这两份条件：
      // 过滤列在新行里不可改，带上反而会把「当前范围」写进别人那一行。
      const cleanForm = writeValuesOf(
        state.metadata,
        action,
        valuesForSaving(cleanRow(row), jsonTextColumns(state.metadata))
      )
      const data = action === 'create'
        ? createBody(state.base, state.scope, cleanForm)
        : cleanForm
      const rowKey = state.metadata.option.rowKey || 'id'
      const id = data[rowKey]
      if (action !== 'create' && (id === undefined || id === null)) { throw new Error(messages.missingId) }
      // 登记里声明了 `option.writePath` 的动作走业务端点（用户/部门/租户的不变量在那边）；
      // 未声明的动作仍走 runtime-crud 的默认写入口。
      const write = writePathOf(state.metadata, action === 'delete' ? 'remove' : action, id)
      if (write !== undefined && typeof service.writeByPath === 'function') {
        await service.writeByPath(write.method, write.path, action === 'delete' ? undefined : data)
      } else if (action === 'delete') {
        await service.remove(code, id)
      } else if (action === 'create') {
        await service.create(code, data)
      } else {
        await service.update(code, data)
      }
      // 旧资源的弹窗由组件卸载收回，不再调用其闭包修改新页面。
      if (revision !== resourceRevision) { return }
      done?.()
      if (action === 'delete' && state.rows.length === 1 && state.page.currentPage > 1) { state.page.currentPage-- }
      await load()
    } catch (error) {
      if (revision === resourceRevision) { fail(error); stopLoading?.() }
    }
  }
  return {
    select, load,
    /**
     * 设置左树选中的**范围**（例如 `{ dictType: 'common_status' }`）。
     *
     * 传 `{}` 表示「不按树过滤」，回到整表视图。切换范围回到第一页，
     * 因为旧页码在新范围里可能根本不存在。
     */
    setBase(scope) {
      state.scope = cleanFilter(scope)
      // 换范围必须先松开「只看这一行」，否则切了类型右表还是上一行。
      state.pick = {}
      state.page.currentPage = 1
      return load()
    },
    /**
     * 页面级动态条件（例如用户页部门树选中的 `{ deptId }`）。
     *
     * 与 `setBase()` 的区别只有一处：它**不进新增体**。`setBase()` 表达
     * 「这一页的数据属于哪个归属」（字典项属于某个字典类型），而部门树筛选
     * 只是「现在看哪些行」—— 新建用户属于哪个部门由表单的 `deptIds` 决定。
     */
    setExtra(filter) {
      state.extra = cleanFilter(filter)
      state.pick = {}
      state.page.currentPage = 1
      return load()
    },
    /**
     * 只把右表缩到某一行（左树搜索命中了某个子项）。
     *
     * 传 `{}` 表示松开，右表回到当前范围的整页（范围不清）。
     */
    pick(value) {
      state.pick = cleanFilter(value)
      state.page.currentPage = 1
      return load()
    },
    /**
     * 一次到位：换范围 + 只留一行（点左树里搜索命中的子项就是这一下）。
     *
     * 为什么不让调用方连着调 `setBase()` 再 `pick()`：那是**两次**列表请求，
     * 中间那一屏是「该父下的整页」，接着被替换成一行 —— 用户会看到列表闪一下。
     * 这里两件事一次合并进同一个 `page`。
     */
    focus(scope, value) {
      state.scope = cleanFilter(scope)
      state.pick = cleanFilter(value)
      state.page.currentPage = 1
      return load()
    },
    dispose() { resourceRevision++; queryRevision++ },
    save: (row, done, stop) => mutate('create', row, done, stop),
    update: (row, _index, done, stop) => mutate('update', row, done, stop),
    remove: (row, _index, done) => mutate('delete', row, done),
    async search(value, done) {
      const raw = cleanSearch(value)
      state.rawSearch = raw
      state.search = applySearchOperators(raw, state.metadata)
      // 用户主动查询时松开「只看这一行」：否则他输了新条件，右表还是旧的那一行。
      state.pick = {}
      state.page.currentPage = 1
      try { await load() } finally { done?.() }
    },
    reset() { state.search = {}; state.rawSearch = {}; state.pick = {}; state.page.currentPage = 1; return load() },
    sort({ prop, order }) {
      state.sort = order && prop ? { orderBy: prop, orderDirection: order === 'ascending' ? 'asc' : 'desc' } : {}
      state.page.currentPage = 1
      return load()
    },
    current(page) { state.page.currentPage = page; return load() },
    size(size) { state.page.pageSize = size; state.page.currentPage = 1; return load() }
  }
}
