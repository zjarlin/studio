import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { AUTH_DEFAULT_TENANT_ID } from '../backend/connection.ts'
import { DatabaseAuthRepository } from '../backend/database-repository.ts'
import { type AuthDatabase, openAuthSqlite, query } from './support/database.ts'

/**
 * `system-auth` 的 **DI 装配**测试。
 *
 * 守的不是业务语义（`database-repository.test.ts` 在守），而是「`DatabaseAuthRepository`
 * 确实由容器装配、注入的连接就是宿主绑进去的那一条、回落租户来自容器」。
 *
 * 缺了这一份，把 `@Single()` 或两处 `@inject` 写掉、或者宿主退回
 * `new DatabaseAuthRepository(options.db, tenantId)` 手工拼装，其余用例依然全绿 ——
 * 它们都直接 `new DatabaseAuthRepository(db, 2002)`，根本不走容器。
 *
 * 为什么这一份必须存在（而 `system-foundation` 的同类用例不能替代它）：那边的服务
 * 只有一个 `@inject(GRM_DB)`，而本仓储有**两个** token，第二个
 * （`AUTH_DEFAULT_TENANT_ID`）是一个纯值 —— 它若没绑，容器会给 `undefined`，
 * 症状是「用户没有 `tenant_id` 时 `tenantId` 变成 `undefined`」，
 * 那是一个只在特定用户上出现、且不报错的数据缺陷。
 */

const opened: AuthDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openAuthSqlite()
  opened.push(database)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, database.db)
  root.di.bindInstance(AUTH_DEFAULT_TENANT_ID, '4242')
  return { root, db: database.db }
}

/** 一行最小用户：只有登录路径会读的列。 */
async function seedUser(db: Db, tenantId: string | null): Promise<void> {
  await query(
    db,
    `INSERT INTO system_users (id, create_time, username, password, status, tenant_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [7, '2026-01-01 00:00:00', 'operator', 'encoded:secret', 1, tenantId],
  )
}

describe('/system/auth 的 DI 装配', () => {
  test('DatabaseAuthRepository 以类自身为 token 登记，且是单例', async () => {
    const { root } = await harness()

    const repository = root.di.get(DatabaseAuthRepository)
    expect(repository).toBeInstanceOf(DatabaseAuthRepository)
    // 两次解析是同一个对象（与 Koin `single` 一致）。
    expect(root.di.get(DatabaseAuthRepository)).toBe(repository)
    // 同一个 token 只应有一个绑定；多于一个说明有人又绑了一次。
    expect(root.di.getAll(DatabaseAuthRepository)).toHaveLength(1)
  })

  test('注入的连接就是宿主绑的那条：读到的是真库里的行', async () => {
    const { root, db } = await harness()
    await seedUser(db, '2002')

    const user = await root.di.get(DatabaseAuthRepository).findByUsername('operator')
    expect(user?.userId).toBe(7)
    expect(user?.username).toBe('operator')
    expect(user?.status).toBe(1)
    // 超管之外的普通用户（无角色）不该拿到任何菜单 —— 这一条同时证明
    // `assignedMenuIds()` 在「一张边表都没挂」时回空数组而不是抛错。
    expect(user?.roles).toEqual([])
    expect(user?.menus).toEqual([])
  })

  test('回落租户来自容器：库里 tenant_id 为 NULL 时用宿主绑的值', async () => {
    const { root, db } = await harness()
    await seedUser(db, null)

    const user = await root.di.get(DatabaseAuthRepository).findByUsername('operator')
    // '4242' 是上面 `bindInstance(AUTH_DEFAULT_TENANT_ID, '4242')` 绑的，不是 2002 ——
    // 若宿主仍手工 `new DatabaseAuthRepository(db, config.DEFAULT_TENANT_ID)`，
    // 这条断言会读到那个常量而不是容器里的值。
    expect(user?.tenantId).toBe('4242')
  })
})
