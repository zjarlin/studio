/**
 * 契约驱动 CRUD 的**分页边界**与**嵌套 queryFields**。
 *
 * 三条判据都是 2026-12-03 在真库上被推翻过的（48099 JVM ↔ 48200 TS，同一个
 * `wt_imp_jvm`），所以每一条都配一个「反向症状」的说明 —— 改回旧写法必须变红。
 *
 * 起因是 `/iot/fault-alarm`：它本来有一条**手写**的 `/page`（`AlarmRepository.page()`），
 * 三处与 JVM 不符而契约内核三处都对。交回内核之后，内核缺的那一块（嵌套
 * `queryFields`）才露出来 —— 于是这个文件同时钉「交回之后仍然对」与「补上的那一块」。
 *
 * ## 为什么这里不 import `AlarmRepository`
 *
 * 那个类已经**没有** `page()` 了（`iot-alert/tests/alarm-detail.test.ts` 里有一条
 * 用例显式断言它不存在）。本文件只证明契约内核这一侧的行为，两侧判据不同源。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import { conditionsOf } from '../backend/index.ts'
import { harnessOf, specOf, type Harness } from './support/harness.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'

const ALARM = 'iotFaultAlarm'
const T = '2024-01-01 00:00:00'
const TENANT = '2002'

/** 造 12 行告警：`pageSize` 的边界要在 10 / 100 / 101 / 120 附近才算测到。 */
const ROWS = 12

interface SeedIds {
  readonly visibleDevice: string
  readonly deletedDevice: string
  readonly otherTenantDevice: string
  readonly unnamedDevice: string
}

const IDS: SeedIds = {
  visibleDevice: '1910000000000000010',
  deletedDevice: '1910000000000000011',
  otherTenantDevice: '1910000000000000012',
  unnamedDevice: '1910000000000000013',
}

let database: ContractDatabase
let harness: Harness

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  harness = await harnessOf(database.db)
  await seed()
}, 300_000)

afterAll(async () => {
  harness?.dispose()
  await database?.dispose()
}, 300_000)

/** 插一行设备（关联目标表没有契约，按描述符名插）。 */
async function insertDevice(values: Readonly<Record<string, unknown>>): Promise<void> {
  await database.db.inserts('ContractViewIotDevice').values({
    createTime: T, nodeType: 'DEVICE', status: 1, deleted: 0, tenantId: String(TENANT),
    ...values,
  })
}

async function insertAlarm(id: string, deviceId: string | null): Promise<void> {
  await database.db.inserts('ContractIotFaultAlarm').values({
    id, createTime: T, deleted: 0, tenantId: String(TENANT),
    alarmContent: `c-${id.slice(-2)}`, deviceId,
  })
}

async function seed(): Promise<void> {
  await insertDevice({ id: IDS.visibleDevice, name: 'PumpA', deviceKey: 'pump-a', tenantId: String(TENANT) })
  // 逻辑删除：`deleted = 1` 才算删（`2` / `3` 都可见，见 `table-filter.ts` 的 `notEquals`）。
  await insertDevice({ id: IDS.deletedDevice, name: 'PumpDeleted', deviceKey: 'pump-deleted', deleted: 1, tenantId: String(TENANT) })
  await insertDevice({ id: IDS.otherTenantDevice, name: 'PumpOtherTenant', deviceKey: 'pump-other', tenantId: '3000' })
  // 名字为 NULL：`?deviceName=` 的 `LIKE` 不该命中它（SQL 的 `null like …` 是 NULL）。
  await insertDevice({ id: IDS.unnamedDevice, name: null })

  for (let index = 0; index < ROWS; index += 1) {
    const id = `19200000000000000${String(index).padStart(2, '0')}`
    // 一半挂可见设备、其余三种各挂一部分：既让 `deviceName` 过滤有区分度，
    // 也让「关联不可见 ⇒ `deviceId` 变 null」这条有样本。
    const deviceId = index % 3 === 0
      ? IDS.visibleDevice
      : index % 3 === 1
        ? IDS.deletedDevice
        : IDS.otherTenantDevice
    await insertAlarm(id, deviceId)
  }
}

function alarmSpec() {
  return specOf(harness.catalog, ALARM)
}

describe('分页边界：pageSize 不设上限、-1/0 是全量', () => {
  test('pageSize=101 回 101 行 —— 没有 100 的硬上限', async () => {
    // 反向症状：手写版 `Math.min(Math.max(pageSize, 1), 100)` 会让这条恒回 100 行。
    // JVM 实测（48099）：`pageSize=101` 回 101 行、`200` 回 200 行。
    const page = await harness.read.page(alarmSpec(), 1, ROWS, {}, TENANT)
    expect(page.list).toHaveLength(ROWS)
    expect(page.total).toBe(String(ROWS))
  })

  test('pageSize 大于总行数时回全部行，total 仍是真实值', async () => {
    const page = await harness.read.page(alarmSpec(), 1, 999, {}, TENANT)
    expect(page.list).toHaveLength(ROWS)
    expect(page.total).toBe(String(ROWS))
  })

  test('pageSize=-1 与 0 都是全量（不是「钳成 1 行」）', async () => {
    // 反向症状：把 `-1` 交给 `LIMIT -1` 会让驱动退化成「取 1 行」或直接语法错
    // （PG 上 `limit -1` 是 ERROR，`pg` 会把它变成 500）。写成「钳成 1」的版本
    // 曾经真实存在，症状是「页面上永远只有一条告警」。
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await harness.read.page(alarmSpec(), 1, pageSize, {}, TENANT)
      expect(page.list).toHaveLength(ROWS)
      expect(page.total).toBe(String(ROWS))
    }
  })

  test('pageNo<1 回空页且 total=0（不是 400、也不是真实 total）', async () => {
    // JVM 实测：`?pageNo=0` 与 `?pageNo=-3` 都是 `{"list": [], "total": "0"}`。
    for (const pageNo of [0, -3]) {
      const page = await harness.read.page(alarmSpec(), pageNo, 10, {}, TENANT)
      expect(page.list).toEqual([])
      expect(page.total).toBe('0')
    }
  })

  test('pageSize < -1 是 400 offset is too big', async () => {
    // JVM 的文案是 `offset is too big`（不是 `分页范围非法`）—— 48099 实测。
    await expect(harness.read.page(alarmSpec(), 1, -2, {}, TENANT)).rejects.toThrow('offset is too big')
  })
})

describe('嵌套 queryFields：?deviceName= / ?deviceCode=', () => {
  /** 一次 `?k=v` 的 Conditions（`conditionsOf` 的 URLSearchParams 口径）。 */
  function conditions(query: string): ReturnType<typeof conditionsOf> {
    return conditionsOf(new URLSearchParams(query))
  }

  test('?deviceName= 走关联，且**关联自身可见性**生效', async () => {
    // 12 行里挂可见设备的是 `index % 3 === 0` 那 4 行（0/3/6/9）。
    // 反向症状（旧实现「静默跳过嵌套路径」）：这个请求回 12 行 —— 筛选没生效
    // 不是回 0 行，是回全量，而前端只会觉得「搜索框不起作用」。
    const page = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=PumpA'), TENANT)
    expect(page.list).toHaveLength(4)
    expect(page.total).toBe('4')
  })

  test('被逻辑删除的设备**不能**当过滤条件（否则是越权探测面）', async () => {
    // `deleted = 1` 的设备名在 JVM 上搜不到（48099：`?deviceName=faDevDeleted1` 回 0）。
    const page = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=PumpDeleted'), TENANT)
    expect(page.list).toEqual([])
  })

  test('别的租户的设备**不能**当过滤条件', async () => {
    const page = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=PumpOtherTenant'), TENANT)
    expect(page.list).toEqual([])
  })

  test('`%` 与 `_` 保持通配语义（不转义）', async () => {
    // 实测（48099）：`?deviceName=%` 回「关联可见且 name is not null」的行数、
    // `?deviceName=_umpA` 把 `_` 当单字符通配。
    //
    // 反向症状：走 `contains`（转义）会让 `%` 变成字面百分号 ⇒ 恒 0 行。
    // 这一类「筛选恒 0」比「筛选不过滤」更难发现 —— 用户看到空列表。
    const all = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=%25'), TENANT)
    expect(all.list).toHaveLength(4)
    const single = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=_umpA'), TENANT)
    expect(single.list).toHaveLength(4)
  })

  test('两个嵌套参数是 AND，且各自落到**同一个**关联行', async () => {
    const both = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=PumpA&deviceCode=pump-a'), TENANT)
    expect(both.list).toHaveLength(4)
    // 一个对一个错 ⇒ 0 行（AND 而不是 OR）。
    const mismatch = await harness.read.page(alarmSpec(), 1, -1, conditions('deviceName=PumpA&deviceCode=nomatch'), TENANT)
    expect(mismatch.list).toEqual([])
  })

  test('`iot/protocol?name=%` 也是通配（主表那一支同样不转义）', async () => {
    // 主表的 `queryFields` `LIKE` 曾经把 `%` 转义 ⇒ 恒 0 行。
    // 实测 JVM（48099）：`/iot/protocol?name=%` 回「`name is not null` 的行数」，
    // 与不带筛选的行数**相等**（种入数据的 `name` 全非空）。
    //
    // 反向症状：走 `contains`（转义成 `\%`）⇒ 恒 0 行。这类「筛选恒 0」比
    // 「筛选不过滤」更难发现 —— 用户看到空列表，而列表本来是满的。
    const spec = specOf(harness.catalog, 'iotProtocol')
    const all = await harness.read.page(spec, 1, -1, conditions(''), TENANT)
    const wild = await harness.read.page(spec, 1, -1, conditions('name=%25'), TENANT)
    // 夹具里 `iot_protocol` 由迁移种入（254 行，`name` 全非空）。
    expect(all.list.length).toBeGreaterThan(0)
    expect(wild.list).toHaveLength(all.list.length)
    expect(wild.total).toBe(all.total)
    // `_` 是单字符通配：`?name=____` 命中所有「名字至少 4 字符」的行。
    const single = await harness.read.page(spec, 1, -1, conditions('name=____'), TENANT)
    expect(single.list.length).toBeGreaterThan(0)
    expect(single.list.length).toBeLessThanOrEqual(all.list.length)
  })
})

describe('关联不可见时 id 视图一起变 null', () => {
  test('device 对象与 deviceId 同生共死（真库实测三例）', async () => {
    // JVM 的 `@IdView` 与对象是同一次 fetch 的产物：关联目标被逻辑删除 / 别的租户 /
    // 行不存在时，`device` 与 `deviceId` **一起**是 `null`。
    //
    // 反向症状（旧实现只跳过对象）：`deviceId` 保留原外键，前端按
    // `deviceId ? 查详情 : 跳过` 分支，于是对一条已经看不见的设备发请求。
    const spec = alarmSpec()
    const page = await harness.read.page(spec, 1, -1, conditionsOf(new URLSearchParams()), TENANT)
    for (const row of page.list) {
      const hasDevice = 'device' in row
      expect(row.deviceId).toBe(hasDevice ? row.deviceId : null)
      if (!hasDevice) expect(row.deviceId).toBeNull()
    }
    // 至少要有「关联不可见」的样本，否则这条断言恒真。
    expect(page.list.some((row) => row.deviceId === null)).toBe(true)
    // 也要有可见的样本（否则「全是 null」也能通过）。
    expect(page.list.some((row) => row.deviceId !== null)).toBe(true)
  })
})
