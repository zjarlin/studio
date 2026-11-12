export type DataSource =
  | { kind: 'resource'; code: string; mode: 'field' | 'rows' | 'count'; field?: string; recordId?: string }
  | { kind: 'history'; deviceId: string; key: string; windowMillis: number; limit: number }
export function normalizeDataSource(value: unknown): DataSource
export function resourceFields(metadata: unknown): { key: string; label: string }[]
export function fetchDataBindings(bindings: Record<string, DataSource>, request: { get(options: { url: string; params: Record<string, unknown>; mode: string; timeout: number }): Promise<any> }, now?: number): Promise<Record<string, import('./api-polling').ApiNodeValue>>
