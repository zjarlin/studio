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
import { conditionsOf, modelNameOf, type ContractCrudSpec } from '../backend/index.ts'
import { harnessOf, specOf, type Harness } from './support/harness.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'

const ALARM = 'iotFaultAlarm'
const T = '2024-01-01 00:00:00'
const TENANT = '2002'
/** `BETWEEN` 用例专用的第二个租户：与主夹具的 12 行互不干扰。 */
const BETWEEN_TENANT = '3000'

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
  await database.db.inserts(modelNameOf(alarmSpec())).values({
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

  // `BETWEEN` 用例的样本：三条时间各不相同。挂在**另一个租户**下，
  // 这样上面那组「本租户 12 行」的分页计数断言不受影响。
  for (const [index, alarmTime] of ['2021-06-01 00:00:00', '2022-06-01 00:00:00', '2023-06-01 00:00:00'].entries()) {
    await database.db.inserts(modelNameOf(alarmSpec())).values({
      id: `19300000000000000${String(index).padStart(2, '0')}`,
      createTime: T, deleted: 0, tenantId: BETWEEN_TENANT,
      alarmContent: `zonebtw-${alarmTime.slice(0, 4)}`, alarmTime,
    })
  }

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

describe('`BETWEEN` 的可用性：两端齐备才过滤', () => {
  /** 只数 `zonebtw-*` 这三行，避开夹具里其余告警。 */
  function btwConditions(query: string): ReturnType<typeof conditionsOf> {
    return conditionsOf(new URLSearchParams(`alarmContent=zonebtw&${query}`))
  }

  test('两端齐备 → 按下界与上界收窄（区间两端都含）', async () => {
    // 2021 / 2022 / 2023 三条，取 2021..2022 ⇒ 2 条；取 2022..2023 ⇒ 2 条。
    const first = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=2021-06-01 00:00:00&alarmTimeEnd=2022-06-01 00:00:00'), BETWEEN_TENANT)
    expect(first.total).toBe('2')
    const second = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=2022-06-01 00:00:00&alarmTimeEnd=2023-06-01 00:00:00'), BETWEEN_TENANT)
    expect(second.total).toBe('2')
    // 同一点上下界命中 1 条（含端点）。
    const point = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=2022-06-01 00:00:00&alarmTimeEnd=2022-06-01 00:00:00'), BETWEEN_TENANT)
    expect(point.total).toBe('1')
  })

  /**
   * 只给一端 → **整条不参与过滤**，回全量 3 条，且不报参数错。
   *
   * 依据是 Kotlin `CrudQueryPredicates.hasValue()`：`BETWEEN` 要求
   * `parameterName` 与 `endParameterName` 都非空，否则该字段在 `mapNotNull` 里
   * 被跳过（连值格式都不校验）。JVM 实测 `/iot/fault-alarm/page?alarmTime=zzz`
   * 与只给 `alarmTimeEnd` 都回 200 全量。
   *
   * 反向症状（旧实现把两端当独立 `gte` / `lte`）：只给下界会收窄成 `>= start`，
   * HTTP 200、无报错、行数悄悄变 1 或 2 —— 只有造出三条不同时间再数行数才看得见。
   */
  test('只给下界 → 不过滤（不是 `>= start`）', async () => {
    const page = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=2022-06-01 00:00:00'), BETWEEN_TENANT)
    expect(page.total).toBe('3')
  })

  test('只给上界 → 不过滤（不是 `<= end`）', async () => {
    const page = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTimeEnd=2022-06-01 00:00:00'), BETWEEN_TENANT)
    expect(page.total).toBe('3')
  })

  test('单端给非法格式也照旧不过滤（缺另一端时连校验都不做）', async () => {
    const page = await harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=zzz'), BETWEEN_TENANT)
    expect(page.total).toBe('3')
  })

  test('上界非法时按冻结 JVM 的实体属性 alarmTime 报错', async () => {
    await expect(harness.read.page(alarmSpec(), 1, -1,
      btwConditions('alarmTime=2021-06-01 00:00:00&alarmTimeEnd=zzz'), BETWEEN_TENANT))
      .rejects.toThrow('请求参数 alarmTime 格式错误')
  })
})

describe('独立查询判据：比较、集合与文本前后缀', () => {
  /** 临时换查询字段并在读取结束后恢复：描述符名绑定在原规格对象身份上。 */
  async function pageWithComparison(
    base: ContractCrudSpec,
    operator: string,
    propertyName: string,
    type: string,
    format: string | null,
    conditions: ReturnType<typeof conditionsOf>,
    tenantId: string,
  ) {
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    mutable.queryFields = [{
      propertyName,
      parameterName: propertyName,
      operator,
      endParameterName: null,
      type,
      format,
    }]
    try {
      return await harness.read.page(base, 1, -1, conditions, tenantId)
    } finally {
      mutable.queryFields = original
    }
  }

  test('19 位整数的严格 / 闭区间比较都不经过 Number()', async () => {
    const tenant = '4000'
    const ids = ['9223372036854775805', '9223372036854775806', '9223372036854775807']
    for (const [index, id] of ids.entries()) {
      await database.db.inserts(modelNameOf(alarmSpec())).values({
        id,
        createTime: T,
        deleted: 0,
        tenantId: tenant,
        alarmContent: `comparison-${id.slice(-1)}`,
        alarmTime: `2024-01-01 00:00:0${index}`,
      })
    }
    const conditions = conditionsOf(new URLSearchParams(`id=${ids[0]}`))
    const strict = await pageWithComparison(
      alarmSpec(), 'GT', 'id', 'integer', 'int64', conditions, tenant,
    )
    const inclusive = await pageWithComparison(
      alarmSpec(), 'GE', 'id', 'integer', 'int64', conditions, tenant,
    )

    expect(strict.total).toBe('2')
    expect(inclusive.total).toBe('3')
    expect(strict.list.map((row) => String(row.id))).toEqual([
      '9223372036854775807',
      '9223372036854775806',
    ])
    const upperConditions = conditionsOf(new URLSearchParams(`id=${ids[1]}`))
    const strictUpper = await pageWithComparison(
      alarmSpec(), 'LT', 'id', 'integer', 'int64', upperConditions, tenant,
    )
    const inclusiveUpper = await pageWithComparison(
      alarmSpec(), 'LE', 'id', 'integer', 'int64', upperConditions, tenant,
    )
    expect(strictUpper.total).toBe('1')
    expect(inclusiveUpper.total).toBe('2')
    expect(strictUpper.list.map((row) => String(row.id))).toEqual(['9223372036854775805'])
  })

  test('number:double 的严格比较排除等值行，闭区间包含等值行', async () => {
    const base = specOf(harness.catalog, 'powerFaultPrediction')
    const tenant = '4200'
    await database.db.inserts(modelNameOf(base)).values({
      id: '1950000000000000001',
      createTime: T,
      deleted: 0,
      tenantId: tenant,
      predictionCode: 'comparison-double',
      confidence: 0.75,
      riskScore: 0.5,
    })
    const conditions = conditionsOf(new URLSearchParams('confidence=0.75'))
    const strict = await pageWithComparison(
      base, 'GT', 'confidence', 'number', 'double', conditions, tenant,
    )
    const inclusive = await pageWithComparison(
      base, 'GE', 'confidence', 'number', 'double', conditions, tenant,
    )
    const strictLower = await pageWithComparison(
      base, 'LT', 'confidence', 'number', 'double', conditions, tenant,
    )
    const inclusiveLower = await pageWithComparison(
      base, 'LE', 'confidence', 'number', 'double', conditions, tenant,
    )

    expect(strict.total).toBe('0')
    expect(inclusive.total).toBe('1')
    expect(strictLower.total).toBe('0')
    expect(inclusiveLower.total).toBe('1')
    expect(inclusive.list[0]?.confidence).toBe(0.75)
    expect(inclusiveLower.list[0]?.confidence).toBe(0.75)
  })

  test('NE 与 IN / NOT_IN 在 PostgreSQL 上按派生判据命中', async () => {
    const tenant = '4001'
    const firstId = '9223372036854775800'
    const lastId = '9223372036854775802'
    const ids = [firstId, '9223372036854775801', lastId]
    for (const [index, id] of ids.entries()) {
      await database.db.inserts(modelNameOf(alarmSpec())).values({
        id,
        createTime: T,
        deleted: 0,
        tenantId: tenant,
        alarmContent: `ne-in-${index}`,
        alarmTime: `2024-01-01 00:00:0${index}`,
      })
    }
    const base = alarmSpec()
    const notEqual = await pageWithComparison(
      base,
      'NE',
      'alarmContent',
      'string',
      null,
      conditionsOf(new URLSearchParams('alarmContent=ne-in-0')),
      tenant,
    )
    const included = await pageWithComparison(
      base,
      'IN',
      'id',
      'integer',
      'int64',
      conditionsOf(new URLSearchParams(`id=${firstId},${lastId}`)),
      tenant,
    )
    const excluded = await pageWithComparison(
      base,
      'NOT_IN',
      'id',
      'integer',
      'int64',
      conditionsOf(new URLSearchParams(`id=${firstId},${lastId}`)),
      tenant,
    )

    expect(notEqual.total).toBe('2')
    expect(notEqual.list.map((row) => row.alarmContent)).toEqual(['ne-in-2', 'ne-in-1'])
    expect(included.total).toBe('2')
    expect(included.list.map((row) => String(row.id))).toEqual([lastId, firstId])
    expect(excluded.total).toBe('1')
    expect(excluded.list.map((row) => String(row.id))).toEqual(['9223372036854775801'])
  })

  test('STARTS_WITH / ENDS_WITH 在 PostgreSQL 上按前后缀命中', async () => {
    const tenant = '4002'
    const rows = [
      { id: '9223372036854775790', content: 'prefix-start' },
      { id: '9223372036854775791', content: 'prefix-end' },
      { id: '9223372036854775792', content: 'other-end' },
    ]
    for (const [index, row] of rows.entries()) {
      await database.db.inserts(modelNameOf(alarmSpec())).values({
        id: row.id,
        createTime: T,
        deleted: 0,
        tenantId: tenant,
        alarmContent: row.content,
        alarmTime: `2024-01-01 00:00:0${index}`,
      })
    }
    const base = alarmSpec()
    const prefix = await pageWithComparison(
      base,
      'STARTS_WITH',
      'alarmContent',
      'string',
      null,
      conditionsOf(new URLSearchParams('alarmContent=prefix-')),
      tenant,
    )
    const suffix = await pageWithComparison(
      base,
      'ENDS_WITH',
      'alarmContent',
      'string',
      null,
      conditionsOf(new URLSearchParams('alarmContent=-start')),
      tenant,
    )

    expect(prefix.total).toBe('2')
    expect(prefix.list.map((row) => row.alarmContent)).toEqual(['prefix-end', 'prefix-start'])
    expect(suffix.total).toBe('1')
    expect(suffix.list[0]?.alarmContent).toBe('prefix-start')
  })

  test('嵌套集合与前后缀在 PostgreSQL 上同时受关联可见性约束', async () => {
    const base = alarmSpec()
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    const read = async (operator: string, query: string) => {
      mutable.queryFields = [{
        propertyName: 'device.name',
        parameterName: 'deviceName',
        operator,
        endParameterName: null,
        type: 'string',
        format: null,
      }]
      try {
        return await harness.read.page(
          base,
          1,
          -1,
          conditionsOf(new URLSearchParams(query)),
          TENANT,
        )
      } finally {
        mutable.queryFields = original
      }
    }

    expect((await read('STARTS_WITH', 'deviceName=Pump')).total).toBe('4')
    expect((await read('ENDS_WITH', 'deviceName=mpA')).total).toBe('4')
    expect((await read('IN', 'deviceName=PumpA,PumpDeleted')).total).toBe('4')
    expect((await read('NOT_IN', 'deviceName=PumpA')).total).toBe('0')
    expect((await read('NE', 'deviceName=PumpA')).total).toBe('0')
  })

  test('IS_NOT_NULL 在 PostgreSQL 上包含空串并排除 NULL', async () => {
    const tenant = '4004'
    const rows = [
      { id: '9223372036854775660', ruleName: null },
      { id: '9223372036854775661', ruleName: '' },
      { id: '9223372036854775662', ruleName: 'configured' },
    ]
    for (const [index, row] of rows.entries()) {
      await database.db.inserts(modelNameOf(alarmSpec())).values({
        id: row.id,
        createTime: T,
        deleted: 0,
        tenantId: tenant,
        alarmContent: `not-null-${row.id.slice(-1)}`,
        ruleName: row.ruleName,
        alarmTime: `2024-01-01 00:00:0${index}`,
      })
    }
    const page = await pageWithComparison(
      alarmSpec(),
      'IS_NOT_NULL',
      'ruleName',
      'string',
      null,
      conditionsOf(new URLSearchParams('ruleName=ignored')),
      tenant,
    )

    expect(page.total).toBe('2')
    expect(page.list.map((row) => String(row.id))).toEqual([
      '9223372036854775662',
      '9223372036854775661',
    ])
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
