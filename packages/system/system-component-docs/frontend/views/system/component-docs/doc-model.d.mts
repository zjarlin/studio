// `doc-model.mjs` 的类型面（理由见 `markdown.d.mts` 顶部：宿主的 `vue-tsc` 不推断 `.mjs`）。

/** 一篇登记文档：`doc` 是相对 `common/components` 的路径，也是 URL 里的标识。 */
export interface DocEntry {
  doc: string
  package: string
  packageLabel: string
  packageSummary: string
  title: string
  summary: string
}

/** 侧栏 / 总览用的包分组。 */
export interface PackageGroup {
  id: string
  label: string
  summary: string
  docs: { id: string; label: string; summary: string }[]
}

/** 分栏浏览器节点：只认 `id` / `label` / `children`。 */
export interface FinderItem {
  id: string
  label: string
  children: { id: string; label: string }[]
}

/** 链接分类。`doc` 点击切文档，`asset` 只显示仓内路径（站内没有源码浏览器）。 */
export type HrefTarget =
  | { kind: 'doc'; doc: string; hash: string }
  | { kind: 'external'; href: string }
  | { kind: 'asset'; path: string }
  | { kind: 'anchor'; hash: string }

export const DOC_MODEL: DocEntry[]

export function packageGroups(model?: readonly DocEntry[]): PackageGroup[]

/**
 * 侧栏节点。入参是 `DocEntry` 的子集形状：过滤后的分组会先经 `groupToEntry()` 还原成
 * 登记项，侧栏与总览卡片因此永远看到同一批文档。
 */
export function finderItems(model?: readonly DocEntry[]): FinderItem[]

export function docEntry(docId: string, model?: readonly DocEntry[]): DocEntry | undefined

export function countOf(model?: readonly DocEntry[]): { packages: number; docs: number }

export function normalizePath(path: string): string

export function resolveRelative(docId: string, href: string | null | undefined): string

export function classifyHref(
  docId: string,
  href: string | null | undefined,
  model?: readonly DocEntry[]
): HrefTarget

export function resolveImageKey(
  docId: string,
  src: string | null | undefined,
  images?: Readonly<Record<string, string>>
): string | undefined
