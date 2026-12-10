import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import type { OrmSession } from '@zjarlin/grm-db/backend'
import type { Db } from '@zjarlin/grm-db/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { PushIngestionService } from '../runtime/push-ingestion-service.ts'
import {
  clearTelemetrySampleListeners,
  subscribeTelemetrySampleEvents,
  type TelemetrySampleEvent,
} from '../runtime/telemetry-event-bus.ts'

/**
 * 推送入站落库（`PushIngestionService`）跑真 SQLite。
 *
 * 覆盖的是**写入契约**，不是 HTTP 编码：租户/设备来自绑定，属性标识必须在物模型
 * 里且 `type='1'`，历史表按 `(sampled_at,binding_id,identifier)` 覆盖，latest 只在
 * 时间不倒退时更新。这四点在旧实现里是四条 SQL 判据，少任何一条都会让「同一条
 * 报文重复到达」变成双份历史或 latest 回退。
 */

function memoryDb(): { db: Pick<Db, 'dialect' | 'query' | 'transaction'>; raw: Database } {
  const raw = new Database(':memory:')
  raw.run(`CREATE TABLE iot_device (
    id INTEGER PRIMARY KEY, device_key TEXT, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_driver_binding (
    id INTEGER PRIMARY KEY, owner_node_id INTEGER, tenant_id INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 1,
    capability_key TEXT, configuration TEXT NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_thing_binding (
    id INTEGER PRIMARY KEY, owner_node_id INTEGER, thing_model_id INTEGER,
    connection_binding_id INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1, capability_key TEXT, configuration TEXT NOT NULL
  )`)
  raw.run(`CREATE TABLE iot_thing_model (
    id INTEGER PRIMARY KEY, identifier TEXT NOT NULL, type TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run(`CREATE TABLE iot_telemetry (
    sampled_at TIMESTAMP NOT NULL, binding_id INTEGER NOT NULL, tenant_id INTEGER,
    device_id INTEGER NOT NULL, identifier TEXT NOT NULL, value TEXT, raw_value TEXT,
    quality TEXT NOT NULL, error TEXT,
    received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (sampled_at, binding_id, identifier)
  )`)
  raw.run(`CREATE TABLE iot_rule_telemetry_dispatch (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    device_id INTEGER,
    tenant_id INTEGER,
    identifiers TEXT NOT NULL,
    samples TEXT,
    at_millis INTEGER NOT NULL,
    claim_token TEXT,
    lease_until INTEGER,
    dispatched_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
  )`)
  raw.run(`CREATE TABLE iot_rule_telemetry_dispatch_consume (
    dispatch_id INTEGER NOT NULL,
    rule_version_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_node_id INTEGER,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until INTEGER,
    consumed_at INTEGER,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (dispatch_id, rule_version_id)
  )`)
  raw.run(`CREATE TABLE iot_telemetry_latest (
    binding_id INTEGER NOT NULL, tenant_id INTEGER, device_id INTEGER NOT NULL,
    identifier TEXT NOT NULL, sampled_at TIMESTAMP NOT NULL, value TEXT, raw_value TEXT,
    quality TEXT NOT NULL, error TEXT, PRIMARY KEY (binding_id, identifier)
  )`)
  const db: Pick<Db, 'dialect' | 'query' | 'transaction'> = {
    dialect: () => 'sqlite',
    query: async <R extends object>(text: string, params: readonly unknown[] = []) => {
      if (/^\s*select/i.test(text) || /\breturning\b/i.test(text)) {
        const rows = raw.query(text).all(...(params as never[])) as R[]
        return { rows, rowCount: rows.length }
      }
      const result = raw.query(text).run(...(params as never[]))
      return { rows: [] as R[], rowCount: result.changes }
    },
    transaction: async <R>(work: (session: OrmSession) => Promise<R>) => {
      const session: OrmSession = {
        query: db.query,
        get sql(): never {
          throw new Error('推送入站只走 session.query()')
        },
      }
      raw.run('BEGIN')
      try {
        const result = await work(session)
        raw.run('COMMIT')
        return result
      } catch (error) {
        raw.run('ROLLBACK')
        throw error
      }
    },
  } as Pick<Db, 'dialect' | 'query' | 'transaction'>
  return { db, raw }
}

const MAPPING = JSON.stringify({
  recordsPath: '$.points[*]',
  timestampPath: '$.ts',
  timestampUnit: 'MILLIS',
  sourcePath: '$.source',
  sourceNumberPattern: '\\D*(\\d+)',
  mappings: [{
    indexMin: 1,
    indexMax: 9,
    sourceNodeKey: 'meter-1',
    identifierPrefix: 'property-',
    identifierWidth: 2,
    valuePath: '$.value',
  }],
})

function seed(raw: Database, options: {
  readonly driverConfiguration?: string
  readonly bindingCapability?: string | null
} = {}): void {
  raw.run("INSERT INTO iot_device(id, device_key, tenant_id) VALUES (11, 'device-1', 7)")
  raw.run(`CREATE TABLE IF NOT EXISTS iot_node (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, source_type TEXT, source_id INTEGER,
    tenant_id INTEGER, archived INTEGER NOT NULL DEFAULT 0
  )`)
  raw.run("INSERT INTO iot_node(id, kind, source_type, source_id, tenant_id) VALUES (51, 'DEVICE', 'iot_device', 11, 7)")
  raw.run(`INSERT INTO iot_driver_binding(id, owner_node_id, tenant_id, configuration)
    VALUES (21, 11, 99, ?)`, [options.driverConfiguration ?? JSON.stringify({ transport: 'MQTT', endpoint: 'mqtt:tcp://broker:1883' })])
  raw.run(`INSERT INTO iot_thing_binding(id, owner_node_id, thing_model_id, connection_binding_id, capability_key, configuration)
    VALUES (31, 11, 41, 21, ?, ?)`, [options.bindingCapability ?? null, MAPPING])
  raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (41, 'property-05', '1')")
  // 事件标识不能被当属性写入。
  raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (42, 'alarm', '3')")
}

const PAYLOAD = JSON.stringify({ ts: 1_724_428_800_000, points: [{ source: 'point005', value: 12.5 }] })

describe('PushIngestionService 落库', () => {
  test('提交后只派发推进 latest 的样本，节点与设备编号保持原口径', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      await service.ingestConnection('21', 'topic', PAYLOAD)
      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        nodeId: '51',
        deviceId: '11',
        tenantId: '99',
        identifiers: ['property-05'],
        samples: [{
          identifier: 'property-05',
          value: 12.5,
          quality: 'OK',
          sourceTimeMillis: 1_724_428_800_000,
          error: null,
        }],
        atMillis: expect.any(Number),
      })
      // 实时总线带持久派发头编号；补扫与实时派发对同一批次使用同一个编号。
      expect(events[0]?.dispatchId).toMatch(/^\d+$/)

      // 同一时间戳重放不会推进 latest，因此不能再触发一遍同一批规则。
      await service.ingestConnection('21', 'topic', PAYLOAD)
      expect(events).toHaveLength(1)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('设备图节点缺失时仍写遥测，只是不派发无法定位设备的事件', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('DELETE FROM iot_node')
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      expect((await service.ingestConnection('21', 'topic', PAYLOAD)).accepted).toBe(1)
      // 旧设备可能尚未补图节点。接入数据不能因此整帧失败；没有节点时只跳过规则派发。
      expect(events).toHaveLength(0)
      expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('更旧的样本只追加历史，不推进 latest，也不发规则事件', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const events: TelemetrySampleEvent[] = []
    const unsubscribe = subscribeTelemetrySampleEvents((sample) => events.push(sample))
    try {
      const service = new PushIngestionService(db)
      await service.ingestConnection('21', 'topic', PAYLOAD)
      const older = JSON.stringify({ ts: 1_724_428_700_000, points: [{ source: 'point005', value: 9 }] })
      await service.ingestConnection('21', 'topic', older)
      // 基线成功样本已经派发一次；更旧样本只写历史，不再派发。
      expect(events).toHaveLength(1)
      expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(2)
    } finally {
      unsubscribe()
      clearTelemetrySampleListeners()
    }
  })

  test('按绑定写历史与 latest，租户取绑定表的配置归属（MQTT 路径）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const result = await service.ingestConnection('21', 'devices/11/report', PAYLOAD)
    expect(result).toMatchObject({ accepted: 1, ignored: 0 })
    expect(result.events[0]).toMatchObject({
      eventType: 'PROPERTY_REPORTED',
      thingIdentifier: 'property-05',
      accepted: true,
    })

    const history = raw.query('SELECT * FROM iot_telemetry').all() as Record<string, unknown>[]
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      binding_id: 21,
      device_id: 11,
      tenant_id: 99,
      identifier: 'property-05',
      quality: 'OK',
      value: '12.5',
    })

    const latest = raw.query('SELECT * FROM iot_telemetry_latest').all() as Record<string, unknown>[]
    expect(latest).toHaveLength(1)
    expect(latest[0]?.identifier).toBe('property-05')
  })

  test('同 (sampled_at,binding_id,identifier) 覆盖而不是插入两份', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(1)
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry_latest').get() as { n: number }).n).toBe(1)
  })

  test('latest 不被更旧的设备时间覆盖', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await service.ingestConnection('21', 'topic', PAYLOAD)
    const older = JSON.stringify({ ts: 1_724_428_700_000, points: [{ source: 'point005', value: 9 }] })
    await service.ingestConnection('21', 'topic', older)

    const latest = raw.query('SELECT value FROM iot_telemetry_latest').get() as { value: string }
    expect(JSON.parse(latest.value)).toBe(12.5)
    // 历史仍然按两条不同时间各写一行（历史只追加）。
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(2)
  })

  test('属性值里的 19 位整数按 JSON 数字原文落库（历史与 latest 都不舍入）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":2080523674778288136}]}'
    const result = await service.ingestConnection('21', 'topic', payload)
    expect(result.accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('2080523674778288136')
    const latest = raw.query('SELECT value FROM iot_telemetry_latest').get() as { value: string }
    expect(latest.value).toBe('2080523674778288136')
  })

  test('属性值里的嵌套对象与数组同样保留 19 位整数原文', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":{"serial":2080523674778288136,"samples":[2080523674778288136]}}]}'
    expect((await service.ingestConnection('21', 'topic', payload)).accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('{"serial":2080523674778288136,"samples":[2080523674778288136]}')
  })

  test('属性值里的 20.0 按 Jackson Double 写法落库（不丢小数位）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const payload = '{"ts":1724428800000,"points":[{"source":"point005","value":20.0}]}'
    expect((await service.ingestConnection('21', 'topic', payload)).accepted).toBe(1)

    const history = raw.query('SELECT value FROM iot_telemetry').get() as { value: string }
    expect(history.value).toBe('20.0')
  })

  test('属性不属于物模型时拒绝且不写库', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run("INSERT INTO iot_thing_model(id, identifier, type) VALUES (43, 'property-07', '1')")
    const service = new PushIngestionService(db)
    const payload = JSON.stringify({ ts: 1, points: [{ source: 'point007', value: 1 }] })
    const result = await service.ingestConnection('21', 'topic', payload)
    expect(result.accepted).toBe(0)
    expect(result.events[0]?.reason).toBe('属性不属于绑定物模型')
    expect((raw.query('SELECT COUNT(*) AS n FROM iot_telemetry').get() as { n: number }).n).toBe(0)
  })

  test('专有编解码未迁移时明确报错', async () => {
    const { db, raw } = memoryDb()
    seed(raw, { bindingCapability: 'SIXIN_WG' })
    const service = new PushIngestionService(db)
    await expect(service.ingestConnection('21', 'topic', PAYLOAD))
      .rejects.toThrow('专有编解码能力未迁移: SIXIN_WG')
  })

  test('绑定停用/不存在时明确报错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('UPDATE iot_driver_binding SET status = 0 WHERE id = 21')
    const service = new PushIngestionService(db)
    await expect(service.ingestConnection('21', 'topic', PAYLOAD))
      .rejects.toThrow('连接绑定不存在或已停用')
  })

  test('HTTP 入站按设备键找到绑定，租户取 iot_node（旧 JVM tenantOf）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const result = await service.ingest({
      sourceNodeKey: 'device-1',
      channel: 'devices/11/report',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })
    expect(result.accepted).toBe(1)
    const history = raw.query('SELECT tenant_id FROM iot_telemetry').get() as { tenant_id: number }
    expect(history.tenant_id).toBe(7)
  })

  test('MQTT 入站把 19 位绑定租户原样写入历史与 latest', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const tenant = '2080523674778288136'
    raw.run('UPDATE iot_driver_binding SET tenant_id = ? WHERE id = 21', [tenant])
    const service = new PushIngestionService(db)
    expect((await service.ingestConnection('21', 'topic', PAYLOAD)).accepted).toBe(1)

    const history = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry').get() as {
      tenant_id: string
    }
    expect(history.tenant_id).toBe(tenant)
    const latest = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry_latest').get() as {
      tenant_id: string
    }
    expect(latest.tenant_id).toBe(tenant)
  })

  test('HTTP 入站把 19 位设备节点租户原样写入，不降级成 NULL', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const tenant = '2080523674778288136'
    raw.run('UPDATE iot_node SET tenant_id = ? WHERE id = 51', [tenant])
    const service = new PushIngestionService(db)
    expect((await service.ingest({
      sourceNodeKey: 'device-1',
      channel: 'devices/11/report',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })).accepted).toBe(1)

    const history = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry').get() as {
      tenant_id: string
    }
    expect(history.tenant_id).toBe(tenant)
    const latest = raw.query('SELECT CAST(tenant_id AS TEXT) AS tenant_id FROM iot_telemetry_latest').get() as {
      tenant_id: string
    }
    expect(latest.tenant_id).toBe(tenant)
  })

  test('HTTP 入站找不到设备时明确报错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    await expect(service.ingest({
      sourceNodeKey: 'missing',
      channel: 'topic',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    })).rejects.toThrow('未找到上报设备: missing')
  })

  test('设备没有任何启用映射时报错（与旧 JVM 一致）', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run('UPDATE iot_thing_binding SET deleted = 1 WHERE id = 31')
    const service = new PushIngestionService(db)
    await expect(service.ingestConnection('21', 'topic', PAYLOAD))
      .rejects.toThrow('设备尚未配置可用的物模型接入映射')
  })
})

describe('推送入站错误语义（对齐 Kotlin StatusPages）', () => {
  /** 旧 JVM 里这些 RuntimeException 都是 `IllegalArgumentException` → HTTP 200 + code 400。 */
  async function validationErrorOf(run: Promise<unknown>): Promise<{ kind: string; status: number; message: string }> {
    const caught = await run.catch((error: unknown) => error)
    if (!isPlatformError(caught)) throw new Error(`期待平台业务错误，实际是：${String(caught)}`)
    return { kind: caught.kind, status: caught.status, message: caught.message }
  }

  test('找不到设备 → validation/400，而不是 500', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    expect(await validationErrorOf(service.ingest({
      sourceNodeKey: 'missing',
      channel: 'topic',
      payload: PAYLOAD,
      payloadEncoding: 'TEXT',
      attributes: {},
    }))).toEqual({ kind: 'validation', status: 400, message: '未找到上报设备: missing' })
  })

  test('绑定不存在 / 没有映射 → validation/400', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('999', 'topic', PAYLOAD))).message)
      .toBe('连接绑定不存在或已停用: 999')

    raw.run('UPDATE iot_thing_binding SET status = 0 WHERE id = 31')
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('设备尚未配置可用的物模型接入映射')
  })

  test('报文不是合法 JSON / 绑定配置损坏 → 普通错误（500），不能伪装成用户输入错', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const malformed = await service.ingestConnection('21', 'topic', '{not json')
      .catch((error: unknown) => error)
    expect(isPlatformError(malformed)).toBe(false)
    expect((malformed as Error).message).toBe('遥测报文不是有效 JSON')

    raw.run("UPDATE iot_thing_binding SET configuration = 'null' WHERE id = 31")
    const brokenConfig = await service.ingestConnection('21', 'topic', PAYLOAD)
      .catch((error: unknown) => error)
    expect(isPlatformError(brokenConfig)).toBe(false)
    expect((brokenConfig as Error).message).toBe('绑定配置不是合法的 JSON 对象')
  })

  test('记录路径不是数组 / 编码非法 / 时间字段溢出 → validation/400', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)

    expect((await validationErrorOf(service.ingestConnection('21', 'topic', JSON.stringify({ points: {} })))).message)
      .toBe('遥测记录路径不是数组: $.points[*]')

    expect((await validationErrorOf(service.ingestConnection('21', 'topic', 'abc', 'HEX'))).message)
      .toBe('HEX 报文长度必须为偶数')

    const overflow = JSON.stringify({ ts: '99999999999999999999', points: [] })
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', overflow))).message)
      .toBe('时间字段超出安全整数范围: 99999999999999999999')
  })

  test('绑定配置缺 mappings 且没有单属性模式 → validation/400，而不是静默接受 0 条', async () => {
    /**
     * 冻结 Kotlin 的 `JsonTelemetryMapper.readConfig()` 把缺失的 `mappings` 作为
     * `IllegalArgumentException` 抛出 → 业务 400。入站侧如果静默返回 0 条，网关会收到
     * 「accepted=0」而没有任何错误提示，现场表现为「数据永远不进库、日志也干净」。
     */
    const { db, raw } = memoryDb()
    seed(raw)
    raw.run(`UPDATE iot_thing_binding SET configuration = ? WHERE id = 31`, [JSON.stringify({
      recordsPath: '$.points[*]',
      sourcePath: '$.source',
      sourceNumberPattern: '\\D*(\\d+)',
    })])
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('物模型接入配置缺少 mappings')
  })

  test('能力键不在目录里 → validation/400；在目录里但未实现 → 500 迁移缺口', async () => {
    const { db, raw } = memoryDb()
    seed(raw, { bindingCapability: 'NOT_A_DRIVER' })
    const service = new PushIngestionService(db)
    expect((await validationErrorOf(service.ingestConnection('21', 'topic', PAYLOAD))).message)
      .toBe('专有编解码能力不存在: NOT_A_DRIVER')

    raw.run("UPDATE iot_thing_binding SET capability_key = 'SIXIN_WG' WHERE id = 31")
    const unimplemented = await service.ingestConnection('21', 'topic', PAYLOAD)
      .catch((error: unknown) => error)
    expect(isPlatformError(unimplemented)).toBe(false)
    expect((unimplemented as Error).message).toBe('专有编解码能力未迁移: SIXIN_WG')
  })

  test('BASE64 / HEX 编码的载荷按 UTF-8 解出后照常入库', async () => {
    const { db, raw } = memoryDb()
    seed(raw)
    const service = new PushIngestionService(db)
    const base64 = Buffer.from(PAYLOAD, 'utf8').toString('base64')
    expect((await service.ingestConnection('21', 'topic', base64, 'BASE64')).accepted).toBe(1)
    const hex = Buffer.from(PAYLOAD, 'utf8').toString('hex')
    expect((await service.ingestConnection('21', 'topic', hex, 'HEX')).accepted).toBe(1)
  })
})
