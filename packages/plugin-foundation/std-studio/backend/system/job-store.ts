/**
 * 底座任务存储：落在 `platform_cache_entry`，与上传进度共用同一张带过期的 K/V 表。
 *
 * 快照与输入分开命名空间：
 * - `platform-job`：任务快照（状态、阶段、日志、结果），默认 TTL 由运行时写入；
 * - `platform-job-input`：大体积输入（例如 DXF 文本），过期后 handler 会拿到 `null`。
 *
 * 不新建表：`platform_cache_entry` 已随平台迁移存在，PG/SQLite 都有；列表用
 * `cache_key LIKE 'tenant:%'`，任务量在单租户内是可控的。
 */
import type { HostDatabase } from '@zjarlin/plugin-sdk/host'
import type { JobFilter, JobSnapshot, JobStore } from '@zjarlin/system-job/backend'

const TABLE = 'platform_cache_entry'
const JOB_NAMESPACE = 'platform-job'
const INPUT_NAMESPACE = 'platform-job-input'

function cacheKey(tenant: string, id: string): string {
  return `${tenant}:${id}`
}

function parseJob(value: unknown): JobSnapshot | null {
  if (typeof value !== 'string' || value === '') return null
  try {
    return JSON.parse(value) as JobSnapshot
  } catch {
    return null
  }
}

export class CacheJobStore implements JobStore {
  constructor(private readonly db: HostDatabase) {}

  /** 底座自带的任务表；平台缓存表在部分部署里没有迁移，启动时补一次幂等 DDL。 */
  async init(): Promise<void> {
    const sql = this.db.dialect === 'postgres'
      ? `CREATE TABLE IF NOT EXISTS ${TABLE} (
          namespace TEXT NOT NULL,
          cache_key TEXT NOT NULL,
          cache_value TEXT,
          expires_at TIMESTAMPTZ,
          PRIMARY KEY (namespace, cache_key)
        )`
      : `CREATE TABLE IF NOT EXISTS ${TABLE} (
          namespace TEXT NOT NULL,
          cache_key TEXT NOT NULL,
          cache_value TEXT,
          expires_at INTEGER,
          PRIMARY KEY (namespace, cache_key)
        )`
    await this.db.query(sql)
  }

  async save(job: JobSnapshot): Promise<void> {
    if (job.expiresAt <= Date.now()) {
      await this.delete(job.tenant, job.id)
      return
    }
    const ttl = Math.max(1, Math.ceil((job.expiresAt - Date.now()) / 1000))
    await this.put(JOB_NAMESPACE, cacheKey(job.tenant, job.id), JSON.stringify(job), ttl)
  }

  async get(tenant: string, id: string): Promise<JobSnapshot | null> {
    const value = await this.read(JOB_NAMESPACE, cacheKey(tenant, id))
    return parseJob(value)
  }

  async list(tenant: string, filter: JobFilter = {}): Promise<JobSnapshot[]> {
    const limit = Math.max(1, Math.min(1000, Math.floor(filter.limit ?? 100)))
    const sql = this.db.dialect === 'postgres'
      ? `SELECT cache_value FROM ${TABLE} WHERE namespace = ? AND cache_key LIKE ?`
        + ' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)'
      : `SELECT cache_value FROM ${TABLE} WHERE namespace = ? AND cache_key LIKE ?`
        + ' AND (expires_at IS NULL OR expires_at > unixepoch())'
    const rows = await this.db.query<{ cache_value: unknown }>(sql, [JOB_NAMESPACE, `${tenant}:%`])
    return rows
      .map((row) => parseJob(row.cache_value))
      .filter((job): job is JobSnapshot => job !== null)
      .filter((job) => job.tenant === tenant)
      .filter((job) => filter.status === undefined || job.status === filter.status)
      .filter((job) => filter.kind === undefined || job.kind === filter.kind)
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, limit)
  }

  async delete(tenant: string, id: string): Promise<void> {
    await this.db.query(`DELETE FROM ${TABLE} WHERE namespace = ? AND cache_key = ?`, [JOB_NAMESPACE, cacheKey(tenant, id)])
    await this.db.query(`DELETE FROM ${TABLE} WHERE namespace = ? AND cache_key = ?`, [INPUT_NAMESPACE, cacheKey(tenant, id)])
  }

  async saveInput(tenant: string, id: string, input: string, ttlMs: number): Promise<void> {
    const ttl = Math.max(1, Math.ceil(ttlMs / 1000))
    await this.put(INPUT_NAMESPACE, cacheKey(tenant, id), input, ttl)
  }

  async getInput(tenant: string, id: string): Promise<string | null> {
    return await this.read(INPUT_NAMESPACE, cacheKey(tenant, id))
  }

  /** 清理过期行；由宿主定时调用，读侧本来也会过滤。 */
  async purge(): Promise<void> {
    const sql = this.db.dialect === 'postgres'
      ? `DELETE FROM ${TABLE} WHERE namespace IN (?, ?) AND expires_at IS NOT NULL AND expires_at <= CURRENT_TIMESTAMP`
      : `DELETE FROM ${TABLE} WHERE namespace IN (?, ?) AND expires_at IS NOT NULL AND expires_at <= unixepoch()`
    await this.db.query(sql, [JOB_NAMESPACE, INPUT_NAMESPACE])
  }

  private async put(namespace: string, key: string, value: string, ttlSeconds: number): Promise<void> {
    const sql = this.db.dialect === 'postgres'
      ? `INSERT INTO ${TABLE}(namespace, cache_key, cache_value, expires_at)`
        + ` VALUES (?, ?, ?, CURRENT_TIMESTAMP + (? * INTERVAL '1 second'))`
        + ' ON CONFLICT(namespace, cache_key) DO UPDATE SET cache_value = EXCLUDED.cache_value, expires_at = EXCLUDED.expires_at'
      : `INSERT INTO ${TABLE}(namespace, cache_key, cache_value, expires_at)`
        + ' VALUES (?, ?, ?, unixepoch() + ?)'
        + ' ON CONFLICT(namespace, cache_key) DO UPDATE SET cache_value = excluded.cache_value, expires_at = excluded.expires_at'
    await this.db.query(sql, [namespace, key, value, ttlSeconds])
  }

  private async read(namespace: string, key: string): Promise<string | null> {
    const sql = this.db.dialect === 'postgres'
      ? `SELECT cache_value FROM ${TABLE} WHERE namespace = ? AND cache_key = ?`
        + ' AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)'
      : `SELECT cache_value FROM ${TABLE} WHERE namespace = ? AND cache_key = ?`
        + ' AND (expires_at IS NULL OR expires_at > unixepoch())'
    const rows = await this.db.query<{ cache_value: unknown }>(sql, [namespace, key])
    const value = rows[0]?.cache_value
    return value === null || value === undefined ? null : String(value)
  }
}
