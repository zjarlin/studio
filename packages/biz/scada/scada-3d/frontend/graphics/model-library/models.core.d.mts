/** 一条 GLB 素材。字段由 `models.core.mjs` 从 glob 键与 `specs/targets.json` 合成。 */
export interface ModelEntry {
  /** 素材包内相对路径（`glb/<cat>/<slug>.glb`），与清单 `glb` 字段同形，不随构建哈希变化。 */
  id: string
  slug: string
  cat: string
  category: string
  name: string
  /** 是否在 `specs/targets.json` 里登记过；未登记的多为 Blender 中间产物。 */
  listed: boolean
  url: string
}

export interface ModelGroup {
  cat: string
  label: string
  models: ModelEntry[]
}

export const CATEGORY_LABELS: Record<string, string>

export const relativePathOf: (moduleKey: string) => string
export const slugOf: (moduleKey: string) => string

export function buildModelCatalog(input: {
  urls: Record<string, string>
  targets?: { glb?: string | null; name?: string }[]
  labels?: Record<string, string>
}): ModelEntry[]

export function groupModels(models: readonly ModelEntry[]): ModelGroup[]

export function filterModels(
  models: readonly ModelEntry[],
  options?: { keyword?: string; cat?: string }
): ModelEntry[]

/** 左侧清单每页条数（12）。 */
export const MODEL_PAGE_SIZE: number

/** 一端清单切片；页码越界/非法条数都会收敛，不回空页。 */
export function pageModels(
  models: readonly ModelEntry[],
  page: number,
  size?: number
): { items: ModelEntry[]; page: number; pageCount: number; total: number; start: number; end: number }

/** 某条素材所在页（1 起）；不在列表里为 0。 */
export function pageOfModel(models: readonly ModelEntry[], id: string, size?: number): number
