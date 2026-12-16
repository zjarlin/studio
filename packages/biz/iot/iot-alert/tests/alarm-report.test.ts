/**
 * 告警报表四族的 SQLite 方言回归。
 *
 * 夹具用 `bun:sqlite` 真跑 SQL：占位符是 `?`、时间列同时覆盖整数毫秒与文本，
 * 分类映射表保持真实列名。断言的对象是服务返回的 wire 形状，不是 SQL 片段 ——
 * 逻辑删除、租户、窗口、排序、聚合与 CAST 只要有一处反了，这里就会红。
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { ScadaAssetState, ScadaAssetView } from '@zjarlin/scada-asset/shared'
import { AlarmReportService, locateTargets } from '../backend/service/alarm-report-service.ts'
import { fakeSqlClient } from './support/fake-db.ts'

const FROM = Date.parse('2026-11-30T00:00:00Z')
const TO = Date.parse('2026-11-30T03:00:00Z')
const HOUR = 60 * 60 * 1000

const databases: Database[] = []

afterEach(() => {
  for (const db of databases.splice(0)) db.close()
})

function memoryDb(): Database {
  const db = new Database(':memory:')
  databases.push(db)
  db.exec(`
    CREATE TABLE iot_fault_alarm (
      id INTEGER PRIMARY KEY,
      create_time TIMESTAMP NOT NULL DEFAULT 0,
      tenant_id INTEGER,
      deleted INTEGER NOT NULL DEFAULT 0,
      alarm_content TEXT,
      alarm_level TEXT,
      alarm_time TIMESTAMP,
      alarm_type TEXT,
      metric_code TEXT,
      metric_name TEXT,
      process_status TEXT,
      recover_time TIMESTAMP,
      device_id INTEGER
    );
    CREATE TABLE device_category_mapping (
      device_id INTEGER NOT NULL,
      iot_device_category_do_id INTEGER NOT NULL,
      PRIMARY KEY (device_id, iot_device_category_do_id)
    );
  `)
  return db
}

function serviceOf(db: Database, assets: readonly ScadaAssetView[] = []): AlarmReportService {
  const execute = async (sql: string, params: readonly unknown[] = []) => {
    const rows = db.prepare(sql).all(...(params as never[])) as Record<string, unknown>[]
    return { rows, rowCount: rows.length }
  }
  const grm = {
    connection: () => ({
      dialect: 'sqlite' as const,
      placeholder: 'positional' as const,
      transaction: async (fn: (session: { query: typeof execute; sql: ReturnType<typeof fakeSqlClient> }) => Promise<unknown>) =>
        await fn({ query: execute, sql: fakeSqlClient(execute, 'positional') }),
    }),
    query: execute,
    client: () => fakeSqlClient(execute, 'positional'),
  }
  const scada = {
    state: async (): Promise<ScadaAssetState> => ({ initialized: true, revision: '0', assets, layout: {} }),
  }
  return new AlarmReportService(grm as never, scada as never)
}

function insertAlarm(
  db: Database,
  row: {
    id: number
    alarmTime: number | string | null
    recoverTime?: number | string | null
    tenantId?: number | null
    deleted?: number
    level?: string | null
    type?: string | null
    metricCode?: string | null
    metricName?: string | null
    deviceId?: number | null
    content?: string | null
  },
): void {
  db.prepare(`
    INSERT INTO iot_fault_alarm
      (id, tenant_id, deleted, alarm_content, alarm_level, alarm_time, alarm_type,
       metric_code, metric_name, process_status, recover_time, device_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.tenantId === undefined ? 2002 : row.tenantId,
    row.deleted ?? 0,
    row.content ?? `告警 ${row.id}`,
    row.level ?? 'SERIOUS',
    row.alarmTime,
    row.type ?? 'THRESHOLD',
    row.metricCode === undefined ? 'level' : row.metricCode,
    row.metricName === undefined ? '液位' : row.metricName,
    'PENDING',
    row.recoverTime ?? null,
    row.deviceId === undefined ? 101 : row.deviceId,
  )
}

function seedBasic(db: Database): void {
  insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, recoverTime: FROM + HOUR + 10 * 60_000 })
  insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, recoverTime: FROM + HOUR + 20 * 60_000 })
  insertAlarm(db, { id: 3, alarmTime: FROM + 2 * HOUR, recoverTime: null })
  insertAlarm(db, { id: 4, alarmTime: FROM - 1, recoverTime: null, metricCode: 'pressure', metricName: '压力' })
}

describe('告警报表 records', () => {
  test('窗口左闭右开，返回字符串 Long 与 Instant 文本', async () => {
    const db = memoryDb()
    seedBasic(db)
    const page = await serviceOf(db).records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 })
    expect(page.total).toBe('3')
    expect(page.list.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(page.list[0]?.alarmTime).toBe('2026-11-30T02:00:00Z')
    expect(page.list[0]?.recoverTime).toBeNull()
    expect(page.list[2]?.recoverTime).toBe('2026-11-30T01:10:00Z')
  })

  test('分页与排序稳定：时间相同按 id 同向', async () => {
    const db = memoryDb()
    seedBasic(db)
    const page = await serviceOf(db).records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 1,
      pageSize: 2,
      sortField: 'ALARM_TIME',
      descending: false,
    })
    expect(page.list.map((item) => item.id)).toEqual(['1', '2'])
    expect(page.total).toBe('3')
  })

  test('租户精确隔离，访问租户为空时不加条件', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, tenantId: 2002 })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, tenantId: 3000 })
    insertAlarm(db, { id: 3, alarmTime: FROM + HOUR, tenantId: null })
    const base = { fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 }
    expect((await serviceOf(db).records({ ...base, tenantId: '2002' })).list.map((item) => item.id)).toEqual(['1'])
    expect((await serviceOf(db).records({ ...base, tenantId: null })).total).toBe('3')
  })

  test('SQLite 租户比较两侧都 CAST，19 位租户号不走 Number', async () => {
    const db = memoryDb()
    // 与 id 用例同一条理由：大整数先写成 TEXT，避免夹具在入库前就丢精度。
    db.exec(`
      INSERT INTO iot_fault_alarm (id, tenant_id, deleted, alarm_time, metric_code)
      VALUES (1, '9007199254740993', 0, ${FROM + HOUR}, 'level'),
             (2, '9007199254740992', 0, ${FROM + HOUR}, 'level');
    `)
    const page = await serviceOf(db).records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 1,
      pageSize: 20,
      tenantId: '9007199254740993',
    })
    expect(page.list.map((item) => item.id)).toEqual(['1'])
  })

  test('逻辑删除沿用冻结 Kotlin：deleted=0 可见，1 与 2/3 都隐藏', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, deleted: 0 })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, deleted: 1 })
    insertAlarm(db, { id: 3, alarmTime: FROM + HOUR, deleted: 2 })
    insertAlarm(db, { id: 4, alarmTime: FROM + HOUR, deleted: 3 })
    const page = await serviceOf(db).records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 })
    expect(page.list.map((item) => item.id)).toEqual(['1'])
  })

  test('级别、类型多值与点位关键字同时匹配 code/name', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, level: 'NORMAL', type: 'THRESHOLD', metricCode: 'level', metricName: '液位' })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, level: 'NORMAL', type: 'OFFLINE', metricCode: 'temp', metricName: '温度' })
    insertAlarm(db, { id: 3, alarmTime: FROM + HOUR, level: 'NORMAL', type: 'THRESHOLD', metricCode: 'flow', metricName: '流量' })
    const page = await serviceOf(db).records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 1,
      pageSize: 20,
      levels: ['NORMAL'],
      types: ['THRESHOLD'],
      metric: '液',
    })
    // 三个条件同时命中：NORMAL + THRESHOLD + 名称含「液」。
    // id=2 的类型是 OFFLINE，id=3 的名称是流量，用来证明每个条件都生效。
    expect(page.list.map((item) => item.id)).toEqual(['1'])
  })

  test('点位关键字保留旧 SQL 的 % 与 _ 通配语义', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, metricCode: 'level', metricName: '液位' })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, metricCode: 'flow', metricName: '流量' })
    const page = await serviceOf(db).records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 1,
      pageSize: 20,
      metric: '%',
    })
    expect(page.list.map((item) => item.id).sort()).toEqual(['1', '2'])
  })

  test('设备分类筛选在 SQLite 对两侧 device_id 都 CAST', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR, deviceId: 101 })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR, deviceId: 102 })
    db.exec(`
      INSERT INTO device_category_mapping (device_id, iot_device_category_do_id) VALUES (101, 7);
    `)
    const page = await serviceOf(db).records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 1,
      pageSize: 20,
      categoryId: '7',
    })
    expect(page.list.map((item) => item.id)).toEqual(['1'])
  })

  test('超 31 天与非法分页都抛 400', async () => {
    const db = memoryDb()
    const service = serviceOf(db)
    await expect(service.records({
      fromMillis: FROM,
      toMillis: FROM + 32 * 24 * HOUR,
      pageNo: 1,
      pageSize: 20,
    })).rejects.toMatchObject({ status: 400 })
    await expect(service.records({
      fromMillis: FROM,
      toMillis: TO,
      pageNo: 0,
      pageSize: 20,
    })).rejects.toMatchObject({ status: 400 })
  })

  test('SELECT 里的 id 用文本列 CAST 后原样返回', async () => {
    const db = memoryDb()
    // `bun:sqlite` 读 INTEGER 大值时先经过 JS number，夹具因此把大 id 存成
    // TEXT；服务端的 `CAST(id AS TEXT)` 在两种存储下都保真。
    db.exec(`
      INSERT INTO iot_fault_alarm (id, tenant_id, deleted, alarm_time, metric_code)
      VALUES ('9007199254740993', 2002, 0, ${FROM + HOUR}, 'level');
    `)
    const page = await serviceOf(db).records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 })
    expect(page.list[0]?.id).toBe('9007199254740993')
    expect(page.total).toBe('1')
  })

  test('空串 recover_time 不被统计查询误当成已恢复', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + 30 * 60_000, recoverTime: '' })
    const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    // 冻结 Kotlin 的 `(recover_time IS NULL OR recover_time > ?)` 在 JDBC 下 `''`
    // 会被数据库按时间类型解析；SQLite 弱类型下 `''` 既不等于 NULL，也不大于窗口
    // 起点，所以这一行会被 SQL 排除。迁移期不替旧脏值兜底，只证明今天的入口不会
    // 把空串误算成已恢复的合法时长。
    expect(summary.total).toBe('0')
    expect(summary.durationMillis).toBe('0')
  })
})

describe('告警报表 statistics', () => {
  test('空数据形状：total=0、duration=0、peak=null', async () => {
    const db = memoryDb()
    const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(summary).toEqual({
      total: '0',
      durationMillis: '0',
      peakBucketAt: null,
      peakCount: '0',
      buckets: [],
    })
  })

  test('窗口前开始的行被排除，与 Kotlin mapNotNull 一致', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM - 10_000, recoverTime: FROM + HOUR })
    insertAlarm(db, { id: 2, alarmTime: FROM, recoverTime: FROM + 30 * 60_000 })
    const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(summary.total).toBe('1')
    expect(summary.buckets).toEqual([{ bucketAt: String(FROM), count: '1' }])
  })

  test('未恢复按窗口终点，晚于终点的恢复被截断', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + 30 * 60_000, recoverTime: null })
    insertAlarm(db, { id: 2, alarmTime: FROM + 30 * 60_000, recoverTime: TO + 5 * HOUR })
    const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(summary.durationMillis).toBe(String(2 * (TO - FROM - 30 * 60_000)))
  })

  test('时间桶对齐窗口起点，尖峰同条数取更早桶', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + 5_000, recoverTime: FROM + 10_000 })
    insertAlarm(db, { id: 2, alarmTime: FROM + HOUR + 5_000, recoverTime: FROM + HOUR + 20_000 })
    insertAlarm(db, { id: 3, alarmTime: FROM + HOUR + 6_000, recoverTime: FROM + HOUR + 30_000 })
    const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(summary.buckets).toEqual([
      { bucketAt: String(FROM), count: '1' },
      { bucketAt: String(FROM + HOUR), count: '2' },
    ])
    expect(summary.peakBucketAt).toBe(String(FROM + HOUR))
    expect(summary.peakCount).toBe('2')
    expect(summary.durationMillis).toBe(String(5_000 + 15_000 + 24_000))
  })

  test('桶宽合法范围：59,999 与 24h+1 都拒绝', async () => {
    const db = memoryDb()
    const service = serviceOf(db)
    for (const bucketMillis of [59_999, 24 * HOUR + 1]) {
      await expect(service.summary({ fromMillis: FROM, toMillis: TO, bucketMillis }))
        .rejects.toMatchObject({ status: 400, message: '统计桶宽须在 1 分钟至 24 小时之间' })
    }
  })

  test('byMetric：空白位号归 (未指定位号)，按时长降序、同位号升序', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + 10_000, recoverTime: FROM + 20_000, metricCode: 'b', metricName: '乙' })
    insertAlarm(db, { id: 2, alarmTime: FROM + 10_000, recoverTime: FROM + 50_000, metricCode: 'a', metricName: '甲' })
    insertAlarm(db, { id: 3, alarmTime: FROM + 10_000, recoverTime: FROM + 20_000, metricCode: '  ', metricName: null })
    const reports = await serviceOf(db).byMetric({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(reports.map((item) => item.metricCode)).toEqual(['a', '(未指定位号)', 'b'])
    expect(reports[0]?.durationMillis).toBe('40000')
    expect(reports[1]?.metricName).toBeNull()
  })

  test('byMetric 取组内第一个非空名称', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + 10_000, recoverTime: FROM + 20_000, metricCode: 'x', metricName: null })
    insertAlarm(db, { id: 2, alarmTime: FROM + 20_000, recoverTime: FROM + 30_000, metricCode: 'x', metricName: '压力' })
    const reports = await serviceOf(db).byMetric({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(reports[0]?.metricName).toBe('压力')
  })
})

describe('告警报表 PostgreSQL 时间投影', () => {
  /**
   * `pg` 会把无时区 `timestamp` 按 **Node 进程本地时区** 解析成 `Date`，而冻结
   * Kotlin（JVM UTC + JDBC）按 UTC 墙钟解释。这两条用例把「服务发给 PG 的 SQL」
   * 钉住：记录查询必须投影 UTC 文本，统计查询必须直接在 SQL 里折成整数毫秒 ——
   * 两条路径都不再把 `Date` 交给 JS 再比较，结果因此与 `TZ` 无关。
   *
   * 真实 `pg` 连接上的同值验证见台账里的 `wt_imp_jvm` 对拍记录；这里用记录连接
   * 是因为单测不依赖外部库，但断言的是完整 SQL 文本与参数。
   */
  test('records 用 to_char 输出 UTC 微秒文本，排序仍按真实时间列', async () => {
    const statements: { sql: string; params: readonly unknown[] }[] = []
    const execute = async (sql: string, params: readonly unknown[] = []) => {
      if (sql.startsWith('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')) {
        return { rows: [] as Record<string, unknown>[], rowCount: 0 }
      }
      statements.push({ sql, params })
      return { rows: [] as Record<string, unknown>[], rowCount: 0 }
    }
    const grm = {
      connection: () => ({
        dialect: 'postgres' as const,
        placeholder: 'numbered' as const,
        transaction: async (fn: (session: { query: typeof execute; sql: ReturnType<typeof fakeSqlClient> }) => Promise<unknown>) =>
          await fn({ query: execute, sql: fakeSqlClient(execute, 'numbered') }),
      }),
      query: execute,
      client: () => fakeSqlClient(execute, 'numbered'),
    }
    const scada = { state: async (): Promise<ScadaAssetState> => ({ initialized: true, revision: '0', assets: [], layout: {} }) }
    const service = new AlarmReportService(grm as never, scada as never)
    await service.records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20, sortField: 'ALARM_TIME' })
    const page = statements[1]
    expect(page?.sql).toContain("to_char(alarm_time, 'YYYY-MM-DD HH24:MI:SS.US') AS alarm_time")
    expect(page?.sql).toContain("to_char(recover_time, 'YYYY-MM-DD HH24:MI:SS.US') AS recover_time")
    expect(page?.sql).toContain('ORDER BY iot_fault_alarm.alarm_time DESC,iot_fault_alarm.id DESC')
    // 窗口仍用 epoch 比较，参数是整数毫秒。
    expect(page?.params).toEqual([FROM, TO, 20, 0])
  })

  test('statistics 在 SQL 里折成整数毫秒，不再把 Date 交给 JS', async () => {
    const statements: { sql: string; params: readonly unknown[] }[] = []
    const grm = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        statements.push({ sql, params })
        // 模拟 pg 的 numeric 文本：PG 的 `floor(extract(epoch …) * 1000)` 走 numeric。
        return { rows: [{ alarm_ms: '1795996801234', recover_ms: '1795997401234', metric_code: 'level', metric_name: '液位' }], rowCount: 1 }
      },
      client: () => fakeSqlClient(async (sql: string, params: readonly unknown[] = []) => {
        statements.push({ sql, params })
        return { rows: [{ alarm_ms: '1795996801234', recover_ms: '1795997401234', metric_code: 'level', metric_name: '液位' }], rowCount: 1 }
      }, 'numbered'),
    }
    const scada = { state: async (): Promise<ScadaAssetState> => ({ initialized: true, revision: '0', assets: [], layout: {} }) }
    const service = new AlarmReportService(grm as never, scada as never)
    const summary = await service.summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    // 不在 SQL 里取整：亚毫秒要留给 JS 先求 Duration 再截断，与 Kotlin 一致。
    expect(statements[0]?.sql).toContain('(extract(epoch from alarm_time) * 1000) AS alarm_ms')
    expect(statements[0]?.sql).toContain('(extract(epoch from recover_time) * 1000) AS recover_ms')
    expect(summary.total).toBe('1')
    expect(summary.durationMillis).toBe('600000')
    expect(summary.peakBucketAt).toBe(String(FROM))
  })
})

describe('告警时间格式与进程时区', () => {
  /**
   * SQLite 写端用 `unixepoch('subsec') * 1000` 时会落成小数毫秒（REAL）。
   * Kotlin 的 `Duration.toMillis()` 在求和前截断；直接把小数交给 `BigInt()`
   * 会抛 `RangeError: Not an integer`，所以这里同时钉住「不崩」与「截断」。
   */
  test('小数毫秒行：统计时长向下截断且不抛 RangeError', async () => {
    // SQLite 的 `TIMESTAMP` 弱类型允许 REAL；老库与测试夹具都可能给出小数
    // 毫秒。Kotlin 的 `Duration.toMillis()` 向下截断，而 `BigInt(599999.5)`
    // 会抛 `RangeError: Not an integer`，所以这里钉住「不崩 + 截断」。
    const grm = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async (sql: string) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: 1 }], rowCount: 1 }
        return {
          rows: [{
            alarm_ms: FROM + 30 * 60_000 + 0.75,
            recover_ms: FROM + 40 * 60_000 + 0.25,
            metric_code: 'level',
            metric_name: '液位',
          }],
          rowCount: 1,
        }
      },
      client: () => fakeSqlClient(async (sql: string) => {
        if (sql.includes('COUNT(*)')) return { rows: [{ total: 1 }], rowCount: 1 }
        return {
          rows: [{
            alarm_ms: FROM + 30 * 60_000 + 0.75,
            recover_ms: FROM + 40 * 60_000 + 0.25,
            metric_code: 'level',
            metric_name: '液位',
          }],
          rowCount: 1,
        }
      }, 'positional'),
    }
    const scada = { state: async (): Promise<ScadaAssetState> => ({ initialized: true, revision: '0', assets: [], layout: {} }) }
    const service = new AlarmReportService(grm as never, scada as never)
    const summary = await service.summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
    expect(summary.total).toBe('1')
    // 10 分钟差：结束 40 分 0.25 毫秒减起点 30 分 0.75 毫秒 = 599999.5ms，
    // 与 Kotlin 一样向下截成 599999。
    expect(summary.durationMillis).toBe('599999')
  })

  test('毫秒文本（PG numeric 风格）按 UTC 解释，与进程 TZ 无关', async () => {
    const previous = process.env.TZ
    try {
      for (const zone of ['UTC', 'Asia/Shanghai', 'America/New_York']) {
        process.env.TZ = zone
        const db = memoryDb()
        // 用 PG 在 UTC 会话下的 `to_char` 输出：无时区墙钟文本。
        insertAlarm(db, { id: 1, alarmTime: '2026-11-30 00:00:01.234567', recoverTime: '2026-11-30 00:10:01.234567' })
        const page = await serviceOf(db).records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 })
        expect(page.list[0]?.alarmTime).toBe('2026-11-30T00:00:01.234567Z')
        expect(page.list[0]?.recoverTime).toBe('2026-11-30T00:10:01.234567Z')
        const summary = await serviceOf(db).summary({ fromMillis: FROM, toMillis: TO, bucketMillis: HOUR })
        expect(summary.durationMillis).toBe('600000')
      }
    } finally {
      if (previous === undefined) delete process.env.TZ
      else process.env.TZ = previous
    }
  })

  test('Date、整数毫秒与带偏移文本都保留毫秒段', async () => {
    const db = memoryDb()
    insertAlarm(db, { id: 1, alarmTime: FROM + HOUR + 234, recoverTime: null })
    insertAlarm(db, { id: 2, alarmTime: '2026-11-30T01:00:01.234Z', recoverTime: null })
    const page = await serviceOf(db).records({ fromMillis: FROM, toMillis: TO, pageNo: 1, pageSize: 20 })
    expect(page.list.map((item) => item.alarmTime)).toEqual([
      '2026-11-30T01:00:01.234Z',
      '2026-11-30T01:00:00.234Z',
    ])
  })
})

describe('告警画面图元定位', () => {
  const variable: ScadaAssetView = {
    id: 'v-level',
    code: 'level',
    name: '液位',
    kind: 'VARIABLE',
    revision: '1',
    content: {},
  }
  const other: ScadaAssetView = {
    id: 'v-other',
    code: 'other',
    name: '压力',
    kind: 'VARIABLE',
    revision: '1',
    content: {},
  }
  const screen = (code: string, name: string, nodes: readonly Record<string, unknown>[]): ScadaAssetView => ({
    id: code,
    code,
    name,
    kind: 'SCREEN',
    revision: '1',
    content: { scadaDrawing: { version: 1, nodes, connections: [] } },
  })
  const node = (id: string, variableId: string, label?: string): Record<string, unknown> => ({
    id,
    symbol: 'vertical-tank',
    binding: { variableId },
    ...(label === undefined ? {} : { label }),
  })

  test('按位号身份定位到所有画面图元，缺标签按空串', () => {
    const assets = [
      variable,
      other,
      screen('view-a', '主画面', [node('n1', 'v-level', '液位'), node('n2', 'v-level'), node('n3', 'v-other', '压力')]),
      screen('view-b', '备用画面', [node('n1', 'v-other', '压力')]),
    ]
    expect(locateTargets(assets, 'level')).toEqual([
      { viewId: 'view-a', viewName: '主画面', nodeId: 'n1', nodeLabel: '液位' },
      { viewId: 'view-a', viewName: '主画面', nodeId: 'n2', nodeLabel: '' },
    ])
    expect(locateTargets(assets, 'other').map((item) => `${item.viewId}/${item.nodeId}`))
      .toEqual(['view-a/n3', 'view-b/n1'])
    expect(locateTargets(assets, '不存在')).toEqual([])
  })

  test('按画面标识、图元标识稳定排序', () => {
    const assets = [
      variable,
      screen('view-b', '乙画面', [node('n2', 'v-level', '乙2'), node('n1', 'v-level', '乙1')]),
      screen('view-a', '甲画面', [node('n9', 'v-level', '甲9')]),
    ]
    expect(locateTargets(assets, 'level').map((item) => `${item.viewId}/${item.nodeId}`))
      .toEqual(['view-a/n9', 'view-b/n1', 'view-b/n2'])
  })

  test('空白位号不发状态读取，未知位号回空数组', async () => {
    const db = memoryDb()
    let reads = 0
    const grm = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async () => ({ rows: [], rowCount: 0 }),
      client: () => fakeSqlClient(async () => ({ rows: [], rowCount: 0 }), 'positional'),
    }
    const scada = {
      state: async (): Promise<ScadaAssetState> => {
        reads += 1
        return { initialized: true, revision: '0', assets: [variable], layout: {} }
      },
    }
    const service = new AlarmReportService(grm as never, scada as never)
    expect(await service.targets('  ', {} as HttpContext)).toEqual([])
    expect(reads).toBe(0)
    expect(await service.targets('unknown', {} as HttpContext)).toEqual([])
    expect(reads).toBe(1)
  })
})
