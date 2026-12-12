import { afterEach, describe, expect, test } from 'bun:test'
import type { MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import {
  RuntimeDriverService,
  RuntimeDriverServiceError,
} from '../backend/runtime/service.ts'
import { openSqlitePort, runtimeSource } from './support/runtime-driver-fixture.ts'

/**
 * `RuntimeDriverService` 的**行为契约**（真 SQLite，不是记录 SQL 的假连接）。
 *
 * 这些断言选的都是「页面看不出来、采集现场才出事」的格子：
 *
 * - 新建恒停用 —— 编译通过不等于设备协议正确，不能让保存顺手进采集；
 * - 同源码改名保留启用，源码变化强制停用并推进版本 —— 版本是 worker 比对基线；
 * - 协议名不可改 —— 它是装配、点位地址与 `driverId` 的对齐键；
 * - 内置同名拒绝 —— 一份协议只能有一条实现；
 * - 坏 descriptor 只降级那一行 —— 一条手工改坏的记录不能让整个阵列 500；
 * - 启用前重算哈希 —— 保存后被改过的源码不能直接激活。
 *
 * ## 为什么直接调 service
 *
 * HTTP 状态映射与权限已由 `runtime-driver-controller.test.ts` 覆盖；这里要证明
 * 的是「什么时候写库、写哪些列、版本怎么变」。那些判据在 `repository.ts` 的
 * 条件更新里，只有真库的真实受影响行数能证明。
 */

const opened: { dispose: () => Promise<void> }[] = []

type StoredRow = {
  readonly protocol: string
  readonly name: string
  readonly source: string
  readonly descriptor: string
  readonly enabled: number
  readonly version: number
  readonly hash: string
}

afterEach(async () => {
  while (opened.length > 0) await opened.pop()?.dispose()
})

async function harness(): Promise<{
  readonly service: RuntimeDriverService
  readonly database: MemoryDatabase['native']
}> {
  const fixture = await openSqlitePort()
  opened.push(fixture)
  return {
    service: new RuntimeDriverService(fixture.port),
    database: fixture.database,
  }
}

function rowOf(database: MemoryDatabase['native'], id: string): StoredRow | null {
  const row = database.prepare(
    'SELECT protocol, name, source, descriptor, enabled, version, hash FROM iot_driver_source WHERE id = ?',
  ).get(id) as StoredRow | undefined
  return row ?? null
}

function countOf(database: MemoryDatabase['native']): number {
  const row = database.prepare('SELECT COUNT(*) AS total FROM iot_driver_source').get() as { total: number }
  return row.total
}

async function errorOf(action: Promise<unknown>): Promise<RuntimeDriverServiceError> {
  const error = await action.then(
    () => undefined,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(RuntimeDriverServiceError)
  return error as RuntimeDriverServiceError
}

describe('RuntimeDriverService 新建与校验', () => {
  test('新建行恒停用、版本从 1 开始，显示名缺省取协议名', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })

    expect(created).toMatchObject({
      origin: 'runtime',
      protocol: 'contract-line',
      name: 'contract-line',
      enabled: false,
      version: 1,
      transportKind: 'tcp',
    })
    expect(created.descriptor?.capabilities.maxBytesPerRequest).toBe(240)

    const row = rowOf(database, created.id)
    expect(row).toMatchObject({ protocol: 'contract-line', enabled: 0, version: 1 })
    // 哈希由源码内容算，不含控制台/时间等外部状态；两次同一源码必须同哈希。
    expect(row?.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  test('校验失败返回诊断且一行都不写；合法源码返回声明', async () => {
    const { service, database } = await harness()
    const invalid = await service.validate({ source: 'export default function (' })
    expect(invalid).toMatchObject({
      valid: false,
      diagnostic: { code: 'SYNTAX' },
    })
    expect(invalid.descriptor).toBeUndefined()

    const template = await service.validate({ source: service.template().template })
    expect(template).toMatchObject({
      valid: true,
      descriptor: { protocol: 'example-line' },
    })

    const valid = await service.validate({ source: runtimeSource() })
    expect(valid).toMatchObject({
      valid: true,
      descriptor: {
        protocol: 'contract-line',
        transportKind: 'tcp',
        capabilities: { maxBytesPerRequest: 240 },
      },
    })
    expect(countOf(database)).toBe(0)
  })

  test('创建时源码不合法抛 SOURCE_INVALID，并带同一份诊断', async () => {
    const { service, database } = await harness()
    const error = await errorOf(service.create({ source: 'const x = 1' }))
    expect(error.code).toBe('SOURCE_INVALID')
    expect(error.diagnostic?.code).toBe('NO_DEFAULT_EXPORT')
    expect(countOf(database)).toBe(0)
  })

  test('运行期协议重名由唯一索引拦下，翻译成 PROTOCOL_CONFLICT', async () => {
    const { service, database } = await harness()
    await service.create({ source: runtimeSource() })

    const error = await errorOf(service.create({ source: runtimeSource() }))
    expect(error.code).toBe('PROTOCOL_CONFLICT')
    expect(error.message).toContain('contract-line')
    expect(countOf(database)).toBe(1)
  })

  test('与内置驱动同名被 DUPLICATE_PROTOCOL 拒绝，且不落库', async () => {
    const { service, database } = await harness()
    const source = runtimeSource('modbus-tcp', 502)

    const validation = await service.validate({ source })
    expect(validation).toMatchObject({
      valid: false,
      diagnostic: { code: 'DUPLICATE_PROTOCOL' },
    })

    const error = await errorOf(service.create({ source }))
    expect(error.code).toBe('SOURCE_INVALID')
    expect(error.diagnostic?.code).toBe('DUPLICATE_PROTOCOL')
    expect(countOf(database)).toBe(0)
  })
})

describe('RuntimeDriverService 更新与协议名', () => {
  test('同源码改名保留启用状态与版本', async () => {
    const { service, database } = await harness()
    const source = runtimeSource()
    const created = await service.create({ source })
    const enabled = await service.enable(created.id)
    expect(enabled.enabled).toBe(true)

    const updated = await service.update(created.id, { name: '契约显示名', source })
    expect(updated).toMatchObject({
      name: '契约显示名',
      enabled: true,
      version: 1,
    })
    expect(rowOf(database, created.id)).toMatchObject({
      enabled: 1,
      version: 1,
      name: '契约显示名',
    })
  })

  test('源码变化强制停用，版本 +1，显示名回落为协议名', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })
    await service.enable(created.id)

    // 只改端口也必须算源码变化：驱动声明已经不同，旧哈希不再可信。
    const updated = await service.update(created.id, { source: runtimeSource('contract-line', 9101) })
    expect(updated).toMatchObject({
      protocol: 'contract-line',
      name: 'contract-line',
      enabled: false,
      version: 2,
    })
    expect(rowOf(database, created.id)).toMatchObject({
      enabled: 0,
      version: 2,
      name: 'contract-line',
    })
  })

  test('重复启用、重复停用都是幂等的，不推进版本', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })

    expect((await service.enable(created.id)).enabled).toBe(true)
    expect((await service.enable(created.id)).enabled).toBe(true)
    expect((await service.disable(created.id)).enabled).toBe(false)
    expect((await service.disable(created.id)).enabled).toBe(false)
    expect(rowOf(database, created.id)).toMatchObject({ enabled: 0, version: 1 })
  })

  test('源码里的协议名不可改，且失败时不动行', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })
    await service.enable(created.id)

    const error = await errorOf(service.update(created.id, {
      source: runtimeSource('contract-line-next'),
    }))
    expect(error.code).toBe('PROTOCOL_IMMUTABLE')
    expect(error.message).toContain('contract-line')
    expect(rowOf(database, created.id)).toMatchObject({
      protocol: 'contract-line',
      enabled: 1,
      version: 1,
    })
  })
})

describe('RuntimeDriverService 列表与启用基线', () => {
  test('坏 descriptor 只让那一行带 validationError，列表其余照常', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })
    database.prepare('UPDATE iot_driver_source SET descriptor = ? WHERE id = ?')
      .run('{"protocol":', created.id)

    const rows = await service.list()
    const runtime = rows.filter((item) => item.origin === 'runtime')
    expect(runtime).toHaveLength(1)
    expect(runtime[0]).toMatchObject({
      id: created.id,
      protocol: 'contract-line',
      enabled: false,
      validationError: expect.stringContaining('descriptor'),
    })
    expect(runtime[0]?.descriptor).toBeUndefined()
    expect(runtime[0]?.transportKind).toBeUndefined()
    // 内置行不依赖运行期表的坏数据，阵列不能整体 500。
    expect(rows.filter((item) => item.origin === 'builtin').length).toBeGreaterThan(0)
  })

  test('worker 输入只含启用行，声明与版本原样交出', async () => {
    const { service } = await harness()
    const created = await service.create({ source: runtimeSource(), name: '契约运行线' })
    expect(await service.enabledSources()).toEqual([])

    await service.enable(created.id)
    const sources = await service.enabledSources()
    expect(sources).toHaveLength(1)
    expect(sources[0]).toMatchObject({
      id: created.id,
      protocol: 'contract-line',
      name: '契约运行线',
      version: 1,
      descriptor: { protocol: 'contract-line', transportKind: 'tcp' },
    })
    expect(sources[0]?.source).toContain("protocol: 'contract-line'")

    await service.disable(created.id)
    expect(await service.enabledSources()).toEqual([])
  })

  test('启用前重算哈希：与库里不一致回 VERSION_CONFLICT，并留下停用草稿', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })
    const savedHash = created.hash
    // 模拟保存后被手工改库：源码仍是那份能执行的源码，哈希基线却已失真。
    database.prepare('UPDATE iot_driver_source SET hash = ? WHERE id = ?')
      .run('0000000000000000000000000000000000000000000000000000000000000000', created.id)

    const error = await errorOf(service.enable(created.id))
    expect(error.code).toBe('VERSION_CONFLICT')
    expect(error.message).toContain('哈希')

    expect(rowOf(database, created.id)).toMatchObject({
      enabled: 0,
      version: 2,
      hash: savedHash,
    })
  })

  test('启用中的行拒绝删除；停用后可删，再删报 NOT_FOUND', async () => {
    const { service, database } = await harness()
    const created = await service.create({ source: runtimeSource() })
    await service.enable(created.id)

    const enabledError = await errorOf(service.remove(created.id))
    expect(enabledError.code).toBe('ENABLED')
    expect(countOf(database)).toBe(1)

    await service.disable(created.id)
    await service.remove(created.id)
    expect(countOf(database)).toBe(0)

    const missing = await errorOf(service.remove(created.id))
    expect(missing.code).toBe('NOT_FOUND')
  })
})
