import type { ModelEntry, ModelGroup } from './models.core.mjs'

export type { ModelEntry, ModelGroup } from './models.core.mjs'

export function buildModelCatalog(input: {
  urls: Record<string, string>
  targets?: { glb?: string | null; name?: string }[]
  labels?: Record<string, string>
}): ModelEntry[]

export function groupModels(models: readonly ModelEntry[]): ModelGroup[]

export const modelCatalog: ModelEntry[]
