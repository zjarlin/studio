import type { EntryChange, EntryShape } from '@zjarlin/plugin-loader/shared'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function entryShapeOf(value: unknown, field: string): EntryShape {
  if (!isRecord(value) || typeof value.name !== 'string' || value.name.length === 0) {
    throw new Error(`${field}.name 必须是非空字符串`)
  }
  const result: EntryShape = {
    name: value.name,
    ...(Object.prototype.hasOwnProperty.call(value, 'config') ? { config: value.config } : {}),
    ...(Object.prototype.hasOwnProperty.call(value, 'enabled') ? { enabled: booleanValueOf(value.enabled, field) } : {}),
    ...(Object.prototype.hasOwnProperty.call(value, 'sort') ? { sort: Number(value.sort) } : {}),
  }
  if (result.sort !== undefined && !Number.isFinite(result.sort)) {
    throw new Error(`${field}.sort 必须是有限数字`)
  }
  return result
}

function booleanValueOf(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${field}.enabled 必须是布尔值`)
  }
  return value
}

/** 把 HTTP JSON 收窄成后端持久化端口接受的 EntryChange。 */
export function pluginRegistryChangeOf(value: unknown): EntryChange {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) {
    throw new Error('插件条目的 id 必须是非空字符串')
  }
  const result: EntryChange = {
    id: value.id,
    ...(typeof value.group === 'string' ? { group: value.group } : {}),
    ...(typeof value.from === 'string' ? { from: value.from } : {}),
    ...(Object.prototype.hasOwnProperty.call(value, 'legacy')
      ? { legacy: entryShapeOf(value.legacy, 'legacy') }
      : {}),
    ...(Object.prototype.hasOwnProperty.call(value, 'options')
      ? { options: entryShapeOf(value.options, 'options') }
      : {}),
  }
  return result
}

/** 删除请求的 id。 */
export function pluginRegistryIdOf(value: unknown): string {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) {
    throw new Error('插件条目的 id 必须是非空字符串')
  }
  return value.id
}
