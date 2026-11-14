import { babelParse, parse, walk } from 'vue/compiler-sfc'

// 多文件图元的「组件参数」契约（props schema）。
//
// 契约的唯一事实源就是作者写的那份 SFC：`defineProps<{...}>()` +
// `withDefaults(..., {...})`。运行时只有 iframe 里的编译产物知道它
// （`component.props`），存档里没有第二份声明，因此属性面板读不到字段——
// 这里在宿主侧把同一份源码解析成字段表，让「元素属性」浮动框能直接配置，
// 而不是让用户去背 JSON。
//
// 解析是只读的、不执行作者代码；解析不了（引用外部类型、复杂泛型、语法错误）
// 就退回空表，面板继续用 JSON 兜底，绝不因为契约缺失而挡住保存。

const SIMPLE_TYPES = {
  TSStringKeyword: 'string',
  TSNumberKeyword: 'number',
  TSBooleanKeyword: 'boolean'
}

/** 图元 html 定义 → 入口 SFC 源码；单文件 Vue 与多文件源码包各一条通路。 */
function entrySource(html) {
  const sourcePackage = html?.sourcePackage
  if (sourcePackage && Array.isArray(sourcePackage.files)) {
    const entry = sourcePackage.files.find((file) => file?.path === sourcePackage.entry)
    return entry ? { source: String(entry.content ?? ''), file: String(entry.path) } : undefined
  }
  if (typeof html?.vueSource === 'string' && html.vueSource.trim()) {
    return { source: html.vueSource, file: 'Main.vue' }
  }
  return undefined
}

/** `null` 也是「这个节点没有契约」的合法结论，调用方不需要区分 undefined。 */
export function sourceComponentProps(html) {
  const entry = entrySource(html)
  if (!entry) return []
  try {
    return propsOfSfc(entry.source, entry.file)
  } catch {
    return []
  }
}

/**
 * SFC 源码 → 字段表 `[{ name, type, required, default? }]`。
 * `type` 只保留面板能安全渲染的标量：字符串、数字、布尔；
 * 其余（对象、数组、联合、外部类型）记作 `unknown`，只走 JSON 编辑。
 */
export function propsOfSfc(source, file = 'Main.vue') {
  if (typeof source !== 'string' || !source.trim()) return []
  let descriptor
  try {
    descriptor = parse(source, { filename: file })
  } catch {
    return []
  }
  if (descriptor.errors?.length) return []
  const block = descriptor.descriptor.scriptSetup ?? descriptor.descriptor.script
  if (!block || typeof block.content !== 'string' || !block.content.trim()) return []
  let ast
  try {
    // 语法错误的源码在这里抛（babel 的异常不是诊断对象），按「没有契约」处理：
    // 面板回退 JSON，保存流程不能被属性面板的解析失败挡住。
    ast = babelParse(block.content, { sourceType: 'module', plugins: ['typescript'] })
  } catch {
    return []
  }
  const types = new Map()
  let propsCall
  let defaults
  walk(ast, {
    enter(node) {
      if (node.type === 'TSInterfaceDeclaration' && node.id?.name) {
        types.set(node.id.name, Array.isArray(node.body?.body) ? node.body.body : [])
        return
      }
      if (node.type === 'TSTypeAliasDeclaration' && node.id?.name && node.typeAnnotation?.type === 'TSTypeLiteral') {
        types.set(node.id.name, Array.isArray(node.typeAnnotation.members) ? node.typeAnnotation.members : [])
        return
      }
      if (node.type !== 'CallExpression' || node.callee?.type !== 'Identifier') return
      if (node.callee.name === 'withDefaults') {
        const [first, second] = node.arguments ?? []
        if (first?.type === 'CallExpression' && first.callee?.name === 'defineProps' && !propsCall) {
          propsCall = first
        }
        if (second?.type === 'ObjectExpression') {
          defaults = literalDefaults(second)
        }
        return
      }
      if (node.callee.name === 'defineProps' && !propsCall) {
        propsCall = node
      }
    }
  })
  if (!propsCall) return []
  const typeNode = propsCall.typeParameters?.params?.[0]
  const members =
    typeNode?.type === 'TSTypeLiteral'
      ? typeNode.members ?? []
      : typeNode?.type === 'TSTypeReference'
        ? types.get(typeNode.typeName?.name) ?? []
        : []
  const fields = []
  for (const member of members) {
    if (member?.type !== 'TSPropertySignature') continue
    const name = propertyName(member.key)
    if (!name || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) continue
    if (fields.some((field) => field.name === name)) continue
    const annotation = member.typeAnnotation?.typeAnnotation
    const type = SIMPLE_TYPES[annotation?.type] ?? 'unknown'
    const fallback = defaults?.get(name)
    fields.push({
      name,
      type,
      // 与 component-runtime 的必填判据一致：只有「非可选且没默认值」才算必填。
      required: !member.optional && fallback === undefined,
      ...(fallback !== undefined ? { default: fallback } : {})
    })
  }
  return fields
}

function propertyName(key) {
  if (!key) return undefined
  if (key.type === 'Identifier') return key.name
  if (key.type === 'StringLiteral') return key.value
  return undefined
}

/** `withDefaults` 的第二个实参：只取字面量默认值，表达式默认值交给运行时。 */
function literalDefaults(objectExpression) {
  const map = new Map()
  for (const property of objectExpression.properties ?? []) {
    if (property?.type !== 'ObjectProperty') continue
    const name = propertyName(property.key)
    const value = literalValue(property.value)
    if (name && value !== undefined) map.set(name, value)
  }
  return map
}

function literalValue(node) {
  if (!node) return undefined
  if (node.type === 'StringLiteral') return node.value
  if (node.type === 'NumericLiteral') return node.value
  if (node.type === 'BooleanLiteral') return node.value
  if (node.type === 'NullLiteral') return null
  if (node.type === 'TemplateLiteral' && !node.expressions?.length) {
    return node.quasis?.[0]?.value?.cooked ?? undefined
  }
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument?.type === 'NumericLiteral') {
    return -node.argument.value
  }
  return undefined
}
