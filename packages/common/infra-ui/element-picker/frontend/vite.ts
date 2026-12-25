import { UiButton } from '@zjarlin/ui-overlay'
// 编译期注入：把「这段 DOM 写在哪个文件的第几行第几列」写进元素属性。
//
// 为什么不用 sourcemap 反查：sourcemap 只在 DevTools 里好用，生产站点上浏览器
// 拿不到「元素 → 源码」的映射；而一个普通属性既能跨构建保留，又不受压缩与分块影响。
//
// 只标原生元素（tagType 0）：
// - 组件标签（`<UiButton>`、`<MyCard>`）不标，避免多根组件丢属性、避免属性透传到第三方 DOM；
// - 组件自身的位置由运行期的组件链回答（见 `location.ts` 的 `componentChain`）。
import { readdirSync } from 'node:fs'
import path from 'node:path'

/**
 * 本插件只读取 Vite 解析后的 `root`，HTML 只注入一个 head 前置标签。
 *
 * 刻意不 `import type { Plugin } from 'vite'`：本包以**源码**形式被宿主直接引用
 * （`studio/packages` 与宿主 `ui/` 平级，且不装依赖），宿主的 `vue-tsc` 从本目录向上
 * 找不到 `node_modules/vite`，会报 TS2307 把整个构建卡住。用结构化契约表达
 * 「返回对象是可被 Vite 接受的插件」，既不依赖这条解析路径，也不是 `any`
 * （宿主 `vite.config.ts` 的 `plugins` 数组仍会按 Vite 的 `Plugin` 校验）。
 */
interface ResolvedConfigLike {
  readonly root: string
}

/** 注入到 `index.html` 的单个标签；`injectTo` 用字面量保留 Vite 的枚举约束。 */
interface HtmlTagLike {
  readonly tag: string
  readonly injectTo: 'head' | 'body' | 'head-prepend' | 'body-prepend'
  readonly attrs: Record<string, string>
  readonly children: string
}

/** 与 Vite `Plugin` 兼容的最小形状：`name` 必填，只声明本插件真正实现的钩子。 */
export interface SourceLocatorVitePlugin {
  name: string
  configResolved(config: ResolvedConfigLike): void
  transformIndexHtml(html: string): { html: string; tags: HtmlTagLike[] } | string
}

/** 默认属性名；与 `SOURCE_ATTRIBUTE` 保持一致。 */
export const SOURCE_LOCATOR_ATTRIBUTE = 'data-source-loc'

/** 生产构建里 `__file` 只有 basename，浏览器靠这份清单还原目录。 */
export const SOURCE_LOCATOR_MANIFEST_ID = 'source-locator-files'

/** 这些标签不是界面元素，标了也没有意义。 */
const SKIP_TAGS = new Set(['template', 'script', 'style', 'slot', 'component'])

/**
 * 模板 `nodeTransforms` 的结构化契约。
 *
 * 刻意**不** `import type { CompilerOptions } from 'vue/compiler-sfc'`：那个入口
 * 会顺着把 `typescript` 拖进消费者的类型检查（本包不依赖它，消费者也不该被迫装）。
 * 这里只声明插件真正会调用的形状 —— 传进 `@vitejs/plugin-vue` 时仍按它的
 * `NodeTransforms` 做结构校验。
 */
export interface TemplateNodeTransformContext {
  /** 当前节点（模板 AST 元素/分支），本插件只读这几个字段。 */
  readonly node: unknown
  /** 报告诊断；不需要时不调用。 */
  readonly onError?: (error: unknown) => void
}
// `onError` 的参数写成 `never`：按函数参数的逆变规则，Vue 的
// `(error: CompilerError) => void` 可以赋给它，而它自身不承诺能处理任何具体错误 ——
// 本插件从不调用 onError，只借这个形状通过 `NodeTransforms` 的结构校验。
export type TemplateNodeTransform = (node: unknown, context?: { onError?: (error: never) => void }) => void

/** 模板 AST 元素的结构视图：只声明本插件会读写的字段。 */
interface TemplateElement {
  type: number
  tag: string
  tagType: number
  props: Array<{ type: number; name?: string }>
  children?: TemplateElement[]
  branches?: TemplateElement[]
  loc: { start: { line: number; column: number } }
}

export interface SourceLocatorOptions {
  /** 属性名覆盖；一般不需要改。 */
  attribute?: string
  /**
   * 路径基准。
   *
   * 默认 `process.cwd()`，与 `markSourceElements` 相同：标记与清单必须同一个基准，
   * 否则拾取器对不上文件，只能退化成 `file:1:1`。
   */
  root?: string
  /** 额外排除的路径（node_modules 已默认排除）。 */
  exclude?: RegExp
  /** 是否把本地 `.vue` 清单注入 HTML；默认 true。 */
  manifest?: boolean
  /** 清单要扫描的顶层目录；默认 `src` 与 `packages`。 */
  directories?: string[]
}

/**
 * 交给 `@vitejs/plugin-vue` 的 `template.compilerOptions.nodeTransforms`。
 *
 * 放在编译器里做（而不是在源码字符串上插字符），Vue 才能据此生成正确的 sourcemap：
 * 元素位置仍指向原文件真实行列，不因为插入属性而整体偏移。
 * 已标过的节点直接跳过，所以 HMR/SSR 复用同一份 AST 也不会写出重复属性。
 */
export function markSourceElements(options: SourceLocatorOptions = {}): TemplateNodeTransform {
  const attribute = options.attribute ?? SOURCE_LOCATOR_ATTRIBUTE
  const root = options.root ?? process.cwd()

  const transform = (raw: { type: number }, rawContext: { filename: string }): void => {
    if (raw.type !== 1) return
    const element = raw as unknown as TemplateElement
    if (element.tagType !== 0 || SKIP_TAGS.has(element.tag)) return
    if (element.props.some((prop) => prop.type === 6 && prop.name === attribute)) return

    const filename = rawContext.filename
    if (!filename.endsWith('.vue') || filename.includes('/node_modules/')) return
    if (options.exclude?.test(filename)) return

    const relative = path.relative(root, filename).replace(/\\/g, '/')
    const { line, column } = element.loc.start
    // 属性对象按编译器内部形状构造；对外只暴露「名字 + 静态值 + 位置」三件事。
    ;(element.props as unknown[]).push({
      type: 6,
      name: attribute,
      nameLoc: element.loc,
      value: { type: 2, content: `${relative}:${line}:${column}`, loc: element.loc },
      loc: element.loc,
    })
  }

  return transform as unknown as TemplateNodeTransform
}

/** 源码里的本地 `.vue` 清单：只扫源码目录，不碰 node_modules 与产物目录。 */
function collectVueFiles(root: string, directories: string[]): string[] {
  const skip = new Set(['node_modules', 'dist', '.git', '.run', '.data', 'coverage'])
  const files: string[] = []
  const visit = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) visit(path.join(dir, entry.name))
        continue
      }
      if (entry.name.endsWith('.vue')) files.push(path.relative(root, path.join(dir, entry.name)).replace(/\\/g, '/'))
    }
  }
  for (const dir of directories) visit(path.join(root, dir))
  return files.sort()
}

/**
 * 宿主侧插件：把本地 `.vue` 清单注入 HTML。
 *
 * 生产构建会把 `__file` 压成 basename，清单让浏览器端把它还原成完整相对路径；
 * `data-source-loc` 本身就是完整相对路径，所以清单缺失时拾取仍然可用。
 */
export function sourceLocatorPlugin(options: SourceLocatorOptions = {}): SourceLocatorVitePlugin {
  const emitManifest = options.manifest ?? true
  const directories = options.directories ?? ['src', 'packages']
  let files: string[] = []

  return {
    name: 'element-picker:source-locator-manifest',
    configResolved() {
      files = collectVueFiles(options.root ?? process.cwd(), directories)
    },
    transformIndexHtml(html) {
      if (!emitManifest) return html
      const payload = JSON.stringify(files).replace(/</g, '\\u003c')
      return {
        html,
        tags: [
          {
            tag: 'script',
            injectTo: 'head-prepend',
            attrs: { type: 'application/json', id: SOURCE_LOCATOR_MANIFEST_ID },
            children: payload,
          },
        ],
      }
    },
  }
}
