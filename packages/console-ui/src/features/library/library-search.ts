import type {
  ConstantView,
  ContractView,
  ConventionFileView,
  DictionaryView,
  DtoCommand,
  FunctionDefinitionView,
  LibraryFeatureView,
  LibraryView,
  ModelCommand,
} from '@generated/openapi/models'

type Library = NonNullable<LibraryView>
type LibraryFeature = NonNullable<LibraryFeatureView>

export type LibraryWorkspaceTab =
  | 'definition'
  | 'models'
  | 'queries'
  | 'dtos'
  | 'conventions'
  | 'constants'
  | 'dictionaries'
  | 'functions'
  | 'contracts'
  | 'preview'

export interface LibraryWorkspaceActivation {
  libraryId: number
  featureId?: number
  tab: LibraryWorkspaceTab
}

export interface LibrarySearchEntry extends LibraryWorkspaceActivation {
  key: string
  category: string
  label: string
  detail: string
  searchText: string
}

export interface LibrarySearchResources {
  features: LibraryFeature[]
  models: ModelCommand[]
  dtos: DtoCommand[]
  conventions: Array<NonNullable<ConventionFileView>>
  constants: Array<NonNullable<ConstantView>>
  dictionaries: Array<NonNullable<DictionaryView>>
  functions: Array<NonNullable<FunctionDefinitionView>>
  contracts: Array<NonNullable<ContractView>>
}

export function createLibrarySearchIndex(
  libraries: Library[],
  resources: LibrarySearchResources,
): LibrarySearchEntry[] {
  const entries: LibrarySearchEntry[] = []
  const librariesById = new Map(libraries.map((library) => [library.id, library]))
  const featuresById = new Map(resources.features.map((feature) => [feature.id, feature]))
  const modelsById = new Map(resources.models.flatMap((model) => model.id == null ? [] : [[model.id, model] as const]))
  const modelsByCode = new Map(resources.models.map((model) => [model.modelCode, model]))

  libraries.forEach((library) => appendLibrary(entries, library))
  resources.features.forEach((feature) => {
    const library = librariesById.get(feature.libraryId)
    if (library) appendFeature(entries, library, feature)
  })
  resources.models.forEach((model) => {
    const context = featureContext(model.featureId, featuresById, librariesById)
    if (context) appendModel(entries, context.library, context.feature, model)
  })
  resources.dtos.forEach((dto) => {
    const context = featureContext(dto.featureId, featuresById, librariesById)
    if (!context) return
    appendResource(entries, context.library, context.feature, 'dtos', 'DTO', `dto:${dto.id ?? dto.dtoCode}`, dto.name, `DTO · ${dto.className}`, [
      dto.dtoCode,
      dto.description,
      dto.packageName,
      dto.sourceModelCode,
      ...(dto.fields ?? []).flatMap((field) => [field.name, field.sourcePath, field.description]),
    ])
  })
  resources.conventions.forEach((file) => {
    const context = featureContext(file.featureId, featuresById, librariesById)
    if (!context) return
    const category = file.kind === 'SCHEDULED_JOB' ? '定时任务' : 'Service'
    appendResource(entries, context.library, context.feature, 'conventions', category, `convention:${file.id}`, file.name, `${category} · ${file.className}`, [
      file.fileCode,
      file.description,
      file.packageName,
    ])
  })
  resources.constants.forEach((constant) => {
    const context = featureContext(constant.featureId, featuresById, librariesById)
    if (!context) return
    appendResource(entries, context.library, context.feature, 'constants', '常量', `constant:${constant.id}`, constant.objectName, `常量 · ${constant.groupCode}`, [
      constant.description,
      ...(constant.constants ?? []).flatMap((item) => [item.name, item.value, item.description]),
    ])
  })
  resources.dictionaries.forEach((dictionary) => {
    const model = modelsById.get(dictionary.ownerModelId) ?? modelsByCode.get(dictionary.ownerModelCode)
    if (!model) return
    const context = featureContext(model.featureId, featuresById, librariesById)
    if (!context) return
    appendResource(entries, context.library, context.feature, 'dictionaries', '字典', `dictionary:${dictionary.id}`, dictionary.name, `字典 · ${dictionary.dictionaryCode}`, [
      dictionary.enumClassName,
      dictionary.ownerModelCode,
      ...(dictionary.items ?? []).flatMap((item) => [item.label, item.value, item.enumName]),
    ])
  })
  resources.functions.forEach((definition) => {
    const context = featureContext(definition.featureId, featuresById, librariesById)
    if (!context) return
    appendResource(entries, context.library, context.feature, 'functions', '函数', `function:${definition.id}`, definition.name, `函数 · ${definition.functionCode}`, [
      definition.language,
      ...(definition.parameterNames ?? []),
      ...(definition.dependencies ?? []),
    ])
  })
  resources.contracts.forEach((contract) => {
    const context = featureContext(contract.featureId, featuresById, librariesById)
    if (!context) return
    appendResource(entries, context.library, context.feature, 'contracts', 'Service', `contract:${contract.id}`, contract.name, `Service · ${contract.path}`, [
      contract.contractCode,
      contract.description,
      contract.packageName,
      contract.className,
      ...(contract.operations ?? []).flatMap((operation) => [operation.operationCode, operation.name, operation.description, operation.method, operation.path]),
    ])
  })

  return [...entries].sort((left, right) => `${left.libraryId}:${left.category}:${left.label}`.localeCompare(`${right.libraryId}:${right.category}:${right.label}`))
}

export function searchLibraryMetadata(entries: LibrarySearchEntry[], keyword: string, limit = 40): LibrarySearchEntry[] {
  const normalized = keyword.trim().toLocaleLowerCase()
  if (!normalized) return []
  const queryTokens = searchTokens(keyword)
  return entries.filter((entry) => {
    if (entry.searchText.toLocaleLowerCase().includes(normalized)) return true
    if (queryTokens.length < 2) return false
    const entryTokens = searchTokens(entry.searchText)
    return queryTokens.every((queryToken) => entryTokens.some((entryToken) => entryToken === queryToken || entryToken.startsWith(queryToken)))
  }).slice(0, limit)
}

function appendLibrary(entries: LibrarySearchEntry[], library: Library) {
  entries.push({
    key: `library:${library.id}`,
    category: 'Library',
    label: library.displayName,
    detail: `Library · ${library.code}`,
    libraryId: library.id,
    tab: 'definition',
    searchText: [library.displayName, library.code, library.spec.description, library.spec.packagePrefix, library.spec.scanPackage].filter(Boolean).join(' '),
  })
}

function appendFeature(entries: LibrarySearchEntry[], library: Library, feature: LibraryFeature) {
  appendResource(entries, library, feature, 'definition', '功能', `feature:${feature.id}`, feature.name, `功能 · ${feature.featureCode}`, [feature.description])
}

function appendModel(entries: LibrarySearchEntry[], library: Library, feature: LibraryFeature, model: ModelCommand) {
  const modelKey = `model:${model.id ?? model.modelCode}`
  appendResource(entries, library, feature, 'models', '模型', modelKey, model.name, `模型 · ${model.className}`, [
    model.modelCode,
    model.tableName,
    model.packageName,
    model.remark,
    model.routeConfig?.path,
    ...(model.routeConfig?.aliasPaths ?? []),
    ...(model.fields ?? []).flatMap((field) => [field.fieldCode, field.label, field.kotlinType, field.dbColumn, field.remark]),
    ...(model.relations ?? []).flatMap((relation) => [relation.relationCode, relation.label, relation.targetModelCode]),
  ])
  ;(model.queries ?? []).forEach((query) => appendResource(entries, library, feature, 'queries', '查询', `${modelKey}:query:${query.id ?? query.queryCode}`, query.label, `查询 · ${model.name} · ${query.queryCode}`, [
    model.modelCode,
    ...(query.items ?? []).flatMap((item) => [item.fieldCode, item.operator]),
  ]))
  ;(model.routeConfig?.customOperations ?? []).forEach((operation) => appendResource(entries, library, feature, 'models', 'Controller', `${modelKey}:operation:${operation.operationCode}`, operation.name, `Controller · ${operation.method} ${operation.path}`, [
    model.modelCode,
    operation.operationCode,
    operation.description,
    operation.permission,
  ]))
}

function appendResource(
  entries: LibrarySearchEntry[],
  library: Library,
  feature: LibraryFeature,
  tab: LibraryWorkspaceTab,
  category: string,
  key: string,
  label: string,
  detail: string,
  values: unknown[],
) {
  const context = [library.displayName, library.code, library.spec.description, feature.name, feature.featureCode, feature.description]
  entries.push({
    key,
    category,
    label,
    detail,
    libraryId: library.id,
    featureId: feature.id,
    tab,
    searchText: [...context, category, label, detail, ...values].filter((value) => value !== null && value !== undefined && value !== '').join(' '),
  })
}

function featureContext(
  featureId: number,
  featuresById: Map<number, LibraryFeature>,
  librariesById: Map<number, Library>,
) {
  const feature = featuresById.get(featureId)
  if (!feature) return undefined
  const library = librariesById.get(feature.libraryId)
  return library ? { feature, library } : undefined
}

function searchTokens(value: string): string[] {
  return value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((token) => token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token)
}
