// 图形模板（对象复用，白皮书 §5.7.9）：把「图元构成相同、只有关联变量不同」的图形对象
// 定义为模板，再以模板为范本创建多个图形对象实例，实例只需指定变量绑定即可复用。
// 修改模板后所有实例自动更新；实例也可局部覆盖以脱离模板。纯计算，不接触 DOM。

/** 变量占位符写作 ${名称}，模板内出现的位置都会被实例的绑定替换。 */
const SLOT_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g

/** 一份图形模板：id、名称、可变槽位声明与以占位符书写的图元构成。 */
export function defineTemplate(input) {
  const slots = normalizeSlots(input?.slots)
  const elements = (input?.elements ?? []).map((element) => ({
    key: requireText(element?.key, '图形元素缺少 key'),
    shape: element.shape || 'rect',
    text: element.text ?? '',
    ...(element.fill !== undefined ? { fill: element.fill } : {}),
    ...(element.stroke !== undefined ? { stroke: element.stroke } : {})
  }))
  return {
    id: requireText(input?.id, '图形模板缺少 id'),
    name: input?.name || input.id,
    slots,
    elements
  }
}

/**
 * 按模板创建图形对象实例。
 * @param bindings 每个槽位到具体变量/字面量的绑定；未声明的槽位被拒绝，声明但缺绑定也报错。
 */
export function instantiate(template, bindings, options = {}) {
  const slotNames = template.slots.map((slot) => slot.name)
  const supplied = bindings ?? {}
  const unknown = Object.keys(supplied).filter((key) => !slotNames.includes(key))
  if (unknown.length > 0) throw new Error(`未声明的模板槽位：${unknown.sort().join(', ')}`)
  const missing = slotNames.filter((name) => supplied[name] === undefined)
  if (missing.length > 0) throw new Error(`缺少模板槽位绑定：${missing.join(', ')}`)
  return {
    id: options.id || `${template.id}:${options.name || 'instance'}`,
    templateId: template.id,
    name: options.name || template.name,
    templateVersion: template.version ?? 1,
    overrides: {},
    bindings: { ...supplied }
  }
}

/** 把模板图元代入实例绑定，得到可直接渲染的图元列表；replace 只替换已知槽位。 */
export function renderElements(template, instance) {
  return template.elements.map((element) => ({
    key: element.key,
    shape: element.shape,
    text: resolveText(element.text, instance.bindings),
    ...(element.fill !== undefined ? { fill: resolveText(element.fill, instance.bindings) } : {}),
    ...(element.stroke !== undefined ? { stroke: resolveText(element.stroke, instance.bindings) } : {})
  }))
}

/**
 * 模板更新后重算实例：实例未覆盖的字段取模板最新值，覆盖字段保持实例自己的值。
 * 这正是「修改模板即可使所有已创建的图形对象自动更新」的落地方式。
 */
export function resolve(template, instance) {
  const overrides = instance.overrides ?? {}
  return {
    id: instance.id,
    templateId: instance.templateId,
    name: overrides.name ?? instance.name,
    templateVersion: template.version ?? 1,
    stale: (instance.templateVersion ?? 1) !== (template.version ?? 1),
    elements: renderElements(template, instance).map((element) => {
      const patch = overrides.elements?.[element.key]
      return patch ? { ...element, ...patch } : element
    })
  }
}

/** 批量重算：模板一次变更即可刷新所有引用它的实例。 */
export function resolveAll(templates, instances) {
  const byId = new Map(templates.map((template) => [template.id, template]))
  return (instances ?? []).map((instance) => {
    const template = byId.get(instance.templateId)
    if (!template) throw new Error(`实例引用的图形模板不存在：${instance.templateId}`)
    return resolve(template, instance)
  })
}

/** 模板升版：调用方在修改模板后升版，便于界面提示实例已刷新。 */
export function bumpTemplate(template, patch = {}) {
  return { ...template, ...patch, version: (template.version ?? 1) + 1 }
}

/** 局部覆盖实例字段：脱离模板默认值，但不脱离模板结构。 */
export function overrideInstance(instance, patch = {}) {
  return {
    ...instance,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    overrides: {
      ...(instance.overrides ?? {}),
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.elements !== undefined
        ? { elements: { ...(instance.overrides?.elements ?? {}), ...patch.elements } }
        : {})
    }
  }
}

function resolveText(value, bindings) {
  if (typeof value !== 'string') return value
  return value.replace(SLOT_PATTERN, (match, name) => {
    if (!(name in bindings)) throw new Error(`图元引用了未绑定的模板槽位：${name}`)
    const bound = bindings[name]
    return bound === null || bound === undefined ? '' : String(bound)
  })
}

function normalizeSlots(slots) {
  return (slots ?? []).map((slot) => {
    if (typeof slot === 'string') return { name: requireSlotName(slot), label: slot }
    return { name: requireSlotName(slot?.name), label: slot?.label || slot?.name }
  })
}

function requireSlotName(name) {
  const value = String(name ?? '').trim()
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error(`非法模板槽位名：${name}`)
  return value
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
