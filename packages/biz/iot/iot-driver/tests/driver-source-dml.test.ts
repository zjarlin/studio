import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  deleteDriverSourceRow,
  findDriverSourceRow,
  insertDriverSource,
  setDriverSourceEnabled,
  updateDriverSourceRow,
  type DriverSourceDbPort,
  type DriverSourceUpdate,
  type NewDriverSource,
} from '../backend/runtime/repository.ts'
import { openPostgresPort, openSqlitePort } from './support/runtime-driver-fixture.ts'

/**
 * `iot_driver_source` 写侧（ts-grm 0.0.15 DML）的**双方言对拍**。
 *
 * ## 为什么要这份用例
 *
 * `runtime-driver-service.test.ts` 用 sql.js 夹具跑 service 全流程；这里只盯
 * `repository.ts` 的四个写函数在**两种方言**上的形状：
 *
 * 1. `insertDriverSource`：库侧默认值（`enabled = 0` / `version = 1` / 时间列）与
 *    显式常量是否落成同一行；
 * 2. `updateDriverSourceRow`：`version = version + 1` 是库侧表达式（不是进程算的
 *    `expected + 1`），`where id AND version` 命中 0 行时真的 0 行；
 * 3. `setDriverSourceEnabled`：乐观锁条件写，`enabled` 是 `0 / 1`；
 * 4. `deleteDriverSourceRow`：按 id 删，命中行数回传。
 *
 * 反例：
 * - 过期 `expectedVersion` 的条件更新必须 0 行（不能改到别人的版本）；
 * - `protocol` 唯一索引两行冲突必须抛（两个方言的错误类不同，断言只要求抛）；
 * - 不存在的 id 上传/删都是 0 行，不抛。
 *
 * 属性用例：任意版本号 `expectedVersion = 1..n` 的可达性（通过重复更新把版本推到 n），
 * 断言「版本 == 更新次数 + 1」—— 这把「`version + 1` 是库侧算的」这件事从单例
 * 推广到「连续 n 次更新后仍然对」。
 */
function newSource(id: string, protocol: string): NewDriverSource {
  return {
    id,
    protocol,
    name: `name-${protocol}`,
    source: `export default function createDriver() { return { protocol: '${protocol}' } }`,
    descriptor: JSON.stringify({ protocol }),
    hash: `hash-${protocol}`,
  }
}

function updateOf(id: string, version: number, changed: boolean): DriverSourceUpdate {
  const base = newSource(id, `proto-${id}`)
  return {
    ...base,
    protocol: base.protocol,
    sourceChanged: changed,
    expectedVersion: version,
  }
}

interface Dialect {
  readonly name: string
  readonly open: () => Promise<{ readonly port: DriverSourceDbPort; readonly dispose: () => Promise<void> }>
  readonly clean: (port: DriverSourceDbPort) => Promise<void>
}

const sqliteDialect: Dialect = {
  name: 'sql.js',
  open: async () => {
    const opened = await openSqlitePort()
    return { port: opened.port, dispose: opened.dispose }
  },
  clean: async (port) => {
    await port.client().rawSql('DELETE FROM iot_driver_source')
  },
}

const postgresDialect: Dialect = {
  name: 'PostgreSQL',
  open: async () => {
    const opened = await openPostgresPort()
    return { port: opened.port, dispose: opened.dispose }
  },
  clean: async (port) => {
    await port.client().rawSql('DELETE FROM iot_driver_source')
  },
}

for (const dialect of [sqliteDialect, postgresDialect]) {
  describe(`iot_driver_source 写侧 DML（${dialect.name}）`, () => {
    let port: DriverSourceDbPort
    let dispose: () => Promise<void>

    beforeAll(async () => {
      const opened = await dialect.open()
      port = opened.port
      dispose = opened.dispose
    })

    afterAll(async () => {
      await dispose()
    })

    test('插入：新行恒停用、版本从 1 起、时间列由库填', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-1'))
      const row = await findDriverSourceRow(port, 'd-1')
      expect(row).not.toBeNull()
      expect(row).toMatchObject({
        id: 'd-1',
        protocol: 'proto-1',
        name: 'name-proto-1',
        enabled: 0,
        version: 1,
        hash: 'hash-proto-1',
      })
      // 时间列不能是空串：要么库默认填了文本，要么驱动读成 Date 再归一成 ISO。
      expect(row?.create_time).not.toBe('')
      expect(row?.update_time).not.toBe('')
    })

    test('插入重名的协议被唯一索引拦下（不静默覆盖）', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-dup'))
      await expect(insertDriverSource(port, newSource('d-2', 'proto-dup'))).rejects.toThrow()
      expect(await findDriverSourceRow(port, 'd-2')).toBeNull()
    })

    test('条件更新：版本命中才改；过期版本 0 行、行不变', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-1'))
      // 行已存在；更新成同协议的改名（sourceChanged = false，不动版本）。
      const hit = await updateDriverSourceRow(port, {
        ...newSource('d-1', 'proto-1'),
        name: 'renamed',
        sourceChanged: false,
        expectedVersion: 1,
      })
      expect(hit).toBe(1)
      expect((await findDriverSourceRow(port, 'd-1'))?.name).toBe('renamed')

      // 过期版本（库里已经是 1）→ 0 行，name 不能被改掉。
      const missed = await updateDriverSourceRow(port, {
        ...newSource('d-1', 'proto-1'),
        name: 'stale-write',
        sourceChanged: false,
        expectedVersion: 0,
      })
      expect(missed).toBe(0)
      expect((await findDriverSourceRow(port, 'd-1'))?.name).toBe('renamed')
    })

    test('源码变化：version 由库侧 +1（不是进程算的），enabled 归 0', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-1'))
      // 先启用（version 1），再改源码 → version 2、enabled 0。
      expect(await setDriverSourceEnabled(port, 'd-1', true, 1)).toBe(1)
      expect((await findDriverSourceRow(port, 'd-1'))?.enabled).toBe(1)

      const updated = await updateDriverSourceRow(port, {
        ...newSource('d-1', 'proto-1'),
        source: 'export default function createDriver() { return { protocol: "proto-1", v: 2 } }',
        descriptor: JSON.stringify({ protocol: 'proto-1', v: 2 }),
        hash: 'hash-proto-1-v2',
        sourceChanged: true,
        expectedVersion: 1,
      })
      expect(updated).toBe(1)
      const row = await findDriverSourceRow(port, 'd-1')
      expect(row).toMatchObject({ enabled: 0, version: 2, hash: 'hash-proto-1-v2' })
    })

    test('启用 / 停用：条件带版本，命中才改', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-1'))
      expect(await setDriverSourceEnabled(port, 'd-1', true, 1)).toBe(1)
      expect((await findDriverSourceRow(port, 'd-1'))?.enabled).toBe(1)
      // 过期版本（库里还是 1）→ 0 行，仍是启用。
      expect(await setDriverSourceEnabled(port, 'd-1', false, 0)).toBe(0)
      expect((await findDriverSourceRow(port, 'd-1'))?.enabled).toBe(1)
      expect(await setDriverSourceEnabled(port, 'd-1', false, 1)).toBe(1)
      expect((await findDriverSourceRow(port, 'd-1'))?.enabled).toBe(0)
    })

    test('删除：命中回 1，不存在的 id 回 0 且不抛', async () => {
      await dialect.clean(port)
      await insertDriverSource(port, newSource('d-1', 'proto-1'))
      expect(await deleteDriverSourceRow(port, 'd-1')).toBe(1)
      expect(await findDriverSourceRow(port, 'd-1')).toBeNull()
      expect(await deleteDriverSourceRow(port, 'd-1')).toBe(0)
    })

    test('不存在的 id 上更新 / 启用：0 行，不抛', async () => {
      await dialect.clean(port)
      expect(await setDriverSourceEnabled(port, 'missing', true, 1)).toBe(0)
      expect(await updateDriverSourceRow(port, {
        ...newSource('missing', 'proto-missing'),
        sourceChanged: false,
        expectedVersion: 1,
      })).toBe(0)
      expect(await findDriverSourceRow(port, 'missing')).toBeNull()
    })

    test('属性：连续 n 次源码更新后 version == n + 1（库侧 +1 累加正确）', async () => {
      await fc.assert(fc.asyncProperty(fc.integer({ min: 1, max: 5 }), async (n) => {
        await dialect.clean(port)
        await insertDriverSource(port, newSource('d-prop', 'proto-prop'))
        for (let i = 1; i <= n; i += 1) {
          const affected = await updateDriverSourceRow(port, {
            ...newSource('d-prop', 'proto-prop'),
            source: `export default function createDriver() { return { protocol: 'proto-prop', n: ${i} } }`,
            descriptor: JSON.stringify({ protocol: 'proto-prop', n: i }),
            hash: `hash-${i}`,
            sourceChanged: true,
            expectedVersion: i,
          })
          expect(affected).toBe(1)
        }
        const row = await findDriverSourceRow(port, 'd-prop')
        expect(row?.version).toBe(n + 1)
      }), { numRuns: 5 })
    })
  })
}
