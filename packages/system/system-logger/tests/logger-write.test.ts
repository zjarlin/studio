import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { LoggerReadService } from '../backend/service/logger-read.ts'
import { LoggerWriteService } from '../backend/service/logger-write.ts'
import { LoggerPageService } from '../backend/service/logger-page.ts'
import { ApiErrorLogCommandService } from '../backend/service/logger-error.ts'
import {
  insertLoggerContracts,
  insertOperateLogs,
  openLoggerSqlite,
  type LoggerDatabase,
} from './support/database.ts'

/**
 * 写侧的**真 sql.js 库**测试。
 *
 * 五条判据（`/root/wt-probe/logger/{p5,p7,p8}.py` 在 182 上逐格实测）：
 *
 * 1. 删除是**逻辑删**（`UPDATE deleted = 1`），行仍在库里；
 * 2. `create` 的必填文案顺序 = 契约属性序；
 * 3. `upsert` 已有的行**仍按 CREATE 阶段**校验；
 * 4. `update` 回**受影响行数**，不是实体；
 * 5. `update-status` 只接受「未处理」的行，第二次回业务码 `1001002001`。
 */

const opened: LoggerDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

interface Harness {
  readonly db: Db
  readonly read: LoggerReadService
  readonly write: LoggerWriteService
}

async function harness(): Promise<Harness> {
  const database = await openLoggerSqlite()
  opened.push(database)
  await insertLoggerContracts(database.db)
  return {
    db: database.db,
    read: new LoggerReadService(database.db),
    write: new LoggerWriteService(database.db),
  }
}

/** 只带 principal 的上下文；`visitTenantId` 显式给，四张表的读都靠它。 */
function contextOf(userId: number, tenantId: number): HttpContext {
  const tenantText = String(tenantId)
  return {
    principal: { userId, userType: 1, tenantId: tenantText, permissions: [], roles: ['super_admin'] },
    visitTenantId: tenantText,
    accessToken: 'token',
  }
}

const ADMIN = contextOf(1, 1)

/** 断言某个调用抛的是**校验**类平台错误，并核对文案。 */
async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as { kind: string }).kind).toBe('validation')
  expect((thrown as Error).message).toBe(message)
}

describe('create：必填文案顺序 = 契约属性序', () => {
  test('operateLog 空体 → 四条必填，顺序 action / bizId / subType / type', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create('operateLog', ADMIN, {}),
      '字段 action 不能为空；字段 bizId 不能为空；字段 subType 不能为空；字段 type 不能为空',
    )
  })

  test('loginLog 空体 → 两条必填（logType / result）', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create('loginLog', ADMIN, {}),
      '字段 logType 不能为空；字段 result 不能为空',
    )
  })

  test('给齐必填就能建，creator 恒写上下文用户（提交的 creatorId 被覆盖）', async () => {
    const { write, read, db } = await harness()
    const created = await write.create('operateLog', ADMIN, {
      action: 'delete',
      bizId: 7,
      subType: '用户',
      type: 'system',
      // 关联只接受**对象**：`{"creator": 999}` 在 JVM 上是 Jackson 的 400
      // （实测 `Cannot construct instance of SystemUserDraft$Builder … from Number value`）。
      creator: { id: 999 },
    })
    const id = String(created.id)
    const row = (await read.findOne('operateLog', id, '1')) ?? {}
    expect(row).toMatchObject({ action: 'delete', bizId: '7', subType: '用户', type: 'system' })
    // `creator` 不在读视图里，直接查库核对被覆盖成 1（不是提交的 999）。
    const { rows } = await db.connection().query<{ creator: unknown }>(
      'SELECT creator FROM system_operate_log WHERE id = ?',
      [id],
    )
    expect(String(rows[0]?.creator)).toBe('1')
  })

  test('tenantId 取访问租户，不是请求体里那个', async () => {
    const { write, db } = await harness()
    const created = await write.create('operateLog', ADMIN, {
      action: 'a', bizId: 1, subType: 's', type: 't', tenantId: 999,
    })
    const { rows } = await db.connection().query<{ tenant_id: unknown }>(
      'SELECT tenant_id FROM system_operate_log WHERE id = ?',
      [String(created.id)],
    )
    expect(String(rows[0]?.tenant_id)).toBe('1')
  })
})

describe('upsert：已有的行仍按 CREATE 阶段校验', () => {
  test('已有的行只传 id → 报剩下三条必填（不是「跳过校验」）', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [
      { id: 5, action: 'a', bizId: 1, subType: 's', type: 't' },
    ])
    await expectValidation(
      write.upsert('operateLog', ADMIN, { id: 5 }),
      '字段 action 不能为空；字段 bizId 不能为空；字段 subType 不能为空；字段 type 不能为空',
    )
  })

  test('没有 id 时按 INSERT：upsert 的 creator 只在提交了才写', async () => {
    const { write, db } = await harness()
    const created = await write.upsert('operateLog', ADMIN, {
      action: 'a', bizId: 1, subType: 's', type: 't',
    })
    const { rows } = await db.connection().query<{ creator: unknown }>(
      'SELECT creator FROM system_operate_log WHERE id = ?',
      [String(created.id)],
    )
    // `includeCreator = false`：没提交就是 NULL（与 create 相反）。
    expect(rows[0]?.creator).toBeNull()
  })
})

describe('update：回受影响行数，不是实体', () => {
  test('改到一行回 1；同一请求再来一次仍是 1；不存在的行回 0', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [{ id: 5, action: 'a', bizId: 1, subType: 's', type: 't' }])
    expect(await write.update('operateLog', ADMIN, { id: 5, action: 'b' })).toBe(1)
    expect(await write.update('operateLog', ADMIN, { id: 5, action: 'b' })).toBe(1)
    expect(await write.update('operateLog', ADMIN, { id: 404, action: 'b' })).toBe(0)
  })

  test('只有 id、没有可写列 → 1：`update_time` 照样被刷新', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [{ id: 5, action: 'a', bizId: 1, subType: 's', type: 't' }])
    // 干净库实测：`PUT /update {"id":<行>}` 回 `data=1`，库里只动了 `update_time`
    //（`w6.py` 的第二段）。所以「没有可写列」不等于「一行都没改到」。
    expect(await write.update('operateLog', ADMIN, { id: 5 })).toBe(1)
    const { rows } = await db.connection().query<{ action: unknown; update_time: unknown }>(
      'SELECT action, update_time FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(rows[0]?.action).toBe('a')
    expect(rows[0]?.update_time).not.toBeNull()
  })

  test('NOT NULL 列传显式 null = 不动这一列（不是 400、也不是写 NULL）', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [{ id: 5, action: 'a', bizId: 1, subType: 's', type: 't' }])
    // 干净库实测 `{"id":<行>,"action":null}` 回 `data=1` 且 `action` 不变：
    // Jimmer 把「非空属性给 null」折成未加载，校验与写库都跳过这一列。
    expect(await write.update('operateLog', ADMIN, { id: 5, action: null })).toBe(1)
    const { rows } = await db.connection().query<{ action: unknown }>(
      'SELECT action FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(rows[0]?.action).toBe('a')
  })

  test('可空列传显式 null 真的写 NULL', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [
      { id: 5, action: 'a', bizId: 1, subType: 's', type: 't', extra: '{"a":1}' },
    ])
    // 干净库实测（`w6.py`）：`{"extra":null}` 之后那一列是 NULL。
    expect(await write.update('operateLog', ADMIN, { id: 5, extra: null })).toBe(1)
    const { rows } = await db.connection().query<{ extra: unknown }>(
      'SELECT extra FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(rows[0]?.extra).toBeNull()
  })

  test('已逻辑删的行 → 0（条件带 deleted = 0，不「救活」审计行）', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [
      { id: 5, action: 'a', bizId: 1, subType: 's', type: 't', deleted: 1 },
    ])
    // 干净库实测：对已删行 `PUT /update` 回 `data=0`，库里那一行 `action` 不变。
    expect(await write.update('operateLog', ADMIN, { id: 5, action: 'b' })).toBe(0)
    const { rows } = await db.connection().query<{ action: unknown; deleted: unknown }>(
      'SELECT action, deleted FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(rows[0]?.action).toBe('a')
    expect(String(rows[0]?.deleted)).toBe('1')
  })
})

describe('delete / delete-list：逻辑删', () => {
  test('delete 把 deleted 顶成 1、行仍在库里、再删一次回 false', async () => {
    const { write, read, db } = await harness()
    await insertOperateLogs(db, [{ id: 5, action: 'a', bizId: 1, subType: 's', type: 't' }])
    const seeded = await db.connection().query<{ update_time: unknown }>(
      'SELECT update_time FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    const BEFORE_DELETE_UPDATE_TIME = seeded.rows[0]?.update_time
    expect(await write.delete('operateLog', '5', ADMIN)).toBe(true)
    const { rows } = await db.connection().query<{ deleted: unknown; update_time: unknown }>(
      'SELECT deleted, update_time FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(String(rows[0]?.deleted)).toBe('1')
    // 物理行还在（不是 DELETE）。
    expect(rows).toHaveLength(1)
    // 而 `update_time` **原样**：Jimmer 的逻辑删除只发 `set deleted = 1`
    //（干净库实测 `w6.py`：删除前后 update_time 逐字相同）。
    // 顺手写 `updateTime`/`updater` 会让这一列被顶到删除时刻 —— 那是「看起来更合理」
    // 却与 JVM 分叉的一行代码。
    expect(rows[0]?.update_time).toBe(BEFORE_DELETE_UPDATE_TIME)
    // 读视图里它已经消失。
    expect(await read.findOne('operateLog', '5', '1')).toBeNull()
    expect(await write.delete('operateLog', '5', ADMIN)).toBe(false)
  })

  test('delete-list 混合（一行已删、一行不存在）→ false：那一批一行都没改到', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [
      { id: 5, action: 'a', bizId: 1, subType: 's', type: 't', deleted: 1 },
      { id: 6, action: 'b', bizId: 2, subType: 's', type: 't' },
    ])
    // `ids=` 里带一行已删（查不到）+ 一行不存在 → 0 行受影响。
    expect(await write.deleteList('operateLog', ['5', '404'], ADMIN)).toBe(false)
    // 真的有一行可删时是 true，且两行都标删。
    expect(await write.deleteList('operateLog', ['6'], ADMIN)).toBe(true)
    const { rows } = await db.connection().query<{ deleted: unknown }>(
      'SELECT deleted FROM system_operate_log ORDER BY id',
    )
    expect(rows.map((row) => String(row.deleted))).toEqual(['1', '1'])
  })
})

describe('upsert 不复活已逻辑删的行', () => {
  test('已删的 id → 抛 500 同类错误，库里那一行一位不动', async () => {
    const { write, db } = await harness()
    await insertOperateLogs(db, [
      { id: 5, action: 'a', bizId: 1, subType: 's', type: 't', deleted: 1 },
    ])
    // 干净库实测：对已删行 `POST /upsert` 回 500（Jimmer 的 `ExecutionException`）。
    // 这里回的是没有 `kind` 的普通 `Error`，经 `errorPayloadOf` 同样落 500；
    // 文案不同、状态码相同 —— 台账记成「同一类，文案不复刻」。
    let thrown: unknown = null
    try {
      await write.upsert('operateLog', ADMIN, {
        id: 5, action: 'c', bizId: 1, subType: 's', type: 't',
      })
    } catch (error) {
      thrown = error
    }
    expect(thrown).not.toBeNull()
    expect((thrown as { kind?: string }).kind).toBeUndefined()
    expect((thrown as Error).message).toContain('已被一条逻辑删除的行占用')
    const { rows } = await db.connection().query<{ action: unknown; deleted: unknown }>(
      'SELECT action, deleted FROM system_operate_log WHERE id = ?',
      ['5'],
    )
    expect(rows[0]?.action).toBe('a')
    expect(String(rows[0]?.deleted)).toBe('1')
  })

  test('未用过的 id 仍走 INSERT', async () => {
    const { write, db } = await harness()
    const created = await write.upsert('operateLog', ADMIN, {
      id: 77, action: 'a', bizId: 1, subType: 's', type: 't',
    })
    expect(String(created.id)).toBe('77')
    const { rows } = await db.connection().query<{ deleted: unknown }>(
      'SELECT deleted FROM system_operate_log WHERE id = ?',
      ['77'],
    )
    expect(String(rows[0]?.deleted)).toBe('0')
  })
})

describe('update-status（仅 api-error-log）', () => {
  test('未处理的行改成功；第二次回业务码 1001002001', async () => {
    const { db } = await harness()
    const { insertApiErrorLogs } = await import('./support/database.ts')
    await insertApiErrorLogs(db, [
      { id: 5, applicationName: 'catalog-app', processStatus: 0 },
    ])
    const commands = new ApiErrorLogCommandService(db)
    expect(await commands.updateProcessStatus('5', 1, ADMIN)).toBe(true)
    const { rows } = await db.connection().query<{ process_status: unknown; process_user_id: unknown }>(
      'SELECT process_status, process_user_id FROM infra_api_error_log WHERE id = ?',
      ['5'],
    )
    expect(String(rows[0]?.process_status)).toBe('1')
    expect(String(rows[0]?.process_user_id)).toBe('1')

    // 第二次：已经是处理过的行 → 业务码（不是平台错误）。
    let thrown: unknown = null
    try {
      await commands.updateProcessStatus('5', 1, ADMIN)
    } catch (error) {
      thrown = error
    }
    expect(thrown).not.toBeNull()
    expect((thrown as { businessCode?: number }).businessCode ?? (thrown as { code?: number }).code)
      .toBe(1_001_002_001)
  })

  test('不存在的行回业务码 1001002000', async () => {
    const { db } = await harness()
    const commands = new ApiErrorLogCommandService(db)
    let thrown: unknown = null
    try {
      await commands.updateProcessStatus('404', 1, ADMIN)
    } catch (error) {
      thrown = error
    }
    expect((thrown as { businessCode?: number }).businessCode ?? (thrown as { code?: number }).code)
      .toBe(1_001_002_000)
  })
})

describe('page-list：operate-log 的 extra 12 键恒在', () => {
  test('库里的 extra 只有一个键，响应里仍补齐 12 个', async () => {
    const { db, read } = await harness()
    await insertOperateLogs(db, [
      {
        id: 5,
        action: 'a',
        bizId: 1,
        subType: 's',
        type: 't',
        extra: '{"operationType":"delete"}',
      },
    ])
    const pages = new LoggerPageService(read, db)
    const page = await pages.findOperateLogPage(1, 10, {}, '1')
    const extra = page.list[0]?.extra as Record<string, unknown> | undefined
    expect(extra).toBeDefined()
    // Kotlin 的 DTO 有默认值：库里缺哪个键就补哪个（`params` / `attributes` 是 `{}`，
    // 其余 11 个是 `null`），而不是跟着库里的键漂。
    expect(Object.keys(extra ?? {}).sort()).toEqual([
      'attributes', 'error', 'occurredAt', 'operationObject', 'operationType',
      'operationTypeDesc', 'operatorUsername', 'params', 'result', 'resultDesc',
      'sourceId', 'sourceType',
    ])
    expect(extra?.operationType).toBe('delete')
    expect(extra?.result).toBeNull()
  })
})
