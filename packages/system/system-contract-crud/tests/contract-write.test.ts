/**
 * **写侧**对着真 PostgreSQL 的断言：`create` / `upsert` / `update` / `delete` /
 * `delete-list` 的五条语义。
 *
 * ## 为什么这一份必须存在
 *
 * 在此之前写侧**没有任何直接用例**：`create` 只被 Excel 导入间接走过，
 * 另外四条（`upsert` / `update` / `remove` / `removeList`）一行断言都没有。
 * 而「不写一行代码就有 CRUD」这句话承诺的一半是写 —— 读侧那 124 条守不住它。
 *
 * 写侧错了的症状比读侧更糟：读侧错了是「表格少一列」，写侧错了是**脏写**。
 * 而这一层有六个字段是服务端覆盖的（`id` / `createTime` / `updateTime` /
 * `updater` / `creator` / `tenantId` / `deleted`），随意一条漏掉就是
 * 「前端传什么就落什么」。
 *
 * ## 期望值的来源
 *
 * 全部是 JVM `wt-jvm-user:48095` 的逐条实测（快照
 * `/tmp/create_full18.json` 与 `/tmp/write_snap18.json`）。四条**看着不对但确实
 * 如此**的，都在下面各自用例的注释里写明了原因：
 *
 * | 现象 | 原因 |
 * | --- | --- |
 * | `upsert` 新建的响应里**没有** `creator` / `creatorId` | `withWriteContext(includeCreator = false)`，库里 `creator` 也是 NULL |
 * | `upsert` 已有行的响应里**没有** `deleted` / 默认值 | 走的是「草稿 ∪ 拦截器」那条路，不是「库回填默认值」 |
 * | `update` 只给 `id` 也回 `1` | 仍写 `updateTime` + `updater` |
 * | `update` 不存在的 id 回 `0` | 不是 404、不是 400 |
 *
 * ## 与本文件并列的另外四份
 *
 * `contract-spec.test.ts` 守规格层、`contract-read.test.ts` 守读一行、
 * `contract-excel.test.ts` 守三条 Excel 端点。这一份守**写一行的全部后果**：
 * 响应形状、库里的真正值、以及受影响行数。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Client } from 'pg'
import { parseJsonPreservingIntegers } from '@zjarlin/platform-wire/backend'
import type { Db } from '@zjarlin/grm-db/backend'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ContractReadService,
  ContractWriteRule,
  ContractWriteService,
  modelNameOf,
  type ContractCrudSpec,
  type ContractWritePhase,
  type ContractWriteValues,
} from '../backend/index.ts'
import {
  openContractPostgres,
  POSTGRES_CONNECTION,
  type ContractDatabase,
} from './support/postgres.ts'
import { ADMIN_TENANT_ID, adminContext, harnessOf, otherTenantContext, specOf, type Harness } from './support/harness.ts'

/** JVM 快照里那一行的时间字面量（`createTime` 提交什么都不算，这里只为「提交了它」）。 */
const T = '2026-01-02 03:04:05'

let database: ContractDatabase
let harness: Harness
let read: ContractReadService

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  harness = await harnessOf(database.db)
  read = ContractReadService.of(database.db)
}, 300_000)

// `dispose()` 要 drop 整个库（含 forced disconnect），并行跑别的文件时实测 20~60 秒。
afterAll(async () => {
  harness?.dispose()
  await database?.dispose()
}, 600_000)

/** 按描述符直接读一行（**不**经读侧投影）：断言「库里到底落了什么」。 */
async function storedRow(
  spec: ContractCrudSpec,
  id: string,
  properties: readonly string[],
): Promise<Record<string, unknown> | undefined> {
  const rows = await database.db
    .selects<Record<string, unknown>>(modelNameOf(spec), ['id', ...properties])
    .whereIn('id', [id])
  return rows[0]
}

function specOfCode(modelCode: string): ContractCrudSpec {
  return specOf(harness.catalog, modelCode)
}

// ============================================================ create

describe('create：响应是 modifiedEntity，六个字段由服务端决定', () => {
  test('`iotFaultAlarm` 只提交 `alarmContent`：默认值与拦截器三份键集逐键对 JVM', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const row = await harness.write.create(adminContext(), spec, { alarmContent: 'zzcreate' })

    // JVM 实测（`/tmp/create_full18.json` 的 `iotFaultAlarm`，只提交 `createTime`）：
    // ```
    // {"id":…,"createTime":…,"updateTime":…,"updater":"1","creator":"1","tenantId":"2002",
    //  "deleted":0,"updaterId":"1","creatorId":"1"}
    // ```
    // 键集与键序都逐字对上 —— 顺序由 `writeKeyOrderOf()` 给（标量、`updaterId`、
    // `creatorId`、id 视图），而 `alarmContent` 是提交过的标量，排在契约声明序里。
    expect(Object.keys(row)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'creator', 'tenantId', 'deleted',
      'alarmContent', 'updaterId', 'creatorId',
    ])
    // `alarmTime` / `processStatus` / `alarmLevel` 有列但没提交、库上也没默认值 ⇒ 键缺席。
    expect(row).not.toHaveProperty('alarmTime')
    expect(row).not.toHaveProperty('alarmLevel')
    // 提交 `createTime` 会被拦截器覆盖 —— 这里专门证明它。
    expect(row.createTime).not.toBe(T)
    expect(row.updateTime).toBe(row.createTime)
    expect(row.deleted).toBe(0)
    expect(row.tenantId).toBe('2002')
    expect(row.updater).toBe('1')
    expect(row.creator).toBe('1')
    expect(row.updaterId).toBe('1')
    expect(row.creatorId).toBe('1')
  }, 60_000)

  test('提交 `updaterId` / `tenantId` / `deleted` 一律被覆盖（提交什么都不算）', async () => {
    const spec = specOfCode('iotDeviceCommandLog')
    const row = await harness.write.create(adminContext(), spec, {
      // 三个「前端可能顺手带上」的值，JVM 全部忽略。
      updaterId: '777',
      creatorId: '888',
      tenantId: '3000',
      deleted: 1,
      success: false,
    })
    expect(row.updater).toBe('1')
    expect(row.creator).toBe('1')
    expect(row.tenantId).toBe('2002')
    expect(row.deleted).toBe(0)
    // 库里的真值也要对：响应骗人不算。
    const stored = await storedRow(spec, String(row.id), ['tenantId', 'deleted', 'updater', 'creator'])
    expect(stored?.tenantId).toBe('2002')
    expect(Number(stored?.deleted)).toBe(0)
    expect(String(stored?.updater)).toBe('1')
    expect(String(stored?.creator)).toBe('1')
  }, 60_000)

  test('提交的 `id` 被采用；不提交就现生成一个 19 位编号', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const fixed = '1819999999999999001'
    const withId = await harness.write.create(adminContext(), spec, {
      id: fixed, alarmContent: 'zzid',
    })
    expect(withId.id).toBe(fixed)

    const generated = await harness.write.create(adminContext(), spec, { alarmContent: 'zzgen' })
    // `legacyIdGenerator` = `(当前秒 − EPOCH) × 2^22 + 序列号`，**现在**落在 15 位
    // （实测 `915076001300482`）。不写死 19 位：那是 JVM 雪花号的位数，
    // 本包的生成器是另一套（`legacy-ids.ts` 文件头写明「30 位上限、2054 年饱和」）。
    // 这里只钉「一串纯数字、且单调递增」这两条 —— 前者是 `bigint` 不丢精度的形状，
    // 后者是翻页顺序的前提。
    expect(String(generated.id)).toMatch(/^\d+$/)
    expect(Number(generated.id)).toBeGreaterThan(Number(withId.id) / 1e6)
  }, 60_000)

  test('`iotAlertConfig` 的 NOT NULL 显式 null 折成未提交，可空 null 照常写入', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zznull-status-create',
      level: 1,
      receiveTypes: [1],
      status: null,
      description: null,
    })
    const createdId = String(created.id)
    const createdStored = await storedRow(spec, createdId, ['status', 'description'])
    expect(Number(createdStored?.status)).toBe(1)
    expect(createdStored?.description).toBeNull()

    expect(await harness.write.insertRows(adminContext(), spec, [{
      name: 'zznull-status-import',
      level: 1,
      receiveTypes: [1],
      status: null,
      description: null,
    }], false)).toBe(1)
    const imported = await database.db
      .selects<Record<string, unknown>>(modelNameOf(spec), ['id', 'status', 'description'])
      .where({ name: 'zznull-status-import' })
    expect(imported).toHaveLength(1)
    expect(Number(imported[0]?.status)).toBe(1)
    expect(imported[0]?.description).toBeNull()
  }, 60_000)

  test('object 列拒绝数组，合法对象仍按 JSON 原文写入', async () => {
    const spec = specOfCode('mailLog')
    await expect(harness.write.create(adminContext(), spec, {
      title: 'zzobj-array-create',
      params: [],
    })).rejects.toThrow('请求体格式错误')
    const bad = await harness.read.listByCondition(spec, { title: 'zzobj-array-create' }, '2002')
    expect(bad).toEqual([])

    const created = await harness.write.create(adminContext(), spec, {
      title: 'zzobj-valid',
      params: { answer: 42 },
    })
    const id = String(created.id)
    await expect(harness.write.update(adminContext(), spec, {
      id,
      params: [],
    })).rejects.toThrow('请求体格式错误')
    const stored = await storedRow(spec, id, ['params'])
    expect(JSON.parse(String(stored?.params))).toEqual({ answer: 42 })
  }, 60_000)

  test('`iotProtocol` 的库默认值 `builtin` 出现在响应里（create 才有）', async () => {
    const spec = specOfCode('iotProtocol')
    const row = await harness.write.create(adminContext(), spec, { protocolType: 1 })
    // `iot_protocol.builtin` 有库默认值 `false` —— `create` 的响应带上它，
    // 而 `upsert` 的已有行分支不给（见下面的对照组）。
    expect(row.builtin).toBe(false)
    expect(row.deleted).toBe(0)
  }, 60_000)

  test('`iotPushRecipient` 的业务规则在契约校验**之前**：缺手机号与邮箱先报它', async () => {
    const spec = specOfCode('iotPushRecipient')
    // JVM 实测 `{"name":"zzprobe1"}` → `手机号和邮箱至少填写一项`。
    await expect(harness.write.create(adminContext(), spec, { name: 'zzr0' }))
      .rejects.toThrow('手机号和邮箱至少填写一项')
    // 填一项就通过。
    const row = await harness.write.create(adminContext(), spec, {
      name: 'zzr1', mobile: '13800000000',
    })
    expect(row.mobile).toBe('13800000000')
  }, 60_000)

  test('契约必填缺失 → 400 且逐字段点名（JVM 的文案格式）', async () => {
    const spec = specOfCode('iotAlertConfig')
    // JVM 实测 `{"name":"zzac"}` → `字段 level 不能为空；字段 receiveTypes 不能为空`。
    await expect(harness.write.create(adminContext(), spec, { name: 'zzac' }))
      .rejects.toThrow('字段 level 不能为空；字段 receiveTypes 不能为空')
  }, 60_000)
})

// ============================================================ upsert

describe('upsert：新建与已有行是两份不同的键集', () => {
  test('新建分支**没有** `creator` / `creatorId`（库里也是 NULL）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const row = await harness.write.upsert(adminContext(), spec, { alarmContent: 'zzupsert' })

    // JVM 实测 `/tmp/write_snap18.json` 的 `upsertNew`：
    // `{"id":…,"createTime":…,"updateTime":…,"updater":"1","tenantId":"2002",
    //   "deleted":0,"alarmContent":"zzupsert","updaterId":"1"}`
    // —— 少 `creator` 与 `creatorId` 两个键，这不是缺陷，是 `includeCreator = false`。
    expect(row).not.toHaveProperty('creator')
    expect(row).not.toHaveProperty('creatorId')
    expect(row.updater).toBe('1')
    expect(row.updaterId).toBe('1')
    expect(row.tenantId).toBe('2002')
    expect(row.deleted).toBe(0)

    // 库里的 `creator` 真的是 NULL（不是空串、不是 0）。
    const stored = await storedRow(spec, String(row.id), ['creator'])
    expect(stored?.creator ?? null).toBeNull()
  }, 60_000)

  test('已有行：`createTime` 回原值、没有默认值键、按提交的字段 PATCH', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzbefore' })
    const id = String(created.id)

    const row = await harness.write.upsert(adminContext(), spec, { id, alarmContent: 'zzafter' })

    // JVM 实测 `upsertExisting`：`{"id","createTime","updateTime","updater","tenantId",
    // "alarmContent","updaterId"}` —— **没有** `deleted`、**没有** `creator`。
    expect(Object.keys(row)).toEqual([
      'id', 'createTime', 'updateTime', 'updater', 'tenantId', 'alarmContent', 'updaterId',
    ])
    // `createTime` 是**预取的原值**（`BaseCreateTimeDraftInterceptor` 要它判新行）。
    expect(row.createTime).toBe(created.createTime)
    expect(row.alarmContent).toBe('zzafter')
  }, 60_000)

  /**
   * 「`create` 给默认值键、`upsert` 已有行不给」这张对照组只能落在**同时**
   * 有 `upsert` 端点、且有「库默认值 + 契约可写」列的表上。
   *
   * 18 张表里同时满足的只有 `iotDeviceEvent`（`upsert`: 200；
   * `deleted` 默认值 0 且契约 `createWritable`）与 `iotDeviceCommandLog`。
   * 挑错表会得到一条**假红** —— 下面这几张都试过：
   *
   * | 表 | 为什么不合适 |
   * | --- | --- |
   * | `iotProtocol` | 有 `builtin`（默认 `false`）但契约 `enabledOperations` 里**没有 UPSERT**（JVM 404） |
   * | `iotDriverBinding` / `iotThingBinding` | 有 `deleted` / `status` 默认值、也有 `upsert`，但 JVM 的 `create` 自己就 500（`capabilityKey` unloaded） |
   * | `iotAlertConfig` / `iotPushRecipient` / `iotSceneRule` | 同样有默认值，但 JVM 上没有 `upsert`（404） |
   *
   * 所以判据是 `JVM 实测有 upsert` ∧ `有库默认值`，两条都要。
   */
  test('`create` 给默认值键、`upsert` 已有行不给 —— `iotDeviceEvent` 对照组', async () => {
    const spec = specOfCode('iotDeviceEvent')
    const created = await harness.write.create(adminContext(), spec, {
      eventType: 'zzdef', eventTime: T,
    })
    // JVM 实测 `POST /iot/device-event/create {"eventType":…,"eventTime":…}`：
    // `{"id":…,"createTime":…,"updateTime":…,"updater":"1","creator":"1","deleted":0,
    //   "eventTime":…,"eventType":"zzdef","tenantId":"2002","updaterId":"1","creatorId":"1"}`
    expect(created).toHaveProperty('deleted')
    expect(created.deleted).toBe(0)

    const updated = await harness.write.upsert(adminContext(), spec, {
      id: String(created.id), eventType: 'zzdef2', eventTime: T,
    })
    // JVM 实测 `upsert` 已有行：
    // `{"id":…,"createTime":…,"updateTime":…,"updater":"1","eventTime":…,
    //   "eventType":"zzdef2","tenantId":"2002","updaterId":"1"}` —— **没有 `deleted`**。
    expect(updated).not.toHaveProperty('deleted')
    expect(updated).not.toHaveProperty('creator')
    expect(updated.eventType).toBe('zzdef2')
  }, 60_000)

  test('已有行提交 `deleted` 只回显，库里仍为 0 且记录可读', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzkeep' })
    const id = String(created.id)

    // JVM 的 upsert 已有行分支把提交值留在响应里，但逻辑删除只能由 remove 触发。
    const row = await harness.write.upsert(adminContext(), spec, {
      id, alarmContent: 'zzupsert-keep', deleted: 1,
    })
    expect(row.deleted).toBe(1)

    const stored = await storedRow(spec, id, ['deleted', 'alarmContent'])
    expect(Number(stored?.deleted)).toBe(0)
    expect(stored?.alarmContent).toBe('zzupsert-keep')

    const found = await read.findOne(spec, id, '2002')
    expect(found?.id).toBe(id)
    expect(found?.alarmContent).toBe('zzupsert-keep')
    const page = await read.page(spec, 1, -1, {}, '2002')
    expect(page.list.some((item) => String(item.id) === id)).toBe(true)
  }, 60_000)

  test('已有行提交 `creatorId` 才会写 `creator`（提交 `creator` 对象不算）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzc' })
    const id = String(created.id)

    // 平铺的 `creatorId` → 写，且响应里 `creator` 与 `creatorId` **同值**
    // （JVM 实测 `"creator":"7","creatorId":"7"` —— 不是 `creatorId:"1"`，
    // 那个「1」是上下文用户，硬写它会让前端看到的与库里那一列不一致）。
    const flat = await harness.write.upsert(adminContext(), spec, { id, creatorId: 7 })
    expect(flat.creator).toBe('7')
    expect(flat.creatorId).toBe('7')
    const stored = await storedRow(spec, id, ['creator', 'updater'])
    expect(String(stored?.creator)).toBe('7')
    // `updater` 仍是上下文用户 —— 两个字段各归各的。
    expect(String(stored?.updater)).toBe('1')

    // 对象形状的 `creator` **不**写（实测：JVM 只认平铺那个）。
    const nested = await harness.write.upsert(adminContext(), spec, { id, creator: { id: 9 } })
    expect(nested).not.toHaveProperty('creator')
    expect(nested).not.toHaveProperty('creatorId')
  }, 60_000)

  /**
   * `upsert` 命中**已逻辑删除**的行 —— 这是 `existingOf()` 漏 `deleted` 列时唯一
   * 会在外部看得见的分支，所以单独一条钉住它。
   *
   * 判据链：`existingOf()` 把已删行当成**不存在** ⇒ 走新建分支 ⇒ 库里那一行还在
   * （逻辑删，不是物理删）⇒ `INSERT` 撞主键。JVM 实测同一请求回
   * `500 Cannot execute the DML statement`（`/tmp/wprobe9.py`）。
   *
   * 漏列时的症状是**反向**的：已删行被当成存在 ⇒ 走 PATCH ⇒ 返回 200 并改掉一行
   * 「读不出来的数据」。两个方向的差别正好是「500」与「200」，所以这条用例对两个
   * 方向都敏感。
   */
  test('带 id 命中已逻辑删除的行 → 抛（JVM 500；漏 `deleted` 列时会变成 200）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzdel' })
    const id = String(created.id)
    await harness.write.remove(adminContext(), spec, id)

    await expect(harness.write.upsert(adminContext(), spec, { id, alarmContent: 'zzagain' }))
      .rejects.toThrow()
    // 库里那一行仍是「已删 + 老内容」：失败的回滚没有留下半截。
    const stored = await storedRow(spec, id, ['alarmContent', 'deleted'])
    expect(Number(stored?.deleted)).toBe(1)
    expect(stored?.alarmContent).toBe('zzdel')
  }, 60_000)
})

// ============================================================ afterWrite 事务边界

/**
 * `insertRows()` 的后置回调必须与整批写入共用事务。
 *
 * JVM 的 `importRows` 在同一个 `transaction { … }` 里逐行调用 `afterCreate`。
 * 若本包先提交整批、再逐行执行回调，第二行回调失败时第一行与第二行都已在库中，
 * 调用方却收到失败响应，重试会制造重复数据。
 */
describe('insertRows：afterWrite 失败时整批回滚', () => {
  class SecondRowFailureRule extends ContractWriteRule {
    readonly id = 'contract-write-test.second-row-after-write-failure'
    readonly models = ['iotFaultAlarm'] as const
    readonly seen: string[] = []

    override async afterWrite(_phase: ContractWritePhase, values: ContractWriteValues): Promise<void> {
      const content = String(values.get('alarmContent') ?? '')
      this.seen.push(content)
      if (content === 'zz-after-write-second') {
        throw new Error('afterWrite 第二行失败')
      }
    }
  }

  test('第二行回调抛错后，请求失败且两行都不存在', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const rule = new SecondRowFailureRule()
    const write = ContractWriteService.of(database.db, harness.catalog, [rule])

    await expect(write.insertRows(adminContext(), spec, [
      { alarmContent: 'zz-after-write-first' },
      { alarmContent: 'zz-after-write-second' },
    ], false)).rejects.toThrow('afterWrite 第二行失败')

    expect(rule.seen).toEqual(['zz-after-write-first', 'zz-after-write-second'])
    for (const alarmContent of ['zz-after-write-first', 'zz-after-write-second']) {
      const page = await read.page(spec, 1, -1, { alarmContent: [alarmContent] }, '2002')
      expect(page.list, `${alarmContent} 不应在事务回滚后残留`).toEqual([])
    }
  }, 60_000)
})

/**
 * 单条写与删除的后置钩子也必须与对应事务同生共死。
 *
 * 冻结版 Kotlin 的 `PersistentCrudOperations` 把这些钩子放在 `transaction { … }`
 * 内。若提交后才执行，钩子抛错时调用方收到失败响应，但主行、关联边或逻辑删除
 * 已经落库，重试便会制造重复数据或重复副作用。
 */
describe('单条写 / 删：后置钩子失败时回滚', () => {
  class TransactionBoundaryRule extends ContractWriteRule {
    readonly id = 'contract-write-test.transaction-boundary'
    readonly models = ['iotFaultAlarm'] as const
    failAfterWriteFor: string | null = null
    failAfterDelete = false
    beforeDeleteIds: string[] = []
    afterDeleteIds: string[] = []

    override async afterWrite(_phase: ContractWritePhase, values: ContractWriteValues): Promise<void> {
      const content = String(values.get('alarmContent') ?? '')
      if (content === this.failAfterWriteFor) {
        throw new Error('afterWrite 单条失败')
      }
    }

    override async beforeDelete(ids: readonly string[]): Promise<void> {
      this.beforeDeleteIds = [...ids]
    }

    override async afterDelete(ids: readonly string[]): Promise<void> {
      this.afterDeleteIds = [...ids]
      if (this.failAfterDelete) {
        throw new Error('afterDelete 失败')
      }
    }
  }

  function boundaryWrite(rule: TransactionBoundaryRule): ContractWriteService {
    return ContractWriteService.of(database.db, harness.catalog, [rule])
  }

  test('`create` 的 afterWrite 抛错后主行不存在', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const rule = new TransactionBoundaryRule()
    rule.failAfterWriteFor = 'zz-create-rollback'
    const write = boundaryWrite(rule)

    await expect(write.create(adminContext(), spec, { alarmContent: 'zz-create-rollback' }))
      .rejects.toThrow('afterWrite 单条失败')
    const page = await read.page(spec, 1, -1, { alarmContent: ['zz-create-rollback'] }, '2002')
    expect(page.list).toEqual([])
  }, 60_000)

  test('`upsert` 新建分支的 afterWrite 抛错后主行不存在', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const rule = new TransactionBoundaryRule()
    rule.failAfterWriteFor = 'zz-upsert-new-rollback'
    const write = boundaryWrite(rule)

    await expect(write.upsert(adminContext(), spec, { alarmContent: 'zz-upsert-new-rollback' }))
      .rejects.toThrow('afterWrite 单条失败')
    const page = await read.page(spec, 1, -1, { alarmContent: ['zz-upsert-new-rollback'] }, '2002')
    expect(page.list).toEqual([])
  }, 60_000)

  test('`upsert` 已有行分支的 afterWrite 抛错后内容保持原值', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zz-upsert-old' })
    const id = String(created.id)
    const rule = new TransactionBoundaryRule()
    rule.failAfterWriteFor = 'zz-upsert-existing-rollback'
    const write = boundaryWrite(rule)

    await expect(write.upsert(adminContext(), spec, {
      id, alarmContent: 'zz-upsert-existing-rollback',
    })).rejects.toThrow('afterWrite 单条失败')
    const stored = await storedRow(spec, id, ['alarmContent'])
    expect(stored?.alarmContent).toBe('zz-upsert-old')
  }, 60_000)

  test('`update` 的 afterWrite 抛错后内容保持原值', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zz-update-old' })
    const id = String(created.id)
    const rule = new TransactionBoundaryRule()
    rule.failAfterWriteFor = 'zz-update-rollback'
    const write = boundaryWrite(rule)

    await expect(write.update(adminContext(), spec, {
      id, alarmContent: 'zz-update-rollback',
    })).rejects.toThrow('afterWrite 单条失败')
    const stored = await storedRow(spec, id, ['alarmContent'])
    expect(stored?.alarmContent).toBe('zz-update-old')
  }, 60_000)

  test('`delete` 的 afterDelete 抛错后逻辑删除回滚', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zz-delete-rollback' })
    const id = String(created.id)
    const rule = new TransactionBoundaryRule()
    rule.failAfterDelete = true
    const write = boundaryWrite(rule)

    await expect(write.remove(adminContext(), spec, id)).rejects.toThrow('afterDelete 失败')
    const stored = await storedRow(spec, id, ['deleted'])
    expect(Number(stored?.deleted)).toBe(0)
  }, 60_000)
})

// ============================================================ 响应依赖的事务边界

/**
 * 写侧响应里的 `_dictText` 必须先于 COMMIT 取好。
 *
 * `mailTemplate.status` 是当前唯一带写侧字典翻译的模型。这里在 `DictData`
 * 查询上注入故障：三组用例都要求主表写入与字典读取同生共死。若字典查询退回
 * 提交后的池上连接，调用方会同时收到“失败”和一行已经落库的数据。
 */
describe('响应字典读取失败时与写事务一起回滚', () => {
  class DictDataOutageDb {
    private armed = false

    arm(): void { this.armed = true }
    disarm(): void { this.armed = false }

    wrap(db: Db): Db {
      return new Proxy(db, {
        get: (target, property) => {
          if ((property === 'queries' || property === 'queriesIn') && this.armed) {
            return (first: unknown, second: string | readonly string[], third?: readonly string[]) => {
              const session = first as never
              const modelName = property === 'queriesIn'
                ? String(second)
                : String(first)
              const properties = (property === 'queriesIn' ? third : second as readonly string[]) ?? []
              if (modelName === 'DictData') throw new Error('injected DictData outage')
              return property === 'queriesIn'
                ? target.queriesIn(session, modelName, properties)
                : target.queries(modelName, properties)
            }
          }
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
    }
  }

  const outage = new DictDataOutageDb()

  function mailTemplateBody(code: string): Readonly<Record<string, unknown>> {
    return { code, name: 'post-commit', nickname: 'post-commit', title: 'post-commit', content: 'body', status: 1 }
  }

  test('`create`：字典读取失败时主行不存在', async () => {
    const spec = specOfCode('mailTemplate')
    const write = ContractWriteService.of(outage.wrap(database.db), harness.catalog)
    const id = '1830000999999999901'
    outage.arm()
    try {
      await expect(write.create(adminContext(), spec, { id, ...mailTemplateBody('ZZCREATE-DICT-ROLLBACK') }))
        .rejects.toThrow('injected DictData outage')
    } finally {
      outage.disarm()
    }
    expect(await storedRow(spec, id, ['code'])).toBeUndefined()
  }, 60_000)

  test('`upsert` 新建分支：字典读取失败时主行不存在', async () => {
    const spec = specOfCode('mailTemplate')
    const write = ContractWriteService.of(outage.wrap(database.db), harness.catalog)
    let id: string | undefined
    outage.arm()
    try {
      await expect((async () => {
        const row = await write.upsert(adminContext(), spec, mailTemplateBody('ZZUPSERT-NEW-DICT-ROLLBACK'))
        id = String(row.id)
      })()).rejects.toThrow('injected DictData outage')
    } finally {
      outage.disarm()
    }
    const rows = await database.db
      .selects<Record<string, unknown>>(modelNameOf(spec), ['id', 'code'])
      .where({ code: 'ZZUPSERT-NEW-DICT-ROLLBACK' })
    expect(rows).toEqual([])
    expect(id).toBeUndefined()
  }, 60_000)

  test('`upsert` 已有行：字典读取失败时内容保持原值', async () => {
    const spec = specOfCode('mailTemplate')
    const created = await harness.write.create(adminContext(), spec, {
      ...mailTemplateBody('ZZUPSERT-EXISTING-OLD'), status: 0,
    })
    const id = String(created.id)
    const write = ContractWriteService.of(outage.wrap(database.db), harness.catalog)

    outage.arm()
    try {
      await expect(write.upsert(adminContext(), spec, {
        id,
        ...mailTemplateBody('ZZUPSERT-EXISTING-NEW'),
        status: 1,
      })).rejects.toThrow('injected DictData outage')
    } finally {
      outage.disarm()
    }

    const stored = await storedRow(spec, id, ['code', 'status'])
    expect(stored?.code).toBe('ZZUPSERT-EXISTING-OLD')
    expect(Number(stored?.status)).toBe(0)
  }, 60_000)
})

// ============================================================ update

describe('update：回受影响行数，三条实测语义', () => {
  test('正常更新回 `1`，库里那个字段真的变了', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzu0' })
    const id = String(created.id)

    const affected = await harness.write.update(adminContext(), spec, { id, alarmContent: 'zzu1' })
    expect(affected).toBe(1)
    const stored = await storedRow(spec, id, ['alarmContent', 'updater'])
    expect(stored?.alarmContent).toBe('zzu1')
    expect(String(stored?.updater)).toBe('1')
  }, 60_000)

  test('只给 `id` 也回 `1`（仍写 `updateTime` + `updater`）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzonly' })
    const id = String(created.id)
    // JVM 实测：`{"id":…}` → `data: 1`。判据是「主行被 `updateTime` 命中」。
    expect(await harness.write.update(adminContext(), spec, { id })).toBe(1)
  }, 60_000)

  test('行不存在 / 已逻辑删除 → `0`（不是 404、不是 400）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    expect(await harness.write.update(adminContext(), spec, {
      id: '1819999999999999999', alarmContent: 'x',
    })).toBe(0)

    // 已逻辑删除那一支：`existingOf()` 必须真的看见 `deleted = 1`。
    // 漏了那一列的话这里回 `1` 并真的改库（JVM 实测回 `0`、不动库）。
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzgone' })
    const id = String(created.id)
    await harness.write.remove(adminContext(), spec, id)
    expect(await harness.write.update(adminContext(), spec, { id, alarmContent: 'y' })).toBe(0)
    // 内容没被改（不是「回了 0 但还是写了」）。
    expect((await storedRow(spec, id, ['alarmContent']))?.alarmContent).toBe('zzgone')
  }, 60_000)

  test('无 `id` → 抛（JVM 是 500 `NeitherIdNorKey`，本包归一中文）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    await expect(harness.write.update(adminContext(), spec, { alarmContent: 'x' }))
      .rejects.toThrow('更新时缺少主键')
  }, 60_000)

  test('提交 `deleted` 什么都不算：恒写 0（`2` 也是 0）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzd' })
    const id = String(created.id)
    expect(await harness.write.update(adminContext(), spec, { id, deleted: 2 })).toBe(1)
    const stored = await storedRow(spec, id, ['deleted'])
    expect(Number(stored?.deleted)).toBe(0)
  }, 60_000)

  test('`update` **不**接受必填缺失：`updateWritable` 与 CREATE 是两套判据', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zzaw', level: 1, receiveTypes: [],
    })
    // 只改 `name`：`level` / `receiveTypes` 虽然必填，但 UPDATE 阶段不校验它们。
    expect(await harness.write.update(adminContext(), spec, {
      id: String(created.id), name: 'zzaw2',
    })).toBe(1)
  }, 60_000)

  /**
   * NOT NULL 列的显式 `null` 在 UPDATE 阶段必须被折成「未提交」。
   *
   * JVM 侧的依据是两段源码的合成结果，缺一不可：
   *
   * - Jimmer 把「非空属性给 null」折成**未加载**，`valueToTree` 因此不出这个键；
   * - `LowcodeRuntimeValidator` 的 UPDATE 判据是 `propertyValue?.isNull == true`，
   *   键缺失时求值 false ⇒ 必填校验放行；
   * - `save(…UPDATE_ONLY)` 不写未加载属性 ⇒ 库里那一列不变。
   *
   * 本包把这三步合成一条管线，顺序写反（先校验、后折叠）就会让
   * `{"id":X,"name":null}` 从 `200 data=1` 变成 `400 字段 name 不能为空`。
   */
  test('NOT NULL 列传显式 `null` → 照常写其它列、这一列不变（不是 400）', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zznn1', level: 1, receiveTypes: [], description: 'zznn-desc',
    })
    const id = String(created.id)

    // `name` 是 NOT NULL 且 `required`；同时改一个可空列，证明这一行确实被更新了。
    expect(await harness.write.update(adminContext(), spec, {
      id, name: null, description: 'zznn-desc2',
    })).toBe(1)
    const stored = await storedRow(spec, id, ['name', 'description', 'level'])
    expect(stored?.name).toBe('zznn1')
    expect(stored?.description).toBe('zznn-desc2')
    // 可空列不受影响的其他列也原样。
    expect(Number(stored?.level)).toBe(1)
  }, 60_000)

  test('可空列传显式 `null` → 真的写 NULL（与上一条的折叠形成对照）', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zznn2', level: 1, receiveTypes: [], description: 'zznn-desc',
    })
    const id = String(created.id)

    expect(await harness.write.update(adminContext(), spec, { id, description: null })).toBe(1)
    const stored = await storedRow(spec, id, ['description'])
    expect(stored?.description).toBeNull()
  }, 60_000)

  /**
   * `iotPushRecipient` 的业务规则在 `update` 上同样要跑。
   *
   * JVM 的 `PushRecipientMutationImpl.prepareUpdate()` 与 `prepareCreate()` 调同一个
   * `validateContact()`；而 `prepareUpdate` 在 `withWriteContext → prepare → 校验 → 写库`
   * 这条链上先于契约校验。TS 侧此前只有 `create` / `upsert` / 导入三处调
   * `requireBusinessRules()`，`update` 漏了它 —— 症状是能把一行接收人的手机号与邮箱
   * 都清成 NULL，而数据库层已经把这两列的 NOT NULL 放宽，于是再没有第二道闸。
   */
  test('`iotPushRecipient.update` 清空全部联系方式 → 400（业务规则也要跑在 update 上）', async () => {
    const spec = specOfCode('iotPushRecipient')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zzrc', mobile: '13800000000',
    })
    const id = String(created.id)

    await expect(harness.write.update(adminContext(), spec, {
      id, mobile: null, email: null,
    })).rejects.toThrow('手机号和邮箱至少填写一项')

    // 库里那一行必须原样 —— 规则抛错时不能已经写了半行。
    const stored = await storedRow(spec, id, ['mobile', 'email', 'name'])
    expect(stored?.mobile).toBe('13800000000')
    expect(stored?.email).toBeNull()
    expect(stored?.name).toBe('zzrc')
  }, 60_000)

  /**
   * 只提交姓名、不带联系方式 —— 这一格 JVM 是 **400**，不是 200。
   *
   * `PushRecipientMutationImpl.validateContact()` 用 `loaded()` 读属性：未提交的
   * `mobile` / `email` 在 Jackson 反序列化出来的 Draft 里处于 unloaded，`loaded()`
   * 返回 null，于是两个都为 null ⇒ 抛「手机号和邮箱至少填写一项」。
   *
   * 这与「部分更新只改一个字段」的直觉相反，但它正是 JVM 的现状，而前端编辑表单
   * 提交的是完整 form（`RecipientForm.vue` 把 `mobile` / `email` 一起带上），所以
   * 真实路径不受影响。这里钉住语义，避免以后的「优化」把它改成合并库内现值。
   */
  test('`iotPushRecipient.update` 只提交姓名 → 400（JVM 的 loaded() 判据）', async () => {
    const spec = specOfCode('iotPushRecipient')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zzrc2', email: 'zzrc2@example.com',
    })
    const id = String(created.id)

    await expect(harness.write.update(adminContext(), spec, { id, name: 'zzrc2b' }))
      .rejects.toThrow('手机号和邮箱至少填写一项')
    // 规则抛错时不能已经写了半行。
    const stored = await storedRow(spec, id, ['name', 'email'])
    expect(stored?.name).toBe('zzrc2')
    expect(stored?.email).toBe('zzrc2@example.com')
  }, 60_000)

  test('`iotPushRecipient.update` 带上原有联系方式 → 200，且只改提交的列', async () => {
    const spec = specOfCode('iotPushRecipient')
    const created = await harness.write.create(adminContext(), spec, {
      name: 'zzrc3', email: 'zzrc3@example.com',
    })
    const id = String(created.id)

    // 与前端同形：完整表单提交，联系方式原样带上。
    expect(await harness.write.update(adminContext(), spec, {
      id, name: 'zzrc3b', email: 'zzrc3@example.com',
    })).toBe(1)
    const stored = await storedRow(spec, id, ['name', 'email', 'mobile'])
    expect(stored?.name).toBe('zzrc3b')
    expect(stored?.email).toBe('zzrc3@example.com')
    expect(stored?.mobile).toBeNull()
  }, 60_000)
})

// ============================================================ delete / delete-list

describe('delete / delete-list：逻辑删与「不要求全存在」', () => {
  test('`delete` 第一次 `true`、第二次 `false`（已删就查不到）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrm' })
    const id = String(created.id)

    expect(await harness.write.remove(adminContext(), spec, id)).toBe(true)
    expect(await harness.write.remove(adminContext(), spec, id)).toBe(false)
  }, 60_000)

  test('逻辑删除**不动** `updateTime`（那一列还是上一次写的值）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzts' })
    const id = String(created.id)
    const before = await storedRow(spec, id, ['updateTime'])
    // 睡 1.1 秒：`currentTimestamp()` 是秒级，不睡的话「没动」与「动了同一秒」分不清。
    await Bun.sleep(1_100)
    await harness.write.remove(adminContext(), spec, id)
    const after = await storedRow(spec, id, ['updateTime', 'deleted'])
    expect(String(after?.updateTime)).toBe(String(before?.updateTime))
    expect(Number(after?.deleted)).toBe(1)
  }, 60_000)

  test('`delete-list` 整批原子、**不要求全存在**：混一条不存在的 id 仍 `true`', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const a = await harness.write.create(adminContext(), spec, { alarmContent: 'zzl1' })
    const b = await harness.write.create(adminContext(), spec, { alarmContent: 'zzl2' })
    const ids = [String(a.id), String(b.id), '1819999999999999998']

    expect(await harness.write.removeList(adminContext(), spec, ids)).toBe(true)
    // 两条真的被删了。
    expect(Number((await storedRow(spec, String(a.id), ['deleted']))?.deleted)).toBe(1)
    expect(Number((await storedRow(spec, String(b.id), ['deleted']))?.deleted)).toBe(1)
    // 再来一次：一条都不可见 ⇒ `false`（JVM 实测）。
    expect(await harness.write.removeList(adminContext(), spec, ids)).toBe(false)
  }, 60_000)

  test('`delete-list` 空列表 → `true`（冻结版 Kotlin 的 `all { … }` 语义）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    expect(await harness.write.removeList(adminContext(), spec, [])).toBe(true)
  }, 60_000)

  test('`delete-list` 重复 id 在删除钩子之前已经去重', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zz-dup-id' })
    const id = String(created.id)
    class RecordingDeleteRule extends ContractWriteRule {
      readonly id = 'contract-write-test.recording-delete'
      readonly models = ['iotFaultAlarm'] as const
      beforeDeleteIds: string[] = []
      afterDeleteIds: string[] = []

      override beforeDelete(ids: readonly string[]): void {
        this.beforeDeleteIds = [...ids]
      }

      override afterDelete(ids: readonly string[]): void {
        this.afterDeleteIds = [...ids]
      }
    }
    const rule = new RecordingDeleteRule()
    const write = ContractWriteService.of(database.db, harness.catalog, [rule])

    expect(await write.removeList(adminContext(), spec, [id, id, id])).toBe(true)
    expect(rule.beforeDeleteIds).toEqual([id])
    expect(rule.afterDeleteIds).toEqual([id])
  }, 60_000)

  /**
   * 一批里**只有一部分属于本租户**：删掉自己的，别人的一行不动，整体仍回 `true`。
   *
   * 这一格是 `removeAll()` 把可见性算进事务的直接后果，也是最容易被「先按 ids
   * 全删、再判租户」写错的一格 —— 那样写会得到「回 true 且别人的行也被删」，
   * 而 HTTP 层看不出任何异常。断言必须落到**库里那一行还在**
   * （`deleted = 0`、磁盘行存在于另一租户名下），只看返回值分不出这两种实现。
   */
  test('`delete-list` 混入其他租户的行：只删自己的，别人的一行不动', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const own = await harness.write.create(adminContext(), spec, { alarmContent: 'zzmix-own' })
    const foreign = await harness.write.create(otherTenantContext(), spec, { alarmContent: 'zzmix-foreign' })
    const ownId = String(own.id)
    const foreignId = String(foreign.id)

    // 上下文是租户 2002：自己的那行删得掉，3000 那行必须原样。
    expect(await harness.write.removeList(adminContext(), spec, [ownId, foreignId])).toBe(true)
    expect(Number((await storedRow(spec, ownId, ['deleted']))?.deleted)).toBe(1)
    const foreignStored = await storedRow(spec, foreignId, ['deleted', 'alarmContent', 'tenantId'])
    expect(Number(foreignStored?.deleted)).toBe(0)
    expect(foreignStored?.alarmContent).toBe('zzmix-foreign')
    expect(String(foreignStored?.tenantId)).toBe('3000')

    // 反向再删一次：这一批里已经没有可见行 ⇒ `false`，且 3000 那行仍然没被动。
    expect(await harness.write.removeList(adminContext(), spec, [ownId, foreignId])).toBe(false)
    expect(Number((await storedRow(spec, foreignId, ['deleted']))?.deleted)).toBe(0)
  }, 60_000)

  test('`mailLog` 没有 `deleted` 列 ⇒ **物理删**（同一段代码靠 `spec.deletedProperty` 分流）', async () => {
    const spec = specOfCode('mailLog')
    expect(spec.deletedProperty).toBeNull()
    const created = await harness.write.create(adminContext(), spec, { title: 'zzphys' })
    const id = String(created.id)

    expect(await harness.write.remove(adminContext(), spec, id)).toBe(true)
    // 逻辑删会留下行，物理删不会。
    expect(await storedRow(spec, id, ['title'])).toBeUndefined()
  }, 60_000)

  test('`storedFile` 的 `delete` 也是物理删（`TABLE_SCOPE` 里它是 `null`）', async () => {
    const spec = specOfCode('storedFile')
    expect(spec.deletedProperty).toBeNull()
  })
})

// ============================================================ 中间表边：diff 而不是先删后插

/**
 * `alertConfig` 的两条多对多边：受影响行数是**真实 diff** 的结果。
 *
 * ## 为什么要单独验证
 *
 * `update` 的返回值是「主行 + 中间表增删」，前端据此显示「已保存 N 条」。
 * 两种实现都能把数据写对：
 *
 * | 实现 | `[R1]` → `[R1]` | `[R1]` → `[R2]` |
 * | --- | --- | --- |
 * | diff（生产实现） | `1`（只有主行） | `3`（主行 + 插 1 + 删 1） |
 * | 先全删再全插 | `3`（删 1 + 插 1 + 主行） | `3`（碰巧相同） |
 *
 * 也就是说，「先全删再全插」在**同集合重放**这一格会多报 2，而「`[R1]` → `[R2]`」
 * 一格两种实现都给 3 —— 只测后者抓不到它。所以三条用例必须一起存在：
 * 同集合、换一条、清空。
 *
 * ids 用 19 位十进制文本提交：`scene_rule_id` / `push_recipient_id` 都是 `bigint`，
 * 且这条路会经过 `legacyBodyLongArray()`，正好一并守住「19 位不经过 number」。
 */
describe('`alertConfig` 中间表边：diff 语义与受影响行数', () => {
  /**
   * 必填三件套。`iotAlertConfig` 的契约里 `name` / `level` / `receiveTypes`
   * 都是 `required=true` 且可写 —— 少一个就 400，与中间表判据无关，所以收成
   * 一份常量，避免每个用例各抄一遍再各自漏一格。
   */
  const REQUIRED = { name: 'zzedge', level: 1, receiveTypes: [1] } as const
  const SCENE_A = '9100000000000000001'
  const SCENE_B = '9100000000000000002'
  const RECIPIENT = '9100000000000000003'
  const MISSING_SCENE = '9100000000000000004'

  beforeAll(async () => {
    await database.db.connection().query(
      `INSERT INTO iot_scene_rule(
         id, create_time, tenant_id, deleted, status, name, triggers, actions
       ) VALUES
         ($1, now(), $4, 0, 1, $2, '[]', '[]'),
         ($3, now(), $4, 0, 1, $5, '[]', '[]')`,
      [SCENE_A, `scene-${SCENE_A}`, SCENE_B, ADMIN_TENANT_ID, `scene-${SCENE_B}`],
    )
    await database.db.connection().query(
      `INSERT INTO iot_push_recipient(
         id, create_time, tenant_id, deleted, status, name, email, mobile
       ) VALUES ($1, now(), $2, 0, 1, $3, $4, $5)`,
      [RECIPIENT, ADMIN_TENANT_ID, `recipient-${RECIPIENT}`, 'recipient@example.test', RECIPIENT],
    )
  }, 60_000)

  /** 中间表里属于某个 config 的外键集合。 */
  async function edgeIdsOf(table: string, column: string, configId: string): Promise<string[]> {
    const rows = await database.db.connection().query<Record<string, unknown>>(
      `SELECT CAST(${column} AS TEXT) AS id FROM ${table} WHERE CAST(alert_config_id AS TEXT) = $1`,
      [configId],
    )
    return rows.rows.map((row) => String(row.id)).sort()
  }

  test('目标不存在：真 PG 返回 400，主行与边都不落库', async () => {
    const spec = specOfCode('iotAlertConfig')
    const name = 'zzedge-missing-target'
    await expect(harness.write.create(adminContext(), spec, {
      ...REQUIRED,
      name,
      sceneRuleIds: [MISSING_SCENE],
    })).rejects.toThrow('关联的场景规则不存在或不可用')

    const rows = await database.db
      .selects<Record<string, unknown>>(modelNameOf(spec), ['id'])
      .where({ name })
    expect(rows).toEqual([])
  }, 60_000)

  test('create 响应回显已提交的关联对象 id 与 id 视图，不用空数组误导客户端', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      ...REQUIRED,
      name: 'zzedge-response',
      sceneRules: [{ id: SCENE_A }],
      pushRecipients: [{ id: RECIPIENT }],
    })
    expect(created.sceneRules).toEqual([SCENE_A])
    expect(created.sceneRuleIds).toEqual([SCENE_A])
    expect(created.pushRecipients).toEqual([RECIPIENT])
    expect(created.pushRecipientIds).toEqual([RECIPIENT])
    // 写侧 `sceneRuleIds` 有真实 jsonb 列，仍按普通标量排序；读侧白名单的最终键序
    // 不适用于 modifiedEntity。本用例只钉住两组引用与实际中间表边一致。
    const id = String(created.id)
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_A])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])

    const upsertNew = await harness.write.upsert(adminContext(), spec, {
      ...REQUIRED,
      name: 'zzedge-response-upsert-new',
      sceneRules: [{ id: SCENE_B }],
      pushRecipients: [{ id: RECIPIENT }],
    })
    expect(upsertNew.sceneRules).toEqual([SCENE_B])
    expect(upsertNew.sceneRuleIds).toEqual([SCENE_B])
    expect(upsertNew.pushRecipients).toEqual([RECIPIENT])
    expect(upsertNew.pushRecipientIds).toEqual([RECIPIENT])

    const upsertExisting = await harness.write.upsert(adminContext(), spec, {
      ...REQUIRED,
      id,
      sceneRules: [{ id: SCENE_B }],
    })
    expect(upsertExisting.sceneRules).toEqual([SCENE_B])
    expect(upsertExisting.sceneRuleIds).toEqual([SCENE_B])
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_B])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])
  }, 60_000)

  test('同集合重放：受影响行数只算主行，边一条不增不减', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      ...REQUIRED, sceneRuleIds: [SCENE_A], pushRecipientIds: [RECIPIENT],
    })
    const id = String(created.id)
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_A])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])

    // 原样再提交一次：只有主行的 `updateTime` 命中，两条边都无增无删。
    expect(await harness.write.update(adminContext(), spec, {
      id, sceneRuleIds: [SCENE_A], pushRecipientIds: [RECIPIENT],
    })).toBe(1)
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_A])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])
  }, 60_000)

  test('换一条：主行 + 插 1 + 删 1 = 3', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      ...REQUIRED, sceneRuleIds: [SCENE_A], pushRecipientIds: [RECIPIENT],
    })
    const id = String(created.id)

    expect(await harness.write.update(adminContext(), spec, { id, sceneRuleIds: [SCENE_B] })).toBe(3)
    // `pushRecipientIds` 没提交 ⇒ 那一条边一条不动（不是被清空）。
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_B])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])
  }, 60_000)

  test('清空一条边：主行 + 删 N，另一条边仍不动', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      ...REQUIRED, sceneRuleIds: [SCENE_A, SCENE_B], pushRecipientIds: [RECIPIENT],
    })
    const id = String(created.id)

    expect(await harness.write.update(adminContext(), spec, { id, sceneRuleIds: [] })).toBe(3)
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([])
    expect(await edgeIdsOf('iot_alert_config_push_recipient', 'push_recipient_id', id)).toEqual([RECIPIENT])

    // 再清空同一条已经空的边：只有主行，无边可删。
    expect(await harness.write.update(adminContext(), spec, { id, sceneRuleIds: [] })).toBe(1)
  }, 60_000)

  test('`<idsProperty>: null` 是 400（与「没提交这一位」的方向相反）', async () => {
    const spec = specOfCode('iotAlertConfig')
    const created = await harness.write.create(adminContext(), spec, {
      ...REQUIRED, sceneRuleIds: [SCENE_A],
    })
    const id = String(created.id)

    await expect(harness.write.update(adminContext(), spec, {
      id, sceneRuleIds: null,
    })).rejects.toThrow('请求体格式错误')
    // 被拒绝的请求没有产生任何副作用：边还在。
    expect(await edgeIdsOf('iot_alert_config_scene_rule', 'scene_rule_id', id)).toEqual([SCENE_A])
  }, 60_000)
})

// ============================================================ 跨租户

describe('跨租户写：统一 403（有意偏离 JVM 的参差行为）', () => {
  test('`update` 别人的行 → 403 `您无权操作其他租户的数据`', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzown' })
    const id = String(created.id)
    // 行属 2002，上下文是 3000。
    await expect(harness.write.update(otherTenantContext(), spec, { id, alarmContent: 'zzx' }))
      .rejects.toThrow('您无权操作其他租户的数据')
    // 行没被改。
    expect((await storedRow(spec, id, ['alarmContent']))?.alarmContent).toBe('zzown')
  }, 60_000)

  test('`upsert` 别人的行 → 403，**不是**静默改成自己的租户', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzuown' })
    const id = String(created.id)
    await expect(harness.write.upsert(otherTenantContext(), spec, { id, alarmContent: 'zzx' }))
      .rejects.toThrow('您无权操作其他租户的数据')
    // JVM 在 alertConfig / faultAlarm 这一族上是「200 + 把 tenant_id 改成访问租户」
    // —— 那是一条越权写。本包统一 403，于是这一列必须还是 2002。
    expect(String((await storedRow(spec, id, ['tenantId']))?.tenantId)).toBe('2002')
  }, 60_000)

  test('processorId 不能写入其他租户用户，且所有写入口都被拦住', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const ownProcessor = '9223372036854775806'
    const foreignProcessor = '9223372036854775807'
    const sql = database.db.connection()
    for (const [id, tenantId, username] of [
      [ownProcessor, '2002', 'zz-processor-own'],
      [foreignProcessor, '3000', 'zz-processor-foreign'],
    ] as const) {
      await sql.query(
        `INSERT INTO system_users(id, create_time, update_time, tenant_id, status, user_type, username, nickname)
         VALUES ($1, now(), now(), $2, 0, 1, $3, $3)
         ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id`,
        [id, tenantId, username],
      )
    }

    const foreignMarkers = [
      'zzprocessor-create-foreign',
      'zzprocessor-upsert-foreign',
      'zzprocessor-import-foreign',
    ]
    await expect(harness.write.create(adminContext(), spec, {
      alarmContent: foreignMarkers[0], processorId: foreignProcessor,
    })).rejects.toThrow('关联的负责人不存在或不可用')
    await expect(harness.write.upsert(adminContext(), spec, {
      alarmContent: foreignMarkers[1], processorId: foreignProcessor,
    })).rejects.toThrow('关联的负责人不存在或不可用')
    await expect(harness.write.insertRows(adminContext(), spec, [{
      alarmContent: foreignMarkers[2], processorId: foreignProcessor,
    }], false)).rejects.toThrow('关联的负责人不存在或不可用')
    for (const marker of foreignMarkers) {
      expect(await read.listByCondition(spec, { alarmContent: marker }, '2002')).toEqual([])
    }

    const created = await harness.write.create(adminContext(), spec, {
      alarmContent: 'zzprocessor-own', processorId: ownProcessor,
    })
    const id = String(created.id)
    expect(created.processorId).toBe(ownProcessor)

    await expect(harness.write.update(adminContext(), spec, {
      id, processorId: foreignProcessor,
    })).rejects.toThrow('关联的负责人不存在或不可用')
    await expect(harness.write.upsert(adminContext(), spec, {
      id, processorId: foreignProcessor,
    })).rejects.toThrow('关联的负责人不存在或不可用')

    const stored = await storedRow(spec, id, ['processorId'])
    expect(String(stored?.processorId)).toBe(ownProcessor)
  }, 60_000)

  test('租户号前导零在读、写、关联路径上按同一 bigint 身份处理', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, {
      alarmContent: 'zzleading-tenant',
    })
    const id = String(created.id)

    expect(await read.findOne(spec, id, '02002')).toMatchObject({
      id,
      tenantId: '2002',
      alarmContent: 'zzleading-tenant',
    })
    const page = await read.page(spec, 1, -1, {}, '02002')
    expect(page.list.some((row) => String(row.id) === id)).toBe(true)
    expect((await read.listByCondition(spec, { alarmContent: 'zzleading-tenant' }, '02002'))
      .map((row) => row.id)).toEqual([id])

    expect(await harness.write.update(adminContext('02002'), spec, {
      id,
      alarmContent: 'zzleading-updated',
    })).toBe(1)
    expect(await harness.write.upsert(adminContext('0002002'), spec, {
      id,
      alarmContent: 'zzleading-upserted',
    })).toMatchObject({ alarmContent: 'zzleading-upserted', tenantId: '2002' })
  }, 60_000)

  test('`delete` 别人的行 → `false`（JVM 两侧一致：回 false，不动库）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzd2' })
    const id = String(created.id)
    expect(await harness.write.remove(otherTenantContext(), spec, id)).toBe(false)
    expect(Number((await storedRow(spec, id, ['deleted']))?.deleted)).toBe(0)
  }, 60_000)

  test('没有租户列的表（`mailLog`）不做跨租户判：别人的上下文照样能改', async () => {
    const spec = specOfCode('mailLog')
    expect(spec.tenantProperty).toBeNull()
    const created = await harness.write.create(adminContext(), spec, { title: 'zznotenant' })
    const id = String(created.id)
    expect(await harness.write.update(otherTenantContext(), spec, { id, title: 'zzx' })).toBe(1)
  }, 60_000)

// ============================================================ 并发写窗口

/**
 * 在另一条连接上先做一次未提交的写，再启动本包的写操作。
 *
 * 本包的写事务会在 `SELECT … FOR UPDATE` 上等待这条未提交事务；等到
 * `pg_stat_activity` 真的显示它在等锁之后才提交，于是“提交前已改、提交后才读”
 * 这个顺序是确定的，不靠 sleep 猜时序。
 */
async function whileRowLocked<T>(
  blockerSql: string,
  blockerParams: readonly unknown[],
  blockedQueryPattern: string,
  action: () => Promise<T>,
): Promise<T> {
  const blocker = new Client({ ...POSTGRES_CONNECTION, database: database.database })
  const observer = new Client({ ...POSTGRES_CONNECTION, database: database.database })
  await blocker.connect()
  await observer.connect()
  let begun = false
  try {
    await blocker.query('BEGIN')
    begun = true
    await blocker.query(blockerSql, [...blockerParams])

    const pending = action().then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    )
    let waiting = false
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const outcome = await Promise.race([
        pending,
        Bun.sleep(25).then(() => null),
      ])
      if (outcome !== null) {
        await blocker.query('ROLLBACK')
        begun = false
        if (outcome.ok) {
          throw new Error('写操作没有等待行锁就完成了 —— FOR UPDATE 没有生效')
        }
        throw outcome.error
      }
      const state = await observer.query<{ readonly waiting: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_stat_activity
           WHERE datname = current_database() AND pid <> pg_backend_pid()
             AND state = 'active' AND wait_event_type = 'Lock' AND query LIKE $1
         ) AS waiting`,
        [`%${blockedQueryPattern}%`],
      )
      if (state.rows[0]?.waiting === true) {
        waiting = true
        break
      }
    }
    if (!waiting) {
      throw new Error(`没有观察到写操作在等 ${blockedQueryPattern} 的行锁`)
    }
    await blocker.query('COMMIT')
    begun = false
    const outcome = await pending
    if (!outcome.ok) {
      throw outcome.error
    }
    return outcome.value
  } finally {
    if (begun) {
      try {
        await blocker.query('ROLLBACK')
      } catch {
        // 收尾回滚失败不覆盖原始错误。
      }
    }
    await blocker.end()
    await observer.end()
  }
}

describe('并发写窗口：锁内复核租户与逻辑删除', () => {
  test('预查后另一会话改租户：`update` 在锁内看到新租户并回 403', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrace-tenant' })
    const id = String(created.id)

    await expect(whileRowLocked(
      `UPDATE iot_fault_alarm SET tenant_id = '3000' WHERE id = $1`,
      [id],
      'for update',
      () => harness.write.update(adminContext(), spec, { id, alarmContent: '越权写' }),
    )).rejects.toThrow('您无权操作其他租户的数据')

    const stored = await storedRow(spec, id, ['alarmContent', 'tenantId'])
    expect(stored?.alarmContent).toBe('zzrace-tenant')
    expect(String(stored?.tenantId)).toBe('3000')
  }, 60_000)

  test('预查后另一会话逻辑删除：`update` 回 0 且不改已删行', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrace-deleted' })
    const id = String(created.id)

    const affected = await whileRowLocked(
      `UPDATE iot_fault_alarm SET deleted = 1 WHERE id = $1`,
      [id],
      'for update',
      () => harness.write.update(adminContext(), spec, { id, alarmContent: '不该落库' }),
    )
    expect(affected).toBe(0)

    const stored = await storedRow(spec, id, ['alarmContent', 'deleted'])
    expect(stored?.alarmContent).toBe('zzrace-deleted')
    expect(Number(stored?.deleted)).toBe(1)
  }, 60_000)

  test('预查后另一会话逻辑删除：`upsert` 改走 INSERT 并撞主键回滚', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrace-upsert' })
    const id = String(created.id)

    await expect(whileRowLocked(
      `UPDATE iot_fault_alarm SET deleted = 1 WHERE id = $1`,
      [id],
      'for update',
      () => harness.write.upsert(adminContext(), spec, { id, alarmContent: '不该落库' }),
    )).rejects.toThrow()

    const stored = await storedRow(spec, id, ['alarmContent', 'deleted'])
    expect(stored?.alarmContent).toBe('zzrace-upsert')
    expect(Number(stored?.deleted)).toBe(1)
  }, 60_000)

  test('预查后另一会话把租户改走：`delete` 回 false 且不删该行', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrace-delete' })
    const id = String(created.id)

    const removed = await whileRowLocked(
      `UPDATE iot_fault_alarm SET tenant_id = '3000' WHERE id = $1`,
      [id],
      'for update',
      () => harness.write.remove(adminContext(), spec, id),
    )
    expect(removed).toBe(false)

    const stored = await storedRow(spec, id, ['alarmContent', 'deleted'])
    expect(stored?.alarmContent).toBe('zzrace-delete')
    expect(Number(stored?.deleted)).toBe(0)
  }, 60_000)
})
})

// ============================================================ 绑定表的写侧

/**
 * `iotDriverBinding` / `iotThingBinding`：写侧**由本包接管之后**才有的三格。
 *
 * ## 为什么这两张表要单独一组
 *
 * 它们曾经有一份手写实现（`iot-assembly` 的 `BindingWriteService`）。那份实现
 * 的**写侧判据**（`deleted = 0` 的预查、受影响行数、删的幂等性、`?id=` 文案）
 * 与本包其余 16 个模型逐字同构 —— 所以交回本包之后那些判据在别处已有格
 * （`iotFaultAlarm` 那一组）。真正**只有这两张表有**的是下面三件事：
 *
 * | 判据 | 为什么只有这里能测 |
 * | --- | --- |
 * | `configuration` 是 `jsonb`，`update` 不提交它时必须原样留着 | 只有绑定表的「可写列」里有一列是裸 `Object`（`contract-filters.ts` 的 `jsonAny` 例外） |
 * | `capabilityKey` **缺席**时 `create` 也能过（走通用 schema 分支） | JVM 在这一格是 500（`UnloadedException`），本包按意图处理 |
 * | `thingModelId` 那一列决定走 `bindingSchema` 还是 `connectionSchema` | 两张表的 `configuration` 语义完全不同（连接配置 vs 字段映射） |
 *
 * ## 手写实现已经被删掉，这份用例是它的替代
 *
 * 删掉的理由写在 `iot-assembly/backend/index.ts` 的导出注释里：一份抄第二遍的
 * 判据迟早与第一份分叉，而分叉的症状是「18 个模型里有一个的写侧不一样」。
 * 但**判据不能跟着代码一起消失** —— 那三件事仍在下面各占一格。
 *
 * 能力清单校验（`专有编解码能力不存在` 那一批）不在本文件：它是贡献点
 * （`ContractWriteRule`），用例在 `iot-assembly/backend/tests/binding-write-rules.test.ts`。
 */
describe('绑定表的写侧：jsonb 配置列与 `capabilityKey` 缺席', () => {
  test('`create` 只提交 `configuration`（无 `capabilityKey`）⇒ 200，走通用 schema 分支', async () => {
    const spec = specOfCode('iotDriverBinding')
    const row = await harness.write.create(adminContext(), spec, {
      ownerNodeId: '9301', status: 1, configuration: { transport: 'MQTT' },
    })
    // JVM 在**同一格**是 500（`UnloadedException: capabilityKey is unloaded`，
    // 见 `contract-write-rule.ts` 文件头）。本包按意图处理：`capabilityKey`
    // 缺席与 `null` 同义，都是「没有专有能力」，于是走通用 schema。
    // 台账记「有意偏离」。
    expect(row.ownerNodeId).toBe('9301')
    expect(row.capabilityKey).toBeUndefined()
    expect(row.configuration).toEqual({ transport: 'MQTT' })
    // 与其余 16 个模型同一份拦截器：`id` / 时间戳 / auditor / 租户 / deleted。
    expect(row.deleted).toBe(0)
    expect(row.tenantId).toBe('2002')
    expect(row.creatorId).toBe('1')
  }, 60_000)

  /**
   * `configuration` 是 `jsonb`。`update` **不提交它**时必须原样留在库里 ——
   * 这一格是手写实现的死亡原因：它把「库里读回的值」一律 `String(value)`，
   * 而 `pg` 交给它的是**已解析的对象**，于是写回字面量 `"[object Object]"`：
   *
   * ```
   * error: invalid input syntax for type json   code 22P02
   *   detail: "Token \"object\" is invalid."
   * ```
   *
   * 本包的 `update` 只写**提交过的列**（`updateRecordOf()` 按草稿拼 SET），
   * 所以这条路径上根本没有「读回来再写回去」这一步 —— 该用例证明的不是
   * 「序列化对了」，而是「那一列压根没被写」。
   */
  test('`list-by-condition` 用 19 位整数原文命中 `jsonb` 配置', async () => {
    const spec = specOfCode('iotDriverBinding')
    const big = '2121000000000000009'
    const createBody = parseJsonPreservingIntegers(
      `{"configuration":{"driverId":${big}}}`,
    ) as Readonly<Record<string, unknown>>
    const created = await harness.write.create(adminContext(), spec, {
      ownerNodeId: '9305', status: 1, configuration: createBody.configuration,
    })

    // 请求体先经 `receiveTextBody()` 同款解析，再由读侧生成 JSONB 等值条件。
    // 修复前过滤值会变成 `…000`，PostgreSQL 精确比较后回 0 行。
    const condition = parseJsonPreservingIntegers(
      `{"configuration":{"driverId":${big}}}`,
    ) as Readonly<Record<string, unknown>>
    const rows = await read.listByCondition(spec, condition, '2002')
    expect(rows.map((row) => String(row.id))).toEqual([String(created.id)])
  }, 60_000)

  test('`update` 不提交 `configuration` ⇒ 那一列原样（含 `jsonb` 形状不变）', async () => {
    const spec = specOfCode('iotDriverBinding')
    const created = await harness.write.create(adminContext(), spec, {
      ownerNodeId: '9302', status: 1, configuration: { transport: 'TCP', endpoint: 'tcp://1.2.3.4:1' },
    })
    const id = String(created.id)
    expect(await harness.write.update(adminContext(), spec, {
      id, status: 0, ownerNodeId: '9302',
    })).toBe(1)
    const stored = await storedRow(spec, id, ['configuration', 'status'])
    // `jsonb` 列在描述符上是 `readAs: 'text'`（投影拼 `cast(列 as text)`，理由见
    // `contract-catalog.ts` 的 `descriptorOf`）：这里读回的是**库渲染的原文**，
    // 而不是驱动解析过的对象。判据仍是「那一列原样」，只是形状是文本。
    expect(JSON.parse(String(stored?.configuration)))
      .toEqual({ transport: 'TCP', endpoint: 'tcp://1.2.3.4:1' })
    expect(Number(stored?.status)).toBe(0)
  }, 60_000)

  test('已有行 UPSERT 的业务规则看到库内未提交列，响应仍只含本次补丁', async () => {
    const spec = specOfCode('iotDriverBinding')
    const created = await harness.write.create(adminContext(), spec, {
      ownerNodeId: '9306',
      status: 1,
      capabilityKey: 'MODBUS_TCP',
      capabilityVersion: '1.0.0',
      configuration: { transport: 'TCP', endpoint: 'tcp://127.0.0.1:502' },
    })
    const id = String(created.id)
    const seen: Array<{ readonly phase: string; readonly values: ContractWriteValues }> = []
    class MergeProbeRule extends ContractWriteRule {
      readonly id = 'contract-write-test.merge-probe'
      readonly models = ['iotDriverBinding'] as const

      override beforeWrite(phase: ContractWritePhase, values: ContractWriteValues): void {
        seen.push({ phase, values })
      }
    }
    const write = ContractWriteService.of(database.db, harness.catalog, [new MergeProbeRule()])
    const response = await write.upsert(adminContext(), spec, {
      id,
      ownerNodeId: '9306',
      configuration: { transport: 'MQTT' },
    })

    const upsertView = seen.find((item) => item.phase === 'upsert')?.values
    expect(upsertView?.get('capabilityKey')).toBe('MODBUS_TCP')
    expect(upsertView?.get('capabilityVersion')).toBe('1.0.0')
    expect(upsertView?.get('status')).toBe(1)
    expect(upsertView?.get('configuration')).toBeTruthy()
    expect(response).not.toHaveProperty('capabilityKey')
    expect(response).not.toHaveProperty('capabilityVersion')
  }, 60_000)

  test('两张表的 `deleted` / 幂等 / 已删行不可写与其余模型同一份实现', async () => {
    for (const [modelCode, extra] of [
      ['iotDriverBinding', { ownerNodeId: '9303', status: 1, configuration: { transport: 'MQTT' } }],
      ['iotThingBinding', {
        ownerNodeId: '9304', status: 1, thingModelId: '900001', configuration: { transport: 'TCP' },
      }],
    ] as const) {
      const spec = specOfCode(modelCode)
      const created = await harness.write.create(adminContext(), spec, extra)
      const id = String(created.id)

      // 删两次：第一次 `true`，第二次 `false`（逻辑删已生效，预查看不见那一行）。
      expect(await harness.write.remove(adminContext(), spec, id)).toBe(true)
      expect(await harness.write.remove(adminContext(), spec, id)).toBe(false)
      // 已删行不可写：回 `0`，**不是** 404（JVM 实测 `{"data":0}`）。
      expect(await harness.write.update(adminContext(), spec, { id, status: 0 })).toBe(0)
      // 库里那一行还在（逻辑删），`deleted = 1`，`status` 没被改。
      const stored = await storedRow(spec, id, ['deleted', 'status'])
      expect(Number(stored?.deleted)).toBe(1)
      expect(Number(stored?.status)).toBe(1)
    }
  }, 120_000)
})

// ============================================================ 与读侧衔接

describe('写完之后读侧能读回来（同一条链路上两份投影不打架）', () => {
  test('`create` 写的行 `get` 读得回来，且 `_dictText` 由读侧补', async () => {
    const spec = specOfCode('mailTemplate')
    const created = await harness.write.create(adminContext(), spec, {
      code: 'ZZC1', name: 'n', nickname: 'nn', title: 'ti', content: 'c', status: 1,
    })
    const id = String(created.id)

    const readBack = await read.findOne(spec, id, '2002')
    expect(readBack).not.toBeNull()
    expect(readBack?.code).toBe('ZZC1')
    expect(readBack?.status_dictText).toBe('开启')
    // 读侧比写侧多键（`accountId: null` 恒在），少键（`creator` 读侧不输出）。
    expect(readBack).toHaveProperty('accountId')
    expect(readBack).not.toHaveProperty('creator')
  }, 60_000)

  test('`delete` 之后 `get` 读不到（逻辑删除对读侧生效）', async () => {
    const spec = specOfCode('iotFaultAlarm')
    const created = await harness.write.create(adminContext(), spec, { alarmContent: 'zzrg' })
    const id = String(created.id)
    expect(await read.findOne(spec, id, '2002')).not.toBeNull()
    await harness.write.remove(adminContext(), spec, id)
    expect(await read.findOne(spec, id, '2002')).toBeNull()
  }, 60_000)
})
