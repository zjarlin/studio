export type MetadataValue = string | number | boolean | null | undefined

export interface MetadataOption {
  label: string
  value: string | number | boolean
}

export interface MetadataField {
  name: string
  label: string
  control?: 'text' | 'number' | 'boolean' | 'date' | 'datetime' | 'select'
  options?: MetadataOption[]
  endParameterName?: string
}

export interface MetadataColumn {
  name: string
  label: string
  width?: number
  options?: MetadataOption[]
}
