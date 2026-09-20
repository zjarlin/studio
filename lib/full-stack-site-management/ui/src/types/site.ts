export type EntityId = string | number

export type SiteFieldValue = string | number | boolean | null | undefined

export type SiteRecord = Record<string, unknown> & {
  id: EntityId
}

export type SiteFieldKind =
  | 'text'
  | 'textarea'
  | 'number'
  | 'boolean'
  | 'select'
  | 'datetime'
  | 'date'
  | 'file-id'

export interface SiteOption {
  label: string
  value: string | boolean
  type?: 'success' | 'info' | 'warning' | 'danger' | 'primary'
}

export interface SiteFieldSpec {
  key: string
  label: string
  kind: SiteFieldKind
  required?: boolean
  readonly?: boolean
  maxLength?: number
  rows?: number
  min?: number
  max?: number
  step?: number
  span?: 12 | 24
  placeholder?: string
  help?: string
  options?: SiteOption[]
}

export interface SiteColumnSpec {
  key: string
  label: string
  kind?: 'text' | 'boolean' | 'status' | 'date' | 'file-id'
  width?: number
  minWidth?: number
  options?: SiteOption[]
}

export interface SiteResourceSpec {
  key: string
  label: string
  path: string
  itemLabel: string
  fields: SiteFieldSpec[]
  columns: SiteColumnSpec[]
  searchFields: SiteFieldSpec[]
  defaults?: Record<string, SiteFieldValue>
  fixedQuery?: Record<string, SiteFieldValue>
  fixedValues?: Record<string, SiteFieldValue>
  editActionLabel?: string
  singleton?: boolean
}

export interface PageResult<T> {
  list: T[]
  total: number
}
