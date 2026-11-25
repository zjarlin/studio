const forbidden = new Set(['__proto__', 'constructor', 'prototype'])
const name = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(value) && !forbidden.has(value)
const identity = (value) => typeof value === 'string' && value.length > 0 && value.length <= 100 && !/[\u0000-\u001f]/.test(value)

/** 业务资源与设备历史是只读数据源；图纸保存引用，不保存接口地址和凭据。 */
export function normalizeDataSource(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error('invalidBinding') }
  if (value.kind === 'resource') {
    if (Object.keys(value).some((key) => !['kind', 'code', 'mode', 'field', 'recordId'].includes(key))) { throw new Error('invalidBinding') }
    if (!name(value.code) || !['field', 'rows', 'count'].includes(value.mode)) { throw new Error('invalidBinding') }
    if (value.mode === 'field' && (!name(value.field) || !identity(value.recordId))) { throw new Error('invalidBinding') }
    return {
      kind: 'resource', code: value.code, mode: value.mode,
      ...(value.mode === 'field' ? { field: value.field, recordId: value.recordId } : {})
    }
  }
  if (value.kind === 'history') {
    if (Object.keys(value).some((key) => !['kind', 'deviceId', 'key', 'windowMillis', 'limit'].includes(key))) { throw new Error('invalidBinding') }
    if (!identity(value.deviceId) || !identity(value.key) || !Number.isInteger(value.windowMillis) ||
        value.windowMillis < 60000 || value.windowMillis > 2678400000 ||
        !Number.isInteger(value.limit) || value.limit < 1 || value.limit > 100) { throw new Error('invalidBinding') }
    return { kind: 'history', deviceId: value.deviceId, key: value.key, windowMillis: value.windowMillis, limit: value.limit }
  }
  throw new Error('invalidBinding')
}

/** 字段目录沿用 Avue 元数据；主表与分组字段共享同一套中文标签。 */
export function resourceFields(metadata) {
  const columns = [...(metadata?.option?.column ?? []), ...(metadata?.option?.group ?? []).flatMap((group) => group.column ?? [])]
  return [...new Map(columns.filter((field) => name(field.prop)).map((field) => [field.prop, {
    key: field.prop, label: String(field.label ?? field.prop)
  }])).values()]
}

/**
 * 同一轮刷新复用请求；失败只影响引用它的图元，不保留上次成功值冒充新值。
 *
 * `ports` 是取数端口（元数据 / 资源页 / 设备历史页）：URL 拼接与传输层属于实现方，
 * 这里只声明「要哪几块数据」。端口实现见 `@scada-runtime/di`。
 */
export async function fetchDataBindings(bindings, ports, now = Date.now()) {
  const pending = new Map()
  const once = (key, load) => {
    if (!pending.has(key)) { pending.set(key, load()) }
    return pending.get(key)
  }
  const metadataOf = (code) => once(`metadata:${code}`, () => ports.resourceMetadata(code))
  const pageOf = (code, params) => once(`page:${code}:${JSON.stringify(params)}`, () => ports.resourcePage(code, params))
  const historyOf = (params) => once(`history:${JSON.stringify(params)}`, () => ports.deviceHistoryPage(params))
  return Object.fromEntries(await Promise.all(Object.entries(bindings).map(async ([id, raw]) => {
    try {
      const source = normalizeDataSource(raw)
      if (source.kind === 'history') {
        const result = await historyOf({
          id: source.deviceId, propertyKey: source.key, from: new Date(now - source.windowMillis).toISOString(),
          to: new Date(now).toISOString(), pageNo: 1, pageSize: source.limit
        })
        if (!Array.isArray(result?.list)) { throw new Error('invalidHistoryResponse') }
        const rows = result.list.map((entry) => ({
          timestamp: entry.sample?.sourceTimeMillis ?? Date.parse(entry.sampledAt),
          value: entry.sample?.value ?? null, quality: String(entry.sample?.quality ?? 'unknown'),
          sampledAt: entry.sampledAt
        })).sort((a, b) => a.timestamp - b.timestamp)
        // 坏质量与非数值保留在明细中，曲线跳过无效值，不能画成零值或正常值。
        const value = rows.map((row) => ({ x: row.timestamp, y:
          ['good', 'ok', 'normal'].includes(row.quality.toLowerCase()) && typeof row.value === 'number' ? row.value : undefined }))
        return [id, { value, sampledAt: now, variables: { rows, total: result.total } }]
      }
      const metadata = await metadataOf(source.code)
      if (metadata?.permissions?.read !== true) { throw new Error('dataBindingDenied') }
      const primaryKey = metadata.option?.rowKey || 'id'
      if (!name(primaryKey)) { throw new Error('invalidResourceMetadata') }
      if (source.mode === 'field' && !resourceFields(metadata).some((field) => field.key === source.field)) {
        throw new Error('dataBindingFieldMissing')
      }
      const result = await pageOf(source.code, {
        pageNo: 1, pageSize: source.mode === 'field' ? 1 : 100,
        ...(source.mode === 'field' ? { [primaryKey]: source.recordId } : {})
      })
      if (!Array.isArray(result?.list)) { throw new Error('invalidResourceResponse') }
      const value = { field: () => result.list[0]?.[source.field], rows: () => result.list, count: () => result.total }[source.mode]()
      return [id, { value, sampledAt: now, variables: { rows: result.list, total: result.total, columns: resourceFields(metadata) } }]
    } catch (cause) {
      return [id, { value: undefined, sampledAt: now, error: cause instanceof Error ? cause.message : String(cause) }]
    }
  })))
}
