import { afterEach, describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { boolOf, FoundationService, FoundationWriteService } from '../backend/index.ts'
import {
  type FoundationDatabase,
  insertConfig,
  insertContract,
  insertDictData,
  insertDictType,
  openFoundationPostgres,
  openFoundationSqlite,
  query,
} from './support/database.ts'

/**
 * 三个模块**写侧**的语义测试：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 期望值不是「看起来合理」的推断，而是 182 上对真 JVM（`:48096` / 库
 * `wt_foundation_probe`）逐条打出来的：探针 `/root/wt-probe/g1.py`…`g6.py`，
 * 结果表写在 `backend/service/foundation-write.ts` 与 `backend/model/write-view.ts`
 * 的文件头。凡标了 `gN.py` 的断言，都能在那份脚本里找到对应的请求。
 *
 * 契约**不手写**：`insertContract()` 从 Flyway 迁移里读出 `MODEL:dictType` /
 * `MODEL:dictData` / `MODEL:systemConfig` 的真 JSON。手抄一份属性表等于把
 * 「`required` / `createWritable` 抄错一位」变成「用例全绿、真库 400」。
 */

const opened: FoundationDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录的 `HttpContext`：三个模块都没有 `tenant_id` 列，租户不参与任何条件。 */
const ADMIN: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

interface Harness {
  readonly db: Db
  readonly write: FoundationWriteService
  readonly read: FoundationService
}

async function harness(db: Db): Promise<Harness> {
  await prepare(db)
  return { db, write: new FoundationWriteService(db), read: new FoundationService(db) }
}

/** 三份契约 + 每个模块一行基线（`id` / 时间由夹具固定，断言才对得上）。 */
async function prepare(db: Db): Promise<void> {
  await insertContract(db, 'MODEL:dictType')
  await insertContract(db, 'MODEL:dictData')
  await insertContract(db, 'MODEL:systemConfig')
  await insertDictType(db, { id: 9400002, type: 'node_type', name: '节点类型', status: 0 })
  await insertDictData(db, { id: 29, dictType: 'node_type', label: '目录', value: '1', sort: 1 })
  await insertConfig(db, { id: 7, category: 'biz', key: 'system.user.init-password', name: '初始口令', value: '123456' })
}

/** 读回一行（夹具直连，不经被测代码）。 */
async function rowOf(
  db: Db,
  table: 'system_dict_type' | 'system_dict_data' | 'infra_config',
  id: string | number,
): Promise<Record<string, unknown> | undefined> {
  const { rows } = await query<Record<string, unknown>>(db, `SELECT * FROM ${table} WHERE id = ?`, [String(id)])
  return rows[0]
}

/**
 * 抛错的断言：只比文案。
 *
 * 400 与 500 在这里**不区分** —— 三个模块的必填/格式错误是 `platformError`（400），
 * 而「契约缺失」「唯一键冲突」是裸 `Error`（500）。哪一类由用例自己再断一句
 * （见 `errorOf` 的用法），混在一个 helper 里会让「400 变成 500」这种回归看不出来。
 */
async function expectThrows(pending: Promise<unknown>, message: string): Promise<void> {
  const caught = await pending.then(
    () => null,
    (error: unknown) => error,
  )
  expect(caught).not.toBeNull()
  expect((caught as Error).message).toBe(message)
}

/**
 * 双方言都要跑的那批断言。
 *
 * 只挑「在两种方言上可能分叉」的格子：布尔列（PG `boolean` / sqlite `0|1`）、
 * 时间列（PG 给 `Date` / sqlite 给 TEXT）、19 位主键（两边都必须按文本比）、
 * 以及软删的条件更新（`where id in (…) and deleted = 0` 的受影响行数）。
 */
async function expectWriteSemantics({ db, write, read }: Harness): Promise<void> {
  // ── create：modifiedEntity 的键序（g1.py A 组）──────────────────────────
  const created = await write.create('dictType', ADMIN, { type: 'probe_a', name: '探针', status: 0 })
  expect(Object.keys(created)).toEqual([
    'id', 'createTime', 'updateTime', 'updater', 'creator',
    'deleted', 'name', 'status', 'type',
    'updaterId', 'creatorId',
  ])
  expect(created).toMatchObject({
    updater: '1', creator: '1', deleted: 0, name: '探针', status: 0, type: 'probe_a',
    updaterId: '1', creatorId: '1',
  })
  const createdRow = await rowOf(db, 'system_dict_type', created.id)
  expect(createdRow).toMatchObject({ type: 'probe_a', name: '探针', status: 0, deleted: 0 })
  expect(String(createdRow?.creator)).toBe('1')
  expect(String(createdRow?.updater)).toBe('1')

  // 没提交的可空列：键**不出现**，库里是 NULL（g1.py 第 2 组）。
  expect(created).not.toHaveProperty('remark')
  expect(createdRow?.remark).toBeNull()

  // `deleted` 是拦截器位：提交 1 也落 0（g1.py C 组）。
  const deletedOne = await write.create('dictType', ADMIN, { type: 'probe_b', name: 'B', status: 0, deleted: 1 })
  expect(deletedOne).toMatchObject({ deleted: 0 })
  expect((await rowOf(db, 'system_dict_type', deletedOne.id))?.deleted).toBe(0)

  // 显式 id 被采纳（契约里 `id` 是 `createWritable: false`，真库照样收）。
  const explicit = await write.create('dictType', ADMIN, { id: 777001, type: 'probe_c', name: 'C', status: 0 })
  expect(explicit.id).toBe('777001')
  expect(await rowOf(db, 'system_dict_type', 777001)).not.toBeNull()

  // 审计人由上下文覆盖：提交 `updaterId` / `creatorId` 也写成当前用户（g6.py Y 组）。
  const overridden = await write.create('dictType', ADMIN, {
    type: 'probe_d', name: 'D', status: 0, updaterId: 777, creatorId: 777, creator: { id: 777 },
  })
  expect(overridden).toMatchObject({ updater: '1', creator: '1', updaterId: '1', creatorId: '1' })

  // 必填只认契约 `required && createWritable`，文案顺序就是契约属性序（g1.py 第 2、3 组）。
  // 这三条是 400（`platformError`），不是 500。
  await expectThrows(
    write.create('dictType', ADMIN, {}),
    '字段 name 不能为空；字段 status 不能为空；字段 type 不能为空',
  )
  await expectThrows(
    write.create('dictType', ADMIN, { type: 'probe_e' }),
    '字段 name 不能为空；字段 status 不能为空',
  )
  // NOT NULL 列传显式 `null` 等于「没提交」（Jimmer 的未加载语义）。
  await expectThrows(
    write.create('dictData', ADMIN, { dictType: 'node_type', label: null, value: 'v', status: 0 }),
    '字段 label 不能为空',
  )

  // ── SystemConfigCrudMutationImpl：`type` 只在新行补 2 ──────────────────
  const config = await write.create('systemConfig', ADMIN, {
    category: 'biz', key: 'probe.type', name: '类型', value: 'v', visible: true,
  })
  // `type` 被补进草稿后**按契约序**插在 `name` 与 `visible` 之间（g1.py F 组）。
  expect(Object.keys(config)).toEqual([
    'id', 'createTime', 'updateTime', 'updater', 'creator',
    'category', 'key', 'name', 'type', 'visible', 'value', 'deletable',
    'updaterId', 'creatorId',
  ])
  expect(config).toMatchObject({ type: 2, visible: true, deletable: true })
  expect((await rowOf(db, 'infra_config', config.id))?.type).toBe(2)

  // 显式给的 `type` 不被覆盖（g1.py H 组）。
  const typed = await write.create('systemConfig', ADMIN, {
    category: 'biz', key: 'probe.type2', name: '类型2', value: 'v', visible: false, type: 1,
  })
  expect(typed).toMatchObject({ type: 1 })
  // 落库的布尔形状随方言变（PG `false` / sqlite `0`），用与读侧同一个 `boolOf` 归一。
  expect(boolOf((await rowOf(db, 'infra_config', typed.id))?.visible)).toBe(false)

  // 布尔列的 Jackson 口径：数字 `1` 是 true，字符串 `"true"` 也是 true（g6.py AA 组）。
  const numericVisible = await write.create('systemConfig', ADMIN, {
    category: 'biz', key: 'probe.type3', name: '类型3', value: 'v', visible: 1,
  })
  expect(numericVisible).toMatchObject({ visible: true })
  // 必填照契约：`visible` 缺省就是 400（g1.py G 组）。
  await expectThrows(
    write.create('systemConfig', ADMIN, { category: 'biz', key: 'probe.type4', name: 'x', value: 'v' }),
    '字段 visible 不能为空',
  )

  // ── upsert：新建与已有行的键集不同 ────────────────────────────────────
  const upserted = await write.upsert('dictType', ADMIN, { type: 'probe_f', name: 'F', status: 0 })
  // 新建走 `includeCreator = false`：**没有** `creator` / `creatorId`（g1.py I 组）。
  expect(Object.keys(upserted)).toEqual([
    'id', 'createTime', 'updateTime', 'updater',
    'deleted', 'name', 'status', 'type', 'updaterId',
  ])
  expect((await rowOf(db, 'system_dict_type', upserted.id))?.creator).toBeNull()

  // 提交了 `creatorId` 才写 creator，且响应里两个键一起出现（g1.py X 组）。
  const withCreator = await write.upsert('dictType', ADMIN, {
    type: 'probe_g', name: 'G', status: 0, creatorId: 5,
  })
  expect(withCreator).toMatchObject({ creator: '5', creatorId: '5' })
  expect(String((await rowOf(db, 'system_dict_type', withCreator.id))?.creator)).toBe('5')

  // 已有行：只改提交过的列，`createTime` 是预取的真值（g2.py M 组）。
  const existing = await write.upsert('dictType', ADMIN, {
    id: 9400002, type: 'node_type', name: '节点类型(改)', status: 1,
  })
  expect(Object.keys(existing)).toEqual([
    'id', 'createTime', 'updateTime', 'updater', 'name', 'status', 'type', 'updaterId',
  ])
  expect(existing.createTime).toBe('2026-01-01 00:00:00')
  expect(await rowOf(db, 'system_dict_type', 9400002)).toMatchObject({ name: '节点类型(改)', status: 1 })

  // `deleted` 是**校验副本**上的受管列：契约里它 `required && createWritable`，但
  // JVM 的草稿拦截器在校验**之前**就把它写成 0，所以 PATCH 一行时这条必填永远不报。
  // （不补这一层，本文件下面 `g6.py` AC 组那条 400 的文案会多出「字段 deleted 不能为空」。）
  const patchWithoutDeleted = await write.upsert('dictType', ADMIN, {
    id: 9400002, type: 'node_type', name: 'D2', status: 1,
  })
  expect(patchWithoutDeleted).not.toHaveProperty('deleted')
  // 显式 `null` 等价没提交：响应里没有 `deleted` 键（`g8.py` 组 2）。
  const nullDeleted = await write.upsert('dictType', ADMIN, {
    id: 9400002, type: 'node_type', name: 'D3', status: 1, deleted: null,
  })
  expect(nullDeleted).not.toHaveProperty('deleted')
  // 提交 `1` → 响应回显 `1`（夹在 `updater` 与业务列之间），库里**仍是 0**（`g8.py` 组 3）。
  const oneDeleted = await write.upsert('dictType', ADMIN, {
    id: 9400002, type: 'node_type', name: 'D4', status: 1, deleted: 1,
  })
  expect(oneDeleted).toMatchObject({ deleted: 1 })
  expect(Object.keys(oneDeleted).slice(0, 6)).toEqual([
    'id', 'createTime', 'updateTime', 'updater', 'deleted', 'name',
  ])
  expect((await rowOf(db, 'system_dict_type', 9400002))?.deleted).toBe(0)

  // 已有行**仍按 CREATE 阶段校验**（g6.py AC 组）。
  await expectThrows(
    write.upsert('dictData', ADMIN, { id: 29, label: '只改标签' }),
    '字段 dictType 不能为空；字段 status 不能为空；字段 value 不能为空',
  )
  // 系统参数的 `type` 只在**新行**补 2，已有行不补 → 必填报错（g2.py N 组）。
  await expectThrows(
    write.upsert('systemConfig', ADMIN, {
      id: 7, category: 'biz', key: 'system.user.init-password', name: '初始口令', value: '654321', visible: true,
    }),
    '字段 type 不能为空',
  )

  // ── update：返回受影响行数，不是实体 ──────────────────────────────────
  expect(await write.update('dictType', ADMIN, { id: 9400002, name: '改过的' })).toBe(1)
  expect((await rowOf(db, 'system_dict_type', 9400002))?.name).toBe('改过的')
  // 空 patch 也写 `update_time`（g2.py O 组）。
  expect(await write.update('dictType', ADMIN, { id: 9400002 })).toBe(1)
  // NOT NULL 列给 `null` = 「不动这一列」。
  expect(await write.update('dictType', ADMIN, { id: 9400002, status: null })).toBe(1)
  expect((await rowOf(db, 'system_dict_type', 9400002))?.status).toBe(1)
  // `deleted` 不在 UPDATE 的赋值集里：给了也改不动（g3.py）。
  expect(await write.update('dictType', ADMIN, { id: 9400002, deleted: 1 })).toBe(1)
  expect((await rowOf(db, 'system_dict_type', 9400002))?.deleted).toBe(0)
  // 给 `null` 也是 200 `data=1`（`g8.py` 组 1）：UPDATE 阶段的必填判据是「键在且为 null」，
  // 校验副本上补齐 0 之后才不会被这条判据抓住。
  expect(await write.update('dictType', ADMIN, { id: 9400002, deleted: null })).toBe(1)
  expect((await rowOf(db, 'system_dict_type', 9400002))?.deleted).toBe(0)

  // 不存在的行回 0（不是 404、不是 false）。
  expect(await write.update('dictType', ADMIN, { id: 999999, name: 'x' })).toBe(0)
  // 没有 id 是 500（JVM 是 `NeitherIdNorKey` 的英文栈，这里换中文）。
  await expectThrows(
    write.update('dictType', ADMIN, { name: 'x' }),
    '更新字典类型时缺少主键，无法执行 UPDATE_ONLY',
  )

  // ── delete：两个字典模型软删、系统参数物理删除 ─────────────────────────
  const beforeDelete = await rowOf(db, 'system_dict_type', 9400002)
  expect(await write.delete('dictType', '9400002')).toBe(true)
  const afterDelete = await rowOf(db, 'system_dict_type', 9400002)
  expect(afterDelete?.deleted).toBe(1)
  // 软删**不**动 `updater` / `update_time`（g2.py K 组）。
  expect(afterDelete?.update_time).toEqual(beforeDelete?.update_time)
  expect(afterDelete?.updater).toEqual(beforeDelete?.updater)
  // 软删后读侧回 null（`@LogicalDeleted` 的过滤由读侧显式判据提供）。
  expect(await read.dictTypeGet('9400002')).toBeNull()
  // 再删一次是 false：`deleted = 0` 的条件没命中（g3.py）。
  expect(await write.delete('dictType', '9400002')).toBe(false)
  // 不存在的 id 也是 false。
  expect(await write.delete('dictType', '999999')).toBe(false)

  // `delete-list`：混合存在与不存在 → true；全不存在 → false。
  expect(await write.deleteList('dictType', [created.id, '999999'])).toBe(true)
  expect((await rowOf(db, 'system_dict_type', created.id))?.deleted).toBe(1)
  expect(await write.deleteList('dictType', ['999998', '999999'])).toBe(false)
  // 空集合是「什么都没删但没出错」：Kotlin 回 true（HTTP 上不可达）。
  expect(await write.deleteList('dictType', [])).toBe(true)

  // `infra_config` 没有 `deleted` 列 → 物理删除（g2.py J 组）。
  expect(await write.delete('systemConfig', '7')).toBe(true)
  expect(await rowOf(db, 'infra_config', 7)).toBeUndefined()
  expect(await write.delete('systemConfig', '7')).toBe(false)
}

const pgUrl = process.env.TS_PG_URL
const describePg = pgUrl === undefined ? describe.skip : describe

describe('写侧（sql.js）', () => {
  test('create / upsert / update / delete 的语义与响应形状', async () => {
    const database = await openFoundationSqlite()
    opened.push(database)
    await expectWriteSemantics(await harness(database.db))
  })

  test('唯一键冲突是 500（不是 400）：库约束原样冒出，本层不预查', async () => {
    const database = await openFoundationSqlite()
    opened.push(database)
    const { db, write } = await harness(database.db)
    // 夹具默认**没有**唯一索引（读侧用例会插同 type 的多行），这里按真库的
    // `uk_system_dict_type_type_deleted` 建一份：实际只含 `type`（软删后重建同 type
    // 也撞，g6.py AF 组）。
    await query(db, 'CREATE UNIQUE INDEX uk_system_dict_type_type_deleted ON system_dict_type (type)')
    // 文案随方言不同（PG `duplicate key value violates unique constraint` /
    // sqlite `UNIQUE constraint failed`），所以只断「抛出来了、且不是平台错误（400）」。
    const caught = await errorOf(
      write.create('dictType', ADMIN, { type: 'node_type', name: '重复', status: 0 }),
    )
    expect(isPlatformError(caught)).toBe(false)
  })

  test('契约缺失是 500（不是 400、不是 404）：部署事故不能静默放行', async () => {
    const database = await openFoundationSqlite()
    opened.push(database)
    const db = database.db
    await insertDictType(db, { id: 1, type: 'x', name: 'X', status: 0 })
    const write = new FoundationWriteService(db)
    const caught = await errorOf(write.create('dictType', ADMIN, { type: 'y', name: 'Y', status: 0 }))
    expect(isPlatformError(caught)).toBe(false)
  })
})

describePg('写侧（PostgreSQL）', () => {
  test('同一批断言在真 PostgreSQL 上给出同一份结果', async () => {
    const database = await openFoundationPostgres(pgUrl as string, postgresDriver)
    opened.push(database)
    await expectWriteSemantics(await harness(database.db))
  })
})

/** 取出一个 promise 的异常（不吞成 null）。 */
async function errorOf(pending: Promise<unknown>): Promise<Error> {
  const caught = await pending.then(
    () => null,
    (error: unknown) => error,
  )
  if (caught === null) {
    throw new Error('期待抛错，实际成功')
  }
  return caught as Error
}
