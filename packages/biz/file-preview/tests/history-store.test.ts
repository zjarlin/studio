import { describe, expect, test } from 'bun:test'
import {
  HISTORY_RETENTION_DAYS,
  MAX_HISTORY_ENTRIES,
  MAX_HISTORY_FILE_BYTES,
  MAX_HISTORY_TOTAL_BYTES,
} from '../shared/models.ts'
import {
  clearHistory,
  listHistory,
  pruneExpired,
  readHistory,
  removeHistory,
  retentionCutoff,
  saveHistory,
} from '../backend/store/history-store.ts'
import { OTHER, TENANT, USER, openHistorySqlite, type HistoryDatabase } from './support/database.ts'

/**
 * `file_preview_history` 的 sql.js 集成用例。
 *
 * 这里不测「函数被调用过」，而测**库里的最终事实**：30 天是否真删了、100 条与
 * 256 MiB 两条上限是否真裁了、同一内容是否真只有一行、跨用户是否真隔离。
 * 夹具用真迁移脚本建表（见 `support/database.ts`），所以 `?N` 占位符、
 * `length(blob)`、`ON CONFLICT (…) DO UPDATE` 都在真驱动上验一遍。
 */
async function withDb(run: (fixture: HistoryDatabase) => Promise<void>): Promise<void> {
  const fixture = await openHistorySqlite()
  try {
    await run(fixture)
  } finally {
    await fixture.dispose()
  }
}

const bytes = (size: number, fill = 0x41): Uint8Array => new Uint8Array(size).fill(fill)

async function save(
  fixture: HistoryDatabase,
  name: string,
  content: Uint8Array,
  owner: { tenantId: string; userId: string } = { tenantId: TENANT, userId: USER },
): Promise<string> {
  const id = `id-${name}-${content.byteLength}-${content[0] ?? 0}`
  await fixture.transaction(async (session) =>
    saveHistory(fixture.ctx, session, { ...owner, name, mime: 'text/plain', content }, id),
  )
  return id
}

describe('retentionCutoff', () => {
  test('30 天前', () => {
    const now = 1_700_000_000_000
    expect(now - retentionCutoff(now)).toBe(HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000)
  })
})

describe('保存与读取', () => {
  test('保存后能按 id 读回正文，列表不含正文', async () => {
    await withDb(async (fixture) => {
      const id = await save(fixture, 'a.txt', bytes(10))
      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(rows).toHaveLength(1)
      expect(rows[0]?.name).toBe('a.txt')
      expect(rows[0]?.size).toBe(10)
      expect(rows[0]?.openedAt).toBe(fixture.now())
      // `PreviewHistoryEntry` 里没有 `content` 字段（列表不携带正文）。
      expect(Object.keys(rows[0] ?? {})).not.toContain('content')

      const row = await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, USER, id))
      expect(row?.name).toBe('a.txt')
      expect(row?.mime).toBe('text/plain')
      expect([...(row?.content ?? [])]).toEqual([...bytes(10)])
    })
  })

  test('同一用户重复保存同内容：只有一行，只有 opened_at 更新', async () => {
    await withDb(async (fixture) => {
      const id = await save(fixture, 'same.txt', bytes(4))
      const first = fixture.now()
      fixture.advance(60_000)
      await save(fixture, 'same.txt', bytes(4))
      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(rows).toHaveLength(1)
      expect(rows[0]?.id).toBe(id)
      expect(rows[0]?.openedAt).toBe(first + 60_000)
    })
  })

  test('跨用户 / 跨租户读同一个 id 都读不到', async () => {
    await withDb(async (fixture) => {
      const id = await save(fixture, 'private.txt', bytes(3))

      // 主键是 `(tenant_id, user_id, id)`：同样内容的 id 在别的用户下不存在。
      expect(await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, OTHER, id))).toBeNull()
      expect(await fixture.read((session) => readHistory(fixture.ctx, session, '9999', USER, id))).toBeNull()
      // 同一个 id 可以被另一个用户独立保存一份（同内容的哈希相同），互不干扰。
      await save(fixture, 'private.txt', bytes(3), { tenantId: TENANT, userId: OTHER })
      expect(await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, OTHER, id))).not.toBeNull()
      expect(
        (await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER)))[0]?.id,
      ).toBe(id)
    })
  })

  test('超过 4 MiB 的正文被拒（存储层兜底）', async () => {
    await withDb(async (fixture) => {
      const tooBig = bytes(MAX_HISTORY_FILE_BYTES + 1)
      let failure: unknown
      try {
        await save(fixture, 'big.bin', tooBig)
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(Error)
      expect(String((failure as Error).message)).toContain('4 MiB')
      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(rows).toHaveLength(0)
    })
  })
})

describe('三条上限', () => {
  test('超过 100 条：按最近打开保留，最旧的被裁掉', async () => {
    await withDb(async (fixture) => {
      const ids: string[] = []
      for (let index = 0; index < MAX_HISTORY_ENTRIES + 5; index += 1) {
        fixture.advance(1000)
        ids.push(await save(fixture, `f${index}.txt`, bytes(1, index % 256)))
      }
      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(rows).toHaveLength(MAX_HISTORY_ENTRIES)
      const kept = new Set(rows.map((row) => row.id))
      // 最早 5 条不在了，其余都在。
      for (const id of ids.slice(0, 5)) expect(kept.has(id)).toBe(false)
      for (const id of ids.slice(5)) expect(kept.has(id)).toBe(true)
    })
  })

  test('超过 256 MiB：按最近打开保留', async () => {
    await withDb(async (fixture) => {
      // 4 MiB × 64 = 256 MiB；再存一条就必须裁掉最旧的。
      const chunk = bytes(4 * 1024 * 1024)
      const ids: string[] = []
      for (let index = 0; index < 64; index += 1) {
        fixture.advance(1000)
        ids.push(await save(fixture, `chunk${index}.bin`, bytes(4 * 1024 * 1024, index % 256)))
      }
      expect(chunk.byteLength).toBe(MAX_HISTORY_FILE_BYTES)
      fixture.advance(1000)
      ids.push(await save(fixture, 'chunk64.bin', bytes(4 * 1024 * 1024, 200)))

      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      const total = rows.reduce((sum, row) => sum + row.size, 0)
      expect(total).toBeLessThanOrEqual(MAX_HISTORY_TOTAL_BYTES)
      expect(rows).toHaveLength(64)
      expect(rows.some((row) => row.id === ids[0])).toBe(false)
      expect(rows.some((row) => row.id === ids[ids.length - 1])).toBe(true)
    })
  })
})

describe('30 天清理', () => {
  test('保存时删掉过期行', async () => {
    await withDb(async (fixture) => {
      await save(fixture, 'old.txt', bytes(2, 0x01))
      const day = 24 * 60 * 60 * 1000
      fixture.advance(HISTORY_RETENTION_DAYS * day + 1000)
      await save(fixture, 'new.txt', bytes(2, 0x02))
      const rows = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(rows.map((row) => row.name)).toEqual(['new.txt'])
    })
  })

  test('读一条过期记录 → null（过期判据在读侧也生效）', async () => {
    await withDb(async (fixture) => {
      const id = await save(fixture, 'expire.txt', bytes(2))
      const day = 24 * 60 * 60 * 1000
      fixture.advance(HISTORY_RETENTION_DAYS * day + 1)
      const row = await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, USER, id))
      expect(row).toBeNull()
      // 还没清理，行还在库里 —— 说明「读不到」不是「被删了」。
      await fixture.transaction((session) => pruneExpired(fixture.ctx, session))
      const after = await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))
      expect(after).toHaveLength(0)
    })
  })

  test('30 天边界：截止时刻之前 1ms 仍可读，正好到点即不可读', async () => {
    await withDb(async (fixture) => {
      const day = 24 * 60 * 60 * 1000
      const id = await save(fixture, 'edge.txt', bytes(1, 0x11))

      // 读侧判据是 `opened_at > cutoff`（严格大于），清理判据是 `<= cutoff`（含）。
      fixture.advance(HISTORY_RETENTION_DAYS * day - 1)
      expect(await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, USER, id))).not.toBeNull()

      fixture.advance(1)
      expect(await fixture.read((session) => readHistory(fixture.ctx, session, TENANT, USER, id))).toBeNull()

      await fixture.transaction((session) => pruneExpired(fixture.ctx, session))
      expect(await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))).toHaveLength(0)
    })
  })
})

describe('删除与清空', () => {
  test('删一条只影响该用户', async () => {
    await withDb(async (fixture) => {
      const id = await save(fixture, 'x.txt', bytes(2))
      await save(fixture, 'x.txt', bytes(2), { tenantId: TENANT, userId: OTHER })
      await fixture.transaction((session) => removeHistory(fixture.ctx, session, TENANT, USER, id))
      expect(await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))).toHaveLength(0)
      expect(await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, OTHER))).toHaveLength(1)
    })
  })

  test('清空只清当前用户', async () => {
    await withDb(async (fixture) => {
      await save(fixture, 'a.txt', bytes(2, 1))
      await save(fixture, 'b.txt', bytes(2, 2))
      await save(fixture, 'c.txt', bytes(2, 3), { tenantId: TENANT, userId: OTHER })
      await fixture.transaction((session) => clearHistory(fixture.ctx, session, TENANT, USER))
      expect(await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, USER))).toHaveLength(0)
      expect(await fixture.read((session) => listHistory(fixture.ctx, session, TENANT, OTHER))).toHaveLength(1)
    })
  })
})
