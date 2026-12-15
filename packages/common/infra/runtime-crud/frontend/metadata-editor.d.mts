/** 元数据编辑器的表单模型：`runtime_resource.definition` 归一后的形状。未知键原样保留。 */
export interface EditorRule {
  required?: boolean
  message?: string
  trigger?: string
  [key: string]: unknown
}

/** 字段的存储策略（`storage`）；未知键（`defaultFrom` / `generate` …）原样保留。 */
export interface EditorStorage {
  column?: string
  type?: string
  [key: string]: unknown
}

/** `option.column[]` 的一列。`storage` 在编辑器里保证是对象。 */
export interface EditorColumn {
  prop: string
  label?: string
  type?: string
  storage: EditorStorage
  rules?: EditorRule[]
  [key: string]: unknown
}

export interface EditorMenu {
  name?: string
  path?: string
  parentPath?: string
  icon?: string
  sort?: number
  visible?: boolean
  [key: string]: unknown
}

export interface EditorPermissions {
  read?: string
  create?: string
  update?: string
  delete?: string
  [key: string]: unknown
}

export interface EditorOption {
  title?: string
  rowKey?: string
  column: EditorColumn[]
  [key: string]: unknown
}

/** 一份 definition 在编辑器里的稳定形状；顶层 / option / menu / 列上的未知键都保留。 */
export interface EditorDocument {
  code: string
  table: string
  id: string
  tenantColumn?: string
  permissions: EditorPermissions
  menu: EditorMenu
  option: EditorOption
  [key: string]: unknown
}

export interface ParsedDefinition {
  doc: Record<string, unknown> | null
  error: '' | 'syntax' | 'shape'
}

/** 与后端 `validateResourceRegistration()` 的 error 级判据一致的保存前检查。 */
export interface DefinitionProblem {
  severity: 'error' | 'warning'
  code: string
  index?: number
  value?: string
  actual?: string
}

export const RENDER_TYPES: readonly string[]
export const STORAGE_TYPES: readonly string[]
export const SEARCH_OPERATORS: readonly string[]
export const RULE_TRIGGERS: readonly string[]

export function isPlainObject(value: unknown): value is Record<string, unknown>
export function parseDefinition(text: unknown): ParsedDefinition
export function emptyDefinition(code?: string): EditorDocument
export function normalizeDefinition(input: unknown, code?: string): EditorDocument
export function definitionTextOf(doc: EditorDocument | Record<string, unknown>): string
export function definitionSummaryOf(text: unknown): { valid: boolean; table: string; fields: number }
export function requiredRuleOf(column: unknown): { enabled: boolean; message: string; trigger: string }
export function setRequired(
  column: Record<string, unknown>,
  enabled: boolean,
  defaults?: { message?: string; trigger?: string }
): Record<string, unknown>
export function setRequiredMessage(column: Record<string, unknown>, message: string): Record<string, unknown>
export function setRequiredTrigger(column: Record<string, unknown>, trigger: string): Record<string, unknown>
export function renameColumnProp(column: Record<string, unknown>, value: string): string
export function setDocumentId(doc: EditorDocument | Record<string, unknown>, value: string): Record<string, unknown>
export function setFlag(target: Record<string, unknown>, key: string, value: boolean, defaultValue?: boolean): Record<string, unknown>
export function setDefaultTrueFlag(target: Record<string, unknown>, key: string, enabled: boolean): Record<string, unknown>
export function setOptionalText(target: Record<string, unknown>, key: string, value: unknown): Record<string, unknown>
export function permissionPointOf(code: unknown, key: string): string
export function permissionEnabledOf(permissions: unknown, key: string): boolean
export function setPermissionEnabled(
  permissions: Record<string, unknown>,
  key: string,
  enabled: boolean,
  code: unknown,
  previous?: unknown
): Record<string, unknown>
export function setOptionalNumber(target: Record<string, unknown>, key: string, value: unknown): Record<string, unknown>
export function setStorageText(column: Record<string, unknown>, key: string, value: unknown): Record<string, unknown>
export function setRenderType(column: Record<string, unknown>, value: unknown): Record<string, unknown>
export function renameColumnReferences(
  doc: EditorDocument | Record<string, unknown>,
  previous: string,
  next: string
): Record<string, unknown>
export function addColumn(doc: EditorDocument): EditorColumn
export function removeColumnAt(doc: EditorDocument, index: number): EditorColumn | undefined
export function moveColumn(doc: EditorDocument, index: number, delta: number): boolean
export function definitionProblems(doc: EditorDocument, code?: string): DefinitionProblem[]
