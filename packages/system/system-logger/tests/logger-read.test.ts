import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/grm-db/backend'
import { isPlatformError } from '@zjarlin/platform-http/shared'
import { LoggerReadService } from '../backend/service/logger-read.ts'
import {
  insertApiAccessLogs,
  insertApiErrorLogs,
  insertLoginLogs,
  insertLoginResultDict,
  insertOperateLogs,
  insertUser,
  openLoggerSqlite,
  type LoggerDatabase,
} from './support/database.ts'

/**
 * 读侧的**真 sql.js 库**测试。
 *
 * 为什么不用「记录 SQL 的假库」：这一层的可观测行为几乎全在**形状**上 ——
 * 键序、`null` 即缺键、`page` 与六别名两套排序、`pageSize` 的三种「不限」、
 * 「条件两个都非法时先报哪一个」。记录式假库只会把 SQL 文本抄一遍再断言它等于自己。
 *
 * 四条判据（`/root/wt-probe/logger/{l1,p2,p3,p4}.py` 在 182 上逐格实测）：
 *
 * 1. `page` / `list-by-condition` 是 `id DESC`；六个别名**没有 ORDER BY**；
 * 2. 每一条读都带 `tenant_id = <访问租户>`；
 * 3. 每一条读都带 `deleted <> 1`；
 * 4. 普通标量为空时**整键不出现**（`extra: null` 那一行在响应里没有 `extra` 键）。
 */

const opened: LoggerDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly read: LoggerReadService }> {
  const database = await openLoggerSqlite()
  opened.push(database)
  return { db: database.db, read: new LoggerReadService(database.db) }
}

/** 把视图当成「任意键的字典」看：本组用例断言的正是键**存不存在**。 */
function asRecord(view: object | undefined): Record<string, unknown> {
  return view as unknown as Record<string, unknown>
}

describe('operate-log：page 的排序、租户与逻辑删', () => {
  test('page 是 id DESC；六个别名没有 ORDER BY（首行不同）', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'create', bizId: 1, subType: '甲', type: 'system' },
      { id: 2, action: 'update', bizId: 2, subType: '乙', type: 'system' },
      { id: 3, action: 'delete', bizId: 3, subType: '丙', type: 'system' },
    ])
    const page = await read.findPage('operateLog', 1, 10, {}, 1)
    expect(page.list.map((row) => row.id)).toEqual(['3', '2', '1'])
    expect(page.total).toBe('3')
    // 六个别名走 `list()`（无 ORDER BY）：sql.js 回插入序，与 page 的 DESC 相反。
    const aliases = await read.findSimpleList('operateLog', {}, 1)
    expect(aliases.map((row) => row.id)).toEqual(['1', '2', '3'])
  })

  test('每一条读都带租户过滤：别的租户的行看不见', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't', tenantId: 1 },
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't', tenantId: 2 },
    ])
    const page = await read.findPage('operateLog', 1, 10, {}, 1)
    expect(page.list.map((row) => row.id)).toEqual(['1'])
    expect(page.total).toBe('1')
    // `tenantId = null` 是「没有租户上下文」→ **不加**租户条件（与 JVM 的
    // `context.visitTenantId?.let { … }` 一致），两行都看得见。
    const all = await read.findPage('operateLog', 1, 10, {}, null)
    expect(all.list.map((row) => row.id)).toEqual(['2', '1'])
  })

  test('每一条读都带 deleted <> 1：逻辑删掉的行 get 回 null、也不进 page', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't' },
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't', deleted: 1 },
    ])
    expect(await read.findOne('operateLog', '2', 1)).toBeNull()
    const page = await read.findPage('operateLog', 1, 10, {}, 1)
    expect(page.list.map((row) => row.id)).toEqual(['1'])
    expect(page.total).toBe('1')
  })
})

describe('operate-log：空值的键是否出现', () => {
  test('普通标量为空 → 整键不出现（extra / requestMethod / userIp 三个都缺）', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [{ id: 1, action: 'a', bizId: 1, subType: 's', type: 't' }])
    const row = asRecord((await read.findOne('operateLog', '1', 1)) ?? {})
    expect(Object.keys(row).sort()).toEqual([
      'action', 'bizId', 'createTime', 'id', 'subType', 'tenantId', 'type', 'updateTime',
    ])
    // 反过来钉住「键在、值空」不是同一种形状：`extra` 有值时它就在。
    await insertOperateLogs(db, [
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't', extra: '{"result":true}' },
    ])
    const withExtra = asRecord((await read.findOne('operateLog', '2', 1)) ?? {})
    expect(withExtra.extra).toBe('{"result":true}')
  })

  test('deleted / updater / creator 三个审计列一律不出现在读视图里', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't', userId: 9 },
    ])
    const row = asRecord((await read.findOne('operateLog', '1', 1)) ?? {})
    for (const absent of ['deleted', 'updater', 'creator']) {
      expect(row).not.toHaveProperty(absent)
    }
    // `userId` 在 fetchPaths 里（operate-log 的空名单里没有它，但它是契约属性）：
    // 有值就出现，且 bigint 一律是**字符串**。
    expect(row.userId).toBe('9')
  })
})

describe('page 的分页矩阵', () => {
  test('pageSize ∈ {-1, 0, MAX} 是「不限」，total 是行数', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't' },
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't' },
    ])
    for (const size of [-1, 0, 2_147_483_647]) {
      const page = await read.findPage('operateLog', 1, size, {}, 1)
      expect(page.total).toBe('2')
      expect(page.list).toHaveLength(2)
    }
  })

  test('pageNo < 1 回空页（先判它，再判 pageSize < -1）', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [{ id: 1, action: 'a', bizId: 1, subType: 's', type: 't' }])
    expect(await read.findPage('operateLog', 0, 10, {}, 1)).toEqual({ list: [], total: '0' })
    // `pageSize = -2` 单独是**校验错**，但与 `pageNo = 0` 一起时先回空页。
    expect(await read.findPage('operateLog', 0, -2, {}, 1)).toEqual({ list: [], total: '0' })
  })

  test('pageSize < -1 是校验错（文案与 JVM 一致）', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [{ id: 1, action: 'a', bizId: 1, subType: 's', type: 't' }])
    let thrown: unknown = null
    try {
      await read.findPage('operateLog', 1, -2, {}, 1)
    } catch (error) {
      thrown = error
    }
    expect(isPlatformError(thrown)).toBe(true)
    expect((thrown as { kind: string }).kind).toBe('validation')
    expect((thrown as Error).message).toBe('分页范围非法')
  })

  test('offset >= total 时回空页但 total 是真实行数（不发第二条语句）', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't' },
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't' },
    ])
    expect(await read.findPage('operateLog', 99, 2, {}, 1)).toEqual({ list: [], total: '2' })
  })
})

describe('login-log / api-access-log / api-error-log：同一份读引擎，各自的形状', () => {
  test('login-log 的 result 是整数，视图里保留原值', async () => {
    const { db, read } = await harness()
    await insertLoginLogs(db, [
      { id: 1, logType: 1, result: 0, username: 'admin' },
      { id: 2, logType: 1, result: 1, username: 'admin' },
    ])
    const page = await read.findPage('loginLog', 1, 10, {}, 1)
    expect(page.list.map((row) => row.result)).toEqual([1, 0])
    expect(page.list.map((row) => row.id)).toEqual(['2', '1'])
  })

  test('api-access-log 没有 page-list（那是路由层的事），读侧只看 page', async () => {
    const { db, read } = await harness()
    await insertApiAccessLogs(db, [
      { id: 1, applicationName: 'catalog-app', resultCode: 0 },
      { id: 2, applicationName: 'catalog-app', resultCode: 500 },
    ])
    const page = await read.findPage('apiAccessLog', 1, 10, {}, 1)
    expect(page.total).toBe('2')
    expect(page.list.map((row) => row.resultCode)).toEqual([500, 0])
    expect(page.list[0]?.duration).toBe(12)
  })

  test('api-error-log 的 processStatus 与 processTime/processUserId 都在视图里', async () => {
    const { db, read } = await harness()
    await insertApiErrorLogs(db, [
      { id: 1, applicationName: 'catalog-app', processStatus: 0 },
    ])
    const row = asRecord((await read.findOne('apiErrorLog', '1', 1)) ?? {})
    expect(row.processStatus).toBe(0)
    // `processUserId` 在 `fetchPaths` 里点过名，所以它**恒在**：取不到关联时仍写
    // `null`（Jimmer 的 `AssociationIdPropertyWriter`）。这与「普通标量为空整键
    // 不出现」是两条相反的规矩，而 `processTime` 不在 fetchPaths 里 —— 它才缺键。
    expect(row.processUserId).toBeNull()
    expect(row).not.toHaveProperty('processTime')
  })
})

describe('fetchPaths：user.* 内联', () => {
  test('api-access-log 的 userId 有值时内联整行用户（含 password，照抄 JVM）', async () => {
    const { db, read } = await harness()
    await insertUser(db, { id: 9, username: 'admin', nickname: '管理员' })
    await insertApiAccessLogs(db, [
      { id: 1, applicationName: 'catalog-app', resultCode: 0, userId: 9 },
    ])
    const row = asRecord((await read.findOne('apiAccessLog', '1', 1)) ?? {})
    const user = row.user as Record<string, unknown> | undefined
    expect(user).toBeDefined()
    expect(user?.username).toBe('admin')
    expect(user?.nickname).toBe('管理员')
    // JVM 内联的是 **Jimmer 实体**，不是 `/system/user/get` 的投影 —— 它有 password。
    // 照抄而不是脱敏：两端逐字节相同是迁移判据，脱敏要两端一起改。
    expect(user).toHaveProperty('password')
  })

  test('内联的行恰好 10 个标量键，`updater` / `creator` 是关联不是列', async () => {
    // 252 实测 `GET /infra/api-error-log/page?pageSize=1` 的 `user`：
    //   id, createTime, updateTime, nickname, password, sex, status,
    //   tenantId, userType, username
    // `updater` / `creator` 在 `SystemAuditable` 上是 `@ManyToOne` 关联，不在
    // Jimmer `allScalarFields()` 里 —— 所以这一行就算 `creator_id` / `updater_id`
    // 都非空，响应里也没有这两个键。这里把三列都写成非空来当对照组：
    // 一旦有人把「列清单」当成「内联清单」，`creator` / `updater` 就会冒出来。
    const { db, read } = await harness()
    await insertUser(db, { id: 9, username: 'admin', nickname: '管理员' })
    await db
      .connection()
      .query(`UPDATE system_users SET sex = '0', creator = 1, updater = 1 WHERE id = 9`)
    await insertApiAccessLogs(db, [
      { id: 1, applicationName: 'catalog-app', resultCode: 0, userId: 9 },
    ])
    const row = asRecord((await read.findOne('apiAccessLog', '1', 1)) ?? {})
    const user = row.user as Record<string, unknown>
    expect(Object.keys(user)).toEqual([
      'id',
      'createTime',
      'updateTime',
      'nickname',
      'password',
      'sex',
      'status',
      'tenantId',
      'userType',
      'username',
    ])
  })

  test('userId 为空时不内联（键不出现，不是 null）', async () => {
    const { db, read } = await harness()
    await insertApiAccessLogs(db, [{ id: 1, applicationName: 'catalog-app', resultCode: 0 }])
    const row = asRecord((await read.findOne('apiAccessLog', '1', 1)) ?? {})
    expect(row).not.toHaveProperty('user')
  })
})

describe('findListByCondition：空条件等于全量、id DESC', () => {
  test('空对象 / 无条件都是全量', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'a', bizId: 1, subType: 's', type: 't' },
      { id: 2, action: 'b', bizId: 2, subType: 's', type: 't' },
    ])
    const rows = await read.findListByCondition('operateLog', {}, 1)
    expect(rows.map((row) => row.id)).toEqual(['2', '1'])
  })

  test('条件按 queryFields 的算子走：action 是 LIKE、bizId 是 EQ', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      { id: 1, action: 'delete user', bizId: 1, subType: 's', type: 't' },
      { id: 2, action: 'update user', bizId: 1, subType: 's', type: 't' },
      { id: 3, action: 'delete post', bizId: 2, subType: 's', type: 't' },
    ])
    const byLike = await read.findListByCondition('operateLog', { action: 'delete' }, 1)
    expect(byLike.map((row) => row.id)).toEqual(['3', '1'])
    const byEq = await read.findListByCondition('operateLog', { bizId: 1 }, 1)
    expect(byEq.map((row) => row.id)).toEqual(['2', '1'])
  })
})

describe('page-list 的字典翻译（login-log）', () => {
  test('result 按 system_login_result 翻成中文；字典缺行时回原值', async () => {
    const { db } = await harness()
    await insertLoginResultDict(db)
    await insertLoginLogs(db, [
      { id: 1, logType: 1, result: 0, username: 'admin' },
      { id: 2, logType: 1, result: 1, username: 'admin' },
      { id: 3, logType: 1, result: 9, username: 'admin' },
    ])
    await insertUser(db, { id: 1, username: 'admin', nickname: '管理员' })
    const { LoggerPageService } = await import('../backend/service/logger-page.ts')
    const pages = new LoggerPageService(new LoggerReadService(db), db)
    const page = await pages.findLoginLogPage(1, 10, {}, 1)
    const byId = new Map(page.list.map((row) => [String(row.id), row]))
    // `result` 过字典：`0 → 成功`、`1 → 失败`；字典里没有的 `9` 回**原文**（不是空串、
    // 不是 `null`）—— Kotlin 是 `labels[value] ?: value.toString()`。
    expect(byId.get('1')).toMatchObject({ result: '成功' })
    expect(byId.get('2')).toMatchObject({ result: '失败' })
    expect(byId.get('3')).toMatchObject({ result: '9' })
  })
})
