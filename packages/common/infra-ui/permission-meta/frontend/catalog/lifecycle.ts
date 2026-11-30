// 目录构建生命周期：beforeScan → scanFile(每文件) → afterScan → transform → beforeEmit → emit → afterEmit。
// 扩展按 order 排序执行；单次构建里复用同一个扩展实例，跨文件状态在 beforeScan 里自行重置。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'vue/compiler-sfc'
import { collectVueFiles } from '../vite.ts'
import type { AstNode } from '../meta.ts'
import type { PagePackage } from '../page-packages.ts'
import type {
  CatalogContribution,
  CatalogContext,
  CatalogDraft,
  CatalogExtension,
  CatalogSnapshot,
  CatalogSourceFile,
  MenuCatalog,
  MenuDeclaration,
} from './contracts.ts'

export interface BuildCatalogOptions {
  root: string
  packages?: readonly PagePackage[]
  hostViews?: readonly string[]
  /** 菜单目录的应用标识；省略时回落到 `root/package.json` 的 `name`。 */
  application?: string
  extensions: readonly CatalogExtension[]
  log?: (message: string) => void
  /** 写盘/发请求等真正的产出动作；beforeEmit 与 afterEmit 会包住它。 */
  emit?: (snapshot: CatalogSnapshot) => void
}

interface SourceRoot {
  name: string
  views: string
}

/** 按生命周期构建一次完整快照。同步 API：Vite 的 buildStart/load/generateBundle 都可直接调用。 */
export function collectCatalog(options: BuildCatalogOptions): CatalogSnapshot {
  const packages = options.packages ?? []
  const hostViews = options.hostViews ?? ['src/views']
  const application = readApplication(options.root, options.application)
  const log = options.log ?? (() => {})
  // 同一文件可能被多个扩展/页面壳读取；缓存保证「一次构建只读一遍盘」，也保证读到的内容一致。
  const sourceCache = new Map<string, string | undefined>()
  const readSource = (absolute: string): string | undefined => {
    const known = sourceCache.get(absolute)
    if (known !== undefined) return known
    let content: string | undefined
    try {
      content = existsSync(absolute) ? readFileSync(absolute, 'utf8') : undefined
    } catch {
      content = undefined
    }
    sourceCache.set(absolute, content)
    return content
  }
  const context: CatalogContext = { root: options.root, application, packages, hostViews, log, readSource }
  const extensions = [...options.extensions].sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
  const draft = new CatalogDraftImpl(application)
  const sources = sourceRoots(options.root, application, packages, hostViews)
  for (const source of sources) draft.addPackage(source.name)

  for (const extension of extensions) extension.beforeScan?.(context)
  for (const source of sources) {
    for (const relative of collectVueFiles(source.views, ['.'])) {
      const absolute = path.join(source.views, relative)
      const content = readSource(absolute)
      if (content === undefined) continue
      const file: CatalogSourceFile = {
        path: absolute,
        relativePath: relative,
        packageName: source.name,
        content,
        ast: needsTemplate(content) ? parseTemplate(content, absolute) : undefined,
      }
      for (const extension of extensions) {
        const contribution = extension.scanFile?.(file, context)
        // 用显式谓词而不是 `!== undefined`：扩展的返回类型是 `CatalogContribution | void`，
        // 而本文件在 `strict: false` 的视图里也会被编译（studio 根 tsconfig）。那时
        // `void` 并不参与 undefined 收窄，`if (contribution !== undefined)` 之后仍是
        // `CatalogContribution | void`，于是这一行变成一个「只有非严格视图才红」的假错。
        if (isContribution(contribution)) merge(draft, contribution)
      }
    }
  }
  for (const extension of extensions) extension.afterScan?.(draft, context)
  for (const extension of extensions) extension.transform?.(draft, context)

  const snapshot = draft.snapshot()
  if (options.emit !== undefined) {
    for (const extension of extensions) extension.beforeEmit?.(snapshot, context)
    options.emit(snapshot)
    for (const extension of extensions) extension.afterEmit?.(snapshot, context)
  }
  return snapshot
}

/** 去掉扩展数据后的菜单载荷，后端只认这四个字段。 */
export function toMenuCatalog(snapshot: CatalogSnapshot): MenuCatalog {
  return {
    schemaVersion: snapshot.schemaVersion,
    application: snapshot.application,
    packages: [...snapshot.packages],
    menus: [...snapshot.menus],
  }
}

class CatalogDraftImpl implements CatalogDraft {
  private readonly menuMap = new Map<string, MenuDeclaration>()
  private readonly packageSet = new Set<string>()
  private readonly metadataMap = new Map<string, unknown>()

  constructor(private readonly application: string) {}

  addMenu(menu: MenuDeclaration): void {
    const previous = this.menuMap.get(menu.metaId)
    if (previous !== undefined && JSON.stringify(previous) !== JSON.stringify(menu)) {
      throw new Error(`菜单标识重复或目录声明冲突：${menu.metaId}`)
    }
    this.menuMap.set(menu.metaId, menu)
  }

  addPackage(name: string): void {
    this.packageSet.add(name)
  }

  addMetadata(key: string, value: unknown): void {
    this.metadataMap.set(key, value)
  }

  get menus(): readonly MenuDeclaration[] {
    return [...this.menuMap.values()]
  }

  get packages(): readonly string[] {
    return [...this.packageSet]
  }

  get metadata(): Readonly<Record<string, unknown>> {
    return Object.fromEntries(this.metadataMap)
  }

  snapshot(): CatalogSnapshot {
    return {
      schemaVersion: 1,
      application: this.application,
      packages: [...this.packageSet].sort(),
      menus: [...this.menuMap.values()].sort((left, right) => left.metaId.localeCompare(right.metaId)),
      metadata: Object.fromEntries(this.metadataMap),
    }
  }
}

/** `scanFile` 的返回值是「一份或没有」；谓词让两种 strict 模式都收得干净。 */
function isContribution(value: CatalogContribution | void): value is CatalogContribution {
  return value !== undefined
}

function merge(draft: CatalogDraft, contribution: CatalogContribution): void {
  for (const menu of contribution.menus ?? []) draft.addMenu(menu)
  for (const name of contribution.packages ?? []) draft.addPackage(name)
  for (const [key, value] of Object.entries(contribution.metadata ?? {})) draft.addMetadata(key, value)
}

function sourceRoots(root: string, application: string, packages: readonly PagePackage[], hostViews: readonly string[]): SourceRoot[] {
  return [
    ...hostViews.map((views) => ({ name: application, views: path.resolve(root, views) })),
    ...packages.map((pkg) => ({ name: pkg.name, views: pkg.views })),
  ]
}

/**
 * 应用标识：显式传入的值优先，否则读 `root/package.json` 的 `name`。
 *
 * 显式值来自宿主构建期环境变量（`APP_CATALOG_APPLICATION`）。这条回落只服务
 * Studio 自己的夹具：真实宿主的 `package.json` 名字是 `<app>-admin` 这类
 * **包名**，它与部署身份没有必然关系，改包名不该动菜单身份。
 */
function readApplication(root: string, explicit?: string): string {
  const provided = explicit?.trim()
  if (provided) return provided
  const manifest = JSON.parse(readFileSync(path.resolve(root, 'package.json'), 'utf8')) as { name?: string }
  if (!manifest.name) throw new Error('package.json 缺少 name，无法确定应用标识')
  return manifest.name
}

/**
 * 快速预筛：没有任何「可能产生元数据」的标记时，不必解析模板。
 *
 * 必须把三种权限门都算上 —— `v-meta`、存量指令、以及迁移后的 `v-if="$hasPermi(...)"` / `<Auth permi>`。
 * 只认 `v-meta` 和 `v-hasPermi` 时，一个「只有权限门、没有 v-meta」的文件会被整文件跳过，
 * 连 afterScan 的「这些权限码不会进菜单目录」告警都不会出现（权限码静默消失）。
 */
function needsTemplate(content: string): boolean {
  return (
    content.includes('v-meta') ||
    content.includes('v-permission-meta') ||
    content.includes('v-hasPermi') ||
    content.includes('v-hasRole') ||
    content.includes('$hasPermi') ||
    content.includes('$hasRole') ||
    content.includes('<Auth')
  )
}

function parseTemplate(content: string, filename: string): AstNode | undefined {
  const parsed = parse(content, { filename })
  if (parsed.errors.length > 0) {
    throw new Error(`${filename}: ${parsed.errors.join(', ')}`)
  }
  return parsed.descriptor.template?.ast as AstNode | undefined
}
