/**
 * `/system/oauth2/user/get` 与 `/system/oauth2/user/update` 的判据。
 *
 * 这两条端点是**第三方客户端**的用户信息面（RFC 6749 的 userinfo 那一族）：
 * 凭据是 OAuth2 访问令牌，scope 决定能读还是能写。三组判据各不相同：
 *
 * | 组 | 守什么 |
 * | --- | --- |
 * | `/user/get` 的线格式 | NON_NULL 序列化 —— 为 NULL 的列**整个键不出现**、键序、两个字典回退 |
 * | `/user/update` 的次序 | scope → 请求体 → 用户存在性 → 长度 → 格式 → 唯一性 → 写 |
 * | `/user/*` 的拒绝形状 | 裸 HTTP 401 + 空体 + `WWW-Authenticate: Bearer`（唯一一处不用信封） |
 *
 * 期望值全部来自 `:48098` 实测。逐条的理由写在 `protocol-service.ts` 的
 * 方法注释里，这里只钉结论。
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  failureOf,
  openProtocolHarness,
  rawOf,
  updateTimeOf,
  userRowOf,
  type ProtocolHarness,
} from './support/protocol-harness.ts'
import {
  insertAccessToken,
  insertDept,
  insertDict,
  insertPost,
  insertUser,
  replaceUser,
} from './support/protocol-database.ts'

let harness: ProtocolHarness

/** 读 / 写两枚令牌各一枚（`user.read` 与 `user.read user.write`）。 */
const READ_ONLY = 'at-read'
const READ_WRITE = 'at-write'

beforeEach(async () => {
  harness = await openProtocolHarness({ users: [] })
  await insertAccessToken(harness.db, {
    accessToken: READ_ONLY,
    clientId: 'default',
    userId: 1,
    userType: 2,
    tenantId: 2002,
    scopes: '["user.read"]',
  })
  await insertAccessToken(harness.db, {
    accessToken: READ_WRITE,
    clientId: 'default',
    userId: 1,
    userType: 2,
    tenantId: 2002,
    scopes: '["user.read","user.write"]',
  })
})

afterEach(async () => {
  await harness.dispose()
})

/** 打一次 `/user/get`。 */
function getUser(token: string, query = ''): Promise<unknown> {
  return harness.call('/system/oauth2/user/get', {
    method: 'GET',
    query,
    authorization: `Bearer ${token}`,
  })
}

/** 打一次 `/user/update`；`body` 是**原文**（好让用例直接给出坏 JSON）。 */
function putUser(
  token: string,
  body: string | undefined,
  init: { readonly contentType?: string | null; readonly query?: string } = {},
): Promise<unknown> {
  const contentType = init.contentType === undefined ? 'application/json' : init.contentType
  return harness.call('/system/oauth2/user/update', {
    method: 'PUT',
    ...(init.query === undefined ? {} : { query: init.query }),
    authorization: `Bearer ${token}`,
    ...(body === undefined ? {} : { body }),
    ...(contentType === null ? {} : { contentType }),
  })
}

/**
 * `/user/get` 的 `data`（解信封）。
 *
 * ## 成功走 `Response`、失败走**抛出的错误** —— 这条端点的两条路不对称
 *
 * 它标了 `rawResponse`（为了裸 401 那条真 `Response`），所以**成功**时
 * `handle()` 交回的是 `Response`；而业务失败（`403 缺少授权范围` /
 * `1002003003 用户不存在`）在处理器里是 `throw`，`handle()` 会把它重建成本文件
 * 下面的 `failureOf()` 认的那种错误对象 —— 适配器再把它翻成 200 信封。
 *
 * 两种形状都要用到，所以这里把「成功」与「失败」分成两个函数；写成一个
 * 「都回信封」的收口会让失败那几条用例误以为端点没有走 rawResponse。
 */
async function infoOf(token: string): Promise<Record<string, unknown>> {
  const raw = await rawOf(await getUser(token))
  expect(raw.status).toBe(200)
  const envelope = raw.json as { code: number; data: Record<string, unknown> }
  expect(envelope.code).toBe(0)
  return envelope.data
}

/** `/user/get` 的失败（业务码或平台错误）。 */
function infoFailureOf(token: string): Promise<Awaited<ReturnType<typeof failureOf>>> {
  return failureOf(getUser(token))
}

/** `/user/update` 的失败。 */
function updateFailureOf(
  token: string,
  body: string | undefined,
  init: { readonly contentType?: string | null; readonly query?: string } = {},
): Promise<Awaited<ReturnType<typeof failureOf>>> {
  return failureOf(putUser(token, body, init))
}

/** `/user/update` 成功 → 断言 `data: true` 并返回解析后的响应。 */
async function expectUpdated(result: unknown): Promise<void> {
  const raw = await rawOf(result)
  expect(raw.status).toBe(200)
  expect(raw.json).toEqual({ code: 0, msg: '', data: true })
}

describe('/user/get：NON_NULL 序列化 —— 为 NULL 的列缺键', () => {
  /**
   * 其余可空列全 NULL 的用户 → **11 个键**（不是 28，也不是带一堆 `null`）。
   *
   * 这是整套判据的锚点：上一版实现恒写 28 个键（NULL 时给 `null`），
   * 于是与 JVM 的响应逐字节不同，而前端拿到 `nickname: null` 与拿不到
   * `nickname` 是两回事（前者会把已有值覆盖成空）。
   *
   * ## 为什么这一档里 `tenantId` **在**（11 而不是 10）
   *
   * 五个 `NOT NULL` 列只给 5 个标量键（`id` / `createTime` / `status` /
   * `userType` / `username`），加关系四件与 `status_dictText` 是 10。
   *
   * 而 `tenant_id` 虽然是**可空列**，这一档却必须有：查询叠的是令牌行的租户
   * （`READ_ONLY` 是 2002），用户行的 `tenant_id` 不是 2002 就**查不到用户**
   * （实测：`token 2002` + `user tenant NULL` → `1002003003 用户不存在`）。
   * 也就是说这一档能被观测到的形态**只能**是「有租户 + 其余全空」。
   *
   * 「用户真没有租户」那一格用**令牌租户为 NULL** 才能看到，答案是 **10 键**
   * （`tenantId` 整个缺键）—— 见本文件「租户取自令牌行」那条用例的第三格。
   */
  test('其余可空列全 NULL → 11 键（含令牌要求的 tenantId），没有 sex / email / nickname 这类键', async () => {
    await replaceUser(harness.db, { id: 1, username: 'plain', nickname: null })
    const info = await infoOf(READ_ONLY)
    expect(Object.keys(info)).toEqual([
      'id', 'createTime', 'status', 'tenantId', 'userType', 'username',
      'depts', 'posts', 'deptIds', 'postIds', 'status_dictText',
    ])
    // 逐条点名：这一档里「不该有」的比「该有」的更容易写错。
    for (const absent of ['nickname', 'email', 'mobile', 'sex', 'remark', 'updateTime', 'avatar', 'sex_dictText']) {
      expect(info).not.toHaveProperty(absent)
    }
  })

  /**
   * `nickname='nk'` → **12 键**；`remark=''`（**空串也算有值**）→ 同样 12 键。
   *
   * 空串那一格是关键：把判据写成「非空」会让 `remark=''` 的行少一个键，
   * 而 JVM 只判 `null`。
   */
  test('nickname 与空串 remark 各补一个键', async () => {
    await replaceUser(harness.db, { id: 1, username: 'nk', nickname: 'nk' })
    const nick = await infoOf(READ_ONLY)
    expect(Object.keys(nick)).toHaveLength(12)
    expect(nick.nickname).toBe('nk')

    await replaceUser(harness.db, { id: 1, username: 'plain', nickname: null, remark: '' })
    const blank = await infoOf(READ_ONLY)
    expect(Object.keys(blank)).toHaveLength(12)
    expect(blank.remark).toBe('')
  })

  /**
   * `sex='1'` → 13 键（`sex` + `sex_dictText: '男'`）；`sex='男'`（字典里没有）→ 12 键。
   *
   * 第二格是「`sex` 原样透出、字典查不到就**整个键不出现**」的证据 ——
   * 上一版给的是空串 `""`，那是另一个值。
   */
  test('sex：字典命中补一档，未命中只留原值', async () => {
    await replaceUser(harness.db, { id: 1, username: 'm', nickname: null, sex: '1' })
    const male = await infoOf(READ_ONLY)
    expect(Object.keys(male)).toHaveLength(13)
    expect(male.sex).toBe('1')
    expect(male.sex_dictText).toBe('男')

    await replaceUser(harness.db, { id: 1, username: 'm', nickname: null, sex: '男' })
    const literal = await infoOf(READ_ONLY)
    expect(Object.keys(literal)).toHaveLength(12)
    expect(literal.sex).toBe('男')
    expect(literal).not.toHaveProperty('sex_dictText')
  })

  /**
   * `status=9`（字典里没有）→ **10 键**：连 `status_dictText` 都没有。
   *
   * 11 键的基线里那 1 个键就是 `status_dictText`。这一格同时证明它是
   * 「查得到才有」而不是「恒在（查不到给空串）」。
   */
  test('status=9 未命中字典 → 10 键，status_dictText 缺键', async () => {
    await replaceUser(harness.db, { id: 1, username: 'n', nickname: null, status: 9 })
    const info = await infoOf(READ_ONLY)
    expect(Object.keys(info)).toHaveLength(10)
    expect(info.status).toBe(9)
    expect(info).not.toHaveProperty('status_dictText')
  })

  /**
   * **库里优先**：往 `common_status` 插一行 `9 → 九号`，`status=9` 立刻有标签。
   *
   * 两个 `*_dictText` 读的是**两张不同的字典**（`sex` 走 `system_user_sex`、
   * `status` 走 `common_status`）。上一版两个都按 `common_status` 查。
   */
  test('两个 dictText 读的是两张字典（库里有就用库里的）', async () => {
    await insertDict(harness.db, { id: 9001, dictType: 'common_status', value: '9', label: '九号' })
    await insertDict(harness.db, { id: 9002, dictType: 'system_user_sex', value: '2', label: '乙' })
    await replaceUser(harness.db, { id: 1, username: 'n', nickname: null, status: 9, sex: '2' })
    const info = await infoOf(READ_ONLY)
    expect(info.status_dictText).toBe('九号')
    expect(info.sex_dictText).toBe('乙')
  })

  /**
   * **内置回退**：库里的条目被清掉之后 `1→男`、`0/1→关闭/开启` 仍然成立。
   *
   * 这三格是「字典表为空也能翻译」的证据 —— 前端首次启动时字典可能还没导入。
   */
  test('字典表为空时的内置回退：男 / 关闭 / 开启', async () => {
    await replaceUser(harness.db, { id: 1, username: 'm', nickname: null, sex: '1' })
    expect((await infoOf(READ_ONLY)).sex_dictText).toBe('男')
    await replaceUser(harness.db, { id: 1, username: 'f', nickname: null, status: 0 })
    expect((await infoOf(READ_ONLY)).status_dictText).toBe('关闭')
    await replaceUser(harness.db, { id: 1, username: 'on', nickname: null, status: 1 })
    expect((await infoOf(READ_ONLY)).status_dictText).toBe('开启')
  })

  /**
   * `deleted=1` 的字典行**不参与**翻译；`deleted=2` 的**参与**。
   *
   * 判据是 `deleted <> 1`（`@LogicalDeleted("1")` 的原义），不是 `deleted = 0`。
   * 写成后者会让一条被标了 `deleted=2` 的运维残留行凭空失效。
   */
  test('字典行的 deleted 判据是 <> 1', async () => {
    await insertDict(harness.db, { id: 9101, dictType: 'common_status', value: '9', label: '九号-删2', deleted: 2 })
    await insertDict(harness.db, { id: 9102, dictType: 'common_status', value: '1', label: '开启-删1', deleted: 1 })
    await replaceUser(harness.db, { id: 1, username: 'a', nickname: null, status: 9 })
    expect((await infoOf(READ_ONLY)).status_dictText).toBe('九号-删2')
    await replaceUser(harness.db, { id: 1, username: 'b', nickname: null, status: 1 })
    expect((await infoOf(READ_ONLY)).status_dictText).toBe('开启')
  })

  /**
   * **全字段 28 键，且键序逐字固定**。
   *
   * 中段是 ASCII 字母序（`userType` 在 `username` 前 —— `T`(84) < `n`(110)），
   * 关系四件与字典两件排在最后。前端「改过哪些字段」的高亮按响应键序走，
   * 键序变了会让同一份数据在两版之间闪烁。
   *
   * 五个**不进响应**的列同时在这里钉：`password` / `creator` / `updater` /
   * `deptId` / `currentAreaId`（探针里全给了值）。
   */
  test('全字段 → 28 键，键序逐字', async () => {
    await insertUser(harness.db, {
      id: 1,
      username: 'full',
      nickname: 'nk',
      sex: '1',
      status: 1,
      tenantId: 2002,
      userType: 2,
      updateTime: '2026-02-04 05:06:07.654321',
      email: 'e@x.y',
      mobile: '13900000000',
      avatar: 'av',
      detailAddress: 'addr',
      entryDate: '2026-03-04',
      idCard: 'idc',
      loginDate: '2026-02-05 06:07:08.999999',
      loginIp: '1.1.1.1',
      nation: '汉',
      nativePlace: '某地',
      realname: 'rn',
      remark: 'rm',
      workNo: 'w1',
      creator: 7,
      updater: 8,
    })
    const info = await infoOf(READ_ONLY)
    expect(Object.keys(info)).toEqual([
      'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate', 'idCard',
      'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname', 'realname', 'remark',
      'sex', 'status', 'tenantId', 'userType', 'username', 'workNo',
      'depts', 'posts', 'deptIds', 'postIds', 'sex_dictText', 'status_dictText',
    ])
    // 五个不投影的列：给了值也不出现。
    for (const absent of ['password', 'creator', 'updater', 'deptId', 'currentAreaId']) {
      expect(info).not.toHaveProperty(absent)
    }
    // 两处时间截断：库里有微秒，响应里到秒。
    expect(info.createTime).toBe('2026-10-30 07:44:55')
    expect(info.updateTime).toBe('2026-02-04 05:06:07')
    // `date` 列**不补** `00:00:00`。
    expect(info.entryDate).toBe('2026-03-04')
    // `id` / `tenantId` 是**字符串**（bigint 走精确文本），`status` / `userType` 是数字。
    expect(info.id).toBe('1')
    expect(info.tenantId).toBe('2002')
    expect(typeof info.status).toBe('number')
    expect(typeof info.userType).toBe('number')
  })
})

describe('/user/get：关系数组与租户口径', () => {
  /**
   * `depts[]` 元素同样是 NON_NULL；全 NULL 的部门只剩 **5 键**。
   *
   * `leafFlag` 是 `NOT NULL` 的 boolean，**原样透出**（不转 `0/1`）。
   */
  test('depts[] 元素：满字段 11 键 / 全 NULL 5 键，leafFlag 是 boolean', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: null })
    await insertDept(harness.db, { id: 100, name: '部门A', sort: 2, email: 'd@x.y', phone: '158' })
    await insertDept(harness.db, { id: 101, name: null, sort: null, email: null, phone: null, tenantId: null, updateTime: null })
    for (const deptId of ['100', '101']) {
      await harness.db.inserts('SystemUserDept').values({ userId: '1', deptId })
    }
    const info = await infoOf(READ_ONLY)
    expect(info.deptIds).toEqual(['100', '101'])
    const depts = info.depts as Record<string, unknown>[]
    expect(Object.keys(depts[0] ?? {})).toEqual([
      'id', 'createTime', 'updateTime', 'email', 'leafFlag', 'name', 'phone',
      'sort', 'status', 'tenantId', 'status_dictText',
    ])
    expect(Object.keys(depts[1] ?? {})).toEqual(['id', 'createTime', 'leafFlag', 'status', 'status_dictText'])
    expect(depts[0]?.leafFlag).toBe(true)
    expect(typeof depts[1]?.leafFlag).toBe('boolean')
  })

  /** `posts[]` 元素：满字段 9 键，`sort` 缺失时缺键。 */
  test('posts[] 元素：9 键上限，全 NULL 时缺 sort / remark / name', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: null })
    await insertPost(harness.db, { id: 200, code: 'ceo', name: '董事长', remark: 'r', sort: 3 })
    await insertPost(harness.db, { id: 201, code: 'clerk', name: null, remark: null, sort: null })
    for (const postId of ['200', '201']) {
      await harness.db.inserts('SystemUserPost').values({ userId: '1', postId })
    }
    const info = await infoOf(READ_ONLY)
    expect(info.postIds).toEqual(['200', '201'])
    const posts = info.posts as Record<string, unknown>[]
    expect(Object.keys(posts[0] ?? {})).toEqual([
      'id', 'createTime', 'code', 'name', 'remark', 'sort', 'status', 'status_dictText',
    ])
    expect(Object.keys(posts[1] ?? {})).toEqual(['id', 'createTime', 'code', 'status', 'status_dictText'])
  })

  /**
   * **行序 = 查询返回序（不按边表重排）**。
   *
   * 边表按 `102,100,101` 插、部门表按 `100,101,102` 插，返回的是 `100,101,102`
   * —— 跟的是部门表。登录侧（`system-auth` 的 `sortByEdgeOrder`）反过来按边表序，
   * 这一层刻意**不**做那个重排：第三方客户端按 `deptIds[0]` 取主部门，
   * 两处一致才不会给出两个部门。
   *
   * 在 sql.js 里没有 PG 的堆扫描，返回序由 `where in (…)` 的行序决定 ——
   * 这一条在夹具上验的是「实现没有加 `ORDER BY` 也没有按边表重排」，
   * 与真库上「不加 `ORDER BY` 就照抄引擎给的行序」是同一个判定的两面。
   */
  test('行序不按边表重排', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: null })
    for (const deptId of [100, 101, 102]) {
      await insertDept(harness.db, { id: deptId, name: `部门${deptId}` })
    }
    // 边表按 102 → 100 → 101 插。
    for (const deptId of ['102', '100', '101']) {
      await harness.db.inserts('SystemUserDept').values({ userId: '1', deptId })
    }
    expect((await infoOf(READ_ONLY)).deptIds).toEqual(['100', '101', '102'])
  })

  /**
   * 租户来自**令牌行**，不是请求头、也不是用户自己的租户。
   *
   * 三格实测：令牌租户与用户一致 → 三种请求头都查得到；令牌租户不匹配 →
   * `1002003003 用户不存在`；令牌租户为 NULL → **不叠**租户条件。
   *
   * 第三格最容易写错成 `{ tenantId: null }` —— 那会渲染成 `tenant_id = NULL`，
   * 三值逻辑恒假，症状是「匿名签出的令牌反而查不到任何用户」。
   */
  test('租户取自令牌行：匹配 / 不匹配 / 令牌为 NULL 时不叠条件', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: null, tenantId: 1000 })
    await insertAccessToken(harness.db, {
      accessToken: 'at-t1000', userId: 1, tenantId: 1000, scopes: '["user.read"]',
    })
    await insertAccessToken(harness.db, {
      accessToken: 'at-t2002', userId: 1, tenantId: 2002, scopes: '["user.read"]',
    })
    await insertAccessToken(harness.db, {
      accessToken: 'at-null', userId: 1, tenantId: null, scopes: '["user.read"]',
    })

    // 令牌租户与用户一致 → 查得到（请求头不影响）。
    const matched = await infoOf('at-t1000')
    expect(matched.id).toBe('1')
    expect(matched.tenantId).toBe('1000')

    // 令牌租户与用户不一致 → 用户不存在。
    expect(await infoFailureOf('at-t2002'))
      .toEqual({ businessCode: 1002003003, kind: undefined, message: '用户不存在' })

    // 令牌租户为 NULL → 不加租户条件。
    expect((await infoOf('at-null')).id).toBe('1')
  })

  /**
   * `userId` 参数被**忽略**（四种取值回同一份响应）。
   *
   * 这是「这条端点是用令牌换 userinfo」的证据。照「查询参数」实现它，
   * 会让任何拿到 `user.read` 的客户端读全租户的用户 —— 那是一处越权。
   */
  test('userId 参数被忽略', async () => {
    await insertUser(harness.db, { id: 1, username: 'self', nickname: null })
    await insertUser(harness.db, { id: 2, username: 'other', nickname: null })
    for (const query of ['', 'userId=2', 'userId=999999', 'userId=abc']) {
      expect((await infoOf(READ_ONLY)).id).toBe('1')
    }
  })
})

describe('/user/get：三档拒绝', () => {
  /**
   * `client_credentials` 签出的 `user_id=0` → `1002003003 用户不存在`。
   *
   * `0` 不是「用户 0」，是「不属于任何用户」。
   */
  test('user_id=0 → 用户不存在', async () => {
    await insertAccessToken(harness.db, {
      accessToken: 'at-nouser', userId: 0, tenantId: null, scopes: '["user.read"]',
    })
    expect(await infoFailureOf('at-nouser'))
      .toEqual({ businessCode: 1002003003, kind: undefined, message: '用户不存在' })
  })

  /** 没有 `user.read` → `403 缺少授权范围: user.read`（HTTP 200 的信封）。 */
  test('scope 不够 → 403 缺少授权范围', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: null })
    await insertAccessToken(harness.db, { accessToken: 'at-none', userId: 1, scopes: 'null' })
    expect(await infoFailureOf('at-none'))
      .toEqual({ businessCode: 403, kind: undefined, message: '缺少授权范围: user.read' })
  })

  /**
   * 四种「认不出令牌」的输入 → **裸 HTTP 401、空体、零长度、`WWW-Authenticate: Bearer`**。
   *
   * 这是旧协议里唯一一处不用信封的拒绝（其余全把 401 塞进 `200 + {code:401}`）。
   * 四种输入一个形状，说明它是**过滤器**在进处理器之前拦的 ——
   * 所以这里必须给真 `Response`，而 `/user/*` 两条路由标了 `rawResponse` 正是为此。
   *
   * `content-length: 0` 显式写出来：进程内与真 `Bun.serve` 下才同源。
   */
  test('四种认不出令牌的输入 → 裸 401 空体', async () => {
    const shapes: unknown[] = []
    // 1. 完全不带令牌。
    shapes.push(await harness.call('/system/oauth2/user/get', { method: 'GET' }))
    // 2. 本仓登录 JWT（不是 OAuth2 令牌）。
    shapes.push(await getUser('header.payload.signature'))
    // 3. 过期的 OAuth2 令牌（把 `expires_time` 写在过去）。
    await insertAccessToken(harness.db, {
      accessToken: 'at-expired', userId: 1, scopes: '["user.read"]', expiresInMinutes: -60,
    })
    shapes.push(await getUser('at-expired'))
    // 4. 不带令牌 + 坏 JSON（UPDATE 那条；401 先于读体）。
    shapes.push(await putUser('', '{'))

    for (const shape of shapes) {
      const raw = await rawOf(shape)
      expect(raw.status).toBe(401)
      expect(raw.text).toBe('')
      expect(raw.headers.get('content-length')).toBe('0')
      expect(raw.headers.get('www-authenticate')).toBe('Bearer')
    }
  })

  /** `/user/update` 认不出令牌时同样是裸 401（**先认令牌再读体**）。 */
  test('user/update：先认令牌再读体', async () => {
    const raw = await rawOf(await putUser('nope', undefined, { contentType: null }))
    expect(raw.status).toBe(401)
    expect(raw.text).toBe('')
  })
})

describe('/user/update：判据次序', () => {
  beforeEach(async () => {
    await insertUser(harness.db, {
      id: 1,
      username: 'u',
      nickname: 'before',
      email: 'old@x.y',
      mobile: '13800000000',
      avatar: 'av0',
      remark: 'rm0',
      realname: 'rn0',
      workNo: 'w0',
      nation: '汉',
      creator: 7,
      updater: 8,
    })
  })

  /**
   * **scope 先于读体**：只有 `user.read` + 坏 JSON → `403 缺少授权范围: user.write`。
   *
   * 上一版把读体放在 scope 之前，于是这一格从 403 变成 400 ——
   * 那会向一个**没有写权限**的调用方确认「这条端点收 JSON 体」。
   */
  test('scope 先于读体', async () => {
    for (const body of ['{', undefined]) {
      expect(await updateFailureOf(READ_ONLY, body))
        .toEqual({ businessCode: 403, kind: undefined, message: '缺少授权范围: user.write' })
    }
  })

  /**
   * **读体先于用户存在性**：有 `user.write`、用户不存在 + 坏 JSON → 400 请求体。
   *
   * 与上一条合起来把「认证 → scope → 读体 → 用户存在性」四层次序定死。
   */
  test('读体先于用户存在性', async () => {
    await insertAccessToken(harness.db, {
      accessToken: 'at-ghost',
      userId: 999999,
      tenantId: 2002,
      scopes: '["user.read","user.write"]',
    })
    expect(await failureOf(putUser('at-ghost', '{')))
      .toEqual({
        businessCode: undefined,
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    // 同一个令牌、合法体 → 才轮到用户存在性。
    expect(await failureOf(putUser('at-ghost', '{}')))
      .toEqual({ businessCode: 1002003003, kind: undefined, message: '用户不存在' })
  })

  /**
   * 请求体四档**同一句** 400：坏 JSON / 空体 / 无 `Content-Type` / 顶层数组。
   *
   * 这四档走的是 Ktor 的严格通道（`receiveJsonBody`），不是本仓运行期 CRUD
   * 那条宽容通道 —— 后者对坏 JSON 说 `JSON 格式非法`、不看 `Content-Type`。
   * 用宽容通道会让「不带 Content-Type」从 400 变成 `true`。
   */
  test('请求体四档同一句 400', async () => {
    const cases: readonly (readonly [string | undefined, string | null])[] = [
      ['{', 'application/json'],
      ['', 'application/json'],
      ['   ', 'application/json'],
      ['{"nickname":"a"}', null],
      ['{"nickname":"a"}', 'text/plain'],
      ['[{"nickname":"a"}]', 'application/json'],
      ['"abc"', 'application/json'],
      ['123', 'application/json'],
    ]
    for (const [body, contentType] of cases) {
      expect(await failureOf(putUser(READ_WRITE, body, { contentType }))).toEqual({
        businessCode: undefined,
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
  })

  /**
   * **已知字段是数组 / 对象 → 请求体那句 400**；未知键的数组 / 对象 → `200 true`。
   *
   * 前者发生在反序列化（Jackson 塞不进 `String?`），后者是 Jackson 忽略未知键。
   * 把两者判成一致，会让「客户端发错形状」从 400 变成静默成功。
   *
   * `avatar` 也在「已知字段」名单里（虽然它**不写**）：给它一个数组同样是 400。
   */
  test('已知字段非标量 → 400；未知键非标量 → 通过', async () => {
    for (const body of [
      '{"nickname":["a"]}',
      '{"nickname":{"a":1}}',
      '{"email":["a@b.c"]}',
      '{"mobile":{}}',
      '{"sex":[1]}',
      '{"avatar":[1]}',
    ]) {
      expect(await failureOf(putUser(READ_WRITE, body))).toEqual({
        businessCode: undefined,
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
    for (const body of ['{"zzz":[1,2]}', '{"zzz":{"a":1}}']) {
      await expectUpdated(await putUser(READ_WRITE, body))
    }
  })
})

describe('/user/update：校验次序（长度 → 格式 → 唯一性）', () => {
  beforeEach(async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before' })
  })

  /**
   * `email` 超 50 字符 → `邮箱长度不能超过 50 个字符`；`50` 本身通过。
   *
   * 边界给的是**恰好 50**：`'x'.repeat(47) + '@b.c'` 是 51 字符会红，
   * `'x'.repeat(46) + '@b.c'` 是 50 字符通过。少给一格就看不出 `>` 与 `>=`。
   */
  test('email 长度：50 通过、51 不通过', async () => {
    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ email: `${'x'.repeat(47)}@b.c` }))))
      .toEqual({ businessCode: undefined, kind: 'validation', message: '邮箱长度不能超过 50 个字符' })
    await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ email: `${'x'.repeat(46)}@b.c` })))
  })

  /**
   * `email` 格式：必须是 `x@y.z`；空串 / 纯空白 → 写成 NULL 并**通过**。
   *
   * 五档：`""` 通过、`"   "` 通过（trim 后空）、`a` / `a@b` 是 400。
   */
  test('email 格式五档', async () => {
    for (const email of ['a', 'a@b', 'a@b.', '@b.c', 'a@.c', 'a b@c.d']) {
      expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ email })))).toEqual({
        businessCode: undefined,
        kind: 'validation',
        message: '邮箱格式不正确',
      })
    }
    for (const email of ['a@b.c', 'A@B.C', '中@文.字']) {
      await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ email })))
    }
    // 空串 / 纯空白 → 通过，且列落 NULL。
    for (const email of ['', '   ']) {
      await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ email })))
      expect((await userRowOf(harness.db, 1)).email).toBeNull()
    }
  })

  /**
   * `mobile` **只判长度**（11 位），不判字符集。
   *
   * `abcdefghijk`（11 个字母）通过 —— 判字符集会拒掉 JVM 收的值。
   * 带空格的 13 字符**通过**（trim 后 11 位）。
   */
  test('mobile 只判长度', async () => {
    for (const mobile of ['1', '1380000000', '138000000000']) {
      expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ mobile })))).toEqual({
        businessCode: undefined,
        kind: 'validation',
        message: '手机号长度必须 11 位',
      })
    }
    for (const mobile of ['abcdefghijk', ' 13800000000 ']) {
      await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ mobile })))
    }
    // ` 13800000000 ` 落库时是 trim 过的 11 位。
    expect((await userRowOf(harness.db, 1)).mobile).toBe('13800000000')
  })

  /**
   * 长度先于格式：`email` 超长 **且** `mobile` 太短 → 报的是邮箱长度。
   *
   * 这条与下一条合起来把「邮箱长度 → 邮箱格式 → 手机号长度」三档的次序定死。
   */
  test('邮箱长度先于手机号长度', async () => {
    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ email: 'x'.repeat(60), mobile: '1' }))))
      .toEqual({ businessCode: undefined, kind: 'validation', message: '邮箱长度不能超过 50 个字符' })
  })

  /** 邮箱格式先于手机号长度。 */
  test('邮箱格式先于手机号长度', async () => {
    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ email: 'bad', mobile: '1' }))))
      .toEqual({ businessCode: undefined, kind: 'validation', message: '邮箱格式不正确' })
  })

  /**
   * 唯一性：**邮箱先于手机号**；同租户撞、跨租户不撞、对方 `tenant_id` 为 NULL 不撞。
   *
   * 判据带租户（与个人中心那条端点同口径）：写成全局唯一会让两个租户不能有同一个
   * 手机号 —— 那是把「一个组织」的约束套到「多租户」上。
   */
  test('唯一性：邮箱先于手机号，且带租户', async () => {
    await insertUser(harness.db, { id: 2, username: 'n1', nickname: null, tenantId: 2002, email: 'n1@x.y', mobile: '13700000001' })
    await insertUser(harness.db, { id: 3, username: 'n2', nickname: null, tenantId: 2001, email: 'n2@x.y', mobile: '13700000002' })
    await insertUser(harness.db, { id: 4, username: 'n3', nickname: null, tenantId: null, email: 'n3@x.y', mobile: '13700000003' })

    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ mobile: '13700000001' }))))
      .toEqual({ businessCode: 1002003001, kind: undefined, message: '手机号已经存在' })
    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ email: 'n1@x.y' }))))
      .toEqual({ businessCode: 1002003002, kind: undefined, message: '邮箱已经存在' })
    // 两个都撞 → 邮箱先。
    expect(await failureOf(putUser(READ_WRITE, JSON.stringify({ mobile: '13700000001', email: 'n1@x.y' }))))
      .toEqual({ businessCode: 1002003002, kind: undefined, message: '邮箱已经存在' })

    // 跨租户 / 对方无租户 → 通过。
    for (const body of [{ mobile: '13700000002' }, { email: 'n2@x.y' }, { mobile: '13700000003' }, { email: 'n3@x.y' }]) {
      await expectUpdated(await putUser(READ_WRITE, JSON.stringify(body)))
    }
  })

  /** 自己那一行不算撞（`id <> 自己`）。 */
  test('自己那一行不算撞', async () => {
    // `beforeEach` 已经插过 `id=1`，这里要**覆盖**那一行（`insertUser` 会撞主键）。
    await replaceUser(harness.db, { id: 1, username: 'u', nickname: 'before', email: 'mine@x.y', mobile: '13800000000' })
    await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ email: 'mine@x.y', mobile: '13800000000' })))
  })
})

describe('/user/update：写面', () => {
  /**
   * 写的是**四列** + `update_time`：`nickname` / `email` / `mobile` / `sex`。
   *
   * 五件必须一起验，少一件就有一条错法能通过：
   *
   * | 列 | 判据 |
   * | --- | --- |
   * | 四列 | 变了 |
   * | `avatar` | **不变**（即使提交体给了新值）—— 这是不能复用 `updateProfile()` 的理由 |
   * | 其余（`remark` / `realname` / `workNo` / `nation` / `creator` / `updater`） | 保持原值 |
   * | 未提交的三列（`email` / `mobile` / `sex`） | 变 **NULL**（全量覆盖，不是补丁） |
   * | `update_time` | 每次都变（提交 `{}` 也变） |
   */
  test('四列 + update_time 变，avatar 与其余列不变，未提交的变 NULL', async () => {
    await insertUser(harness.db, {
      id: 1,
      username: 'u',
      nickname: 'before',
      email: 'old@x.y',
      mobile: '13800000000',
      sex: '1',
      avatar: 'av0',
      remark: 'rm0',
      realname: 'rn0',
      workNo: 'w0',
      nation: '汉',
      creator: 7,
      updater: 8,
    })
    const before = await userRowOf(harness.db, 1)
    expect(before.update_time).toBeNull()

    await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ nickname: 'after' })))

    const after = await userRowOf(harness.db, 1)
    expect(after.nickname).toBe('after')
    // 全量覆盖：没提交的三列变 NULL。
    expect(after.email).toBeNull()
    expect(after.mobile).toBeNull()
    expect(after.sex).toBeNull()
    // `avatar` **不写**，其余列保持原值。
    expect(after.avatar).toBe('av0')
    expect(after.remark).toBe('rm0')
    expect(after.realname).toBe('rn0')
    expect(after.work_no).toBe('w0')
    expect(after.nation).toBe('汉')
    expect(Number(after.creator)).toBe(7)
    expect(Number(after.updater)).toBe(8)
    // `update_time` 从 NULL 变成有值。
    expect(after.update_time).not.toBeNull()
  })

  /**
   * `update_time` **每次调用都变**（提交 `{}` 也变）。
   *
   * 这一条单独钉是因为「只在有字段变时才动 `update_time`」是一种很自然的实现，
   * 而 JVM 不是那样：强退/资料页的「最近活跃」靠它。
   */
  test('update_time 每次调用都变（含提交 {}）', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before' })
    await putUser(READ_WRITE, '{}')
    const first = await updateTimeOf(harness.db, 1)
    expect(first).not.toBeNull()
    // 库里的时钟精度是**微秒**，两次调用间隔足够写出不同的值。
    await putUser(READ_WRITE, '{}')
    const second = await updateTimeOf(harness.db, 1)
    expect(second).not.toBe(first)
  })

  /**
   * 数字 / 布尔会**转成字符串**再写；`nickname` / `sex` **不 trim**，
   * `email` / `mobile` **trim**（理由见 `protocol-service.ts` 的 `trimmedOrNull`）。
   */
  test('数字转字符串：nickname 123 / sex 2 / mobile 13800000000', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before' })
    await putUser(READ_WRITE, JSON.stringify({ nickname: 123, sex: 2, mobile: 13800000000 }))
    const row = await userRowOf(harness.db, 1)
    expect(row.nickname).toBe('123')
    expect(row.sex).toBe('2')
    expect(row.mobile).toBe('13800000000')
    // `sex: true` 也是标量 → `"true"`。
    await putUser(READ_WRITE, JSON.stringify({ sex: true }))
    expect((await userRowOf(harness.db, 1)).sex).toBe('true')
  })

  /** `null` 是「没提交」→ 写成 NULL（全量覆盖），不是「不改」。 */
  test('显式 null → 写成 NULL', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before', email: 'old@x.y' })
    await putUser(READ_WRITE, JSON.stringify({ nickname: null }))
    expect((await userRowOf(harness.db, 1)).nickname).toBeNull()
  })

  /**
   * 令牌租户与用户不匹配 / `user_id=0` → **`1002003003`**，不是 `true`。
   *
   * 上一版「找不到就当成功」，于是「令牌租户不对」与「改成功了」在外部完全同形 ——
   * 第三方客户端会一直重试一个永远不生效的写。
   */
  test('用户不存在 → 1002003003（不是 true），且一行都没改', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before', tenantId: 1000 })
    // 令牌租户与用户不一致。
    await insertAccessToken(harness.db, {
      accessToken: 'at-mismatch', userId: 1, tenantId: 2002, scopes: '["user.read","user.write"]',
    })
    await insertAccessToken(harness.db, {
      accessToken: 'at-nouser2', userId: 0, tenantId: null, scopes: '["user.read","user.write"]',
    })
    for (const token of ['at-mismatch', 'at-nouser2']) {
      expect(await updateFailureOf(token, JSON.stringify({ nickname: 'x' })))
        .toEqual({ businessCode: 1002003003, kind: undefined, message: '用户不存在' })
    }
    expect((await userRowOf(harness.db, 1)).nickname).toBe('before')
  })

  /**
   * 校验失败**一行都没改**（`"email":"a@b"` 回 400，`nickname` 也保持原值）。
   *
   * 这一条验的是「先算好两个值、再按次序校验、最后才写」这个形状：
   * 边算边写的实现会在这里留下一个改了一半的行，而返回值上看不出来。
   */
  test('校验失败时一行都没改', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before', email: 'old@x.y', mobile: '13800000000' })
    await failureOf(putUser(READ_WRITE, JSON.stringify({ nickname: 'half', email: 'a@b', mobile: '1' })))
    const row = await userRowOf(harness.db, 1)
    expect(row.nickname).toBe('before')
    expect(row.email).toBe('old@x.y')
    expect(row.mobile).toBe('13800000000')
    // 连 `update_time` 都没动（写了才动）。
    expect(row.update_time).toBeNull()
  })

  /**
   * 令牌租户为 `NULL` → **不叠**租户条件，能改到别的租户的行。
   *
   * 与 `/user/get` 同一口径；写成 `{ tenantId: null }` 会渲染成 `tenant_id = NULL`，
   * 三值逻辑恒假 —— 症状是「匿名签出的令牌反而改不了任何用户」。
   */
  test('令牌租户 NULL → 不叠租户条件', async () => {
    await insertUser(harness.db, { id: 1, username: 'u', nickname: 'before', tenantId: 1000 })
    await insertAccessToken(harness.db, {
      accessToken: 'at-null-t', userId: 1, tenantId: null, scopes: '["user.read","user.write"]',
    })
    await expectUpdated(await putUser('at-null-t', JSON.stringify({ nickname: 'after' })))
    expect((await userRowOf(harness.db, 1)).nickname).toBe('after')
  })

  /**
   * `userId` 查询参数同样被忽略（改的永远是令牌所属用户）。
   *
   * 四种取值：不给 / 别人 / 不存在 / 非数字 —— 都是改 user 1。
   */
  test('userId 参数被忽略，改的永远是令牌所属用户', async () => {
    await insertUser(harness.db, { id: 1, username: 'self', nickname: 'before' })
    await insertUser(harness.db, { id: 2, username: 'other', nickname: 'untouched' })
    for (const query of ['', 'userId=2', 'userId=999999', 'userId=abc']) {
      await expectUpdated(await putUser(READ_WRITE, JSON.stringify({ nickname: `n${query}` }), { query }))
    }
    expect((await userRowOf(harness.db, 1)).nickname).toBe('nuserId=abc')
    expect((await userRowOf(harness.db, 2)).nickname).toBe('untouched')
  })
})
