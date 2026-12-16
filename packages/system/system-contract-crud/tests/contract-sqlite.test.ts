import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { DictData, LowcodeRuntimeContract, grmModelOf } from '@zjarlin/entity-model/backend'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors } from '@zjarlin/tgm-ext/backend'
import { migrateSqlite } from '@zjarlin/flyway-ts/backend'
import { createMemoryDatabase, type MemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ContractWriteRule,
  ContractWriteService,
  conditionsOf,
  modelNameOf,
  type ContractCrudSpec,
  type ContractWritePhase,
  type ContractWriteValues,
} from '../backend/index.ts'
import { ADMIN_TENANT_ID, adminContext, harnessOf, specOf, type Harness } from './support/harness.ts'

/**
 * SQLite 交付路径上的写删事务边界。
 *
 * 这份用例与 `contract-write.test.ts` 共用同一套契约目录与 Service 实现，
 * 差别只在数据库方言。主库仍由 PostgreSQL 用例守 JVM 的逐字节口径，这里守
 * SQLite 的 `BEGIN` / `ROLLBACK` 是否真的覆盖后置钩子，避免另一条交付路径
 * 出现「接口报错但数据已经落盘」。
 *
 * 建库直接回放完整 SQLite 迁移，不手写最小表结构：事务缺陷一旦依赖真实列的
 * 类型、关联中间表或默认值，手搓夹具会把问题掩盖掉。
 */

let raw: MemoryDatabase
let root: Context
let fiber: Fiber
let db: HarnessDatabase
let harness: Harness

type HarnessDatabase = Context['grmDb']

class SqliteFailureRule extends ContractWriteRule {
  readonly id = 'contract-sqlite-test.failure-boundary'
  readonly models = ['iotFaultAlarm', 'iotAlertConfig', 'mailLog'] as const
  failAfterWriteFor: string | null = null
  failAfterDelete = false

  override async afterWrite(_phase: ContractWritePhase, values: ContractWriteValues): Promise<void> {
    if (String(values.get('alarmContent') ?? values.get('name') ?? '') === this.failAfterWriteFor) {
      throw new Error('SQLite afterWrite 失败')
    }
  }

  override async afterDelete(_ids: readonly string[]): Promise<void> {
    if (this.failAfterDelete) {
      throw new Error('SQLite afterDelete 失败')
    }
  }
}

const rule = new SqliteFailureRule()
let write: ContractWriteService

beforeAll(async () => {
  raw = createMemoryDatabase()
  await migrateSqlite(raw, MIGRATION_BUNDLES.sqlite)

  root = new Context()
  const modelDescriptors = [LowcodeRuntimeContract, DictData].map((entity) => modelOfDescriptor(grmModelOf(entity)))
  fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(
        [LowcodeRuntimeContract, DictData].map((entity) => grmModelOf(entity)),
      ),
    },
  })
  db = root.grmDb
  db.registerModels('system-contract-crud-sqlite-tests', modelDescriptors)
  await db.ready()

  harness = await harnessOf(db)
  write = ContractWriteService.of(db, harness.catalog, [rule])
}, 300_000)

afterAll(async () => {
  harness?.dispose()
  await fiber?.dispose()
  raw?.close()
}, 60_000)

function specOfCode(modelCode: string): ContractCrudSpec {
  return specOf(harness.catalog, modelCode)
}

async function storedRow(
  spec: ContractCrudSpec,
  id: string,
  properties: readonly string[],
): Promise<Record<string, unknown> | undefined> {
  const rows = await db
    .selects<Record<string, unknown>>(modelNameOf(spec), ['id', ...properties])
    .whereIn('id', [id])
  return rows[0]
}

async function rowsByContent(content: string): Promise<readonly Record<string, unknown>[]> {
  const spec = specOfCode('iotFaultAlarm')
  return await db
    .selects<Record<string, unknown>>(modelNameOf(spec), ['id', 'alarmContent', 'deleted'])
    .where({ alarmContent: content })
}

async function edgeIdsOf(table: string, configId: string): Promise<readonly string[]> {
  const result = await db.connection().query<Record<string, unknown>>(
    `SELECT CAST(scene_rule_id AS TEXT) AS id FROM ${table} WHERE CAST(alert_config_id AS TEXT) = ?`,
    [configId],
  )
  return result.rows.map((row) => String(row.id)).sort()
}

/** 直接造关联目标，便于覆盖不存在、已删除、跨租户三条不可用分支。 */
function insertSceneRule(id: string, tenantId: string | null, deleted = 0): void {
  raw.run(
    `INSERT INTO iot_scene_rule(
       id, create_time, tenant_id, deleted, status, name, triggers, actions
     ) VALUES (?, ?, ?, ?, 1, ?, '[]', '[]')`,
    [id, Date.now(), tenantId, deleted, `scene-${id}`],
  )
}

function insertPushRecipient(id: string, tenantId: string | null, deleted = 0): void {
  raw.run(
    `INSERT INTO iot_push_recipient(
       id, create_time, tenant_id, deleted, status, name, email, mobile
     ) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
    [id, Date.now(), tenantId, deleted, `recipient-${id}`, `${id}@example.test`, id],
  )
}

async function alertConfigIdsByName(name: string): Promise<readonly string[]> {
  const result = await db.connection().query<Record<string, unknown>>(
    'SELECT CAST(id AS TEXT) AS id FROM iot_alert_config WHERE name = ?',
    [name],
  )
  return result.rows.map((row) => String(row.id))
}

/** 事务内的字典读取注入故障；池上字典读取立刻失败，守住“提交后才查”的旧路径。 */
function dictOutageDb(): HarnessDatabase {
  return new Proxy(db, {
    get: (target, property) => {
      if (property === 'queriesIn') {
        return (session: never, modelName: string, properties: readonly string[]) => {
          if (modelName === 'DictData') throw new Error('SQLite injected DictData outage')
          return target.queriesIn(session, modelName, properties)
        }
      }
      if (property === 'queries') {
        return (modelName: string, properties: readonly string[]) => {
          if (modelName === 'DictData') throw new Error('post-commit DictData query')
          return target.queries(modelName, properties)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function mailTemplateBody(code: string, status: number): Readonly<Record<string, unknown>> {
  return { code, name: 'n', nickname: 'nn', title: 't', content: 'c', status }
}

describe('SQLite 后置钩子失败时整体回滚', () => {
  test('create：主行不残留', async () => {
    rule.failAfterWriteFor = 'sqlite-create-rollback'
    await expect(write.create(adminContext(), specOfCode('iotFaultAlarm'), {
      alarmContent: 'sqlite-create-rollback',
    })).rejects.toThrow('SQLite afterWrite 失败')

    expect(await rowsByContent('sqlite-create-rollback')).toEqual([])
  }, 60_000)

  test('insertRows：第二行失败时整批不残留', async () => {
    rule.failAfterWriteFor = 'sqlite-batch-second'
    await expect(write.insertRows(adminContext(), specOfCode('iotFaultAlarm'), [
      { alarmContent: 'sqlite-batch-first' },
      { alarmContent: 'sqlite-batch-second' },
    ], false)).rejects.toThrow('SQLite afterWrite 失败')

    expect(await rowsByContent('sqlite-batch-first')).toEqual([])
    expect(await rowsByContent('sqlite-batch-second')).toEqual([])
  }, 60_000)

  test('upsert 新建分支：主行不残留', async () => {
    rule.failAfterWriteFor = 'sqlite-upsert-new'
    await expect(write.upsert(adminContext(), specOfCode('iotFaultAlarm'), {
      alarmContent: 'sqlite-upsert-new',
    })).rejects.toThrow('SQLite afterWrite 失败')

    expect(await rowsByContent('sqlite-upsert-new')).toEqual([])
  }, 60_000)

  test('upsert 已有行：内容保持原值', async () => {
    rule.failAfterWriteFor = null
    const spec = specOfCode('iotFaultAlarm')
    const created = await write.create(adminContext(), spec, { alarmContent: 'sqlite-upsert-old' })
    const id = String(created.id)

    rule.failAfterWriteFor = 'sqlite-upsert-new-value'
    await expect(write.upsert(adminContext(), spec, {
      id,
      alarmContent: 'sqlite-upsert-new-value',
    })).rejects.toThrow('SQLite afterWrite 失败')

    expect((await storedRow(spec, id, ['alarmContent']))?.alarmContent).toBe('sqlite-upsert-old')
  }, 60_000)

  test('upsert 已有行不重放数据库默认列，库中默认值保持原样', async () => {
    raw.run(
      `INSERT INTO iot_driver_binding(
         id, create_time, tenant_id, deleted, status, owner_node_id, configuration
       ) VALUES (?, ?, ?, 0, 1, ?, ?)`,
      ['9101', Date.now(), 2002, '51', '{"transport":"MQTT"}'],
    )
    const spec = specOfCode('iotDriverBinding')
    const row = await write.upsert(adminContext(), spec, {
      id: '9101',
      ownerNodeId: '51',
      configuration: { transport: 'HTTP' },
    })

    // 已有行 upsert 只回提交值与既有列，不把库默认的 status/deleted 当成
    // 本次写入结果；否则客户端会显示两个请求里从未出现的键。
    expect(row).not.toHaveProperty('status')
    expect(row).not.toHaveProperty('deleted')
    expect(row.configuration).toEqual({ transport: 'HTTP' })
    const stored = await storedRow(spec, '9101', ['status', 'deleted', 'configuration'])
    expect(Number(stored?.status)).toBe(1)
    expect(Number(stored?.deleted)).toBe(0)
    expect(JSON.parse(String(stored?.configuration))).toEqual({ transport: 'HTTP' })
  }, 60_000)

  test('update：内容保持原值', async () => {
    rule.failAfterWriteFor = null
    const spec = specOfCode('iotFaultAlarm')
    const created = await write.create(adminContext(), spec, { alarmContent: 'sqlite-update-old' })
    const id = String(created.id)

    rule.failAfterWriteFor = 'sqlite-update-new'
    await expect(write.update(adminContext(), spec, {
      id,
      alarmContent: 'sqlite-update-new',
    })).rejects.toThrow('SQLite afterWrite 失败')

    expect((await storedRow(spec, id, ['alarmContent']))?.alarmContent).toBe('sqlite-update-old')
  }, 60_000)

  test('delete：逻辑删除标记回滚', async () => {
    rule.failAfterWriteFor = null
    const spec = specOfCode('iotFaultAlarm')
    const created = await write.create(adminContext(), spec, { alarmContent: 'sqlite-delete-rollback' })
    const id = String(created.id)

    rule.failAfterDelete = true
    await expect(write.remove(adminContext(), spec, id)).rejects.toThrow('SQLite afterDelete 失败')

    expect(Number((await storedRow(spec, id, ['deleted']))?.deleted)).toBe(0)
  }, 60_000)

  test('delete-list：整批逻辑删除标记回滚', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    const spec = specOfCode('iotFaultAlarm')
    const first = await write.create(adminContext(), spec, { alarmContent: 'sqlite-delete-list-first' })
    const second = await write.create(adminContext(), spec, { alarmContent: 'sqlite-delete-list-second' })

    rule.failAfterDelete = true
    await expect(write.removeList(adminContext(), spec, [String(first.id), String(second.id)]))
      .rejects.toThrow('SQLite afterDelete 失败')

    expect(Number((await storedRow(spec, String(first.id), ['deleted']))?.deleted)).toBe(0)
    expect(Number((await storedRow(spec, String(second.id), ['deleted']))?.deleted)).toBe(0)
  }, 60_000)

  test('物理删除：钩子失败后行仍在', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    const spec = specOfCode('mailLog')
    const created = await write.create(adminContext(), spec, { title: 'sqlite-physical-delete' })
    const id = String(created.id)

    rule.failAfterDelete = true
    await expect(write.remove(adminContext(), spec, id)).rejects.toThrow('SQLite afterDelete 失败')

    expect((await storedRow(spec, id, ['title']))?.title).toBe('sqlite-physical-delete')
  }, 60_000)

  test('响应字典读取失败：create 主行不残留', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    const spec = specOfCode('mailTemplate')
    const isolated = ContractWriteService.of(dictOutageDb(), harness.catalog)
    const id = '1830000999999999911'
    await expect(isolated.create(adminContext(), spec, {
      id, ...mailTemplateBody('SQLITE-DICT-ROLLBACK', 1),
    })).rejects.toThrow('SQLite injected DictData outage')

    expect(await storedRow(spec, id, ['code'])).toBeUndefined()
  }, 60_000)

  test('响应字典读取失败：upsert 新建分支主行不残留', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    const spec = specOfCode('mailTemplate')
    const isolated = ContractWriteService.of(dictOutageDb(), harness.catalog)
    await expect(isolated.upsert(adminContext(), spec, {
      ...mailTemplateBody('SQLITE-UPSERT-DICT-ROLLBACK', 1),
    })).rejects.toThrow('SQLite injected DictData outage')

    const rows = await db
      .selects<Record<string, unknown>>(modelNameOf(spec), ['id', 'code'])
      .where({ code: 'SQLITE-UPSERT-DICT-ROLLBACK' })
    expect(rows).toEqual([])
  }, 60_000)

  test('响应字典读取失败：upsert 已有行保持原值', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    const spec = specOfCode('mailTemplate')
    const created = await write.create(adminContext(), spec, {
      ...mailTemplateBody('SQLITE-UPSERT-OLD', 0),
    })
    const id = String(created.id)
    const isolated = ContractWriteService.of(dictOutageDb(), harness.catalog)
    await expect(isolated.upsert(adminContext(), spec, {
      id, ...mailTemplateBody('SQLITE-UPSERT-NEW', 1),
    })).rejects.toThrow('SQLite injected DictData outage')

    const stored = await storedRow(spec, id, ['code', 'status'])
    expect(stored?.code).toBe('SQLITE-UPSERT-OLD')
    expect(Number(stored?.status)).toBe(0)
  }, 60_000)

  test('整数数组的 19 位编号在 JSON 列里仍是 number 类型', async () => {
    const spec = specOfCode('iotAlertConfig')
    const big = '9100000000000000123'
    insertSceneRule('1', ADMIN_TENANT_ID)
    insertSceneRule(big, ADMIN_TENANT_ID)
    const created = await write.create(adminContext(), spec, {
      name: 'sqlite-json-integer-array',
      level: 1,
      receiveTypes: [1],
      sceneRuleIds: ['1', big],
    })
    const result = await db.connection().query<Record<string, unknown>>(
      `SELECT scene_rule_ids,
              json_type(scene_rule_ids, '$[0]') AS small_type,
              json_type(scene_rule_ids, '$[1]') AS big_type
       FROM iot_alert_config WHERE CAST(id AS TEXT) = ?`,
      [String(created.id)],
    )
    expect(result.rows[0]).toEqual({
      scene_rule_ids: `[1,${big}]`,
      small_type: 'integer',
      big_type: 'integer',
    })
  }, 60_000)

  test('访问租户非空时，NULL 租户行不可 update / upsert / delete / delete-list', async () => {
    raw.run(
      `INSERT INTO iot_fault_alarm(
         id, create_time, tenant_id, deleted, alarm_content
       ) VALUES (?, ?, NULL, 0, ?)`,
      ['9301', Date.now(), 'sqlite-null-tenant'],
    )
    const spec = specOfCode('iotFaultAlarm')
    const context = adminContext()

    await expect(write.update(context, spec, {
      id: '9301', alarmContent: '越权改',
    })).rejects.toThrow('您无权操作其他租户的数据')
    await expect(write.upsert(context, spec, {
      id: '9301', alarmContent: '越权 upsert',
    })).rejects.toThrow('您无权操作其他租户的数据')
    expect(await write.remove(context, spec, '9301')).toBe(false)
    expect(await write.removeList(context, spec, ['9301'])).toBe(false)

    const stored = await storedRow(spec, '9301', ['tenantId', 'deleted', 'alarmContent'])
    expect(stored?.tenantId).toBeNull()
    expect(Number(stored?.deleted)).toBe(0)
    expect(stored?.alarmContent).toBe('sqlite-null-tenant')
  }, 60_000)

  test('create / import 的显式 null 只折叠 NOT NULL 列', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await write.create(adminContext(), spec, {
      name: 'sqlite-null-status-create',
      level: 1,
      receiveTypes: [1],
      status: null,
      description: null,
    })
    const createdId = String(created.id)
    const createdStored = await storedRow(spec, createdId, ['status', 'description'])
    expect(Number(createdStored?.status)).toBe(1)
    expect(createdStored?.description).toBeNull()

    expect(await write.insertRows(adminContext(), spec, [{
      name: 'sqlite-null-status-import',
      level: 1,
      receiveTypes: [1],
      status: null,
      description: null,
    }], false)).toBe(1)
    const importedId = (await alertConfigIdsByName('sqlite-null-status-import'))[0]
    expect(typeof importedId).toBe('string')
    const importedStored = await storedRow(spec, String(importedId), ['status', 'description'])
    expect(Number(importedStored?.status)).toBe(1)
    expect(importedStored?.description).toBeNull()

    await expect(write.create(adminContext(), spec, {
      name: null,
      level: 1,
      receiveTypes: [1],
    })).rejects.toThrow('字段 name 不能为空')
    const unnamed = await db.connection().query<Record<string, unknown>>(
      'SELECT CAST(id AS TEXT) AS id FROM iot_alert_config WHERE name IS NULL',
    )
    expect(unnamed.rows).toEqual([])
  }, 60_000)

  test('关联边更新：主行与中间表边一起回滚', async () => {
    rule.failAfterWriteFor = null
    rule.failAfterDelete = false
    insertSceneRule('9200000000000000001', ADMIN_TENANT_ID)
    insertSceneRule('9200000000000000002', ADMIN_TENANT_ID)
    const spec = specOfCode('iotAlertConfig')
    const created = await write.create(adminContext(), spec, {
      name: 'sqlite-edge-old',
      level: 1,
      receiveTypes: [1],
      sceneRuleIds: ['9200000000000000001'],
    })
    const id = String(created.id)

    rule.failAfterWriteFor = 'sqlite-edge-new'
    await expect(write.update(adminContext(), spec, {
      id,
      name: 'sqlite-edge-new',
      sceneRuleIds: ['9200000000000000002'],
    })).rejects.toThrow('SQLite afterWrite 失败')

    expect((await storedRow(spec, id, ['name']))?.name).toBe('sqlite-edge-old')
    expect(await edgeIdsOf('iot_alert_config_scene_rule', id)).toEqual(['9200000000000000001'])
  }, 60_000)

  test('关联目标必须存在、未删除且属于当前租户', async () => {
    insertSceneRule('8400000000000000001', '3000')
    insertSceneRule('8400000000000000002', ADMIN_TENANT_ID, 1)
    insertPushRecipient('8400000000000000003', '3000')
    const spec = specOfCode('iotAlertConfig')
    const cases = [
      { name: 'guard-missing-scene', property: 'sceneRuleIds', id: '8400000000000000004', label: '场景规则' },
      { name: 'guard-deleted-scene', property: 'sceneRuleIds', id: '8400000000000000002', label: '场景规则' },
      { name: 'guard-cross-scene', property: 'sceneRuleIds', id: '8400000000000000001', label: '场景规则' },
      { name: 'guard-cross-recipient', property: 'pushRecipientIds', id: '8400000000000000003', label: '推送对象' },
    ] as const

    for (const item of cases) {
      await expect(write.create(adminContext(), spec, {
        name: item.name,
        level: 1,
        receiveTypes: [1],
        [item.property]: [item.id],
      })).rejects.toThrow(`关联的${item.label}不存在或不可用`)
      expect(await alertConfigIdsByName(item.name)).toEqual([])
    }
  }, 60_000)

  test('替换关联目标失败时，主行与旧边都不变', async () => {
    insertSceneRule('8400000000000000011', ADMIN_TENANT_ID)
    insertSceneRule('8400000000000000012', '3000')
    const spec = specOfCode('iotAlertConfig')
    const created = await write.create(adminContext(), spec, {
      name: 'guard-update-old',
      level: 1,
      receiveTypes: [1],
      sceneRuleIds: ['8400000000000000011'],
    })
    const id = String(created.id)

    await expect(write.update(adminContext(), spec, {
      id,
      name: 'guard-update-new',
      sceneRuleIds: ['8400000000000000012'],
    })).rejects.toThrow('关联的场景规则不存在或不可用')

    expect((await storedRow(spec, id, ['name']))?.name).toBe('guard-update-old')
    expect(await edgeIdsOf('iot_alert_config_scene_rule', id)).toEqual(['8400000000000000011'])
  }, 60_000)

  test('访问租户为空时，关联目标仍按无租户条件处理', async () => {
    insertSceneRule('8400000000000000021', null)
    const spec = specOfCode('iotAlertConfig')
    const created = await write.create(adminContext(null), spec, {
      name: 'guard-no-access-tenant',
      level: 1,
      receiveTypes: [1],
      sceneRuleIds: ['8400000000000000021'],
    })

    expect(await edgeIdsOf('iot_alert_config_scene_rule', String(created.id)))
      .toEqual(['8400000000000000021'])
  }, 60_000)

  test('19 位整数的 GT / GE / LT / LE 在 SQLite 上保持严格与闭区间语义', async () => {
    const tenant = '4100'
    for (const [index, id] of [
      '9223372036854775805',
      '9223372036854775806',
      '9223372036854775807',
    ].entries()) {
      raw.run(
        `INSERT INTO iot_fault_alarm(
           id, create_time, tenant_id, deleted, alarm_content, alarm_time
         ) VALUES (?, ?, ?, 0, ?, ?)`,
        [id, Date.now(), tenant, `sqlite-gt-${index}`, 1_000 + index],
      )
    }

    const base = specOfCode('iotFaultAlarm')
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    const read = async (operator: 'GT' | 'GE' | 'LT' | 'LE', threshold: string) => {
      mutable.queryFields = [{
        propertyName: 'id',
        parameterName: 'id',
        operator,
        endParameterName: null,
        type: 'integer',
        format: 'int64',
      }]
      try {
        const conditions = conditionsOf(new URLSearchParams(`id=${threshold}`))
        return await harness.read.page(base, 1, -1, conditions, tenant)
      } finally {
        mutable.queryFields = original
      }
    }
    const strict = await read('GT', '9223372036854775805')
    const inclusive = await read('GE', '9223372036854775805')
    const strictUpper = await read('LT', '9223372036854775806')
    const inclusiveUpper = await read('LE', '9223372036854775806')

    expect(strict.total).toBe('2')
    expect(inclusive.total).toBe('3')
    expect(strict.list.map((row) => String(row.id))).toEqual([
      '9223372036854775807',
      '9223372036854775806',
    ])
    expect(strictUpper.total).toBe('1')
    expect(inclusiveUpper.total).toBe('2')
    expect(strictUpper.list.map((row) => String(row.id))).toEqual(['9223372036854775805'])
  }, 60_000)

  test('NE 与 IN / NOT_IN 在 SQLite 上按字符串和 19 位整数命中', async () => {
    const tenant = '4101'
    const firstId = '9223372036854775790'
    const lastId = '9223372036854775792'
    const ids = [firstId, '9223372036854775791', lastId]
    for (const [index, id] of ids.entries()) {
      raw.run(
        `INSERT INTO iot_fault_alarm(
           id, create_time, tenant_id, deleted, alarm_content, alarm_time
         ) VALUES (?, ?, ?, 0, ?, ?)`,
        [id, Date.now(), tenant, `sqlite-ne-in-${index}`, 1_000 + index],
      )
    }

    const base = specOfCode('iotFaultAlarm')
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    const read = async (
      operator: 'NE' | 'IN' | 'NOT_IN',
      propertyName: string,
      type: string,
      format: string | null,
      query: string,
    ) => {
      mutable.queryFields = [{
        propertyName,
        parameterName: propertyName,
        operator,
        endParameterName: null,
        type,
        format,
      }]
      try {
        return await harness.read.page(
          base, 1, -1, conditionsOf(new URLSearchParams(query)), tenant,
        )
      } finally {
        mutable.queryFields = original
      }
    }
    const notEqual = await read(
      'NE', 'alarmContent', 'string', null, 'alarmContent=sqlite-ne-in-0',
    )
    const included = await read('IN', 'id', 'integer', 'int64', `id=${firstId},${lastId}`)
    const excluded = await read('NOT_IN', 'id', 'integer', 'int64', `id=${firstId},${lastId}`)

    expect(notEqual.total).toBe('2')
    expect(notEqual.list.map((row) => row.alarmContent)).toEqual([
      'sqlite-ne-in-2',
      'sqlite-ne-in-1',
    ])
    expect(included.total).toBe('2')
    expect(included.list.map((row) => String(row.id))).toEqual([lastId, firstId])
    expect(excluded.total).toBe('1')
    expect(excluded.list.map((row) => String(row.id))).toEqual(['9223372036854775791'])
  }, 60_000)

  test('STARTS_WITH / ENDS_WITH 在 SQLite 上按前后缀命中', async () => {
    const tenant = '4102'
    const rows = [
      { id: '9223372036854775780', content: 'prefix-start' },
      { id: '9223372036854775781', content: 'prefix-end' },
      { id: '9223372036854775782', content: 'other-end' },
    ]
    for (const [index, row] of rows.entries()) {
      raw.run(
        `INSERT INTO iot_fault_alarm(
           id, create_time, tenant_id, deleted, alarm_content, alarm_time
         ) VALUES (?, ?, ?, 0, ?, ?)`,
        [row.id, Date.now(), tenant, row.content, 1_000 + index],
      )
    }

    const base = specOfCode('iotFaultAlarm')
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    const read = async (operator: 'STARTS_WITH' | 'ENDS_WITH', value: string) => {
      mutable.queryFields = [{
        propertyName: 'alarmContent',
        parameterName: 'alarmContent',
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
          conditionsOf(new URLSearchParams(`alarmContent=${value}`)),
          tenant,
        )
      } finally {
        mutable.queryFields = original
      }
    }
    const prefix = await read('STARTS_WITH', 'prefix-')
    const suffix = await read('ENDS_WITH', '-start')

    expect(prefix.total).toBe('2')
    expect(prefix.list.map((row) => row.alarmContent)).toEqual(['prefix-end', 'prefix-start'])
    expect(suffix.total).toBe('1')
    expect(suffix.list[0]?.alarmContent).toBe('prefix-start')
  }, 60_000)

  test('嵌套集合与前后缀在 SQLite 上同时受关联可见性约束', async () => {
    const tenant = '4104'
    const devices = [
      { id: '8010000000000000001', name: 'PumpA', tenantId: tenant, deleted: 0 },
      { id: '8010000000000000002', name: 'PumpDeleted', tenantId: tenant, deleted: 1 },
      { id: '8010000000000000003', name: 'PumpOtherTenant', tenantId: '9999', deleted: 0 },
    ]
    for (const device of devices) {
      raw.run(
        `INSERT INTO iot_device(
           id, name, node_type, create_time, deleted, status, device_key, tenant_id
         ) VALUES (?, ?, 'DEVICE', ?, ?, 1, ?, ?)`,
        [device.id, device.name, Date.now(), device.deleted, device.name.toLowerCase(), device.tenantId],
      )
    }
    for (const [index, device] of devices.entries()) {
      raw.run(
        `INSERT INTO iot_fault_alarm(
           id, create_time, tenant_id, deleted, alarm_content, device_id
         ) VALUES (?, ?, ?, 0, ?, ?)`,
        [
          `922337203685477570${index}`,
          Date.now(),
          tenant,
          `sqlite-nested-${index}`,
          device.id,
        ],
      )
    }

    const base = specOfCode('iotFaultAlarm')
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
          tenant,
        )
      } finally {
        mutable.queryFields = original
      }
    }

    expect((await read('STARTS_WITH', 'deviceName=Pump')).total).toBe('1')
    expect((await read('ENDS_WITH', 'deviceName=mpA')).total).toBe('1')
    expect((await read('IN', 'deviceName=PumpA,PumpDeleted')).total).toBe('1')
    expect((await read('NOT_IN', 'deviceName=PumpA')).total).toBe('0')
    expect((await read('NE', 'deviceName=PumpA')).total).toBe('0')
  }, 60_000)

  test('IS_NOT_NULL 在 SQLite 上包含空串并排除 NULL', async () => {
    const tenant = '4105'
    const rows = [
      { id: '9223372036854775650', ruleName: null },
      { id: '9223372036854775651', ruleName: '' },
      { id: '9223372036854775652', ruleName: 'configured' },
    ]
    for (const [index, row] of rows.entries()) {
      raw.run(
        `INSERT INTO iot_fault_alarm(
           id, create_time, tenant_id, deleted, alarm_content, rule_name, alarm_time
         ) VALUES (?, ?, ?, 0, ?, ?, ?)`,
        [row.id, Date.now(), tenant, `sqlite-not-null-${row.id.slice(-1)}`, row.ruleName, 1_000 + index],
      )
    }

    const base = specOfCode('iotFaultAlarm')
    const mutable = base as { queryFields: ContractCrudSpec['queryFields'] }
    const original = mutable.queryFields
    mutable.queryFields = [{
      propertyName: 'ruleName',
      parameterName: 'ruleName',
      operator: 'IS_NOT_NULL',
      endParameterName: null,
      type: 'string',
      format: null,
    }]
    try {
      const page = await harness.read.page(
        base,
        1,
        -1,
        conditionsOf(new URLSearchParams('ruleName=ignored')),
        tenant,
      )
      expect(page.total).toBe('2')
      expect(page.list.map((row) => String(row.id))).toEqual([
        '9223372036854775652',
        '9223372036854775651',
      ])
    } finally {
      mutable.queryFields = original
    }
  }, 60_000)
})
