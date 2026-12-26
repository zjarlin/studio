/**
 * `platform_cache_entry` 上的那份缓存，与挂在上面的上传进度。
 *
 * ## 这份用例守的三件事
 *
 * 1. **`InMemoryCacheStore` 与 SQL 实现同形**。它是 `route.test.ts` 的替身：那份
 *    用例没有数据库，进度逻辑却在它上面跑。替身的过期判据只要与 SQL 差一点，
 *    「替身绿、生产红」就会在扩容当天才现形。
 * 2. **两种方言的 SQL 各自成立**。`PlatformCacheStore` 里 `expires_at` 的写法按
 *    `connection.dialect` 分叉（`unixepoch()` vs `CURRENT_TIMESTAMP + INTERVAL`），
 *    这里跑的是 sql.js 那一支；PG 那一支由
 *    `backend-ts/tests/database/file-postgres.test.ts` 在真库上验。
 * 3. **进度服务写进去的值是「协议形状」**。灰度期 JVM 与 TS 两个实现共用同一个
 *    namespace，值必须逐字段可互读 —— 所以断言的是**原始字符串**，不是读回来的对象。
 *
 * ## 依据
 *
 * Kotlin 侧：`FileUploadProgress.kt`（namespace / TTL / 文案）、
 * `PostgresCacheStore.kt` 与 `SqliteCacheStore.kt`（两条同形 SQL）。
 * JVM 的响应快照来自 `/root/wt-probe/f8.py`。
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  CacheStore,
  InMemoryCacheStore,
  PlatformCacheStore,
  PlatformFileUploadProgressService,
  fileUploadProgressOutput,
  uploadProgressTtlSeconds,
  type UploadProgressSnapshot,
} from '../backend/index.ts'
import { openFileSqlite, query, type FileDatabase } from './support/database.ts'

/** Kotlin `PROGRESS_CACHE_NAMESPACE` / `PROGRESS_TTL_SECONDS` —— 写死在用例里，不用被测常量自证。 */
const NAMESPACE = 'file-upload-progress'
const TTL_SECONDS = 3600

/** 现在（unix 秒），与库里的 `unixepoch()` 比时留一秒容差。 */
function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

/** 抛出的平台错误的 `{kind, message}`；不是平台错误就当场炸。 */
async function platformFailureOf(run: Promise<unknown>): Promise<{ kind: string; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) {
    throw new Error(`期待平台错误，实际是：${String(caught)}`)
  }
  return { kind: caught.kind, message: caught.message }
}

describe('`InMemoryCacheStore`：替身与 SQL 的判据必须同形', () => {
  test('写读回环、覆盖同一键、delete 之后回 null', async () => {
    const store = new InMemoryCacheStore()
    expect(await store.get(NAMESPACE, 'k')).toBeNull()
    await store.set(NAMESPACE, 'k', 'v1', TTL_SECONDS)
    expect(await store.get(NAMESPACE, 'k')).toBe('v1')
    await store.set(NAMESPACE, 'k', 'v2', TTL_SECONDS)
    expect(await store.get(NAMESPACE, 'k')).toBe('v2')
    // 命名空间是键的一部分：同一个 key 在另一个 namespace 下没有值。
    expect(await store.get('other', 'k')).toBeNull()
    await store.delete(NAMESPACE, 'k')
    expect(await store.get(NAMESPACE, 'k')).toBeNull()
    // 删不存在的键不算失败（SQL 那边是 `DELETE` 影响 0 行）。
    await store.delete(NAMESPACE, 'k')
  })

  test('`ttl <= 0` 是**永不过期**，不是「立刻过期」', async () => {
    const store = new InMemoryCacheStore()
    for (const ttl of [0, -1]) {
      await store.set(NAMESPACE, `forever-${ttl}`, 'v', ttl)
      expect(await store.get(NAMESPACE, `forever-${ttl}`)).toBe('v')
    }
    // 等待远超 TTL 的时间也不该消失。
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(await store.get(NAMESPACE, 'forever-0')).toBe('v')
  })

  test('过期后读回 null', async () => {
    const store = new InMemoryCacheStore()
    // 亚秒 TTL：接口收的是秒（`number`），用 10 ms 让这条用例不必睡一秒。
    await store.set(NAMESPACE, 'short', 'v', 0.01)
    expect(await store.get(NAMESPACE, 'short')).toBe('v')
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(await store.get(NAMESPACE, 'short')).toBeNull()
  })
})

describe('`PlatformCacheStore`：sql.js 上的那份 SQL（`unixepoch()` 分支）', () => {
  let database: FileDatabase
  let store: PlatformCacheStore

  beforeEach(async () => {
    database = await openFileSqlite()
    store = new PlatformCacheStore(database.db)
  })

  afterEach(async () => {
    await database.dispose()
  })

  test('写读回环；同一个键再写一次是覆盖，不是插第二行', async () => {
    await store.set(NAMESPACE, 'k', 'v1', TTL_SECONDS)
    expect(await store.get(NAMESPACE, 'k')).toBe('v1')
    await store.set(NAMESPACE, 'k', 'v2', TTL_SECONDS)
    expect(await store.get(NAMESPACE, 'k')).toBe('v2')
    const rows = await query<{ namespace: string; cache_key: string; cache_value: string }>(
      database.db,
      'select namespace, cache_key, cache_value from platform_cache_entry',
    )
    expect(rows.rows).toEqual([{ namespace: NAMESPACE, cache_key: 'k', cache_value: 'v2' }])
  })

  test('`ttl > 0` 落的是**库的时钟** + N 秒（不是 JS 的 `Date.now()`）', async () => {
    await store.set(NAMESPACE, 'k', 'v', TTL_SECONDS)
    const rows = await query<{ expires_at: number | null }>(
      database.db,
      'select expires_at from platform_cache_entry where cache_key = ?',
      ['k'],
    )
    const expiresAt = Number(rows.rows[0]?.expires_at)
    // 与 `unixepoch()` 同量级：差不超过两秒（`Date.now()` 会差三个数量级）。
    expect(Math.abs(expiresAt - (nowSeconds() + TTL_SECONDS))).toBeLessThanOrEqual(2)
  })

  test('`ttl <= 0` 落 `expires_at IS NULL`（永不过期）', async () => {
    await store.set(NAMESPACE, 'k', 'v', 0)
    const rows = await query<{ expires_at: number | null }>(
      database.db,
      'select expires_at from platform_cache_entry where cache_key = ?',
      ['k'],
    )
    expect(rows.rows[0]?.expires_at).toBeNull()
    expect(await store.get(NAMESPACE, 'k')).toBe('v')
  })

  test('过期判定在 SQL 里：把 `expires_at` 挪到过去，读回 null', async () => {
    await store.set(NAMESPACE, 'k', 'v', TTL_SECONDS)
    // 直接改列而不是睡一小时：这条要证明的是 SELECT 的谓词，不是时钟。
    await query(database.db, 'update platform_cache_entry set expires_at = unixepoch() - 1')
    expect(await store.get(NAMESPACE, 'k')).toBeNull()
  })

  test('恰好等于 `unixepoch()` 也算过期（判据是 `expires_at > unixepoch()`）', async () => {
    await store.set(NAMESPACE, 'k', 'v', TTL_SECONDS)
    await query(database.db, 'update platform_cache_entry set expires_at = unixepoch()')
    expect(await store.get(NAMESPACE, 'k')).toBeNull()
  })

  test('delete 只删那一条；删不存在的键不抛', async () => {
    await store.set(NAMESPACE, 'a', '1', TTL_SECONDS)
    await store.set(NAMESPACE, 'b', '2', TTL_SECONDS)
    await store.delete(NAMESPACE, 'a')
    expect(await store.get(NAMESPACE, 'a')).toBeNull()
    expect(await store.get(NAMESPACE, 'b')).toBe('2')
    await store.delete(NAMESPACE, 'never')
  })
})

/** 记录每次 `set` 的 `(namespace, key, ttl)`，其余转给内存替身。 */
class RecordingCacheStore extends CacheStore {
  readonly writes: { namespace: string; key: string; value: string; ttl: number }[] = []
  private readonly inner = new InMemoryCacheStore()

  override async set(namespace: string, key: string, value: string, expiresInSeconds: number): Promise<void> {
    this.writes.push({ namespace, key, value, ttl: expiresInSeconds })
    await this.inner.set(namespace, key, value, expiresInSeconds)
  }

  override async get(namespace: string, key: string): Promise<string | null> {
    return await this.inner.get(namespace, key)
  }

  override async delete(namespace: string, key: string): Promise<void> {
    await this.inner.delete(namespace, key)
  }
}

describe('`PlatformFileUploadProgressService`：进度逻辑（存储换成内存替身）', () => {
  let store: RecordingCacheStore
  let progress: PlatformFileUploadProgressService

  beforeEach(() => {
    store = new RecordingCacheStore()
    progress = new PlatformFileUploadProgressService(store)
  })

  test('从没开始过的 uploadId 回 `WAITING`，`updateTime` 是**当下**的毫秒串', async () => {
    const before = Date.now()
    const snapshot = await progress.get('never-seen')
    expect(snapshot).toMatchObject({
      uploadId: 'never-seen',
      status: 'WAITING',
      totalBytes: '0',
      uploadedBytes: '0',
      percent: 0,
      fileId: null,
      errorMessage: null,
    })
    // 三个 `Long` 字段是字符串，`percent` 是数字 —— 与 `f8.py` 的 JVM 快照同形。
    expect(typeof snapshot.updateTime).toBe('string')
    expect(Number(snapshot.updateTime)).toBeGreaterThanOrEqual(before)
    // 没开始过就**不写**缓存：读一次不该凭空造出一行。
    expect(store.writes).toHaveLength(0)
  })

  test('start → report → complete 的轨迹：0% → 25% → 100% 且带上 fileId', async () => {
    await progress.start('p-1', 20)
    expect(await progress.get('p-1')).toMatchObject({ status: 'UPLOADING', totalBytes: '20', uploadedBytes: '0', percent: 0 })
    await progress.report('p-1', 20, 5)
    expect(await progress.get('p-1')).toMatchObject({ status: 'UPLOADING', uploadedBytes: '5', percent: 25, fileId: null })
    await progress.complete('p-1', 20, '2080523674778288146')
    expect(await progress.get('p-1')).toMatchObject({
      status: 'COMPLETED',
      totalBytes: '20',
      uploadedBytes: '20',
      percent: 100,
      // 19 位编号原样保留：`fileId` 在这一层是**字符串**，不经 `Number`。
      fileId: '2080523674778288146',
      errorMessage: null,
    })
  })

  test('`uploadedBytes` 夹到 `[0, totalBytes]`（Kotlin `coerceIn`）', async () => {
    await progress.start('p-2', 10)
    await progress.report('p-2', 10, 99)
    expect(await progress.get('p-2')).toMatchObject({ uploadedBytes: '10', percent: 100 })
    await progress.report('p-2', 10, -5)
    expect(await progress.get('p-2')).toMatchObject({ uploadedBytes: '0', percent: 0 })
  })

  test('fail：给了原因就用，没给落 `文件上传失败`', async () => {
    await progress.start('p-3', 9)
    await progress.fail('p-3', 9, 4, '文件大小与实际内容不一致')
    expect(await progress.get('p-3')).toMatchObject({
      status: 'FAILED',
      uploadedBytes: '4',
      percent: 44,
      errorMessage: '文件大小与实际内容不一致',
    })
    await progress.start('p-4', 9)
    await progress.fail('p-4', 9, 4, null)
    expect(await progress.get('p-4')).toMatchObject({ status: 'FAILED', errorMessage: '文件上传失败' })
  })

  test('`totalBytes <= 0` 是平台校验错误，且**不落库**', async () => {
    expect(await platformFailureOf(progress.start('p-5', 0)))
      .toEqual({ kind: 'validation', message: '文件大小必须大于 0' })
    expect(store.writes).toHaveLength(0)
  })

  test('`uploadId` 空串/纯空白是 `uploadId 不能为空`（不带「请求参数」前缀）', async () => {
    for (const uploadId of ['', '   ']) {
      expect(await platformFailureOf(progress.start(uploadId, 1)))
        .toEqual({ kind: 'validation', message: 'uploadId 不能为空' })
    }
    expect(await platformFailureOf(progress.get(' ')))
      .toEqual({ kind: 'validation', message: 'uploadId 不能为空' })
    // 读的那条同样不写缓存。
    expect(store.writes).toHaveLength(0)
  })

  test('写进去的是**协议形状**的 JSON：`Long` 已字符串化，键集与 JVM 快照一致', async () => {
    await progress.start('p-6', 20)
    await progress.report('p-6', 20, 7)
    const last = store.writes.at(-1)
    expect(last?.namespace).toBe(NAMESPACE)
    expect(last?.key).toBe('p-6')
    // TTL 是 Kotlin 的 3600 秒 —— 换存储时最容易静默改成毫秒 / 一天的常量。
    expect(last?.ttl).toBe(TTL_SECONDS)
    expect(TTL_SECONDS).toBe(uploadProgressTtlSeconds())
    // 逐字断言**原始字符串**的键集与类型：读回成对象再断言会放过
    // 「写进去是数字、JVM 读出来是 0」这类跨语言问题。
    const raw = JSON.parse(last?.value ?? '{}') as Record<string, unknown>
    expect(Object.keys(raw).sort()).toEqual([
      'errorMessage', 'fileId', 'percent', 'status', 'totalBytes', 'updateTime', 'uploadId', 'uploadedBytes',
    ])
    expect(raw).toMatchObject({
      uploadId: 'p-6',
      status: 'UPLOADING',
      totalBytes: '20',
      uploadedBytes: '7',
      percent: 35,
      fileId: null,
      errorMessage: null,
    })
    expect(typeof raw.updateTime).toBe('string')
  })

  test('缓存里是坏 JSON 或形状不对 → 当作没有记录（`WAITING`），不是 500', async () => {
    for (const value of ['{', 'null', '"text"', '{"uploadId":"p-7"}', '{"uploadId":"p-7","status":"UPLOADING"}']) {
      await store.delete(NAMESPACE, 'p-7')
      await store.set(NAMESPACE, 'p-7', value, TTL_SECONDS)
      expect(await progress.get('p-7')).toMatchObject({ uploadId: 'p-7', status: 'WAITING' })
    }
  })

  test('Jackson 若把 `Long` 写成数字也能读回（灰度期两种写法的兼容）', async () => {
    await store.set(NAMESPACE, 'p-8', JSON.stringify({
      uploadId: 'p-8',
      status: 'UPLOADING',
      totalBytes: 20,
      uploadedBytes: 5,
      percent: 25,
      fileId: null,
      errorMessage: null,
      updateTime: 1795559539625,
    }), TTL_SECONDS)
    expect(await progress.get('p-8')).toMatchObject({
      totalBytes: '20',
      uploadedBytes: '5',
      // `percent` 由本实现重算，不信缓存里那一列。
      percent: 25,
    })
    expect(typeof (await progress.get('p-8')).updateTime).toBe('string')
  })

  test('缓存里有 `percent` 也不采信：它由 `totalBytes` / `uploadedBytes` 重算', async () => {
    await store.set(NAMESPACE, 'p-9', JSON.stringify({
      uploadId: 'p-9',
      status: 'UPLOADING',
      totalBytes: '20',
      uploadedBytes: '5',
      percent: 99,
      fileId: null,
      errorMessage: null,
      updateTime: '1795559539625',
    }), TTL_SECONDS)
    expect((await progress.get('p-9')).percent).toBe(25)
  })

  test('`snapshot()` 与 `get()` 同一条路（SSE 用的是前者）', async () => {
    await progress.start('p-10', 4)
    expect(await progress.snapshot('p-10')).toEqual(await progress.get('p-10'))
  })

  test('`fileUploadProgressOutput` 的整数除：99% 不四舍五入成 100%', () => {
    const snapshot: UploadProgressSnapshot = {
      uploadId: 'x',
      status: 'UPLOADING',
      totalBytes: 1000,
      uploadedBytes: 999,
      fileId: null,
      errorMessage: null,
      updateTime: 0,
    }
    expect(fileUploadProgressOutput(snapshot).percent).toBe(99)
    expect(fileUploadProgressOutput({ ...snapshot, totalBytes: 0 }).percent).toBe(0)
  })
})
