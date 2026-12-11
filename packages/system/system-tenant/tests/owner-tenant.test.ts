import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { afterEach, describe, expect, test } from 'bun:test'
import { OwnerTenantService } from '../backend/owner-tenant.ts'
import { openTenantSqlite, query, type TenantDatabase } from './support/database.ts'

/**
 * 宿主租户的解析规则（在 `system-tenant` 里，不在宿主）。
 *
 * 这条用例守的是一次真实事故的形状：`DEFAULT_TENANT_ID` 曾经写死 `.default(2002)`
 * —— 2002 是这套 PostgreSQL 库的租户号，而单机版（SQLite）初始化库的租户是 1。
 * 症状是**桌面端登录成功、但 `/system/database-connection` 恒 403**，因为授权门禁
 * 拿 2002 去比一个只存在 1 的库；构建全绿、日志干净、没有任何用例会红。
 *
 * 所以这里把三条来源逐条钉住（显式配置 / 管理员账号 / 最小租户号），
 * 外加「都不成立时抛错而不是回落成某个数字」—— 回落正是上面那个事故的机制。
 *
 * ## 为什么直接解析服务，而不是走 REST
 *
 * 这条能力不在 REST 面上：它是启动期的实例级事实（`HOST_OWNER_TENANT`），
 * 由宿主插件调用一次。用容器装配（`@inject(GRM_DB)`）而不是手工 `new`，
 * 是为了让「宿主绑的连接」与「服务读的连接」永远是同一条。
 */
const opened: TenantDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openTenantSqlite()
  opened.push(database)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, database.db)
  return { root, db: database.db }
}

/**
 * 解析只读两列；这里用 `openTenantSqlite()` 的真实类型（`system_users.tenant_id`
 * 是 `INTEGER`、`system_tenant.id` 是 `INTEGER`），不另造一套 DDL ——
 * 另造会与 `entities.ts` 的声明漂移。
 */
async function tenantOf(root: Context): Promise<OwnerTenantService> {
  return root.di.get(OwnerTenantService)
}

const QUERY = { adminUsername: 'admin' } as const

describe('宿主租户解析', () => {
  test('显式配了就用配置：运维指定即指定，不查库', async () => {
    const { root } = await harness()
    try {
      const service = await tenantOf(root)
      expect(await service.resolve({ ...QUERY, explicit: '2002' })).toBe('2002')
      expect(await service.resolve({ ...QUERY, explicit: '9223372036854775807' }))
        .toBe('9223372036854775807')
    } finally {
      await root.fiber.dispose()
    }
  })

  test('没配就从管理员账号读：PG 得 2002、单机版得 1，同一份代码', async () => {
    const { root, db } = await harness()
    try {
      const service = await tenantOf(root)
      for (const tenantId of ['2002', '1']) {
        await query(db, 'INSERT INTO system_tenant (id, create_time, name, status) VALUES (?, ?, ?, 1)',
          [tenantId, '2026-01-01 00:00:00', `租户 ${tenantId}`])
        await query(db, `INSERT INTO system_users
          (id, create_time, username, status, user_type, tenant_id) VALUES (?, ?, ?, 1, 1, ?)`,
          [Number(tenantId), '2026-01-01 00:00:00', 'admin', tenantId])
        expect(await service.resolve({ ...QUERY, explicit: undefined })).toBe(tenantId)
      }
    } finally {
      await root.fiber.dispose()
    }
  })

  test('管理员还没建出来时回落到编号最小的租户（刚迁移完的形态）', async () => {
    const { root, db } = await harness()
    try {
      const service = await tenantOf(root)
      // 桌面端初始库里 2001/2002 是**停用的历史租户**，1 才是本机租户；
      // 按 `order by id` 取首行正好落在 1，不必另外读 status。
      await query(db, `INSERT INTO system_tenant (id, create_time, name, status) VALUES
        (2001, '2026-01-01 00:00:00', '历史租户', 0),
        (1, '2026-01-01 00:00:00', '本机租户', 1)`)
      expect(await service.resolve({ ...QUERY, explicit: undefined })).toBe('1')
    } finally {
      await root.fiber.dispose()
    }
  })

  test('三条来源都不成立时抛错，不回落成某个具体数字', async () => {
    const { root, db } = await harness()
    try {
      const service = await tenantOf(root)
      // 文案必须指向「该配哪一个」：只说「没找到」会让人去查 admin 表，
      // 而真相是这个库还没跑初始化迁移。
      await expect(service.resolve({ ...QUERY, explicit: undefined }))
        .rejects.toThrow('DEFAULT_TENANT_ID')
    } finally {
      await root.fiber.dispose()
    }
  })

  test('库给的 19 位租户编号保持十进制文本，相邻值不被舍入', async () => {
    const { root, db } = await harness()
    try {
      const service = await tenantOf(root)
      await query(db, `INSERT INTO system_users
        (id, create_time, username, status, user_type, tenant_id) VALUES (1, ?, 'admin', 1, 1, ?)`,
        ['2026-01-01 00:00:00', '9223372036854775807'])
      expect(await service.resolve({ ...QUERY, explicit: undefined }))
        .toBe('9223372036854775807')
      // 坏值（非数字 / 0 / 负数）不能一路传进 JWT 的 `tenantId`。
      await query(db, 'UPDATE system_users SET tenant_id = ? WHERE username = ?', ['abc', 'admin'])
      await expect(service.resolve({ ...QUERY, explicit: undefined }))
        .rejects.toThrow('DEFAULT_TENANT_ID')
    } finally {
      await root.fiber.dispose()
    }
  })

  test('管理员登录名是输入：换了名字就按新名字找行，不再认 `admin`', async () => {
    const { root, db } = await harness()
    try {
      const service = await tenantOf(root)
      await query(db, `INSERT INTO system_tenant (id, create_time, name, status) VALUES
        (1, '2026-01-01 00:00:00', '本机租户', 1),
        (2002, '2026-01-01 00:00:00', '其它租户', 1)`)
      await query(db, `INSERT INTO system_users
        (id, create_time, username, status, user_type, tenant_id) VALUES (1, ?, 'root-admin', 1, 1, 2002)`,
        ['2026-01-01 00:00:00'])
      // `admin` 这一行不存在：不按名字找就会回落到最小租户 1 —— 那正是「配了却按
      // admin 找你」的静默分叉。
      expect(await service.resolve({
        explicit: undefined,
        adminUsername: 'root-admin',
      })).toBe('2002')
    } finally {
      await root.fiber.dispose()
    }
  })

})

/**
 * 两条查询必须走 `db.queries()`，而它按**模型属性名**校验投影与判据。
 *
 * 这一条挡的是「把宿主那份手写 SQL 原样搬过来」：`select tenant_id ... where username = ?`
 * 在 sql.js 上能跑，在 PostgreSQL 上是 `$1`；而字面量列名会让命名策略失效。
 * 模型名/属性名写错时 `createQueryPort()` 在构造期就抛，并在消息里点名模型与属性。
 */
test('属性名写错时在构造期报错，不会拼出一条引用不存在列的 SQL', async () => {
  const { root, db } = await harness()
  try {
    // `tenant_id` 是列名，不是模型属性名（`tenantId`）。
    expect(() => db.queries('SystemUser', ['tenant_id'])).toThrow()
  } finally {
    await root.fiber.dispose()
  }
})
