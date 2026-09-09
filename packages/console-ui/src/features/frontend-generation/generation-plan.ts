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
  const configuredStyle = model.routeConfig?.formStyle ?? 'AUTO'
  const formStyle = configuredStyle === 'AUTO'
    ? model.routeConfig?.detailWorkspace ? 'WORKSPACE' : 'FORM'
    : configuredStyle
  return [
    model.routeConfig?.treeTable ? '树表' : operations.has('PAGE') ? '查询' : null,
    operations.has('CREATE') || operations.has('UPDATE') && operations.has('GET')
      ? formStyle === 'WORKSPACE' ? '聚合工作台' : '表单'
      : null,
    operations.has('GET') ? '详情' : null,
  ].filter((capability): capability is string => capability !== null)
}

export function generatedFiles(model: FrontendGenerationModel): string[] {
  const operations = new Set(model.routeConfig?.enabledOperations ?? [])
  return [
    `${model.className}Api.ts`,
    'index.vue',
    operations.has('CREATE') || operations.has('UPDATE') && operations.has('GET')
      ? `${model.className}Form.vue`
      : null,
    operations.has('GET') ? `${model.className}Detail.vue` : null,
    'README.md',
  ].filter((file): file is string => file !== null)
}

export function withTreeTableDependencies(
  selectedModels: FrontendGenerationModel[],
  availableModels: FrontendGenerationModel[],
): FrontendGenerationModel[] {
  const planned = new Map(selectedModels.map((model) => [model.modelCode, model]))
  const availableByCode = new Map(availableModels.map((model) => [model.modelCode, model]))
  selectedModels.forEach((model) => {
    const dependencyCode = model.routeConfig?.treeTable?.treeModelCode
    const dependency = dependencyCode ? availableByCode.get(dependencyCode) : undefined
    if (dependency) planned.set(dependency.modelCode, dependency)
    model.routeConfig?.detailWorkspace?.tabs
      ?.filter((tab) => tab.source === 'MODEL_PAGE')
      .map((tab) => tab.sourceModelCode)
      .filter((code): code is string => Boolean(code))
      .map((code) => availableByCode.get(code))
      .filter((dependency): dependency is FrontendGenerationModel => Boolean(dependency))
      .forEach((dependency) => planned.set(dependency.modelCode, dependency))
  })
  return [...planned.values()]
}
