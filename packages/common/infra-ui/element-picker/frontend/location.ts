// 源位置的基础契约：一个 DOM 元素「来自哪个文件的第几行第几列」。
//
// 编译期写进属性、运行期读取，两者共用这一个形状；
// 因此包本身不认 Vue 组件、不认路由、不认任何业务符号，任何前端都能用。

/** 编译期写进 DOM 的属性名；拾取器按它反查源位置。 */
export const SOURCE_ATTRIBUTE = 'data-source-loc'

/** 仓库内相对路径 + 1 基行列（与编辑器 CLI 的 `file:line:column` 一致）。 */
export interface SourceLocation {
  file: string
  line: number
  column: number
}

/** 组件链上的一帧：谁渲染了这块 DOM。 */
export interface ComponentFrame {
  /** 仓库内相对路径；解析不出来时为 null（例如第三方组件）。 */
  file: string | null
  /** 组件名；取不到时回落为文件名。 */
  name: string
  /** 是否是本项目（非 node_modules）的组件。 */
  local: boolean
}

/** 一次拾取的结果：命中的 DOM 元素 + 它的源位置 + 到顶层的组件链。 */
export interface PickedElement {
  element: Element
  location: SourceLocation | null
  chain: ComponentFrame[]
}

/** 最近的模板标记：`element` 是标记所写的那个标签，可能不是被拾取的元素本身。 */
export interface SourceAnchor {
  element: Element
  location: SourceLocation
}

/** `src/a.vue:12:3` → `{ file, line, column }`；不合法返回 null。 */
export function parseLocation(text: string | null | undefined): SourceLocation | null {
  if (!text) return null
  const match = text.match(/^(.*):(\d+):(\d+)$/)
  if (!match) return null
  const [, file, line, column] = match
  if (!file || !line || !column) return null
  return { file, line: Number(line), column: Number(column) }
}

/** 统一成 `file:line:column`（复制给同事或粘进编辑器都能直接用）。 */
export function formatLocation(location: SourceLocation): string {
  return `${location.file}:${location.line}:${location.column}`
}

/** 从元素自身或最近的祖先取标记，并告诉调用方标记落在哪个标签上。 */
export function locateAnchor(element: Element, attribute: string = SOURCE_ATTRIBUTE): SourceAnchor | null {
  const host = element.closest(`[${attribute}]`)
  if (!host) return null
  const location = parseLocation(host.getAttribute(attribute))
  return location ? { element: host, location } : null
}

/** 从元素自身或最近的祖先读源位置：文本节点落在元素内也能定位到所属标签。 */
export function locateElement(element: Element, attribute: string = SOURCE_ATTRIBUTE): SourceLocation | null {
  return locateAnchor(element, attribute)?.location ?? null
}

/** 路径归一：统一分隔符、去掉 `./`；不做任何「猜目录」的动作。 */
export function normalizeFile(file: string | undefined): string | null {
  if (!file) return null
  const slash = file.replace(/\\/g, '/').replace(/^\.\//, '')
  return slash || null
}

/**
 * 官方 `vite-plugin-vue-inspector` 给出的 `file` 是**相对 dev server 启动目录**的路径：
 * `src/App.vue`、`../studio/packages/biz/iot/iot-device/frontend/x.vue`；跨目录时可能已经是绝对路径。
 * 编辑器深链要的是**仓库内相对路径**，两边基准不同，必须显式换算。
 *
 * `viteBase` 是 dev server 启动目录在仓库内的相对路径。
 * 空串表示 `file` 已经是仓库相对路径，不再加前缀。
 * 这里只做路径归一（折叠 `.` / `..`），不猜目录，也不读文件系统。
 */
export function repoRelativeFromInspector(
  file: string,
  viteBase = 'ui',
  repoRoot?: string
): string {
  const clean = (file ?? '').replace(/\\/g, '/').replace(/[?#].*$/, '').trim()
  if (!clean) return ''
  const base = viteBase.replace(/^\/+|\/+$/g, '').replace(/\/+$/, '')
  if (!clean.startsWith('/')) {
    // dev server 相对路径：`src/App.vue`（dev server 根在仓库的 `ui/` 下）、
    // `../studio/.../x.vue`（跨到仓库其它目录）。`..` 由 collapsePath 折掉。
    return collapsePath([...base.split('/'), ...clean.split('/')]).join('/')
  }
  // 绝对路径：已知仓库根时先剥前缀，这是唯一不会误判的换算。
  const root = repoRoot?.replace(/\\/g, '/').replace(/\/+$/, '')
  if (root && (clean === root || clean.startsWith(`${root}/`))) {
    return clean.slice(root.length + 1)
  }
  // 退路：切出 `/<viteBase>/` 之后的部分（取最后一处，避免仓库外同名目录），
  // 结果仍以 `ui/...` 起头——那正是仓库相对路径的形态。
  const marker = base ? `/${base}/` : ''
  const index = marker ? clean.lastIndexOf(marker) : -1
  const tail = index >= 0 ? clean.slice(index + marker.length) : clean.replace(/^\/+/, '')
  return collapsePath([...(index >= 0 ? base.split('/') : []), ...tail.split('/')]).join('/')
}

/** 折叠 `.` / `..`；用于把 dev server 相对路径还原成仓库相对路径。 */
function collapsePath(parts: readonly string[]): string[] {
  const out: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop()
      else out.push('..')
      continue
    }
    out.push(part)
  }
  return out
}

/**
 * 把 `__file` 还原成仓库内相对路径。
 *
 * Vue 在三处给出的形态不同：
 * - 开发构建：绝对路径（`/opt/proj/src/x.vue`）；
 * - 生产构建：只留 basename（`x.vue`）；
 * - 编译期注入的属性：本来就是相对路径（`src/x.vue`）。
 * 因此统一交给清单做「最长后缀匹配」：既不需要知道项目根，也不会把 x.vue 猜错目录。
 */
export interface FileResolver {
  /** 输入任意形态的路径，输出仓库内相对路径；对不上返回 null。 */
  (file: string): string | null
  /** 同一 basename 命中多个文件时的候选，用于提示歧义。 */
  candidates(file: string): string[]
}

export function createFileResolver(files: readonly string[]): FileResolver {
  const known = new Set(files)
  const byName = new Map<string, string[]>()
  for (const file of files) {
    const name = file.split('/').pop()
    if (!name) continue
    const bucket = byName.get(name)
    if (bucket) bucket.push(file)
    else byName.set(name, [file])
  }

  const suffixes = (file: string): string[] => {
    const parts = normalizeFile(file)?.split('/') ?? []
    const out: string[] = []
    for (let index = 0; index < parts.length; index += 1) out.push(parts.slice(index).join('/'))
    return out
  }

  const resolver = ((file: string): string | null => {
    for (const suffix of suffixes(file)) {
      if (known.has(suffix)) return suffix
    }
    const name = normalizeFile(file)?.split('/').pop()
    return name ? byName.get(name)?.[0] ?? null : null
  }) as FileResolver

  resolver.candidates = (file: string): string[] => {
    for (const suffix of suffixes(file)) {
      if (known.has(suffix)) return [suffix]
    }
    const name = normalizeFile(file)?.split('/').pop()
    return name ? byName.get(name) ?? [] : []
  }
  return resolver
}

/**
 * 组件链上的 props（由内到外）。
 *
 * 用途：配置驱动的页面把「这一页是哪个 schema」写在 `SchemaPage` 的 props 里，
 * 只有拿到 props 才能把「渲染壳」补成「页面定义在哪里」。
 */
export function instanceProps(element: Element, limit = 8): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  const seen = new Set<VueInstance>()
  let instance = instanceOf(element)
  while (instance && out.length < limit && !seen.has(instance)) {
    seen.add(instance)
    const props = (instance as unknown as { props?: unknown }).props
    if (typeof props === 'object' && props !== null) out.push(props as Record<string, unknown>)
    instance = asInstance(instance.parent)
  }
  return out
}

/** 同一 basename 对应的全部源码文件（生产构建压成 basename 时用来提示歧义）。 */
export function filesNamed(files: readonly string[], basename: string): string[] {
  return files.filter((file) => file === basename || file.endsWith(`/${basename}`))
}

/** Vue 实例的最小形状：只取「谁渲染的」用得到的三处字段。 */
interface VueInstance {
  type?: { __file?: string; name?: string; __name?: string } | null
  parent?: VueInstance | null
  vnode?: { type?: { __file?: string; name?: string; __name?: string } } | null
}

function asInstance(value: unknown): VueInstance | null {
  return typeof value === 'object' && value !== null ? (value as VueInstance) : null
}

function instanceOf(element: Element): VueInstance | null {
  const holder = element as unknown as Record<string, unknown>
  // Vue 挂载时懒定义 `__vueParentComponent`：dev 构建或开了 prod devtools 才有。
  return asInstance(holder['__vueParentComponent'])
}

export interface ChainOptions {
  /** 路径还原器（通常来自 `createFileResolver`）；不给就只做归一化。 */
  resolve?: FileResolver
  /** 最多向上走多少层，防止异常链死循环。 */
  limit?: number
}

/**
 * 组件链：从承载 DOM 的实例一路向上，回答「这一块是谁渲染的」。
 *
 * 由内到外返回，调用方可以直接把最后一项当页面组件。
 */
export function componentChain(element: Element, options: ChainOptions = {}): ComponentFrame[] {
  const limit = options.limit ?? 24
  const frames: ComponentFrame[] = []
  const seen = new Set<VueInstance>()
  let instance = instanceOf(element)
  while (instance && frames.length < limit && !seen.has(instance)) {
    seen.add(instance)
    const type = instance.type ?? instance.vnode?.type ?? null
    const resolved = type?.__file ? (options.resolve?.(type.__file) ?? normalizeFile(type.__file)) : null
    const named = type?.name || type?.__name
    frames.push({
      file: resolved,
      name: named || (resolved ? resolved.split('/').pop()?.replace(/\.vue$/, '') ?? resolved : 'Anonymous'),
      local: resolved !== null && !resolved.includes('node_modules/'),
    })
    instance = asInstance(instance.parent)
  }
  // 去掉「没有源码、也没有名字」的内建实现帧（过渡、Fragment 包装之类）：
  // 它们对「这块 DOM 写在哪」没有帮助，只会把真正的页面组件挤出前几位。
  const meaningful = frames.filter((frame) => frame.file !== null || frame.name !== 'Anonymous')
  return meaningful.length ? meaningful : frames
}

/**
 * 同一份文件在两侧可能挂在不同基准上：标记由 `markSourceElements` 按仓库根写，
 * `__file` 则由清单/`cwd`/basename 还原。基准不同不等于文件不同，按路径后缀认同一份；
 * 否则精确的模板行列会被丢掉，退化成 `file:1:1`。
 */
function sameFile(a: string, b: string): boolean {
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}

/**
 * 选一个最终对外的源位置。
 *
 * 模板标记（`data-source-loc`）只描述「离元素最近的模板节点」，而动态挂载的宿主容器
 * （例如 `<component :is>` / 插件 `mount()` 的挂载点）也会被编译期写标记。此时最近标记
 * 指向宿主壳，真正实现却在 Vue 组件链的某一帧里。
 *
 * 规则：
 * 1. 标记文件确实出现在组件链中 → 这个精确行列可信（普通模板、slot 内容都走这条）；
 * 2. 否则取组件链上第一个本地实现帧，合成 `file:1:1`（没有更精确的模板行列）；
 * 3. 没有本地实现帧时保留标记作为降级；两者都没有则返回 null。
 */
export function choosePrimaryLocation(
  marker: SourceLocation | null,
  chain: readonly ComponentFrame[]
): SourceLocation | null {
  const local = chain.find((frame) => frame.local && frame.file)
  if (marker) {
    if (!local) return marker
    const markerFile = normalizeFile(marker.file)
    if (markerFile && chain.some((frame) => frame.local && frame.file && sameFile(markerFile, frame.file))) return marker
    return { file: local.file as string, line: 1, column: 1 }
  }
  return local?.file ? { file: local.file, line: 1, column: 1 } : null
}
