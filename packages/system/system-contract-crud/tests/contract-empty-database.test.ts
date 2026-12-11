/**
 * 装配期在**空库 / 半建库**上的失败口径：不抛，进 `skipped`。
 *
 * ## 这一份守什么
 *
 * `loadContractCrudCatalog()` 的注释里写着「缺表跳过、缺契约跳过」，但最初漏了
 * 第三种 —— **契约表自己不存在**。那时 `grmContractSource()` 的第一条读直接抛
 * `no such table: lowcode_runtime_contract`（sqlite）/ `relation … does not exist`（PG），
 * 于是「用空库起一个应用」这件事在装配期就炸了。
 *
 * 症状不是某个端点 500，而比它糟得多：宿主 `createApp()` 起不来。踩到它的两条
 * 用例都是**故意不跑迁移**的接线用例 ——
 * `backend-ts/tests/contracts/app.test.ts`（应用关闭幂等）与
 * `backend-ts/tests/database/grm-assembly.test.ts`（`createApp` 装得起来）。那两条
 * 要验的是「关停路径」与「容器接线」，与业务表无关，跑迁移只会把它们拖慢几十秒。
 *
 * 而「空库」在真实场景里也是常态，不是畸形输入：单机包首次启动（迁移还没跑）、
 * 部署时先起进程后跑 Flyway、以及任何「只想验宿主壳」的接线用例。
 *
 * ## 为什么判据是**探测**而不是 catch 错误文案
 *
 * 按错误文案判要同时认两种方言的两种拼法，其中一个还带会随驱动版本变的 SQLSTATE。
 * `information_schema` / `pragma` 对不存在的表都只是「查不到行」，一条语句就能问清。
 *
 * ## 两条用例分别钉两个分支
 *
 * | 用例 | 库里有什么 | 期望 |
 * | --- | --- | --- |
 * | 空库 | 什么都没有 | 17 条 skipped，理由点**契约表** |
 * | 只有契约表、没有 MODEL 行 | `lowcode_runtime_contract`（空表）+ 模型已注册 | 17 条 skipped，理由点**契约行** |
 * | 同理但模型**没**注册 | 同上（少了 `registerModels`） | **抛** —— 装配事故不在「不抛」的范围内 |
 *
 * 第二条是**对照组**：它证明第一条走的是「表不存在」那条提前返回，而不是碰巧
 * 也被逐模型的「契约缺失」吞掉 —— 两条的 `reason` 文案不同，混起来就分不清
 * 「迁移没跑」和「契约没发布」，而那正是运维要看的第一个信息。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterAll, describe, expect, test } from 'bun:test'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Db, modelOfDescriptor } from '@zjarlin/tgm-ext/backend'
import { LowcodeRuntimeContract, grmModelOf } from '@zjarlin/entity-model/backend'
import { CONTRACT_CRUD_MODELS } from '../backend/index.ts'
import { loadContractCrudCatalog } from '../backend/service/contract-catalog.ts'

/**
 * 一个空的内存库。
 *
 * `registerModels` 是可选的，因为 `tgm-ext` 的命名策略与模型注册是两回事：
 * 只有 `db.queries()`（契约读走的端口）要求模型已注册，`db.useDescriptors()` 不要求。
 * 「注册 / 不注册」这一位本身就是第三条用例的变量。
 */
async function emptyConnection(registerContractModel = false): Promise<{ db: Db; fiber: Fiber }> {
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJs: await initSqlJs() as never },
  })
  const db = root.grmDb as unknown as Db
  if (registerContractModel) {
    db.registerModels('system-contract-crud-empty-db-tests', [
      modelOfDescriptor(grmModelOf(LowcodeRuntimeContract)),
    ])
    await db.ready()
  }
  return { db, fiber }
}

const opened: Fiber[] = []

afterAll(async () => {
  for (const fiber of opened) await fiber.dispose()
}, 60_000)

describe('装配期的失败口径：不抛', () => {
  test('空库：17 条全部进 skipped，理由点契约表本身', async () => {
    const { db, fiber } = await emptyConnection()
    opened.push(fiber)

    const snapshot = await loadContractCrudCatalog(db)

    expect(snapshot.catalog.size).toBe(0)
    expect(snapshot.descriptors).toEqual([])
    expect(snapshot.skipped.map((item) => item.modelCode)).toEqual([...CONTRACT_CRUD_MODELS])
    // 理由必须是**表**，不是**行**：两者的处置完全不同（跑迁移 vs 发布契约）。
    for (const item of snapshot.skipped) {
      expect(item.reason).toContain('契约表 lowcode_runtime_contract 不存在')
    }
  }, 60_000)

  test('契约表在但一行 MODEL 都没有：17 条进 skipped，理由点契约行', async () => {
    // 契约行要读得到，`grmContractSource()` 就必须有模型（`db.queries()` 只认模型）。
    // 生产里这一位由 `registerGrmModels()` 一并注册，见 `backend-ts/src/app/grm-models.ts`。
    const { db, fiber } = await emptyConnection(true)
    opened.push(fiber)

    // 列集合照 `@zjarlin/entity-model` 的 `LowcodeRuntimeContract` 声明给。
    // `route_config` 在 sqlite 上是 TEXT（见 `codec.ts` 的 json 校验注释）。
    await db.connection().query(
      'create table lowcode_runtime_contract ('
      + ' contract_key text primary key,'
      + ' target_module text not null,'
      + ' route_config text,'
      + ' contract_config text)',
    )

    const snapshot = await loadContractCrudCatalog(db)

    expect(snapshot.catalog.size).toBe(0)
    expect(snapshot.skipped.map((item) => item.modelCode)).toEqual([...CONTRACT_CRUD_MODELS])
    for (const item of snapshot.skipped) {
      expect(item.reason).toContain('契约缺失')
    }
  }, 60_000)

  /**
   * 第三条守住「不抛」的**边界**：表在、模型没注册时**必须**抛。
   *
   * 两种形态隔着一条线：库的状态（空库 / 迁移没跑）是部署节奏问题，跳过就是了；
   * 而「模型没注册」是**装配代码漏了**（`registerGrmModels()` 少一张表），
   * 跳过会让它永远静默 —— 症状是「全部受管端点 404 而日志说契约缺失」，
   * 排查方向完全错。所以这一条断言的是抛，且错误文案点模型名。
   */
  test('契约表在、模型却没注册：抛（装配事故，不该被 skipped 吞掉）', async () => {
    const { db, fiber } = await emptyConnection()
    opened.push(fiber)
    await db.connection().query(
      'create table lowcode_runtime_contract ('
      + ' contract_key text primary key,'
      + ' target_module text not null,'
      + ' route_config text,'
      + ' contract_config text)',
    )

    await expect(loadContractCrudCatalog(db)).rejects.toThrow(/没有名为 "LowcodeRuntimeContract" 的模型/)
  }, 60_000)
})
