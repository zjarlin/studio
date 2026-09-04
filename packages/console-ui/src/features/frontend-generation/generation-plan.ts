import type { FrontendGenerationModel } from './commands'

export interface FrontendGenerationModelGroup {
  featureName: string
  models: FrontendGenerationModel[]
}

export function filterGenerationModels(
  models: FrontendGenerationModel[],
  search: string,
): FrontendGenerationModel[] {
  const keyword = search.trim().toLocaleLowerCase()
  if (!keyword) return models
  return models.filter((model) =>
    [model.name, model.modelCode, model.className, model.featureName]
      .some((value) => value.toLocaleLowerCase().includes(keyword)),
  )
}

export function groupGenerationModels(models: FrontendGenerationModel[]): FrontendGenerationModelGroup[] {
  const groups = new Map<string, FrontendGenerationModel[]>()
  models.forEach((model) => {
    const group = groups.get(model.featureName) ?? []
    group.push(model)
    groups.set(model.featureName, group)
  })
  return [...groups].map(([featureName, groupedModels]) => ({ featureName, models: groupedModels }))
}

export function generationCapabilities(model: FrontendGenerationModel): string[] {
  const operations = new Set(model.routeConfig?.enabledOperations ?? [])
  return [
    model.routeConfig?.treeTable ? '树表' : operations.has('PAGE') ? '查询' : null,
    operations.has('CREATE') || operations.has('UPDATE') && operations.has('GET') ? '表单' : null,
    operations.has('GET') ? '详情' : null,
  ].filter((capability): capability is string => capability !== null)
}

export function generatedFiles(model: FrontendGenerationModel): string[] {
  const operations = new Set(model.routeConfig?.enabledOperations ?? [])
  return [
    'index.vue',
    operations.has('CREATE') || operations.has('UPDATE') && operations.has('GET')
      ? `${model.className}Form.vue`
      : null,
    operations.has('GET') ? `${model.className}Detail.vue` : null,
    'README.md',
  ].filter((file): file is string => file !== null)
}
