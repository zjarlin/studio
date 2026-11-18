// 编译期把 `v-hasPermi` / `v-hasRole` 降级成 `v-if`。
//
// 为什么必须放在编译期：Vue 的运行时指令拿不到「是否创建组件」的决定权。
// - `mountElement` 先 `mountChildren()`（子组件已经 setup + mounted）再调 `beforeMount`；
// - `mountComponent` 先 `setupComponent()`（`setup()` 已执行）再跑 vnode 上的指令钩子。
// 所以运行期指令最多只能 `display: none`，被隐藏的组件照样挂载、`onMounted` 照样发请求。
// 降级成 `v-if` 后条件为假时组件根本不会被创建，接口自然不会调用。
//
// 改写发生在 ROOT 节点的一次性遍历里：ROOT 的 nodeTransform 早于所有子节点，
// 此时 `v-if` 还没有被结构化指令 transform 处理，读到的是模板里原样的指令。

import type { CompilerOptions } from 'vue/compiler-sfc'

/** 与 element-picker 同款：只借用 `nodeTransforms` 的元素类型，不新增编译期依赖。 */
type NodeTransforms = NonNullable<CompilerOptions['nodeTransforms']>
export type TemplateNodeTransform = NodeTransforms[number]

interface Loc {
  start: { line: number; column: number }
}

/** 模板 AST 里只声明本模块会读写的字段（结构视图，不依赖 @vue/compiler-core）。 */
interface TemplateExpression {
  type: 4
  content: string
  isStatic: boolean
  constType: number
  loc?: Loc
}

interface TemplateDirective {
  type: 7
  name: string
  rawName?: string
  exp?: TemplateExpression | null
  modifiers?: unknown[]
  loc?: Loc
}

interface TemplateNode {
  type: number
  tag?: string
  /** 1 = 元素 / 2 = `<slot>` / 3 = `<template>` 片段（带 v-if/v-for/v-slot 时由 parser 标出）。 */
  tagType?: number
  props?: Array<TemplateDirective | { type: number }>
  children?: TemplateNode[]
  branches?: TemplateNode[][]
  loc?: Loc
}

/** 指令名 → 编译后调用的全局方法名（`app.config.globalProperties` 上必须存在）。 */
export const PERMISSION_DIRECTIVES: Readonly<Record<string, string>> = {
  hasPermi: '$hasPermi',
  hasRole: '$hasRole'
}

export interface DemotePermissionDirectivesOptions {
  /** 指令名 → 全局方法名；默认 `{ hasPermi: '$hasPermi', hasRole: '$hasRole' }`。 */
  directives?: Readonly<Record<string, string>>
  /** 是否对每条被改写的指令打印一条提示（用于清点存量调用点）；默认 false，dev server 里建议打开。 */
  warn?: boolean
  /** 提示输出；默认 `console.warn`。 */
  onWarn?: (message: string) => void
}

const ELEMENT = 1
/** `<template>` 作为「不渲染的片段容器」的 tagType。 */
const TAG_TYPE_TEMPLATE = 3
const ROOT = 0
const DIRECTIVE = 7

/** 新建表达式节点：不能复用/改写旧节点，旧节点带着 parse 阶段的 ast，改 content 会得到 `_ctx.(ok)` 这类坏代码。 */
const expression = (content: string, loc?: Loc): TemplateExpression => ({
  type: 4,
  content,
  isStatic: false,
  constType: 0,
  ...(loc === undefined ? {} : { loc })
})

const directiveOf = (
  props: Array<TemplateDirective | { type: number }>,
  name: string
): TemplateDirective | undefined =>
  props.find(
    (prop) => prop.type === DIRECTIVE && (prop as TemplateDirective).name === name
  ) as TemplateDirective | undefined

const isPermissionDirective = (
  prop: TemplateDirective | { type: number },
  names: Readonly<Record<string, string>>
) => prop.type === DIRECTIVE && (prop as TemplateDirective).name in names

/**
 * 把模板里的权限指令改写成 `v-if`。
 *
 * 语义与运行期指令一致（`checkPermi` / `checkRole`，演示模式放行），区别只在
 * 判定时机：`v-if` 为假时组件不会被创建，不会执行 `setup()`、不会发请求。
 *
 * 与已有分支的合并规则：
 * - 已有 `v-if` / `v-else-if` → 条件相与，保持原有分支关系；
 * - 已有 `v-else` → 升级为 `v-else-if`，条件就是权限条件；
 * - 都没有 → 新增 `v-if`。
 *
 * 多个权限指令写在同一元素上时按「与」合并。
 */
export function demotePermissionDirectives(
  options: DemotePermissionDirectivesOptions = {}
): TemplateNodeTransform {
  const names = options.directives ?? PERMISSION_DIRECTIVES
  const warn = options.warn ?? false
  const onWarn = options.onWarn ?? ((message: string) => console.warn(message))

  return ((node: TemplateNode, context: { filename?: string }) => {
    if (node.type !== ROOT) return
    const filename = context.filename ?? '<template>'

    const walk = (current: TemplateNode): void => {
      if (current.type === ELEMENT) {
        demote(current, filename, names, warn, onWarn)
      }
      for (const child of current.children ?? []) walk(child)
      for (const branch of current.branches ?? []) for (const child of branch) walk(child)
    }

    walk(node)
  }) as unknown as TemplateNodeTransform
}

function demote(
  node: TemplateNode,
  filename: string,
  names: Readonly<Record<string, string>>,
  warn: boolean,
  onWarn: (message: string) => void
): void {
  const props = node.props
  if (props === undefined) return

  const permissionProps = props.filter((prop) => isPermissionDirective(prop, names))
  if (permissionProps.length === 0) return

  const conditions: string[] = []
  for (const prop of permissionProps as TemplateDirective[]) {
    const call = names[prop.name]
    if (call === undefined) continue
    const value = prop.exp?.content?.trim() ?? ''
    if (value === '') {
      onWarn(`[permission] ${filename}: v-${prop.name} 缺少表达式，按「无权限」处理。`)
    }
    conditions.push(`${call}(${value === '' ? '[]' : value})`)
    if (warn) {
      const line = prop.loc?.start.line ?? 0
      const column = prop.loc?.start.column ?? 0
      onWarn(
        `[permission] ${filename}:${line}:${column} v-${prop.name} 已在编译期降级为 v-if；` +
          `新代码请改用 <Auth permi="..."> / <Auth role="...">。`
      )
    }
  }
  // 裸 `<template v-hasPermi>` 在 parse 阶段还不算「片段模板」（tagType 由 v-if/v-for/v-slot 决定）。
  // 这里补了 v-if 之后必须同步 tagType，否则产物是一个真实的 <template> 元素，内容不渲染。
  if (node.tag === 'template' && (node.tagType === undefined || node.tagType === 0)) {
    node.tagType = TAG_TYPE_TEMPLATE
  }

  if (props.some((prop) => prop.type === DIRECTIVE && (prop as TemplateDirective).name === 'for')) {
    // v-if 的优先级高于 v-for：条件在循环变量作用域之外求值，
    // 表达式里不能引用 item/index；权限条件只允许是常量字面量。
    onWarn(
      `[permission] ${filename}:${(permissionProps[0] as TemplateDirective).loc?.start.line ?? 0}: ` +
        'v-hasPermi / v-hasRole 与 v-for 写在同一元素上会降级成「整体 v-if + v-for」，' +
        '条件里不能引用循环变量；如需按行判断，把权限门提到外层 <template>。'
    )
  }

  const condition = conditions.join(' && ')
  const rest = props.filter((prop) => !isPermissionDirective(prop, names))
  const firstLoc = (permissionProps[0] as TemplateDirective).loc

  const ifDirective = directiveOf(rest, 'if')
  const elseIfDirective = directiveOf(rest, 'else-if')
  const elseDirective = directiveOf(rest, 'else')

  if (ifDirective !== undefined) {
    const original = ifDirective.exp?.content?.trim() ?? 'true'
    ifDirective.exp = expression(`(${original}) && (${condition})`, ifDirective.exp?.loc ?? firstLoc)
  } else if (elseIfDirective !== undefined) {
    const original = elseIfDirective.exp?.content?.trim() ?? 'true'
    elseIfDirective.exp = expression(`(${original}) && (${condition})`, elseIfDirective.exp?.loc ?? firstLoc)
  } else if (elseDirective !== undefined) {
    elseDirective.name = 'else-if'
    elseDirective.rawName = 'v-else-if'
    elseDirective.exp = expression(condition, firstLoc)
  } else {
    // 放在原指令的位置上，保持 props 相对顺序（对 codegen 无影响，但便于阅读产物）。
    const index = props.findIndex((prop) => isPermissionDirective(prop, names))
    rest.splice(index < 0 ? rest.length : index, 0, {
      type: DIRECTIVE,
      name: 'if',
      rawName: 'v-if',
      exp: expression(condition, firstLoc),
      modifiers: [],
      ...(firstLoc === undefined ? {} : { loc: firstLoc })
    })
  }

  node.props = rest
}
