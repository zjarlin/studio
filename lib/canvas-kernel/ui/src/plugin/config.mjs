import { resolveProperties } from './registry.mjs'

/** 列表配置项上限：与属性面板的增删范围保持一致，防止图纸被写出非预期体量。 */
const MAX_LIST_ITEMS = 50

/** 配置只保存有界 JSON 数据；组件、函数与脚本由已注册插件提供。 */
export function normalizeSymbolConfig(code, value) {
  if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))) {
    throw new Error('图元配置必须是 JSON 对象')
  }
  let count = 0
  function json(item, depth) {
    if (++count > 2000 || depth > 16) throw new Error('图元配置过大')
    if (item === null || typeof item === 'boolean') return item
    if (typeof item === 'number' && Number.isFinite(item)) return item
    if (typeof item === 'string' && item.length <= 10000) return item
    if (Array.isArray(item)) return item.map((entry) => json(entry, depth + 1))
    if (item && typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype) {
      return Object.fromEntries(
        Object.entries(item).map(([key, entry]) => {
          if (['__proto__', 'constructor', 'prototype'].includes(key))
            throw new Error('图元配置字段不合法')
          return [key, json(entry, depth + 1)]
        })
      )
    }
    throw new Error('图元配置必须是 JSON 数据')
  }
  const config = json(value ?? {}, 0)
  for (const property of resolveProperties(code)) {
    if (config[property.key] === undefined && property.default !== undefined) {
      config[property.key] = json(property.default, 0)
    }
    const entry = config[property.key]
    if (entry === undefined) continue
    // 统一走属性定义归一化：列表项按 itemSchema 裁剪，标量按类型校验。
    config[property.key] = normalizePropertyValue(property, entry)
  }
  return config
}

/** 深拷贝 JSON 值：默认值可能被多个配置项共享，必须按值复制，避免互相污染。 */
function cloneJson(item) {
  if (Array.isArray(item)) {
    return item.map(cloneJson)
  }
  if (item && typeof item === 'object') {
    return Object.fromEntries(Object.entries(item).map(([key, value]) => [key, cloneJson(value)]))
  }
  return item
}

/** 列表属性允许的项数上限：属性可收紧，但不超过全局上限。 */
export function resolveListLimit(property) {
  const declared = Number(property?.maxItems)
  return Number.isFinite(declared) && declared > 0
    ? Math.min(Math.trunc(declared), MAX_LIST_ITEMS)
    : MAX_LIST_ITEMS
}

/**
 * 按 itemSchema 归一化单个列表项：只保留项定义里的字段，未配置的补默认值。
 * 未知字段直接丢弃，避免属性面板写进图纸的数据越出契约。
 */
export function normalizeListItem(property, item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`图元属性值不合法：${property.key}`)
  }
  const normalized = {}
  for (const field of property.itemSchema ?? []) {
    const raw = item[field.key]
    if (raw === undefined) {
      if (field.default !== undefined) normalized[field.key] = cloneJson(field.default)
      continue
    }
    normalized[field.key] = normalizePropertyValue(field, raw)
  }
  return normalized
}

/** 校验单个属性值：list 递归到项定义，其余按标量规则。 */
export function normalizePropertyValue(property, entry) {
  if (property.kind === 'list') {
    if (!Array.isArray(entry)) {
      throw new Error(`图元属性值不合法：${property.key}`)
    }
    const limit = resolveListLimit(property)
    if (entry.length > limit) {
      throw new Error(`图元属性项数超过上限 ${limit}：${property.key}`)
    }
    return entry.map((item) => normalizeListItem(property, item))
  }
  // 标识字段：字符串与数字都接受（接口返回的 id 常是数字），统一按字符串落盘。
  if (property.kind === 'id') {
    if (typeof entry === 'string') {
      return entry
    }
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      return String(entry)
    }
    throw new Error(`图元属性值不合法：${property.key}`)
  }
  const valid =
    property.kind === 'number'
      ? typeof entry === 'number'
      : property.kind === 'boolean'
        ? typeof entry === 'boolean'
        : property.kind === 'select'
          ? property.options?.some((option) => option.value === entry)
          : typeof entry === 'string'
  if (!valid) throw new Error(`图元属性值不合法：${property.key}`)
  return entry
}
