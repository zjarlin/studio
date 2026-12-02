// 页面组件的**运行期开关**读在 `defineOptions` 里，与组件名同一个对象。
//
// 为什么这些字段属于组件而不是 `v-meta`：
// `layout` / `mobileFooter` / `keepAlive` 描述的是「这个组件渲染成什么样、会不会被缓存」，
// 是组件自己的形状；`v-meta` 描述的是「它在菜单树里的位置与身份」（父级、URL、权限、显隐）。
// 前者写进组件选项后，任何拿到组件的代码（`<component :is>`、单测、Storybook、
// 路由守卫）都能直接读到，不需要先跑一遍菜单采集；后者只有采集器需要。
//
// 采集期仍然要读它 —— 菜单目录、`route.meta` 都是从源码构建期算出来的。
// 这里只做**静态字面量**解析：`defineOptions` 的表达式必须是字面量，读不到就当作没写。
import { readLiteral, splitTopLevel } from '../meta.ts'
import { metaFields } from './meta-fields.ts'

/**
 * `defineOptions` 里要读的键：`name` + 注册表里标了 `componentOwned` 的字段。
 *
 * 不在这里硬编码名单 —— 采集器（`applyComponentOptions`）与 `feature-package-check` 的门禁
 * 都读同一个标记，加字段时只改 `meta-fields.ts` 一行。每次调用现算（而不是模块级常量），
 * 因为扩展可以在模块求值之后 `registerMetaField()`。
 *
 * 其余键（`inheritAttrs` / props / emits）不读。
 */
function optionKeys(): Set<string> {
  const registry = metaFields()
  const keys = new Set<string>(['name'])
  for (const name of registry.names()) {
    if (registry.get(name)?.componentOwned === true) keys.add(name)
  }
  return keys
}

/** `defineOptions` 里读出来的字面量。具名键给文档，索引签名让采集器按字段名动态取值。 */
export interface DefineOptionValues {
  /** 组件名（同时是路由记录名）。 */
  name?: string
  /** 这一页渲染在哪个壳；`v-meta.layout` 的正式位置。 */
  layout?: string
  /** `layout: 'mobile'` 的旧写法。 */
  mobileScreen?: string
  /** 移动壳底栏开关。 */
  mobileFooter?: string
  /** `false` = 不参与 KeepAlive 缓存。 */
  keepAlive?: string
  /** 扩展注册的 `componentOwned` 字段。 */
  [key: string]: string | undefined
}

/**
 * 读 `defineOptions({ ... })` 的字面量字段；没有该调用时返回空对象。
 *
 * 只认字面量：`layout: shellVariable` 这类表达式读不出来，按「没声明」处理，
 * 与 `v-meta` 的老规则一致（静态读不出来的东西不能猜）。
 */
export function readDefineOptions(source: string): DefineOptionValues {
  const body = defineOptionsBody(stripComments(source))
  if (body === undefined) return {}
  // `defineOptions({ … })`：真正的字段在对象字面量里。少了这一步，顶层切分会把
  // `{ name: 'X' }` 整个当成一个「键」，于是所有字段都读不出来（症状是组件名静默退回路径推导）。
  const open = body.indexOf('{')
  const close = body.lastIndexOf('}')
  if (open < 0 || close < open) return {}
  const values: DefineOptionValues = {}
  const keys = optionKeys()
  for (const pair of splitTopLevel(body.slice(open + 1, close), ',')) {
    const entry = pair.trim()
    if (entry === '') continue
    const separator = topLevelColon(entry)
    if (separator < 0) continue
    const key = keyOf(entry.slice(0, separator))
    if (key === undefined || !keys.has(key)) continue
    const value = readLiteral(entry.slice(separator + 1))
    if (value === undefined) continue
    values[key] = value
  }
  return values
}


/**
 * 去掉 `//` 与 `/* *\/` 注释，字符串里的同形片段保持原样。
 *
 * 必要性：文档注释里写一句 `defineOptions({ layout: 'mobile' })` 当示例，是很自然的写法，
 * 而「注释里的示例被当成真实声明」会让你删掉真正的声明后页面还挂在移动壳里 ——
 * 排查时最贵的那种错。字符串按原样保留，是因为 `layout: 'mobile'` 这类值本来就在引号里。
 */
function stripComments(source: string): string {
  let out = ''
  let index = 0
  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]
    if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index += 1
      continue
    }
    if (char === '/' && next === '*') {
      index += 2
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) index += 1
      index += 2
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      const quote = char
      out += char
      index += 1
      while (index < source.length) {
        const current = source[index]
        out += current
        index += 1
        if (current === '\\') {
          if (index < source.length) {
            out += source[index]
            index += 1
          }
          continue
        }
        if (current === quote) break
      }
      continue
    }
    out += char
    index += 1
  }
  return out
}

/**
 * `defineOptions( … )` 括号之间的原文。
 *
 * 先定位调用再按括号配对，而不是正则到第一个 `}`：`defineOptions` 的对象里可能再嵌对象，
 * 也可能跟着 `inheritAttrs` 之类无关字段，正则会在里层花括号处提前截断。
 */
function defineOptionsBody(source: string): string | undefined {
  const start = source.search(/\bdefineOptions\s*\(/)
  if (start < 0) return undefined
  const open = source.indexOf('(', start)
  if (open < 0) return undefined
  let depth = 0
  for (let index = open; index < source.length; index += 1) {
    const char = source[index]
    if (char === '(') depth += 1
    else if (char === ')') {
      depth -= 1
      if (depth === 0) return source.slice(open + 1, index)
    }
  }
  return undefined
}

/** 顶层（不在引号、不在嵌套括号里）的 `:` 位置；找不到返回 -1。 */
function topLevelColon(entry: string): number {
  const parts = splitTopLevel(entry, ':')
  return parts.length < 2 ? -1 : (parts[0] ?? '').length
}

/** 对象键：标识符或字符串字面量。 */
function keyOf(text: string): string | undefined {
  const trimmed = text.trim()
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(trimmed)) return trimmed
  const quoted = readLiteral(trimmed)
  return quoted === undefined ? undefined : quoted
}
