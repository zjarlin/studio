// 页面锚点的外部配置：`v-meta` 只回答「这页叫什么、挂在哪个中文目录下」，
// 目录 URL 与页面的功能性字段（path / hidden / disabled / button / permission / keepAlive）
// 写在 JSON 里，一处集中、可批量修订，页面模板里不再出现路径与退役开关。
//
// 两处来源，职责不重叠：
// - 宿主 `pages.config.json` 的 `directories`：中文目录名 → URL 前缀。目录属于**应用的路由命名空间**，
//   不归任何页面包 —— 拆包 / 缺包都不会让目录换 URL，旧目录行与挂在上面的角色授权不会失效。
// - `pages.config.json` 的 `pages`：组件路径 → 覆盖字段。页面怎么退役、直链长什么样，
//   跟提供页面的包一起走，仍是「装一个依赖就完整组装」。包内配置只写 `pages`；
//   宿主的 `pages` 只作用于宿主自己的页面（`ui/src/pages`、`ui/src/views`）。
//
// 优先级：`v-meta` 里显式写的值 > 包配置 > 推导（目录拼音 / 文件位置 / 默认可见可路由）。
// 目录不参与覆盖 —— 一个中文名只能对应一个 URL，写两处迟早对不上。
import path from 'node:path'
import type { CatalogContext } from './contracts.ts'
import type { PagePackage } from '../page-packages.ts'

/** 包内 `pages` 允许的覆盖字段：与 v-meta 同名同义，值是字符串或布尔。 */
export const PAGE_OVERRIDE_KEYS = [
  'path',
  'hidden',
  'disabled',
  'button',
  'permission',
  'keepAlive',
  'alwaysShow',
] as const

export type PageOverrideKey = (typeof PAGE_OVERRIDE_KEYS)[number]

/** 一个组件的覆盖字段；`where` 用于报错定位（`<config>:pages.<component>`）。 */
export interface PageOverride {
  where: string
  fields: Record<string, string>
}

export interface PageSettings {
  /** 宿主配置文件绝对路径（报错用）。 */
  hostFile: string
  /** 中文目录名 → 钉死的 URL 前缀。 */
  directories: Map<string, string>
  /** `${包名}\u0000${组件路径}` → 覆盖字段。 */
  pages: Map<string, PageOverride>
}

/** 页面覆盖的键：只有这里列的能被配置改写，避免配置文件长成第二份 v-meta。 */
export const pageKey = (packageName: string, component: string): string => `${packageName}\u0000${component}`

/** 宿主配置：应用路由命名空间（目录表）。 */
export function hostSettingsFile(root: string): string {
  return path.resolve(root, 'pages.config.json')
}

/** 包根：`PagePackage.views` 是 `<包根>/{src,frontend}/views`，两种布局都是两段。 */
export function packageRootOf(views: string): string {
  return path.resolve(views, '..', '..')
}

/** 包配置：页面自己的覆盖字段。 */
export function packageSettingsFile(views: string): string {
  return path.join(packageRootOf(views), 'pages.config.json')
}

/**
 * 本次构建会读到的配置文件清单（含宿主与每个页面包）。
 *
 * dev server 用它登记监听：改目录表或覆盖字段要像改 `.vue` 一样立刻重建目录。
 */
export function settingsFiles(root: string, packages: readonly { views: string }[]): string[] {
  return [hostSettingsFile(root), ...packages.map((pkg) => packageSettingsFile(pkg.views))]
}

type JsonObject = Record<string, unknown>

function readJson(file: string, read: (absolute: string) => string | undefined, what: string): JsonObject | undefined {
  const text = read(file)
  if (text === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`${file}: ${what}不是合法 JSON（${error instanceof Error ? error.message : String(error)}）`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${file}: ${what}必须是 JSON 对象`)
  }
  return parsed as JsonObject
}

function unknownKeys(file: string, where: string, value: JsonObject, allowed: readonly string[]): void {
  const extra = Object.keys(value).filter((key) => !allowed.includes(key))
  if (extra.length > 0) {
    throw new Error(
      `${file}: ${where} 有不认识的字段 ${extra.map((key) => `\`${key}\``).join('、')}；` +
        `允许的是 ${allowed.map((key) => `\`${key}\``).join('、')}`,
    )
  }
}

function readDirectories(file: string, value: unknown): Map<string, string> {
  const out = new Map<string, string>()
  if (value === undefined) return out
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${file}: \`directories\` 必须是「中文目录名 → URL」的对象`)
  }
  for (const [name, url] of Object.entries(value as JsonObject)) {
    if (name.trim() === '' || name.includes('/')) {
      throw new Error(`${file}: 目录名「${name}」必须是中文名（不能为空，也不能含 \`/\`）`)
    }
    if (typeof url !== 'string' || !url.startsWith('/')) {
      throw new Error(`${file}: 目录「${name}」的 URL 必须是绝对路径（以 \`/\` 开头），当前是 ${JSON.stringify(url)}`)
    }
    if (url.length > 1 && url.endsWith('/')) {
      throw new Error(`${file}: 目录「${name}」的 URL 不要带结尾斜杠：${url}`)
    }
    const owner = [...out].find(([, known]) => known === url)
    if (owner !== undefined) {
      throw new Error(`${file}: URL ${url} 同时给了「${owner[0]}」和「${name}」；一个目录只能有一个中文名`)
    }
    out.set(name, url)
  }
  return out
}

/** v-meta 的字段值是字符串；配置里允许写布尔，这里统一成 v-meta 的形态。 */
function fieldValue(file: string, where: string, key: string, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return value
  throw new Error(`${file}: ${where}.${key} 只能是字符串或布尔，当前是 ${JSON.stringify(value)}`)
}

function readPages(file: string, value: unknown): Map<string, PageOverride> {
  const out = new Map<string, PageOverride>()
  if (value === undefined) return out
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${file}: \`pages\` 必须是「组件路径 → 覆盖字段」的对象`)
  }
  for (const [component, raw] of Object.entries(value as JsonObject)) {
    const where = `pages.${component}`
    if (component.includes('\u0000')) {
      throw new Error(`${file}: ${where} 的键不能包含 NUL 字符`)
    }
    if (component.startsWith('./') || component.startsWith('/') || component.endsWith('.vue')) {
      throw new Error(
        `${file}: ${where} 的键是组件路径（相对包的 \`src/views\` / \`frontend/views\`，不带 \`.vue\`），例如 \`iot/assets/index\``,
      )
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`${file}: ${where} 必须是对象，例如 \`{ "path": "/iot/device" }\``)
    }
    const object = raw as JsonObject
    unknownKeys(file, where, object, PAGE_OVERRIDE_KEYS)
    const fields: Record<string, string> = {}
    for (const key of PAGE_OVERRIDE_KEYS) {
      const declared = object[key]
      if (declared === undefined) continue
      fields[key] = fieldValue(file, where, key, declared)
    }
    if (Object.keys(fields).length === 0) {
      throw new Error(`${file}: ${where} 是空对象；没有要覆盖的字段就整条删掉`)
    }
    out.set(component, { where: `${file}:${where}`, fields })
  }
  return out
}

/**
 * 读宿主与所有页面包的配置。
 *
 * 没写配置文件是合法的（第三方宿主可以继续用 v-meta 里的 `parent` 钉目录）；
 * 写了就必须写对：字段拼错、URL 不是绝对路径、一个 URL 两个中文名都在构建期失败。
 */
export function loadPageSettings(context: CatalogContext): PageSettings {
  const hostFile = hostSettingsFile(context.root)
  const host = readJson(hostFile, context.readSource, '宿主页面配置 ')
  if (host !== undefined) unknownKeys(hostFile, '顶层', host, ['$schema', 'directories', 'pages'])

  const pages = new Map<string, PageOverride>()
  // 合并键是「包名 + 组件路径」，所以只在**同一个包**里才可能撞车；跨包同名路径是合法的。
  const declaredIn = new Map<string, string>()

  // 包内配置先读：宿主把包页面写错地方时，要能指出包里其实已经写过一份。
  const packagePages: { pkg: PagePackage; file: string; pages: Map<string, PageOverride> }[] = []
  for (const pkg of context.packages) {
    const file = packageSettingsFile(pkg.views)
    const parsed = readJson(file, context.readSource, '包内页面配置 ')
    if (parsed === undefined) continue
    // 先判 `directories` 再跑字段白名单：包内写目录表是最容易犯的错，要给出比「不认识的字段」更准的解释。
    if (parsed.directories !== undefined) {
      throw new Error(
        `${file}: 目录表只写在宿主的 \`pages.config.json\`（目录属于应用的路由命名空间）；` +
          `包内配置只放 \`pages\``,
      )
    }
    unknownKeys(file, '顶层', parsed, ['$schema', 'pages'])
    const own = readPages(file, parsed.pages)
    requireComponents(context, own, file, [pkg.views], '包内')
    packagePages.push({ pkg, file, pages: own })
  }

  // 宿主自己的页面（`ui/src/pages`、`ui/src/views`）没有页面包可挂，覆盖就写在宿主配置里。
  const hostPages = readPages(hostFile, host?.pages)
  for (const [component, override] of hostPages) {
    const owner = ownerPackageOf(component, context)
    if (owner !== undefined && !isHostPage(component, context)) {
      // 宿主按 `application + 组件路径` 存覆盖、包按 `包名 + 组件路径` 存，两者键不同 ——
      // 合并时永远查不到，于是「改了没反应」。这是本主题要消灭的静默失败，构建期直接点名。
      const ownerFile = packageSettingsFile(owner.views)
      const shared = packagePages.some((entry) => entry.file === ownerFile && entry.pages.has(component))
      throw new Error(
        `${hostFile}: 页面 \`${component}\` 属于页面包 \`${owner.name}\`，覆盖要写进 ${ownerFile}` +
          `${shared ? '（那个文件已经写过这一页）' : ''}；同一个页面只能有一份配置`,
      )
    }
    // 只声明了页面包、没有宿主视图目录（`hostViews: []`）时无从校验，跳过；默认 `['src/views']`
    // 不会走到这里，所以真实工程仍然会拦住拼错的键。
    if (owner === undefined && context.hostViews.length > 0 && !isHostPage(component, context)) {
      // 拼错组件路径同样会静默失效：没有页面认领这条覆盖，改了自然没反应。
      throw new Error(
        `${hostFile}: 宿主里没有页面 \`${component}\`；组件路径相对 ${context.hostViews.join(' / ')}，` +
          `不带 \`.vue\`、不以 \`/\` 开头`,
      )
    }
    const key = pageKey(context.application, component)
    declaredIn.set(key, `${hostFile}:pages.${component}`)
    pages.set(key, override)
  }

  for (const { pkg, file, pages: own } of packagePages) {
    for (const [component, override] of own) {
      const key = pageKey(pkg.name, component)
      const previous = declaredIn.get(key)
      if (previous !== undefined) {
        throw new Error(`${file}: 页面 \`${component}\` 的覆盖已经在 ${previous} 写过一次；同一个页面只能有一份配置`)
      }
      declaredIn.set(key, `${file}:pages.${component}`)
      pages.set(key, override)
    }
  }
  return { hostFile, directories: readDirectories(hostFile, host?.directories), pages }
}

/** 每条覆盖必须真的落到一个 `.vue` 上，否则改配置永远不生效、也没有任何提示。 */
function requireComponents(
  context: CatalogContext,
  pages: ReadonlyMap<string, PageOverride>,
  file: string,
  views: readonly string[],
  scope: string,
): void {
  for (const [component, override] of pages) {
    const exists = views.some((viewsRoot) => context.readSource(path.join(viewsRoot, `${component}.vue`)) !== undefined)
    if (exists) continue
    throw new Error(
      `${file}: ${scope}没有页面 \`${component}\`（${override.where}）；` +
        `键必须是 ${views.join(' / ')} 下真实存在的 \`.vue\`（不带扩展名、不以 \`/\` 开头）`,
    )
  }
}

/** 该组件路径在哪个页面包里存在（`<pkg>/<viewsDir>/<component>.vue`）。 */
function ownerPackageOf(component: string, context: CatalogContext): PagePackage | undefined {
  return context.packages.find(
    (pkg) => context.readSource(path.join(pkg.views, `${component}.vue`)) !== undefined,
  )
}

/**
 * 宿主自己有没有这个页面。
 *
 * 宿主可以用同名文件顶掉包页面（`hostOverrides`），此时文件在两边都存在：那份页面仍然算宿主的，
 * 覆盖写在宿主配置里是对的。
 */
function isHostPage(component: string, context: CatalogContext): boolean {
  return context.hostViews.some(
    (views) => context.readSource(path.join(path.resolve(context.root, views), `${component}.vue`)) !== undefined,
  )
}

/** 取某个页面的覆盖字段；没有配置时返回 undefined。 */
export function overrideOf(
  settings: PageSettings | undefined,
  packageName: string,
  component: string,
): PageOverride | undefined {
  return settings?.pages.get(pageKey(packageName, component))
}
