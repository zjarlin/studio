import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import { LRUCache } from 'lru-cache'

const APPLICATION = 'studio'
const MAX_VALUE_BYTES = 4 * 1024 * 1024
const CACHE_TTL_MS = 5_000
const CACHE_MAX_ENTRIES = 512

/** 用户界面设置；按租户与账号隔离，未登录账号共用匿名身份对应的记录。 */
export class UserSettingsStore {
  private readonly cache = new LRUCache<string, { value: Record<string, unknown> | null }>({
    max: CACHE_MAX_ENTRIES,
    ttl: CACHE_TTL_MS,
  })

  constructor(private readonly db: HostDatabase) {}

  async init(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS studio_user_setting (
      tenant TEXT NOT NULL,
      username TEXT NOT NULL,
      application TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (tenant, username, application)
    )`)
  }

  async load(tenant: string, username: string): Promise<Record<string, unknown> | null> {
    const cacheKey = this.cacheKeyOf(tenant, username)
    const cached = this.cache.get(cacheKey)
    if (cached !== undefined) {
      return cached.value
    }
    const rows = await this.db.query<{ value: string }>(
      'SELECT value FROM studio_user_setting WHERE tenant=? AND username=? AND application=?',
      [tenant, username, APPLICATION],
    )
    const raw = rows[0]?.value
    if (raw === undefined) {
      this.cache.set(cacheKey, { value: null })
      return null
    }
    try {
      const value: unknown = JSON.parse(raw)
      const parsed = value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null
      this.cache.set(cacheKey, { value: parsed })
      return parsed
    } catch {
      this.cache.set(cacheKey, { value: null })
      return null
    }
  }

  async save(tenant: string, username: string, value: unknown): Promise<void> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('设置必须是 JSON 对象')
    }
    const serialized = JSON.stringify(value)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_VALUE_BYTES) {
      throw new Error('设置内容过大')
    }
    const updatedAt = new Date().toISOString()
    await this.db.query(
      `INSERT INTO studio_user_setting(tenant,username,application,value,updated_at)
       VALUES(?,?,?,?,?)
       ON CONFLICT(tenant,username,application) DO UPDATE SET
         value=excluded.value,
         updated_at=excluded.updated_at`,
      [tenant, username, APPLICATION, serialized, updatedAt],
    )
    this.cache.set(this.cacheKeyOf(tenant, username), {
      value: JSON.parse(serialized) as Record<string, unknown>,
    })
  }

  private cacheKeyOf(tenant: string, username: string): string {
    return `${tenant}\u0000${username}\u0000${APPLICATION}`
  }
}
