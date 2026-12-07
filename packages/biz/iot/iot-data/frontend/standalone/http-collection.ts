import type {
  DeviceCollectionSpi,
  DeviceDataPage,
  DeviceDataQuery,
  EntityId,
  IotDeviceDataRecord
} from '../../shared/index.ts'
import { normalizeQuery } from './query.ts'

/** 只要求 fetch 的最小形状，避免把 Bun 的 `preconnect` 等扩展带进消费方类型。 */
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface HttpDeviceCollectionOptions {
  /**
   * 管理端 API 前缀，例如 `/admin-api`；缺省同源根路径。
   * 三个端点固定为 `${baseUrl}/iot/device-data/{page,get,list-by-condition}`。
   */
  readonly baseUrl?: string
  readonly headers?: Record<string, string> | (() => Record<string, string>)
  readonly credentials?: RequestCredentials
  /** 便于测试或接入非浏览器 fetch。 */
  readonly fetcher?: FetchLike
}

interface Envelope {
  readonly code?: unknown
  readonly data?: unknown
  readonly msg?: unknown
  readonly message?: unknown
}

function withQuery(url: string, params: Record<string, unknown>): string {
  const pairs = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
  if (pairs.length === 0) return url
  return `${url}${url.includes('?') ? '&' : '?'}${pairs.join('&')}`
}

function unwrap(body: unknown): unknown {
  if (!body || typeof body !== 'object') return body
  const envelope = body as Envelope
  if (envelope.code !== undefined) {
    const code = envelope.code
    if (code !== 0 && code !== 200 && code !== '0' && code !== '200') {
      throw new Error(String(envelope.msg ?? envelope.message ?? `遥测请求失败（${String(code)}）`))
    }
    return envelope.data
  }
  return body
}

/**
 * 把「已经有 `/iot/device-data` 三端点」的后端接成 SPI 的现成适配器。
 *
 * 这是「一个 npm 依赖就能用」最短的一条路：不需要再写服务实现，只要给 API 前缀。
 * 它只做 GET/POST 与信封解包；实时能力（WebSocket/SSE）留给消费方在
 * {@link DeviceCollectionSpi.subscribe} 里另行组合，或直接用内存缓冲区 `push()`。
 */
export function createHttpDeviceCollection(options: HttpDeviceCollectionOptions = {}): DeviceCollectionSpi {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '')
  const fetcher: FetchLike | undefined =
    options.fetcher ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  if (typeof fetcher !== 'function') {
    throw new Error('createHttpDeviceCollection 需要 fetch：请传入 options.fetcher')
  }

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const headers = {
      Accept: 'application/json',
      ...(typeof options.headers === 'function' ? options.headers() : options.headers),
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(init.headers as Record<string, string> | undefined)
    }
    const response = await fetcher(`${baseUrl}${path}`, {
      ...init,
      headers,
      credentials: options.credentials
    })
    if (!response.ok) {
      throw new Error(`遥测请求失败：HTTP ${response.status} ${response.statusText}`)
    }
    const body = await response.json().catch(() => undefined)
    return unwrap(body) as T
  }

  return {
    async page(query: DeviceDataQuery): Promise<DeviceDataPage> {
      const data = await request<{ list?: IotDeviceDataRecord[]; records?: IotDeviceDataRecord[]; total?: unknown }>(
        `/iot/device-data/page${withQuery('', normalizeQuery(query) as Record<string, unknown>)}`
      )
      return {
        list: data?.list ?? data?.records ?? [],
        total: Number(data?.total ?? 0)
      }
    },
    async get(id: EntityId): Promise<IotDeviceDataRecord | undefined> {
      const data = await request<IotDeviceDataRecord | null>(`/iot/device-data/get${withQuery('', { id })}`)
      return data ?? undefined
    },
    async list(query: DeviceDataQuery = {}): Promise<readonly IotDeviceDataRecord[]> {
      const data = await request<IotDeviceDataRecord[]>('/iot/device-data/list-by-condition', {
        method: 'POST',
        body: JSON.stringify(normalizeQuery({ ...query, pageNo: 1, pageSize: 100_000 }))
      })
      return Array.isArray(data) ? data : []
    }
  }
}
