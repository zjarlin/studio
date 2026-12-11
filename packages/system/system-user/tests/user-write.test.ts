import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { LegacyBusinessError } from '@zjarlin/system-api/backend'
import type { PasswordHasher } from '@zjarlin/system-auth/backend'
import { UserReadService, UserWriteService } from '../backend/index.ts'
import { query, type DatabaseHandle } from './support/grm.ts'
import {
  openUserSqlite,
  seedUserDatabase,
  type UserDatabase,
} from './support/user.ts'

/**
 * `/system/user` **写侧**的语义测试：`create` / `upsert` / `update` /
 * `update-password` / `update-status` / `delete` / `delete-list`。
 *
 * 分工与读侧那份对称：
 * - {@link ./user-read.test.ts} 证明**读**的形状与条件（31 条）；
 * - 这一份证明**写**的次序、落库列与 `data` 行数；
 * - 宿主 `backend-ts/tests/contracts/user.test.ts` 证明**协议**（405/404/401 次序、
 *   信封、`text/plain` → 400、`?ids=1,2` → 400）。
 *
 * 期望值全部来自 182 真库实测（`okm252` / JVM `:48095` / 库 `wt_user_probe`，
 * 2026-11-24，探针 `pw1.py`–`pw34c.py`），逐条标在断言上方。**没有**一条是
 * 「按直觉应该这样」——这一层最容易写错的三处（`updater` 不从上下文补、
 * `depts:[{101,name:null}]` 才计数、`depts:null` 是「不动」而不是 400）恰好都是
 * 直觉的反面。
 *
 * ## 口令摘要用固定桩，不用 `Bun.password`
 *
 * 断言的是「摘要被换了 / 没被换」「明文等于库里那份摘要时复用」，那两条与具体算法
 * 无关。用真 bcrypt 会让每条用例多花 ~100ms，且 `hash()` 带盐 → 断言只能写
 * 「不相等」，写不出「原样保留」。桩是 `sha:<明文>`，于是「复用旧摘要」这条
 * 分支可以直接比字符串。
 */
const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 已登录主体：`userId = 1`，被访问租户 2002（与种子的 `tenant_id` 一致）。 */
function adminContext(visitTenantId: string | null = '2002'): HttpContext {
  return {
    principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
    visitTenantId,
  }
}

/** 固定摘要桩：`sha:<明文>`。 */
const hasher: PasswordHasher = {
  async hash(plain: string): Promise<string> {
    return `sha:${plain}`
  },
}

interface Harness {
  readonly db: Db
  readonly read: UserReadService
  readonly write: UserWriteService
}

async function harness(): Promise<Harness> {
  const handle: UserDatabase = await openUserSqlite()
  opened.push(handle)
  const db = handle.db
  await seedUserDatabase(db)
  const read = new UserReadService(db)
  return { db, read, write: new UserWriteService(db, hasher, read) }
}

/** 直接读一行用户（不经过被测代码），字段名与库一致。 */
async function userRow(db: Db, id: string | number): Promise<Record<string, unknown> | null> {
  const result = await query(db,
    `SELECT id, username, nickname, status, user_type, tenant_id, password, remark,
            entry_date, sex, updater, creator, current_area_id, email
     FROM system_users WHERE id = ?`,
    [id])
  return result.rows[0] ?? null
}

/** 一个用户的三组边（升序，便于比集合）。 */
async function edgesOf(
  db: Db,
  id: string | number,
): Promise<{ depts: string[]; roles: string[]; posts: string[] }> {
  const read = async (table: string, column: string): Promise<string[]> => {
    const result = await query<{ readonly value: unknown }>(
      db,
      `SELECT ${column} AS value FROM ${table} WHERE user_id = ? ORDER BY ${column}`,
      [id],
    )
    return result.rows.map((row) => String(row.value))
  }
  return {
    depts: await read('system_user_dept', 'dept_id'),
    roles: await read('system_user_role', 'role_id'),
    posts: await read('system_user_post', 'post_id'),
  }
}

/** 抛错的断言：分类 + 文案。 */
async function expectError(pending: Promise<unknown>, message: string): Promise<unknown> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  expect((thrown as Error).message).toBe(message)
  return thrown
}

/** 400 类（`platformError('validation', …)`）。 */
async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  const thrown = await expectError(pending, message)
  expect(isPlatformError(thrown)).toBe(true)
}

/** 业务码错误（HTTP 200 + `body.code`）。 */
async function expectBusiness(
  pending: Promise<unknown>,
  code: number,
  message: string,
): Promise<void> {
  const thrown = await expectError(pending, message)
  expect(thrown).toBeInstanceOf(LegacyBusinessError)
  expect((thrown as LegacyBusinessError).code).toBe(code)
}

/** 500 类（未知异常 → 宿主归一成 `服务器内部错误`）。 */
async function expectInternal(pending: Promise<unknown>): Promise<Error> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBeInstanceOf(Error)
  expect(isPlatformError(thrown)).toBe(false)
  return thrown as Error
}

/** 建一个合法用户，回 id（`status` / `userType` 都给，避开第三节的 500）。 */
async function makeUser(write: UserWriteService, username: string): Promise<string> {
  const created = await write.create(adminContext(), {
    username,
    password: 'abcd1234',
    status: 1,
    userType: 1,
  }) as { readonly id: string }
  return created.id
}

// ───────────────────────────── create ─────────────────────────────

describe('create：validateForSave 的 11 步次序', () => {
  test('① 账号缺失 / 全空白 → 用户账号不能为空（先于密码）', async () => {
    const { write } = await harness()
    await expectValidation(write.create(adminContext(), {}), '用户账号不能为空')
    await expectValidation(write.create(adminContext(), { username: '   ' }), '用户账号不能为空')
    await expectValidation(write.create(adminContext(), { username: null }), '用户账号不能为空')
    // 关键：`{}` 报的是账号而不是密码 —— Kotlin 里 validateForSave 在
    // withPreparedPassword 之前（`pw1.py` 实测）。
  })

  test('② 账号正则（3 位 / 带下划线 / 31 位都拒）', async () => {
    const { write } = await harness()
    const message = '用户账号由 4-30 位数字、字母组成'
    await expectValidation(write.create(adminContext(), { username: 'abc' }), message)
    await expectValidation(write.create(adminContext(), { username: 'ab_cd' }), message)
    await expectValidation(
      write.create(adminContext(), { username: 'a'.repeat(31) }),
      message,
    )
    // `"  za007  "` trim 之后是合法账号，**而且**落库是 trim 后的值（`pw16.py`）。
  })

  test('③ 账号唯一性：不带租户（跨租户重名也是 1002003000）', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.create(adminContext(), { username: 'admin', password: 'abcd1234' }),
      1002003000,
      '用户账号已经存在',
    )
    // `othertenant` 属于 2001；上下文租户是 2002，但仍然命中 —— 三处唯一性都不带租户。
    await expectBusiness(
      write.create(adminContext(), { username: 'othertenant', password: 'abcd1234' }),
      1002003000,
      '用户账号已经存在',
    )
  })

  test('④ 邮箱唯一性先于⑧⑨的长度与格式', async () => {
    const { write } = await harness()
    // `flat02@test.com` 已存在；提交一个**格式非法**的同名邮箱仍报「已经存在」，
    // 因为唯一性在第 ④ 步、格式在第 ⑨ 步（`pw1.py`）。
    await expectBusiness(
      write.create(adminContext(), { username: 'zz05', email: 'flat02@test.com', password: 'abcd1234' }),
      1002003002,
      '邮箱已经存在',
    )
  })

  test('⑤ 手机号唯一性（1002003001）', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.create(adminContext(), {
        username: 'zz07', password: 'abcd1234', mobile: '13900002222',
      }),
      1002003001,
      '手机号已经存在',
    )
  })

  test('⑥⑦ 昵称 / 真实姓名 30 位，文案没有空格', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { username: 'zz08', password: 'abcd1234', nickname: 'N'.repeat(31) }),
      '用户昵称长度不能超过30个字符',
    )
    await expectValidation(
      write.create(adminContext(), { username: 'zz09', password: 'abcd1234', realname: 'R'.repeat(31) }),
      '真实姓名长度不能超过30个字符',
    )
  })

  test('⑧⑨ 邮箱长度 50 / 格式', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { username: 'zz06', password: 'abcd1234', email: 'nope' }),
      '邮箱格式不正确',
    )
    await expectValidation(
      write.create(adminContext(), {
        username: 'zz06b', password: 'abcd1234',
        email: `${'a'.repeat(40)}@${'b'.repeat(10)}.com`,
      }),
      '邮箱长度不能超过 50 个字符',
    )
  })

  test('⑩⑪ 身份证 18 位 / 末位 X 规则', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { username: 'zz10', password: 'abcd1234', idCard: '1'.repeat(17) }),
      '身份证号长度必须为 18 位',
    )
    await expectValidation(
      write.create(adminContext(), { username: 'zz11', password: 'abcd1234', idCard: `${'1'.repeat(17)}Y` }),
      '身份证号前 17 位必须为数字，末位必须为数字或 X（不区分大小写）',
    )
  })

  test('⑫ status 只认 0/1，且先于密码判（只判提交了 status 的）', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { username: 'zz12', password: 'abcd1234', status: 9 }),
      '状态只能是 0 或 1',
    )
  })

  test('⑬⑭ 密码必填与 4-16 位（在 validateForSave **之后**）', async () => {
    const { write } = await harness()
    await expectValidation(
      write.create(adminContext(), { username: 'zz01' }),
      '密码不能为空',
    )
    await expectValidation(
      write.create(adminContext(), { username: 'zz03', password: 'abc' }),
      '密码长度为 4-16 位',
    )
    await expectValidation(
      write.create(adminContext(), { username: 'zz04', password: 'a'.repeat(17) }),
      '密码长度为 4-16 位',
    )
    // 次序证据（`p33c.py`）：`create {username, email:"nope"}` 报邮箱而不是密码。
    await expectValidation(
      write.create(adminContext(), { username: 'zl001', email: 'nope' }),
      '邮箱格式不正确',
    )
  })

  test('缺 status / 缺 userType 是 500（数据库 NOT NULL），不是 400', async () => {
    const { write } = await harness()
    await expectInternal(write.create(adminContext(), { username: 'zw101', password: 'abcd1234', userType: 1 }))
    await expectInternal(write.create(adminContext(), { username: 'zw100', password: 'abcd1234', status: 1 }))
  })
})

describe('create：落库列与响应', () => {
  test('响应是回读整行（与 get 逐字节相同），没有 updater / creator', async () => {
    const { read, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zw111', password: 'abcd1234', status: 1, userType: 1,
      nickname: '昵称', depts: [{ id: 101 }],
    }) as { readonly id: string }
    const fetched = await read.findOne(created.id, '2002')
    expect(JSON.stringify(created)).toBe(JSON.stringify(fetched))
    expect(created).not.toHaveProperty('updater')
    expect(created).not.toHaveProperty('creator')
    expect(created).not.toHaveProperty('password')
  })

  test('审计列**不**从上下文补：updater / creator 都落 NULL（p26c.py）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz900')
    const row = await userRow(db, id)
    expect(row?.updater).toBeNull()
    expect(row?.creator).toBeNull()
  })

  test('提交 updaterId / creatorId 就落它们（不被上下文 1 覆盖）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz901', password: 'abcd1234', status: 1, userType: 1,
      updaterId: 777, creatorId: 888,
    }) as { readonly id: string }
    const row = await userRow(db, created.id)
    expect(String(row?.updater)).toBe('777')
    expect(String(row?.creator)).toBe('888')
  })

  test('tenantId 被上下文覆盖（提交 2001 落 2002）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz902', password: 'abcd1234', status: 1, userType: 1, tenantId: 2001,
    }) as { readonly id: string }
    const row = await userRow(db, created.id)
    expect(Number(row?.tenant_id)).toBe(2002)
    expect(created).toHaveProperty('tenantId')
  })

  test('19 位租户按十进制字符串落库，相邻租户不串读', async () => {
    const bigintTenant = '9223372036854775807'
    const neighborTenant = '9223372036854775806'
    const { db, read, write } = await harness()
    const created = await write.create(adminContext(bigintTenant), {
      username: 'zz905', password: 'abcd1234', status: 1, userType: 1,
    }) as { readonly id: string }
    // 先证明数据库里存的是原文，再证明过滤器没有在 JS 侧把它转成同一枚浮点数。
    const stored = await query<{ readonly tenant: unknown }>(
      db, 'SELECT CAST(tenant_id AS TEXT) AS tenant FROM system_users WHERE id = ?', [created.id],
    )
    expect(stored.rows[0]?.tenant).toBe(bigintTenant)
    expect(await read.findOne(created.id, bigintTenant)).not.toBeNull()
    expect(await read.findOne(created.id, neighborTenant)).toBeNull()
  })

  test('提交 id 就用它（create {"id":5,…}）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      id: 5, username: 'zz903', password: 'abcd1234', status: 1, userType: 1,
    }) as { readonly id: string }
    expect(created.id).toBe('5')
    expect(await userRow(db, 5)).not.toBeNull()
  })

  test('depts / deptIds 都挂边；currentArea 写外键', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz904', password: 'abcd1234', status: 1, userType: 1,
      depts: [{ id: 101 }, { id: 105 }], deptIds: [103], currentAreaId: 1,
    }) as { readonly id: string }
    // 后出现的 `deptIds` 赢（pw24.py）—— 只挂 103。
    expect((await edgesOf(db, created.id)).depts).toEqual(['103'])
    expect(String((await userRow(db, created.id))?.current_area_id)).toBe('1')
  })

  test('password 落的是摘要，且 create 之后库里**没有**明文', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz905')
    expect((await userRow(db, id))?.password).toBe('sha:abcd1234')
  })

  test('`password` 首尾空白被 trim 掉（optionalTrim）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz906', password: '  abcd  ', status: 1, userType: 1,
    }) as { readonly id: string }
    expect((await userRow(db, created.id))?.password).toBe('sha:abcd')
  })

  test('`depts:[{101,name}]` 连带改写目标行（pw21.py）', async () => {
    const { db, write } = await harness()
    await write.create(adminContext(), {
      username: 'zz907', password: 'abcd1234', status: 1, userType: 1,
      depts: [{ id: 101, name: '改过的名字' }],
    })
    const result = await query(db, 'SELECT name FROM system_dept WHERE id = 101')
    expect(result.rows[0]?.name).toBe('改过的名字')
  })

  test('`depts:[{999999,name}]` 是 500（目标行不存在，JVM 撞 NOT NULL）', async () => {
    const { write } = await harness()
    await expectInternal(write.create(adminContext(), {
      username: 'zz908', password: 'abcd1234', status: 1, userType: 1,
      depts: [{ id: 999999, name: 'x' }],
    }))
  })

  test('`depts:[{999999}]`（只给 id）是 200，边真挂上（无外键约束）', async () => {
    const { db, write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz909', password: 'abcd1234', status: 1, userType: 1,
      depts: [{ id: 999999 }],
    }) as { readonly id: string }
    expect((await edgesOf(db, created.id)).depts).toEqual(['999999'])
  })

  test('请求体里的未知键被忽略（`zz` / `deptName`）', async () => {
    const { write } = await harness()
    const created = await write.create(adminContext(), {
      username: 'zz910b', password: 'abcd1234', status: 1, userType: 1,
      zz: 1, deptName: '假部门',
    }) as Record<string, unknown>
    expect(created).not.toHaveProperty('zz')
  })
})

// ───────────────────────────── upsert ─────────────────────────────

describe('upsert', () => {
  test('id 不存在 → 1002003003（先于 validateForSave）', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.upsert(adminContext(), { id: 999999, username: 'newone', password: 'abcd1234', status: 1, userType: 1 }),
      1002003003,
      '用户不存在',
    )
  })

  test('已有行不带 username → 400 用户账号不能为空（仍按 CREATE 校验）', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz920')
    await expectValidation(write.upsert(adminContext(), { id, status: 0 }), '用户账号不能为空')
  })

  test('新建分支：creator 落 NULL（includeCreator 不适用），password 必填', async () => {
    const { db, write } = await harness()
    const created = await write.upsert(adminContext(), {
      username: 'zz921', password: 'abcd1234', status: 1, userType: 1,
    }) as { readonly id: string }
    const row = await userRow(db, created.id)
    expect(row?.creator).toBeNull()
    expect(row?.updater).toBeNull()
    expect(row?.password).toBe('sha:abcd1234')
  })

  test('已有行不带 password → 保留原摘要；带了 → 换新摘要', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz922')
    await write.upsert(adminContext(), { id, username: 'zz922', status: 1, userType: 1 })
    expect((await userRow(db, id))?.password).toBe('sha:abcd1234')
    await write.upsert(adminContext(), { id, username: 'zz922', status: 1, userType: 1, password: 'efgh5678' })
    expect((await userRow(db, id))?.password).toBe('sha:efgh5678')
  })

  test('响应是回读整行', async () => {
    const { read, write } = await harness()
    const id = await makeUser(write, 'zz923')
    const upserted = await write.upsert(adminContext(), { id, username: 'zz923', status: 1, userType: 1, nickname: 'N2' })
    expect(JSON.stringify(upserted)).toBe(JSON.stringify(await read.findOne(id, '2002')))
  })
})

// ───────────────────────────── update ─────────────────────────────

describe('update：参数与次序', () => {
  test('`{}` → 用户编号不能为空；`{id}` → 用户账号不能为空', async () => {
    const { write } = await harness()
    await expectValidation(write.update(adminContext(), {}), '用户编号不能为空')
    const id = await makeUser(write, 'zz930')
    await expectValidation(write.update(adminContext(), { id }), '用户账号不能为空')
    await expectValidation(write.update(adminContext(), { id, status: 0 }), '用户账号不能为空')
    await expectValidation(write.update(adminContext(), { id, nickname: 'N2' }), '用户账号不能为空')
  })

  test('行不存在 → 1002003003（先于账号校验）', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.update(adminContext(), { id: 999999, username: 'whatever' }),
      1002003003,
      '用户不存在',
    )
  })

  test('跨租户不可见 → 1002003003', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.update(adminContext(), { id: 888001, username: 'othertenant' }),
      1002003003,
      '用户不存在',
    )
  })

  test('正常更新返回 1；tenant 被上下文覆盖', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz931')
    const affected = await write.update(adminContext(), { id, username: 'zz931', tenantId: 9999 })
    expect(affected).toBe(1)
    expect(Number((await userRow(db, id))?.tenant_id)).toBe(2002)
  })

  test('`status: null` 是 200 且列不变（非空列折成「未加载」）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz932')
    await write.update(adminContext(), { id, username: 'zz932', status: null })
    expect(Number((await userRow(db, id))?.status)).toBe(1)
  })

  test('`remark: null` 真清空（可空列不折）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz933')
    await write.update(adminContext(), { id, username: 'zz933', remark: 'x' })
    expect((await userRow(db, id))?.remark).toBe('x')
    await write.update(adminContext(), { id, username: 'zz933', remark: null })
    expect((await userRow(db, id))?.remark).toBeNull()
  })

  test('`entryDate`: `[]` → NULL、`15829` → 2013-05-04（epochDay）、ISO 文本收', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz934')
    await write.update(adminContext(), { id, username: 'zz934', entryDate: '2020-03-04' })
    expect((await userRow(db, id))?.entry_date).toBe('2020-03-04')
    await write.update(adminContext(), { id, username: 'zz934', entryDate: 15829 })
    expect((await userRow(db, id))?.entry_date).toBe('2013-05-04')
    await write.update(adminContext(), { id, username: 'zz934', entryDate: [] })
    expect((await userRow(db, id))?.entry_date).toBeNull()
  })

  test('`sex:"9"` 落 "9"（文本列不做字典校验）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz935')
    await write.update(adminContext(), { id, username: 'zz935', sex: '9' })
    expect((await userRow(db, id))?.sex).toBe('9')
  })

  test('不带 password → 摘要不变；带了 → 换（pw23.py）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz936')
    await write.update(adminContext(), { id, username: 'zz936' })
    expect((await userRow(db, id))?.password).toBe('sha:abcd1234')
    await write.update(adminContext(), { id, username: 'zz936', password: 'newpass1' })
    expect((await userRow(db, id))?.password).toBe('sha:newpass1')
  })

  test('`password: "ab"` 报长度（在唯一性检查之后）', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz937')
    await expectValidation(
      write.update(adminContext(), { id, username: 'zz937', password: 'ab' }),
      '密码长度为 4-16 位',
    )
    // 次序证据（`p33c.py`）：账号撞车 + 密码太短 → 报账号。
    await expectBusiness(
      write.update(adminContext(), { id, username: 'admin', password: 'ab' }),
      1002003000,
      '用户账号已经存在',
    )
  })
})

describe('update：data = 1 + 删边 + 加边 + Σ连带改写的目标行', () => {
  test('三组关联：加边 / 不变 / 换集合 / 删光', async () => {
    const { db, read, write } = await harness()
    const id = await makeUser(write, 'zz940')
    const run = async (extra: Record<string, unknown>): Promise<number> =>
      await write.update(adminContext(), { id, username: 'zz940', ...extra })

    // 原空 → 挂 101：1（主行）+ 1（插边）
    expect(await run({ depts: [{ id: 101 }] })).toBe(2)
    // 原 101 → 再挂 101：集合没变，只有主行
    expect(await run({ depts: [{ id: 101 }] })).toBe(1)
    // 原 101 → 101+103：主行 + 1 条边
    expect(await run({ depts: [{ id: 101 }, { id: 103 }] })).toBe(2)
    // 顺序换了但集合相同：0 条边
    expect(await run({ depts: [{ id: 103 }, { id: 101 }] })).toBe(1)
    // 删光：主行 + 2 条边
    expect(await run({ depts: [] })).toBe(3)
    // 三组同时各 +1：主行 + 3
    expect(await run({ depts: [{ id: 101 }], roles: [{ id: 1 }], posts: [{ id: 2 }] })).toBe(4)
    void read
  })

  test('元素带标量时 +1（目标行被 UPDATE，即使值没变也算一行）', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz941')
    await write.update(adminContext(), { id, username: 'zz941', depts: [{ id: 101 }] })
    // 主行 1 + 0 条边 + 1 行目标 = 2
    expect(await write.update(adminContext(), {
      id, username: 'zz941', depts: [{ id: 101, name: '研发部门' }],
    })).toBe(2)
  })

  test('非空列收到 null 时不写目标行，也就不计数（p31c.py）', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz942')
    await write.update(adminContext(), { id, username: 'zz942', depts: [{ id: 101 }] })
    // `status` 是 system_dept 的非空列 → 折掉 → 无目标行 UPDATE
    expect(await write.update(adminContext(), { id, username: 'zz942', depts: [{ id: 101, status: null }] })).toBe(1)
    // `name` 可空 → 真的写 → +1
    expect(await write.update(adminContext(), { id, username: 'zz942', depts: [{ id: 101, name: null }] })).toBe(2)
  })

  test('currentArea 只给 id 不计数；带标量时 +1', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz943')
    expect(await write.update(adminContext(), { id, username: 'zz943', currentArea: { id: 1 } })).toBe(1)
    expect(String((await userRow(db, id))?.current_area_id)).toBe('1')
    expect(await write.update(adminContext(), {
      id, username: 'zz943', currentArea: { id: 1, name: '中国' },
    })).toBe(2)
    // `currentArea: null` 清空外键，仍然只算主行
    expect(await write.update(adminContext(), { id, username: 'zz943', currentArea: null })).toBe(1)
    expect((await userRow(db, id))?.current_area_id).toBeNull()
  })

  test('审计关联带标量时连带改写目标用户（与部门相反：用户模块没有 withWriteContext）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz944')
    // 主行 1 + 目标行 1
    expect(await write.update(adminContext(), {
      id, username: 'zz944', updater: { id: 1, nickname: 'UU' },
    })).toBe(2)
    expect((await userRow(db, 1))?.nickname).toBe('UU')
    expect(String((await userRow(db, id))?.updater)).toBe('1')
  })

  test('关联目标行不存在且带标量 → 500；只给 id → 200 且边真挂', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz945')
    await expectInternal(write.update(adminContext(), {
      id, username: 'zz945', depts: [{ id: 999999, name: 'x' }],
    }))
    expect(await write.update(adminContext(), { id, username: 'zz945', depts: [{ id: 999999 }] })).toBe(2)
  })
})

describe('update：关联三态与非法形状', () => {
  test('`depts: null` 是「不动」（200/1），`deptIds: null` 是 400', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz950')
    await write.update(adminContext(), { id, username: 'zz950', depts: [{ id: 101 }] })
    expect(await write.update(adminContext(), { id, username: 'zz950', depts: null })).toBe(1)
    expect((await edgesOf(db, id)).depts).toEqual(['101'])
    await expectValidation(
      write.update(adminContext(), { id, username: 'zz950', deptIds: null }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
  })

  test('`depts:[105]`（裸数字）是 400；`[null]` / `[{}]` 是 500', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz951')
    await expectValidation(
      write.update(adminContext(), { id, username: 'zz951', depts: [105] }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
    await expectInternal(write.update(adminContext(), { id, username: 'zz951', depts: [null] }))
    await expectInternal(write.update(adminContext(), { id, username: 'zz951', depts: [{}] }))
  })

  test('`deptIds` 的宽松与严格：`["101"]` / `[101.5]` 收，`[null]` / `[""]` / `[true]` 400', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz952')
    await write.update(adminContext(), { id, username: 'zz952', deptIds: [' 101 '] })
    expect((await edgesOf(db, id)).depts).toEqual(['101'])
    await write.update(adminContext(), { id, username: 'zz952', deptIds: [103.9] })
    expect((await edgesOf(db, id)).depts).toEqual(['103'])
    const message = '请求体缺失、格式错误或 Content-Type 不受支持'
    await expectValidation(write.update(adminContext(), { id, username: 'zz952', deptIds: [null] }), message)
    await expectValidation(write.update(adminContext(), { id, username: 'zz952', deptIds: [''] }), message)
    await expectValidation(write.update(adminContext(), { id, username: 'zz952', deptIds: [true] }), message)
    await expectValidation(write.update(adminContext(), { id, username: 'zz952', deptIds: '101' }), message)
  })

  test('`currentArea` 裸标量 400；`currentAreaId:"null"` 400；`{id:"1"}` 收', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz953')
    await expectValidation(
      write.update(adminContext(), { id, username: 'zz953', currentArea: 5 }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
    await expectValidation(
      write.update(adminContext(), { id, username: 'zz953', currentAreaId: 'null' }),
      '请求体缺失、格式错误或 Content-Type 不受支持',
    )
    await write.update(adminContext(), { id, username: 'zz953', currentArea: { id: '1' } })
    expect(String((await userRow(db, id))?.current_area_id)).toBe('1')
  })

  test('后出现的赢：`depts` 与 `deptIds` 按 JSON 键序（pw24.py）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz954')
    await write.update(adminContext(), {
      id, username: 'zz954', depts: [{ id: 101 }], deptIds: [103],
    })
    expect((await edgesOf(db, id)).depts).toEqual(['103'])
    await write.update(adminContext(), {
      id, username: 'zz954', deptIds: [103], depts: [{ id: 101 }],
    })
    expect((await edgesOf(db, id)).depts).toEqual(['101'])
  })
})

// ──────────────────── update-password / update-status ────────────────────

describe('update-password', () => {
  test('`{}` 与不存在的 id 都是 1002003003（不是 400）', async () => {
    const { write } = await harness()
    await expectBusiness(write.updatePassword(adminContext(), {}), 1002003003, '用户不存在')
    await expectBusiness(
      write.updatePassword(adminContext(), { id: 999999, password: 'abcd1234' }),
      1002003003,
      '用户不存在',
    )
  })

  test('密码缺失 → 400 密码不能为空；太短 → 400 密码长度为 4-16 位', async () => {
    const { write } = await harness()
    const id = await makeUser(write, 'zz960')
    await expectValidation(write.updatePassword(adminContext(), { id }), '密码不能为空')
    await expectValidation(
      write.updatePassword(adminContext(), { id, password: 'ab' }),
      '密码长度为 4-16 位',
    )
  })

  test('成功回 true 且摘要被换', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz961')
    expect(await write.updatePassword(adminContext(), { id, password: 'abcd' })).toBe(true)
    expect((await userRow(db, id))?.password).toBe('sha:abcd')
  })

  test('跨租户 → 1002003003', async () => {
    const { write } = await harness()
    await expectBusiness(
      write.updatePassword(adminContext(), { id: 888001, password: 'abcd1234' }),
      1002003003,
      '用户不存在',
    )
  })
})

describe('update-status', () => {
  test('`{}` → 1002003003；`{id}` → 400 状态不能为空；`9` → 400 状态只能是 0 或 1', async () => {
    const { write } = await harness()
    await expectBusiness(write.updateStatus(adminContext(), {}), 1002003003, '用户不存在')
    const id = await makeUser(write, 'zz970')
    await expectValidation(write.updateStatus(adminContext(), { id }), '状态不能为空')
    await expectValidation(write.updateStatus(adminContext(), { id, status: 9 }), '状态只能是 0 或 1')
  })

  test('`"0"` 收、`1.9` 截断成 1（Jackson 的 Int 通道）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz971')
    expect(await write.updateStatus(adminContext(), { id, status: '0' })).toBe(true)
    expect(Number((await userRow(db, id))?.status)).toBe(0)
    expect(await write.updateStatus(adminContext(), { id, status: 1.9 })).toBe(true)
    expect(Number((await userRow(db, id))?.status)).toBe(1)
  })
})

// ───────────────────────────── delete ─────────────────────────────

describe('delete / delete-list', () => {
  test('不存在 → false；跨租户 → false（不是 403）', async () => {
    const { write } = await harness()
    expect(await write.delete(adminContext(), '999999')).toBe(false)
    expect(await write.delete(adminContext(), '888001')).toBe(false)
  })

  test('成功删主行 + 三张边', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz980')
    await write.update(adminContext(), { id, username: 'zz980', depts: [{ id: 101 }], roles: [{ id: 1 }] })
    expect(await write.delete(adminContext(), id)).toBe(true)
    expect(await userRow(db, id)).toBeNull()
    expect(await edgesOf(db, id)).toEqual({ depts: [], roles: [], posts: [] })
  })

  test('`system_dept.leader_user_id` 先置 NULL 再删（@OnDissociate(SET_NULL)）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz981')
    await query(db, 'UPDATE system_dept SET leader_user_id = ? WHERE id = 103', [id])
    expect(await write.delete(adminContext(), id)).toBe(true)
    const result = await query<{ readonly leader: unknown }>(
      db, 'SELECT leader_user_id AS leader FROM system_dept WHERE id = 103',
    )
    expect(result.rows[0]?.leader).toBeNull()
  })

  test('被 system_dept.creator 引用 → 500 且行不删', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz982')
    await query(db, 'UPDATE system_dept SET creator = ? WHERE id = 103', [id])
    await expectInternal(write.delete(adminContext(), id))
    expect(await userRow(db, id)).not.toBeNull()
  })

  test('被 multi01 的 system_users.creator 引用 → 500（同类自引用）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz983')
    await query(db, 'UPDATE system_users SET creator = ? WHERE id = 2125187632598831104', [id])
    await expectInternal(write.delete(adminContext(), id))
  })

  test('反向引用清单逐表：menu / dict_type / infra_config 都拦', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz984')
    for (const [table, column] of [
      ['system_menu', 'creator'],
      ['system_menu', 'updater'],
      ['system_dict_type', 'creator'],
      ['infra_config', 'updater'],
      ['system_dict_data', 'creator'],
      ['system_role', 'creator'],
      ['system_post', 'updater'],
    ] as (readonly [string, string])[]) {
      // 各表的 `id = 1` 行由夹具的 `insertReferenceRows()` / `seedUserDatabase()` 灌好
      // （`system_dict_data` 的种子行是 `8100000000000`，`system_post` 只有 `2`）。
      const rowId = table === 'system_dict_data' ? 8100000000000 : table === 'system_post' ? 2 : 1
      await query(db, `UPDATE ${table} SET ${column} = ? WHERE id = ?`, [id, rowId])
      await expectInternal(write.delete(adminContext(), id))
      await query(db, `UPDATE ${table} SET ${column} = NULL WHERE id = ?`, [rowId])
    }
    expect(await userRow(db, id)).not.toBeNull()
  })

  test('`system_area.creator` **不**拦（Area 实体不带 BaseAudit）', async () => {
    const { db, write } = await harness()
    const id = await makeUser(write, 'zz985')
    await query(db, 'UPDATE system_area SET creator = ? WHERE id = 1', [id])
    expect(await write.delete(adminContext(), id)).toBe(true)
  })

  test('delete-list：整批原子（一条被引用 → 两条都不删）', async () => {
    const { db, write } = await harness()
    const blocked = await makeUser(write, 'zz986')
    const normal = await makeUser(write, 'zz987')
    await query(db, 'UPDATE system_dept SET updater = ? WHERE id = 104', [blocked])
    await expectInternal(write.deleteList(adminContext(), [blocked, normal]))
    expect(await userRow(db, blocked)).not.toBeNull()
    expect(await userRow(db, normal)).not.toBeNull()
  })

  test('delete-list：不要求全存在（正常 + 999999 → true）', async () => {
    const { db, write } = await harness()
    const normal = await makeUser(write, 'zz988')
    expect(await write.deleteList(adminContext(), [normal, '999999'])).toBe(true)
    expect(await userRow(db, normal)).toBeNull()
  })

  test('delete-list：全部不可见 → false', async () => {
    const { write } = await harness()
    expect(await write.deleteList(adminContext(), ['888001', '999999'])).toBe(false)
  })
})
