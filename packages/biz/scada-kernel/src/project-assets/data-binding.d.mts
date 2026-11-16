export type DataSource =
  | { kind: 'resource'; code: string; mode: 'field' | 'rows' | 'count'; field?: string; recordId?: string }
  | { kind: 'history'; deviceId: string; key: string; windowMillis: number; limit: number }
export function normalizeDataSource(value: unknown): DataSource
export function resourceFields(metadata: unknown): { key: string; label: string }[]
/** 绑定读数：与接口取数（scada-host 的 ApiNodeValue）结构一致，这里自持声明，
 * 避免纯校验模块反向依赖宿主取数实现（kernel 只向下，不引 scada-host）。 */
export interface DataBindingReading {
  value: unknown
  sampledAt: number
  error?: string
  variables?: Record<string, unknown>
}
export function fetchDataBindings(bindings: Record<string, DataSource>, request: { get(options: { url: string; params: Record<string, unknown>; mode: string; timeout: number }): Promise<any> }, now?: number): Promise<Record<string, DataBindingReading>>
