/** 清除 Avue 在主表与动态子表注入的内部字段，不修改表单引用。 */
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

function cleanSearch(value) {
  const row = cleanRow(value)
  if (!row || typeof row !== 'object' || Array.isArray(row)) return {}
  return Object.fromEntries(Object.entries(row).filter(([, entry]) =>
    entry !== undefined && entry !== null && entry !== ''))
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

export const initialState = () => ({
  code: '', metadata: null, rows: [], loading: false, error: '',
  page: { currentPage: 1, pageSize: 10, total: 0 }, search: {}, sort: {}
})

/**
 * 一次接好所有 Avue 事件，资源与请求代数共同防止旧响应覆盖新页面。
 *
 * `service` 是 `RuntimeCrudService` 契约（shared 里的抽象类）：控制器只知道
 * 「对哪个资源取元数据/取一页/增删改」，端点与传输形态由 backend 实现决定。
 * 这样控制器既能在应用里跑（HTTP 实现），也能在源码图元沙箱里跑（固定端点实现）。
 */
export function createController(service, state, messages) {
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
        ...cleanRow(state.search), ...state.sort, pageNo: state.page.currentPage, pageSize: state.page.pageSize
      })
      if (resource !== resourceRevision || query !== queryRevision) { return }
      state.rows = result.list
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
    if (!code) { return }
    try {
      const metadata = await service.metadata(code)
      if (revision !== resourceRevision) { return }
      if (metadata.code !== code || !metadata.option || !metadata.permissions) { throw new Error(messages.invalid) }
      state.metadata = metadata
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
      const data = cleanRow(row)
      const rowKey = state.metadata.option.rowKey || 'id'
      const id = data[rowKey]
      if (action !== 'create' && (id === undefined || id === null)) { throw new Error(messages.missingId) }
      if (action === 'delete') {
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
    dispose() { resourceRevision++; queryRevision++ },
    save: (row, done, stop) => mutate('create', row, done, stop),
    update: (row, _index, done, stop) => mutate('update', row, done, stop),
    remove: (row, _index, done) => mutate('delete', row, done),
    async search(value, done) {
      state.search = cleanSearch(value)
      state.page.currentPage = 1
      try { await load() } finally { done?.() }
    },
    reset() { state.search = {}; state.page.currentPage = 1; return load() },
    sort({ prop, order }) {
      state.sort = order && prop ? { orderBy: prop, orderDirection: order === 'ascending' ? 'asc' : 'desc' } : {}
      state.page.currentPage = 1
      return load()
    },
    current(page) { state.page.currentPage = page; return load() },
    size(size) { state.page.pageSize = size; state.page.currentPage = 1; return load() }
  }
}
