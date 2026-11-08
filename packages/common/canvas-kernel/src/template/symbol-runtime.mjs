// 模板图元的运行态解析：数据库里的图元保存「模板源码 + 参数默认值」，
// 画布上的每个节点用节点 config 覆盖参数后再求值，因此同一份图元拖两次可以有不同外观。
// 纯函数：不读 DOM、不写文档；求值失败时退回已保存的静态 parts，绝不让画布整块报错。

import { compileSymbolTemplate, renderSymbolParts } from './symbol-template.mjs'

/** 参数 + 节点配置 → 模板作用域；节点没写的参数用图元默认值。 */
export function templateScope(symbol, config) {
  const scope = {}
  for (const parameter of symbol?.template?.parameters ?? []) {
    if (parameter?.name) scope[parameter.name] = parameter.value
  }
  for (const [key, value] of Object.entries(config ?? {})) {
    if (value !== undefined) scope[key] = value
  }
  return scope
}

/**
 * 运行期只读字段：模板可以直接用 value / state / label，不必先把读数复制成参数。
 * 这些名字由内核保留；参数表里同名项会被运行期值覆盖，避免出现两份真相。
 */
export const RUNTIME_SCOPE_KEYS = ['value', 'quality', 'state', 'label', 'fillFraction']

/**
 * 模板 → 该节点应显示的 parts。没有模板的图元直接返回静态 parts；
 * 模板求值失败（历史数据、参数类型不对）时同样退回静态 parts，并标记 failed 供宿主提示。
 */
export function resolveSymbolParts(symbol, config, runtime) {
  const source = symbol?.template?.source
  if (typeof source !== 'string' || !source.trim()) {
    return { parts: symbol?.parts ?? [], failed: false }
  }
  const scope = templateScope(symbol, config)
  for (const key of RUNTIME_SCOPE_KEYS) {
    const value = runtime?.[key]
    if (value !== undefined) scope[key] = value
  }
  try {
    const parts = renderSymbolParts(compileSymbolTemplate(source), scope)
    return parts.length ? { parts, failed: false } : { parts: symbol?.parts ?? [], failed: true }
  } catch {
    return { parts: symbol?.parts ?? [], failed: true }
  }
}

/**
 * 模板变量 → 画布属性面板的 schema。模板里写 `{{ label }}` 就自动得到「标题」输入框，
 * 不需要另写一份 props 声明，也不存在第二套参数定义。
 */
export function templateProperties(symbol) {
  return (symbol?.template?.parameters ?? [])
    .filter((parameter) => typeof parameter?.name === 'string' && parameter.name)
    .map((parameter) => {
      const kind =
        parameter.type === 'boolean' ? 'boolean' : parameter.type === 'string' ? 'text' : 'number'
      return {
        key: parameter.name,
        label: parameter.name,
        kind,
        default: parameter.value
      }
    })
}
