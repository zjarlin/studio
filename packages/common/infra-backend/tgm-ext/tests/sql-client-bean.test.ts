import { createMemoryDatabase } from '../backend/sqlite-memory.ts'
import { describe, expect, test } from 'bun:test'
import { InversifyBackend, createCompiletimeContext, inject, Single } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB, SQL_CLIENT, type SqlClient, type SqlClientHandle } from '../backend/index.ts'
import { SqlClientBean } from '../backend/sql-client-bean.ts'
import '@zjarlin/tgm-ext/di'
import { SystemPostProbe } from './support/models.ts'
import { POST_DDL_SQLITE } from './support/post-fixture.ts'

/**
 * `SQL_CLIENT` bean 的容器级验收。
 *
 * 三件事必须同时成立：
 *
 * 1. 业务类能像 Spring bean 一样只写 `@inject(SQL_CLIENT)`，不自己 new 客户端；
 * 2. bean 的对象身份在模型热插拔前后不变；
 * 3. 换代之后仍然落到**新客户端**，而不是把构造时那一代冻在单例里。
 *
 * 第 3 条是这个 bean 不用「直接绑定 `db.client()` 结果」的唯一理由，也是本文件
 * 真正守住的行为。
 */

/** 与业务包同形的消费方：只声明构造注入，不接触 `Db`。 */
@Single()
class BeanConsumer {
  constructor(@inject(SQL_CLIENT) readonly sql: SqlClientHandle) {}
}

async function openContainer() {
  const root = await createCompiletimeContext(InversifyBackend)
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: createMemoryDatabase().native },
  })
  const db = root.grmDb as Db
  // 宿主装配里的顺序：先 `registerGrmModels()` 建好库端口，再把它绑进容器。
  // 绑定动作会触发 `publishDecoratedProviders()`，把 SQL_CLIENT bean 实例化。
  root.di.bindInstance(GRM_DB, db)
  db.registerModels('sql-client-bean', [SystemPostProbe])
  await db.ready()
  await db.connection().query(POST_DDL_SQLITE)
  return {
    root,
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

describe('SQL_CLIENT bean', () => {
  test('业务类从容器注入并执行 rawSql', async () => {
    const opened = await openContainer()
    try {
      await opened.db.connection().query(
        `INSERT INTO system_post_probe (id, create_time, updater, creator, code, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [1, '2026-01-01 00:00:00', 1, 1, 'bean', 0],
      )
      const consumer = opened.root.di.get(BeanConsumer)
      expect(await consumer.sql.rawSql<readonly [number, string]>(
        'select id, code from system_post_probe order by id',
      )).toEqual([[1, 'bean']])
    } finally {
      await opened.dispose()
    }
  })

  test('模型热插拔后对象身份不变，调用落到新一代客户端', async () => {
    const opened = await openContainer()
    try {
      const first = opened.root.di.get(BeanConsumer).sql
      const before = opened.db.inspect().generation

      // 替换同一 owner 的模型集合：`registerModels` 会标脏并触发重建。
      opened.db.registerModels('sql-client-bean', [SystemPostProbe])
      await opened.db.refreshFilters()

      const second = opened.root.di.get(BeanConsumer).sql
      expect(second).toBe(first)
      expect(opened.db.inspect().generation).toBeGreaterThan(before)

      // 换代后仍能查询，说明代理没有把旧客户端冻在构造期。
      expect(await first.rawSql('select count(*) from system_post_probe')).toEqual([[0]])
    } finally {
      await opened.dispose()
    }
  })

  test('代理的 target 是 bean 实例本身，`instanceof` 仍然成立', async () => {
    const opened = await openContainer()
    try {
      const bean = opened.root.di.get(BeanConsumer).sql
      // 代理换 target 会静默破坏 `instanceof` 与容器里的实现身份；
      // 这里钉住共用工厂的第二个参数（`host`）。
      expect(bean).toBeInstanceOf(SqlClientBean)
      // `current` 与类方法同形：不可枚举，不会被当成业务成员展开（`db` 是类字段，仍然在）。
      expect(Object.keys(bean)).not.toContain('current')
    } finally {
      await opened.dispose()
    }
  })

  test('current() 显式固定同一代客户端', async () => {
    const opened = await openContainer()
    try {
      const bean = opened.root.di.get(BeanConsumer).sql
      const fixed = bean.current()
      expect(fixed).toBe(opened.db.client())
      expect(fixed).not.toBe(bean)
    } finally {
      await opened.dispose()
    }
  })

  test('代理不会在 Inversify 的 Promise 探测与符号内省时提前创建客户端', async () => {
    const root = await createCompiletimeContext(InversifyBackend)
    const fiber = await root.plugin(Db, {
      driver: 'better-sqlite3',
      options: { sqlJsDatabase: createMemoryDatabase().native },
    })
    try {
      const db = root.grmDb as Db
      // 先绑 GRM_DB：这时模型仍然为零，任何 `db.client()` 都会抛
      // 「没有任何已注册模型」。若代理把 `.then` 或 symbol 探测转发给客户端，
      // 下面这几次内省就会提前炸在 publishDecoratedProviders() 里。
      root.di.bindInstance(GRM_DB, db)
      const bean = root.di.get<SqlClientHandle>(SQL_CLIENT)
      expect((bean as unknown as { then?: unknown }).then).toBeUndefined()
      expect(String(bean)).toBe('[object Object]')
      expect(Reflect.get(bean, Symbol.toStringTag)).toBeUndefined()
      expect(root.di.get(BeanConsumer).sql).toBe(bean)

      // 模型到位之后才允许真正解析客户端。
      db.registerModels('sql-client-bean', [SystemPostProbe])
      await db.ready()
      await db.connection().query(POST_DDL_SQLITE)
      expect(await bean.rawSql('select count(*) from system_post_probe')).toEqual([[0]])
    } finally {
      await fiber.dispose()
    }
  })
})
