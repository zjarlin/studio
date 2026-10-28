/** Studio 元数据通用分页结构。 */
export interface StudioPage<T> {
  rows: T[]
  totalRowCount: number
  totalPageCount: number
}

export interface LibraryPage<T> {
  list: T[]
  total: number
}

export interface LibraryFeatureView {
  id: number
  libraryId: number
  parentId?: number | null
  featureCode: string
  name: string
  description?: string | null
}

export interface LibrarySpec {
  schemaVersion: number
  description?: string | null
  contributorId: string
  packagePrefix: string
  scanPackage: string
  dependency?: string | null
  kind: 'BUSINESS' | 'BUILT_IN'
  runtimeDependencies: string[]
  supportedIdentityModes: string[]
  applicationSelectable: boolean
  dataScope: {
    tenantScoped: boolean
    userScoped: boolean
    departmentScoped: boolean
  }
}

export interface LibraryView {
  id: number
  code: string
  displayName: string
  version: number
  status: number
  spec: LibrarySpec
  features: LibraryFeatureView[]
}

export type LibraryCommand = Omit<LibraryView, 'id' | 'features'> & { id?: number | null }

export interface FieldCommand {
  id?: number | null
  orderNo: number
  fieldCode: string
  label: string
  kotlinType: string
  dbColumn: string
  required: boolean
  createWritable: boolean
  updateWritable: boolean
  listVisible: boolean
  formVisible: boolean
  formControl: string
  dictCode?: string | null
  enumStorage?: string | null
  defaultValue?: string | null
  remark?: string | null
  serialized: boolean
  key: boolean
  maxLength?: number | null
}

export interface QueryConditionCommand {
  id?: number | null
  orderNo: number
  fieldCode: string
  operator: string
  valueType: string
  paramName?: string | null
}

export interface QueryCommand {
  id?: number | null
  orderNo: number
  queryCode: string
  label: string
  logic: string
  items: QueryConditionCommand[]
}

export interface RelationCommand {
  id?: number | null
  orderNo: number
  relationCode: string
  label: string
  relationType: string
  targetModelId?: number | null
  targetModelCode?: string | null
  joinColumn?: string | null
  mappedBy?: string | null
  /** 多对多中间表及其列，与 LowcodeRelationMeta 一一对应。 */
  joinTable?: string | null
  joinTableJoinColumn?: string | null
  joinTableInverseColumn?: string | null
  joinTableFilterColumn?: string | null
  joinTableFilterValues?: unknown[]
  /** 仅编辑器使用的过滤值文本，提交前转成 joinTableFilterValues。 */
  joinTableFilterText?: string
  dissociateAction?: string
  required?: boolean
  createWritable?: boolean
  updateWritable?: boolean
  listVisible?: boolean
  formVisible?: boolean
}

export interface ModelView {
  id: number
  featureId: number
  featurePackageName?: string
  contributorId?: string
  modelCode: string
  name: string
  packageName: string
  className: string
  tableName: string
  modelType: string
  status: number
  version: number
  remark?: string | null
  fields: FieldCommand[]
  queries: QueryCommand[]
  relations: RelationCommand[]
  /** 基模型字段：可被列表隐藏/表单必填引用，但不写回 lowcode_field。 */
  inheritedFields?: InheritedFieldView[]
  routeConfig?: Record<string, unknown> | null
  entityConfig?: Record<string, unknown>
}

export interface InheritedFieldView {
  fieldCode: string
  label: string
  kotlinType?: string
  required?: boolean
}

export interface ModelCommand {
  id?: number | null
  featureId: number
  modelCode: string
  name: string
  packageName?: string
  className: string
  tableName: string
  modelType?: string
  status?: number
  version?: number
  remark?: string | null
  fields: FieldCommand[]
  queries: QueryCommand[]
  relations: RelationCommand[]
  /** 只读：后端按 entityConfig 解析的基模型字段，不参与保存。 */
  inheritedFields?: InheritedFieldView[]
  routeConfig?: Record<string, unknown> | null
  entityConfig?: Record<string, unknown>
}

export interface ModelPageCommand {
  pageNumber: number
  pageSize: number
  condition: {
    featureId?: number | null
    contributorId?: string | null
    keyword?: string | null
    modelCode?: string | null
  }
}

export interface DtoFieldCommand {
  name: string
  sourcePath: string
  description?: string | null
  nullability: string
  validations: unknown[]
  annotations: unknown[]
}

export interface DtoView {
  id: number
  featureId: number
  featurePackageName?: string
  contributorId?: string
  dtoCode: string
  name: string
  packageName: string
  className: string
  kind: string
  visibility: string
  sourceModelCode?: string | null
  selectionMode: string
  excludedPaths: string[]
  fields: DtoFieldCommand[]
  annotations: unknown[]
  superTypes: unknown[]
  status: number
  version: number
  description?: string | null
}

export interface DtoCommand {
  id?: number | null
  featureId: number
  dtoCode: string
  name: string
  packageName?: string
  className: string
  kind: string
  visibility?: string
  sourceModelCode?: string | null
  selectionMode?: string
  excludedPaths?: string[]
  fields: DtoFieldCommand[]
  annotations?: unknown[]
  superTypes?: unknown[]
  status?: number
  version?: number
  description?: string | null
}

export interface DictionaryItemCommand {
  id?: number | null
  orderNo: number
  value: string
  label: string
  enumName?: string | null
  status: number
}

export interface DictionaryView {
  id: number
  ownerModelId: number
  ownerModelCode: string
  dictionaryCode: string
  name: string
  generateEnum: boolean
  enumClassName?: string | null
  enumStorage: string
  status: number
  items: DictionaryItemCommand[]
}

export interface DictionaryCommand {
  id?: number | null
  ownerModelId: number
  dictionaryCode: string
  name: string
  generateEnum: boolean
  enumClassName?: string | null
  enumStorage?: string
  status?: number
  items: DictionaryItemCommand[]
}

export interface ConstantItemCommand {
  id?: number | null
  name: string
  type: string
  value: string
  description: string
}

export interface ConstantView {
  id: number
  featureId: number
  groupCode: string
  featurePackageName: string
  contributorId: string
  objectName: string
  description: string
  constants: ConstantItemCommand[]
}

export interface ConstantCommand {
  id?: number | null
  featureId: number
  groupCode: string
  objectName: string
  description: string
  status?: number
  constants: ConstantItemCommand[]
}

export interface FunctionDefinitionView {
  id: number
  featureId: number
  featurePackageName: string
  contributorId: string
  functionCode: string
  name: string
  parameterNames: string[]
  dependencies: string[]
  body: string
  language: string
  status: number
}

export interface FunctionDefinitionCommand {
  id?: number | null
  featureId: number
  functionCode: string
  name: string
  parameterNames: string[]
  dependencies: string[]
  body: string
  language?: string
  status?: number
}

export interface ConventionFileView {
  id: number
  featureId: number
  fileCode: string
  name: string
  className: string
  kind: string
  status: number
  description?: string | null
  packageName: string
  contributorId: string
}

export interface ConventionFileCommand {
  id?: number | null
  featureId: number
  fileCode: string
  name: string
  className: string
  kind: string
  status?: number
  description?: string | null
}

export interface ContractView {
  id: number
  featureId: number
  featurePackageName: string
  contributorId: string
  contractCode: string
  name: string
  packageName: string
  className: string
  path: string
  status: number
  version: number
  description?: string | null
  operations: unknown[]
  agentExposure: Record<string, unknown>
}

export interface ContractCommand {
  id?: number | null
  featureId: number
  contractCode: string
  name: string
  className: string
  path: string
  status?: number
  version?: number
  description?: string | null
  operations?: unknown[]
  agentExposure?: Record<string, unknown>
}

export interface PreviewFile {
  filePath: string
  content: string
}

export interface ModelPreview {
  modelId: number
  modelCode: string
  files: PreviewFile[]
}

export interface DtoPreview {
  dtoId: number
  dtoCode: string
  files: PreviewFile[]
}

export interface LibraryPreview {
  libraryId: number
  featureId?: number | null
  files: PreviewFile[]
}

export interface MetadataValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
}

export interface StudioApplicationInfrastructure {
  capability: string
  providerId: string
  dependency: string
}

export interface StudioApplicationConfigEntry {
  path: string
  profile: 'COMMON' | 'DEVELOPMENT' | 'PRODUCTION'
  source: 'LITERAL' | 'ENVIRONMENT'
  value: string
  defaultValue?: string | null
  description?: string | null
  sensitive: boolean
}

export interface StudioRepositoryContext {
  url?: string | null
  branch: string
  contextPath: string
}

export interface StudioApplicationPipeline {
  backend: StudioRepositoryContext
  frontend?: {
    repository: StudioRepositoryContext
  } | null
}

export interface StudioApplicationView {
  id: number
  applicationCode: string
  name: string
  identityMode: string
  libraryIds: number[]
  infrastructure: StudioApplicationInfrastructure[]
  configuration: StudioApplicationConfigEntry[]
  pipeline: StudioApplicationPipeline
  frontendSourceDirectory?: string | null
  backendMigrationDirectory?: string | null
  status: number
  contributorId: string
}

export interface StudioApplicationCommand {
  id?: number | null
  applicationCode: string
  name: string
  identityMode?: string
  libraryIds?: number[]
  infrastructure?: StudioApplicationInfrastructure[]
  configuration?: StudioApplicationConfigEntry[]
  pipeline?: StudioApplicationPipeline
  frontendSourceDirectory?: string | null
  backendMigrationDirectory?: string | null
  status?: number
}

export interface StudioApplicationCatalogItem {
  capability: string
  providerId: string
  name: string
  description: string
  dependency: string
  configuration: StudioApplicationConfigEntry[]
}

/**
 * 管理员放行的额外可编辑 contributor。
 * contributorIds 是持久化授权，可在此增删；configuredContributorIds 来自宿主配置，只能查看。
 */
export interface MetadataEditorGrantView {
  contributorIds: string[]
  configuredContributorIds: string[]
}

export interface MetadataEditorGrantCommand {
  contributorIds: string[]
}
