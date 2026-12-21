import { describe, expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import * as runtime from '../backend/tgm-runtime.mjs'
import { CacheJobStore } from '../backend/system/job-store.ts'
import type { JobSnapshot } from '@zjarlin/system-job/shared'

function snapshot(id: string, overrides: Partial<JobSnapshot> = {}): JobSnapshot {
  const now = Date.now()
  return {
    id,
    kind: 'demo',
    title: '演示任务',
    owner: 'std-plugin-demo',
    tenant: 't1',
    user: 'u1',
    status: 'running',
    percent: 50,
    stage: 'read',
    message: '读取中',
    createdAt: now,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
    expiresAt: now + 60_000,
    stages: [{ key: 'read', title: '读取', status: 'running', percent: 50, startedAt: now, finishedAt: null, message: null }],
    logs: [{ at: now, level: 'info', message: '开始' }],
    hasInput: true,
    ...overrides,
  }
}

async function openStore() {
  const db = await openDatabase('sqlite::memory:', runtime)
  await db.query(`CREATE TABLE IF NOT EXISTS platform_cache_entry (
    namespace TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    cache_value TEXT,
    expires_at INTEGER,
    PRIMARY KEY(namespace, cache_key)
  )`)
  return { db, store: new CacheJobStore(db) }
}

describe('CacheJobStore', () => {
  test('快照与输入分开读写，并按租户列表', async () => {
    const { db, store } = await openStore()
    try {
      await store.save(snapshot('job-1'))
      await store.save(snapshot('job-2', { tenant: 't2' }))
      await store.saveInput('t1', 'job-1', 'x'.repeat(1024), 60_000)
      expect((await store.get('t1', 'job-1'))?.title).toBe('演示任务')
      expect(await store.get('t2', 'job-1')).toBeNull()
      expect(await store.getInput('t1', 'job-1')).toHaveLength(1024)
      expect((await store.list('t1')).map((job) => job.id)).toEqual(['job-1'])
      expect((await store.list('t1', { status: 'succeeded' })).length).toBe(0)
      await store.delete('t1', 'job-1')
      expect(await store.get('t1', 'job-1')).toBeNull()
      expect(await store.getInput('t1', 'job-1')).toBeNull()
    } finally {
      await db.close()
    }
  })

  test('过期快照不再返回', async () => {
    const { db, store } = await openStore()
    try {
      await store.save(snapshot('job-old', { expiresAt: Date.now() - 1000 }))
      expect(await store.get('t1', 'job-old')).toBeNull()
      expect(await store.list('t1')).toEqual([])
    } finally {
      await db.close()
    }
  })
})
