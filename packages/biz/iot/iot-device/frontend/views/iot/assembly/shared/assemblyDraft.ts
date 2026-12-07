import { toRaw } from 'vue'
import { copyIntegerText } from '@zjarlin/json-kit/shared'
import { jsonTokenText } from '../../../../../shared/json-token.ts'
import type { AssemblyConfiguration } from '../../../../../shared/assembly.ts'

/**
 * 深拷贝一份纯 JSON 形状，同时把整数原文旁表搬到新容器。
 *
 * 不能先 `JSON.stringify()` 再解析：旁表按「父容器 → 槽位」记录原文，字符串中转
 * 会换掉每一个容器的身份，19 位整数在重建后只剩舍过的 `number`。这里逐层
 * `toRaw()` 解开 Vue 代理，再对新容器调用 {@link copyIntegerText}。
 *
 * 循环引用返回已创建的副本（与 `structuredClone` 同语义）；`Date` 按原快照的
 * `JSON.parse(JSON.stringify(...))` 口径写成 ISO 文本。
 */
function cloneJson(value: unknown, seen: Map<object, unknown>): unknown {
  // `JSON.rawJSON` 标记本身已是不可变的纯值；Bun 的 `toRaw()` 会在它上面抛
  // `No default value`，必须先认出来再解开响应式代理。
  if (jsonTokenText(value) !== undefined) return value
  const raw = toRaw(value)
  if (raw === null || typeof raw !== 'object') return raw
  const cached = seen.get(raw)
  if (cached !== undefined) return cached
  if (raw instanceof Date) return raw.toISOString()
  const copy: Record<string, unknown> | unknown[] = Array.isArray(raw) ? [] : {}
  seen.set(raw, copy)
  if (Array.isArray(raw)) {
    for (let index = 0; index < raw.length; index += 1) {
      copy[index] = cloneJson(raw[index], seen)
      copyIntegerText(raw, copy as Record<string, unknown>, String(index))
    }
    return copy
  }
  for (const [key, item] of Object.entries(raw)) {
    copy[key] = cloneJson(item, seen)
    copyIntegerText(raw, copy as Record<string, unknown>, key)
  }
  return copy
}

/**
 * 装配草稿的 JSON 快照。
 *
 * 页面会把响应式代理写回嵌套字段，`filter()` 或 `v-model` 得到的新数组里仍带着
 * reactive 元素；`toRaw()` 只解最外层，`structuredClone` 遇到 Proxy 会抛
 * "Failed to execute 'structuredClone': #<Object> could not be cloned"。
 * 统一用快照得到纯数据，口径与 dirty 比较、最终发给后端的序列化一致。
 *
 * 不能退回朴素 `JSON.parse(JSON.stringify(...))`：事件条件值里的 19 位整数
 * （`9007199254740993`）经字符串中转会变成相邻的 double，且旁表已经丢失。
 */
export function snapshotAssembly<T>(value: T): T {
  return cloneJson(value, new Map()) as T
}

/**
 * 保存前的草稿整理：先把启用位写进快照，再清掉空字段。
 *
 * 启用位必须写进快照本身，不能在快照外面展开顶层：
 *
 * ```ts
 * const data = { ...snapshot(configuration.value), enabled }
 * ```
 *
 * 展开会换掉顶层容器的身份，而事件阈值原文的旁表按「父容器 → 槽位」记录。
 * 顶层重建后，`events[].condition.value` 这条路径已经对不上原容器，19 位整数
 * 就退回舍过的值。清空字段只改同一层旁的字符串键，不会移走数字所在的父容器。
 */
export function assemblySaveDraft(
  configuration: AssemblyConfiguration,
  enabled: boolean
): AssemblyConfiguration {
  const data = snapshotAssembly(configuration)
  data.enabled = enabled
  data.modelId = data.modelId || undefined
  data.productId = data.productId || undefined
  data.properties = data.properties.map((property) => ({
    ...property,
    readAddress: property.readAddress?.trim() || undefined,
    writeAddress: property.writeAddress?.trim() || undefined
  }))
  data.actions = data.actions.map((action) => ({
    ...action,
    steps: action.steps.map((step) => ({ ...step, inputKey: step.inputKey?.trim() || undefined }))
  }))
  return data
}
