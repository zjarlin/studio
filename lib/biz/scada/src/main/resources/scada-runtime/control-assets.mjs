import { FBD_BLOCKS, defineBlock, validateFbd, validateSfc, parseSource } from './control-logic.mjs'

const identifier = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value)
const object = (value) => value && typeof value === 'object' && !Array.isArray(value)
const list = (value, maximum, label) => {
  if (!Array.isArray(value) || value.length > maximum) throw new Error(`${label}必须为列表，最多 ${maximum} 项`)
  return value
}
const fields = (value, allowed, label) => {
  if (!object(value) || Object.keys(value).some((key) => !allowed.includes(key))) throw new Error(`${label}含不支持的字段`)
}

/** 自定义块只接受限幅声明，在当前文档目录中重建，不执行存储内容中的代码。 */
export function controlBlockRegistry(definitions = []) {
  const registry = Object.assign(Object.create(null), Object.fromEntries(Object.entries(FBD_BLOCKS).filter(([, block]) => !block.custom)))
  for (const item of list(definitions, 64, '自定义块')) {
    fields(item, ['name', 'inputs', 'outputs', 'algorithm'], '自定义块')
    if (!identifier(item.name) || item.algorithm !== 'CLAMP') throw new Error('自定义块仅支持 CLAMP 限幅声明')
    const inputs = list(item.inputs, 3, '输入引脚')
    const outputs = list(item.outputs, 1, '输出引脚')
    if (!inputs.length || outputs.length !== 1 || !inputs.concat(outputs).every(identifier) || new Set(inputs).size !== inputs.length) throw new Error('自定义块引脚不合法')
    defineBlock(item.name, {
      label: `自定义 ${item.name}`, inputs, outputs,
      body: (args) => {
        const values = inputs.map((pin) => Number(args[pin]))
        if (inputs.some((pin) => args[pin] == null) || !values.every(Number.isFinite)) return { [outputs[0]]: null }
        let value = values[0]
        if (inputs[1]) value = Math.max(values[1], value)
        if (inputs[2]) value = Math.min(values[2], value)
        return { [outputs[0]]: value }
      }
    }, registry)
  }
  return registry
}

/** FBD/SFC 以同一租户资产保存；输入可绑定租户变量，常量用于本地试算，不构成设备写入授权。 */
export function validateControlDocument(content) {
  fields(content, ['version', 'fbd', 'sfc', 'customBlocks'], '控制逻辑')
  if (content.version !== 1) throw new Error('控制逻辑版本应为 1')
  const registry = controlBlockRegistry(content.customBlocks ?? [])
  for (const section of [content.fbd, content.sfc]) {
    fields(section, section === content.fbd ? ['tags', 'blocks'] : ['tags', 'steps', 'transitions'], '逻辑图')
    const tags = list(section.tags, 1000, '输入变量')
    for (const tag of tags) {
      fields(tag, ['key', 'value', 'variableId'], '输入变量')
      if (tag.variableId != null && (typeof tag.variableId !== 'string' || !tag.variableId.length || tag.variableId.length > 80)) throw new Error('租户变量绑定需有效的稳定身份')
    }
    if (tags.some((tag) => !object(tag) || !identifier(tag.key) || typeof tag.value !== 'string' || tag.value.length > 16384) || new Set(tags.map((tag) => tag.key)).size !== tags.length) throw new Error('输入变量需有效、不重名的标识与文本值')
  }
  const blocks = list(content.fbd.blocks, 1000, '功能块')
  for (const block of blocks) {
    fields(block, ['id', 'type', 'inputs'], '功能块')
    if (!identifier(block.id) || !Object.hasOwn(registry, block.type) || !object(block.inputs) || Object.values(block.inputs).some((value) => typeof value !== 'string' || value.length > 16384 || !parseSource(value))) throw new Error('功能块或引脚来源不合法')
  }
  const steps = list(content.sfc.steps, 1000, '顺序步')
  for (const step of steps) {
    fields(step, ['id', 'name', 'type', 'timeoutMillis', 'actions'], '顺序步')
    if (!identifier(step.id) || (step.name != null && (typeof step.name !== 'string' || step.name.length > 80)) || (step.timeoutMillis != null && (!Number.isFinite(step.timeoutMillis) || step.timeoutMillis < 0 || step.timeoutMillis > 86400000))) throw new Error('顺序步不合法')
    if (step.actions != null && (!Array.isArray(step.actions) || step.actions.length)) throw new Error('当前控制逻辑资产不支持持久化外部动作')
  }
  const transitions = list(content.sfc.transitions, 2000, '转换')
  for (const item of transitions) {
    fields(item, ['id', 'from', 'to', 'condition', 'branchId', 'branchType', 'priority'], '转换')
    if (!identifier(item.id) || typeof item.condition !== 'string' || item.condition.length > 16384 || (item.branchType && !['SELECT', 'PARALLEL'].includes(item.branchType)) || (item.priority != null && (!Number.isFinite(item.priority) || item.priority < 0))) throw new Error('转换不合法')
  }
  if (new Set(transitions.map((item) => item.id)).size !== transitions.length) throw new Error('转换标识不能重复')
  const errors = [...validateFbd(content.fbd, registry), ...validateSfc(content.sfc)]
  if (errors.length) throw new Error(errors.join('；'))
  return true
}

/** 未指定图类型时取整个资产的依赖；运行时只取当前逻辑图。 */
export function controlVariableIds(content, mode) {
  const sections = mode == null ? [content.fbd, content.sfc] : [content[mode]]
  if (sections.some((section) => !section)) throw new Error('控制逻辑图类型不合法')
  return [...new Set(sections.flatMap((section) => section.tags ?? []).map((tag) => tag.variableId).filter(Boolean))]
}
