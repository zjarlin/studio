// 数据采集能力（白皮书 §5.5.1）的公开契约。

export const DRIVER_CATEGORIES: { code: string; label: string }[]
export const CONNECTION_METHODS: { code: string; label: string; transport: string }[]

export interface DriverDefinition {
  code: string
  category: string
  label?: string
  methods?: string[]
  parse?: (frame: unknown, context: unknown) => unknown
}

export interface RegisteredDriver {
  code: string
  category: string
  label: string
  methods: string[]
}

export interface Reading {
  key: string
  value: unknown
  quality: string
}

export interface DriverRegistry {
  register(driver: DriverDefinition): string
  unregister(code: string): boolean
  get(code: string): RegisteredDriver | null
  list(): RegisteredDriver[]
  byCategory(category: string): RegisteredDriver[]
  byMethod(method: string): RegisteredDriver[]
  summary(): { total: number; categories: number; byCategory: Record<string, number> }
}

export function defineDriver(input: DriverDefinition): RegisteredDriver & { parse: (frame: unknown, context: unknown) => unknown }
export function createDriverRegistry(): DriverRegistry

export interface DriverScheduler {
  decode(driver: RegisteredDriver & { parse?: (frame: unknown, context: unknown) => unknown }, frame: unknown, context?: unknown): { ok: boolean; readings: Reading[]; error: string }
  collect(driver: RegisteredDriver & { parse?: (frame: unknown, context: unknown) => unknown }, fetch: unknown, context?: unknown): { ok: boolean; attempts: number; readings: Reading[]; error: string }
  policy(): { retries: number; timeoutMillis: number }
}

export function createDriverScheduler(options?: { retries?: number; timeoutMillis?: number }): DriverScheduler
