/** 进程内任务存储：测试与无数据库宿主的兜底实现；生产多实例必须换共享存储。 */
import type { JobFilter, JobSnapshot, JobStore } from '../../shared/contract.ts'

interface Entry {
  job: JobSnapshot
  input: string | null
  inputExpiresAt: number
}

export interface MemoryJobStoreOptions {
  now?: () => number
  maxJobs?: number
}

export class MemoryJobStore implements JobStore {
  private readonly entries = new Map<string, Entry>()
  private readonly now: () => number
  private readonly maxJobs: number

  constructor(options: MemoryJobStoreOptions = {}) {
    this.now = options.now ?? Date.now
    this.maxJobs = Math.max(1, Math.floor(options.maxJobs ?? 200))
  }

  async save(job: JobSnapshot): Promise<void> {
    const key = this.key(job.tenant, job.id)
    const current = this.entries.get(key)
    this.entries.set(key, {
      job,
      input: current?.input ?? null,
      inputExpiresAt: current?.inputExpiresAt ?? 0
    })
    this.trim()
  }

  async get(tenant: string, id: string): Promise<JobSnapshot | null> {
    this.expire()
    const entry = this.entries.get(this.key(tenant, id))
    return entry ? entry.job : null
  }

  async list(tenant: string, filter: JobFilter = {}): Promise<JobSnapshot[]> {
    this.expire()
    const limit = Math.max(1, Math.min(1000, Math.floor(filter.limit ?? 100)))
    return [...this.entries.values()]
      .map((entry) => entry.job)
      .filter((job) => job.tenant === tenant)
      .filter((job) => filter.status === undefined || job.status === filter.status)
      .filter((job) => filter.kind === undefined || job.kind === filter.kind)
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, limit)
  }

  async delete(tenant: string, id: string): Promise<void> {
    this.entries.delete(this.key(tenant, id))
  }

  async saveInput(tenant: string, id: string, input: string, ttlMs: number): Promise<void> {
    const key = this.key(tenant, id)
    const entry = this.entries.get(key)
    if (!entry) throw new Error('任务不存在')
    entry.input = input
    entry.inputExpiresAt = this.now() + Math.max(1, ttlMs)
  }

  async getInput(tenant: string, id: string): Promise<string | null> {
    const entry = this.entries.get(this.key(tenant, id))
    if (!entry || entry.input === null) return null
    if (entry.inputExpiresAt <= this.now()) {
      entry.input = null
      return null
    }
    return entry.input
  }

  private key(tenant: string, id: string): string {
    return `${tenant}:${id}`
  }

  private expire(): void {
    const now = this.now()
    for (const [key, entry] of this.entries) {
      if (entry.job.expiresAt <= now) this.entries.delete(key)
    }
  }

  private trim(): void {
    while (this.entries.size > this.maxJobs) {
      const oldest = [...this.entries.entries()].sort((left, right) => left[1].job.createdAt - right[1].job.createdAt)[0]
      if (!oldest) return
      this.entries.delete(oldest[0])
    }
  }
}
