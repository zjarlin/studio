export interface SourceComponentProp {
  name: string
  type: 'string' | 'number' | 'boolean' | 'unknown'
  required: boolean
  default?: string | number | boolean | null
}
export function sourceComponentProps(html: unknown): SourceComponentProp[]
export function propsOfSfc(source: string, file?: string): SourceComponentProp[]
