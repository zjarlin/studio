import { createMemoryDatabase } from '../backend/sqlite-memory.ts'
import { describe, expect, test } from 'bun:test'
import { InversifyBackend, createCompiletimeContext } from '@zjarlin/cordis-ext/backend'
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
// 用户面就是这个说明符：根入口（`.`）与 `./backend` 是同一份模块，这里钉住前者。
import { sqlClient as rootSqlClient } from '@zjarlin/tgm-ext'
import { Db, GRM_DB, SQL_CLIENT, sqlClient, type SqlClientHandle } from '../backend/index.ts'
import '@zjarlin/tgm-ext/di'
import { SystemPostProbe } from './support/models.ts'
import { POST_DDL_SQLITE } from './support/post-fixture.ts'

/**
 * `sqlClient` 门面的容器级验收。
 *
 * 门面存在的理由是「调用点没有构造器」：模块顶层的模型函数、独立 worker、端口模块。
 * 因此本文件守的不是「能查一次 SQL」（bean 已守过），而是：
 *
 * 1. **没有宿主时 import 不炸**，只有真正访问成员才响亮失败，且错误里指得出缺哪一步；
 * 2. 与容器里的 `SQL_CLIENT` **解析到同一代客户端**（同一个 `db.client()` 快照），
 *    即门面没有第二套解析逻辑，但**不是**同一个代理对象 —— 门面的身份必须跨宿主重装稳定；
 * 3. 模型热插拔后对象身份不变、查询落到新一代客户端；
 * 4. 宿主卸载后回到「未装配」而不是指向旧对象。
 */

async function openContainer() {
  const root = await createCompiletimeContext(InversifyBackend)
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: createMemoryDatabase().native },
  })
  const db = root.grmDb as Db
  root.di.bindInstance(GRM_DB, db)
  db.registerModels('sql-client-facade', [SystemPostProbe])
  await db.ready()
  await db.connection().query(POST_DDL_SQLITE)
  return {
    root,
    db,
    dispose: async () => {
      // 只卸 Db 的 fiber 不够：DI 桥挂在根 fiber 上，`di` 的解析器不会跟着撤。
      // 真实宿主退役走的是整棵树（`startHost()` 的收尾），这里照它办。
      await fiber.dispose()
      await root.fiber.dispose()
    },
  }
}

/**
 * 装一个「有宿主但没有 SQL_CLIENT」的解析器。
 *
 * 不靠「别的测试文件有没有收干净」来表达未装配：解析器是进程级的，同一次 `bun test`
 * 里其它文件留下的桥会答话。这里在栈顶压一个空解析器 —— 与真实宿主走同一条判据，
 * 结果却是确定的。
 */
function withEmptyHost(run: () => void): void {
  const release = installServiceResolver(createStaticResolver([]))
  try {
    run()
  } finally {
    release()
  }
}

describe('sqlClient 门面', () => {
  test('根入口 `.` 与 `./backend` 导出同一个常量', () => {
    expect(rootSqlClient).toBe(sqlClient)
  })

  test('未装配时 import 安全，访问成员才报出缺哪一步', () => {
    withEmptyHost(() => {
      // 内省不能触发解析：`await sqlClient` 与日志输出都要先过这几关。
      expect((sqlClient as unknown as { then?: unknown }).then).toBeUndefined()
      expect(String(sqlClient)).toBe('[object Object]')
      expect(Reflect.get(sqlClient, Symbol.toStringTag)).toBeUndefined()

      expect(() => sqlClient.rawSql).toThrow(/@zjarlin\/tgm-ext\/di/)
      expect(() => sqlClient.current()).toThrow(/GRM_DB/)
    })
  })

  test('与容器里的 SQL_CLIENT 解析到同一代客户端，查询结果一致', async () => {
    const opened = await openContainer()
    try {
      await opened.db.connection().query(
        `INSERT INTO system_post_probe (id, create_time, updater, creator, code, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [1, '2026-01-01 00:00:00', 1, 1, 'facade', 0],
      )
      const bean = opened.root.di.get<SqlClientHandle>(SQL_CLIENT)
      // 两个代理对象身份不同（门面跨宿主重装必须稳定），但解析到的是同一代客户端。
      expect(sqlClient).not.toBe(bean)
      expect(sqlClient.current()).toBe(bean.current())
      expect(await sqlClient.rawSql<readonly [number, string]>(
        'select id, code from system_post_probe order by id',
      )).toEqual(await bean.rawSql('select id, code from system_post_probe order by id'))
    } finally {
      await opened.dispose()
    }
  })

  test('模型热插拔后对象身份不变，调用落到新一代客户端', async () => {
    const opened = await openContainer()
    try {
      const first = sqlClient
      const before = opened.db.inspect().generation

      opened.db.registerModels('sql-client-facade', [SystemPostProbe])
      await opened.db.refreshFilters()

      expect(sqlClient).toBe(first)
      expect(opened.db.inspect().generation).toBeGreaterThan(before)
      expect(await first.rawSql('select count(*) from system_post_probe')).toEqual([[0]])
    } finally {
      await opened.dispose()
    }
  })

  test('current() 返回裸客户端快照，不再套代理', async () => {
    const opened = await openContainer()
    try {
      const fixed = sqlClient.current()
      expect(fixed).toBe(opened.db.client())
      expect(fixed).not.toBe(sqlClient as unknown)
      // 快照是裸客户端：没有再长出 `current()` 这一层。
      expect((fixed as { current?: unknown }).current).toBeUndefined()
    } finally {
      await opened.dispose()
    }
  })

  test('宿主卸载后回到未装配，而不是继续指向旧对象', async () => {
    const opened = await openContainer()
    expect(sqlClient.current()).toBe(opened.db.client())
    await opened.dispose()
    // 拔掉解析器后，门面必须回到「未装配」，而不是继续握着上一代客户端。
    // 解析器是进程级的：同一次 `bun test` 里别的文件可能还装着自己的桥，
    // 所以「未装配」用压栈空解析器表达，而不断言 `di.installed === false`。
    withEmptyHost(() => {
      expect(() => sqlClient.rawSql).toThrow(/@zjarlin\/tgm-ext\/di/)
      expect(() => sqlClient.current()).toThrow(/@zjarlin\/tgm-ext\/di/)
    })
  })
})
