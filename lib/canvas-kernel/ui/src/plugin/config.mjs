import { resolveProperties } from './registry.mjs'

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
    const valid =
      property.kind === 'number'
        ? typeof entry === 'number'
        : property.kind === 'boolean'
          ? typeof entry === 'boolean'
          : property.kind === 'select'
            ? property.options?.some((option) => option.value === entry)
            : typeof entry === 'string'
    if (!valid) throw new Error(`图元属性值不合法：${property.key}`)
  }
  return config
}
