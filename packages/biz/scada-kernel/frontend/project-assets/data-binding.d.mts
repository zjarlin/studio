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

/**
 * 取数端口：绑定读数只声明「要哪几块数据」，端点与传输归实现方。
 *
 * 以前这个函数直接收一个 `{ get(options) }` 的请求门面，等于把 URL 拼接与传输层
 * 塞进了纯计算模块；换成端口后，运行态包在 `backend/di.ts` 里给出 HTTP 实现，
 * 单测与演示宿主给内存桩，这里一行不改。
 */
export interface DataBindingPorts {
  /** 资源元数据：列定义、主键与权限位。 */
  resourceMetadata(code: string): Promise<unknown>
  /** 资源列表一页：`params` 已含分页与主键精确匹配条件。 */
  resourcePage(code: string, params: Record<string, unknown>): Promise<{ list: unknown[]; total: unknown }>
  /** 设备属性历史一页（只读数据源）。 */
  deviceHistoryPage(params: Record<string, unknown>): Promise<{ list: unknown[]; total: unknown }>
}

export function fetchDataBindings(
  bindings: Record<string, DataSource>,
  ports: DataBindingPorts,
  now?: number
): Promise<Record<string, DataBindingReading>>
