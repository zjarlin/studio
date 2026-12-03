/**
 * `/system/oauth2/token` 与 `/system/oauth2/check-token` 的判据。
 *
 * 这两条端点共用「客户端凭据」这一层（`requireClient` / `requireClientWithSecret`），
 * 而 `/token` 在它之上还叠了十一档（次序见 `protocol-service.ts` 的
 * `exchangeToken()` 注释）。这份用例按**次序**组织，一段一段往上钉：
 * 早的档一旦被写晚，后面那些用例会一起红 —— 那种红法能立刻指出「次序错了」，
 * 比每条各自断言「我这一档」有用得多。
 *
 * 期望值全部来自 `:48098`（JVM）实测，逐条列在 `protocol-service.ts` 的方法注释里。
 * 这里只钉结论，不复述理由 —— 理由与实测表在实现那一侧，两处都写会漂。
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { failureOf, openProtocolHarness, type ProtocolHarness } from './support/protocol-harness.ts'
import {
  insertAccessToken,
  insertRefreshToken,
  insertUser,
  rowCountOf,
} from './support/protocol-database.ts'

let harness: ProtocolHarness

beforeEach(async () => {
  harness = await openProtocolHarness({
    users: [
      { userId: 1, username: 'admin', password: 'plain:admin123', nickname: '管理员', tenantId: 2002 },
      // `refresh_token` 的服务会按令牌行的 `user_id` 查一次用户，把昵称写进新访问令牌
      // 的 `user_info`。桩里没有这一行时那一列是 `{}` —— 那样这条判据就成了
      // 「桩缺一行」而不是「实现重新查了用户」。
      { userId: 7, username: 'refresher', password: 'plain:x', nickname: '续期者', tenantId: 2002 },
    ],
  })
})

afterEach(async () => {
  await harness.dispose()
})

/** 打一次 `/token`：`query` 直接是编码好的片段。 */
function token(query: string): Promise<unknown> {
  return harness.call('/system/oauth2/token', { method: 'POST', query })
}

/** 打一次 `/check-token`。 */
function checkToken(query: string): Promise<unknown> {
  return harness.call('/system/oauth2/check-token', { method: 'POST', query })
}

describe('/token：前三档是框架的缺参 400', () => {
  /**
   * 三档次序 `grant_type → client_id → client_secret`，文案逐字。
   *
   * 这三条**先于**任何业务判定：`client_id=nope`（不存在的客户端）而不给
   * `client_secret` 时，JVM 回的是缺参，不是「客户端不存在」。把缺参校验放在
   * `requireClient()` 之后会让这条从 400 变成 `1002020000`。
   */
  test('缺 grant_type / client_id / client_secret 的三档文案', async () => {
    expect(await failureOf(token(''))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 grant_type 不能为空',
    })
    expect(await failureOf(token('grant_type=password'))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 client_id 不能为空',
    })
    // `client_id` 不存在也照样先报缺 secret —— 这一格是「缺参先于业务」的证据。
    expect(await failureOf(token('grant_type=password&client_id=nope'))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 client_secret 不能为空',
    })
  })

  /**
   * **`refresh_token` 也要 `client_secret`**（第四档的证据）。
   *
   * 上一版实现认为 refresh 豁免 secret 校验，于是不给 secret 时会走到
   * 「无效的刷新令牌」。实测是缺参 400 —— 与其余四个 grant 一致。
   */
  test('refresh_token 不给 client_secret 也是缺参 400', async () => {
    expect(await failureOf(token('grant_type=refresh_token&client_id=default&refresh_token=x'))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 client_secret 不能为空',
    })
  })
})

describe('/token：客户端与 grant 白名单', () => {
  /** 不存在的客户端 → `1002020000`。 */
  test('客户端不存在 → 1002020000', async () => {
    expect(await failureOf(token('grant_type=password&client_id=nope&client_secret=s')))
      .toEqual({ businessCode: 1002020000, kind: undefined, message: 'OAuth2 客户端不存在' })
  })

  /** `status=0` 的客户端 → `1002020002`。 */
  test('客户端已禁用 → 1002020002', async () => {
    expect(await failureOf(token('grant_type=password&client_id=c&client_secret=s')))
      .toEqual({ businessCode: 1002020002, kind: undefined, message: 'OAuth2 客户端已禁用' })
  })

  /**
   * grant 不在白名单 → `1002020003`。
   *
   * `ci` 的白名单是 `["g"]`（一个同仓不存在的 grant），所以五种 grant 全被拒 ——
   * 这一格同时证明「白名单是按**字面**比，不是按 RFC 的五个名字枚举」。
   */
  test('grant 不在白名单 → 1002020003（五种 grant 全被拒）', async () => {
    for (const grant of ['password', 'client_credentials', 'refresh_token', 'authorization_code', 'implicit']) {
      expect(await failureOf(token(`grant_type=${grant}&client_id=ci&client_secret=sec`)))
        .toEqual({ businessCode: 1002020003, kind: undefined, message: '不支持该授权类型' })
    }
  })

  /**
   * **白名单为 `NULL`** 的客户端一个 grant 都不支持。
   *
   * `cid1` 的 `authorized_grant_types` 是 `NULL`。若把 `null` 当「全部允许」，
   * 这三条会走到 secret 那一档（回 `1002020006`）而不是 `1002020003`。
   */
  test('白名单为 NULL → 一个 grant 都不支持', async () => {
    expect(await failureOf(token('grant_type=client_credentials&client_id=cid1&client_secret=x')))
      .toEqual({ businessCode: 1002020003, kind: undefined, message: '不支持该授权类型' })
  })
})

describe('/token：secret 与 scope 的次序', () => {
  /** 错 secret → `1002020006`，文案里是**恒定六颗星**（不随输入长度变）。 */
  test('secret 不匹配 → 1002020006，六颗星恒定', async () => {
    for (const secret of ['x', 'a-much-longer-wrong-secret']) {
      expect(await failureOf(token(`grant_type=client_credentials&client_id=default&client_secret=${secret}`)))
        .toEqual({ businessCode: 1002020006, kind: undefined, message: '无效 client_secret: ******' })
    }
  })

  /**
   * `secret` 为 `NULL` 的客户端：**任何值都不匹配**（包括空串以外的一切）。
   *
   * 空串走的是缺参 400（见上一段），所以这一档只能拿非空串测。
   * 「`null` 就放行」会把「没设密钥的客户端」变成「谁都能用」。
   */
  test('secret 为 NULL → 落到无效 secret，而不是放行', async () => {
    expect(await failureOf(token('grant_type=client_credentials&client_id=cid1&client_secret=')))
      .toEqual({ businessCode: undefined, kind: 'validation', message: '请求参数 client_secret 不能为空' })
    // `cid1` 的白名单是 NULL，所以它先撞第 6 档 —— 换一个「白名单有 grant、secret 为 NULL」
    // 的客户端才能单独验 secret 那一档，见下一条（用 `narrowNull` 夹具）。

    const second = await openProtocolHarness({ clients: [] })
    try {
      await second.db.connection().query(
        `insert into system_oauth2_client
         (id, create_time, client_id, name, logo, status, secret, access_token_validity_seconds,
          refresh_token_validity_seconds, authorized_grant_types, scopes)
         values (9001, '2026-01-01 00:00:00.000000', 'nosecret', 'nosecret', '', 1, null, 1800, 2592000,
                 '["client_credentials"]', '["user.read"]')`,
      )
      expect(await failureOf(second.call('/system/oauth2/token', {
        method: 'POST',
        query: 'grant_type=client_credentials&client_id=nosecret&client_secret=anything',
      }))).toEqual({ businessCode: 1002020006, kind: undefined, message: '无效 client_secret: ******' })
    } finally {
      await second.dispose()
    }
  })

  /**
   * `scope` 超出客户端的 `scopes` → `1002020004 授权范围过大`。
   *
   * 判据是**逐段**：`user.read user.write` 两段都在白名单里就通过；
   * `user.read other` 因为多了一段而失败。`scope` 不带或全是空白时通过。
   */
  test('scope 超出客户端范围 → 1002020004', async () => {
    for (const scope of ['other', 'user.read%20other', 'user.write%20zz']) {
      expect(await failureOf(token(`grant_type=client_credentials&client_id=default&client_secret=admin123&scope=${scope}`)))
        .toEqual({ businessCode: 1002020004, kind: undefined, message: '授权范围过大' })
    }
  })

  /** 白名单内的 scope（含多段）通过。 */
  test('scope 在白名单内 → 签发，响应 scope 原样拼接', async () => {
    const one = await token('grant_type=client_credentials&client_id=default&client_secret=admin123&scope=user.read')
    expect((one as { scope: string }).scope).toBe('user.read')
    const both = await token('grant_type=client_credentials&client_id=default&client_secret=admin123&scope=user.read%20user.write')
    expect((both as { scope: string }).scope).toBe('user.read user.write')
    // 不带 scope → `null`（**键在**，不是缺键）。
    const none = await token('grant_type=client_credentials&client_id=default&client_secret=admin123')
    expect((none as Record<string, unknown>).scope).toBeNull()
    expect(Object.keys(none as object)).toEqual(['access_token', 'refresh_token', 'token_type', 'expires_in', 'scope'])
  })

  /**
   * 次序 **6 → 7 → 8 → 9 → 10**：四条组合各判一格。
   *
   * 这三个客户端（`ci` 白名单 `["g"]`、`default` 全开、`narrow` 只含
   * `client_credentials` 且 `scopes=["user.read"]`）在实测里把次序唯一定死。
   * 建议一次看四条一起看 —— 单独任何一条都还有别的次序能解释它。
   */
  test('次序 6→7→8→9→10：四条组合各判一格', async () => {
    // 6 先于 7：白名单不含这个 grant 时，错 secret 也报「不支持该授权类型」。
    expect(await failureOf(token('grant_type=password&client_id=ci&client_secret=wrong')))
      .toEqual({ businessCode: 1002020003, kind: undefined, message: '不支持该授权类型' })
    // 7 先于 8：secret 错时，超范围 scope 也报「无效 client_secret」。
    expect(await failureOf(token('grant_type=client_credentials&client_id=default&client_secret=wrong&scope=other')))
      .toEqual({ businessCode: 1002020006, kind: undefined, message: '无效 client_secret: ******' })
    // 8 先于 9：scope 超范围时，`implicit` 报的是「授权范围过大」而不是 400。
    expect(await failureOf(token('grant_type=implicit&client_id=default&client_secret=admin123&scope=other')))
      .toEqual({ businessCode: 1002020004, kind: undefined, message: '授权范围过大' })
    // 8 先于口令校验：错口令 + 超范围 scope 报「授权范围过大」。
    expect(await failureOf(
      token('grant_type=password&client_id=default&client_secret=admin123&username=admin&password=bad&scope=other'),
    )).toEqual({ businessCode: 1002020004, kind: undefined, message: '授权范围过大' })
    // 9：白名单里有 `implicit` 也一样 400（那不是业务码，是平台校验错）。
    expect(await failureOf(token('grant_type=implicit&client_id=default&client_secret=admin123')))
      .toEqual({ businessCode: undefined, kind: 'validation', message: '不支持该授权类型' })
  })
})

describe('/token：四种 grant 的签发形状', () => {
  /**
   * `client_credentials`：落库 `user_id=0`、`tenant_id=NULL`、`user_info={}`。
   *
   * `user_id=0` 不是「用户 0」—— 它是「不属于任何用户」，`/user/*` 拿它会回
   * `1002003003`。这一条同时钉住「没有用户时也要写 `{}` 而不是 NULL」：
   * 本仓描述符把 `user_info` 声明成文本列，NULL 与 `'{}'` 在响应里同形，
   * 但 JVM 落的是 `{}`，逐字节对拍看的是列值。
   */
  test('client_credentials 落库：user_id=0 / tenant_id=NULL / user_info={}', async () => {
    const data = (await token('grant_type=client_credentials&client_id=default&client_secret=admin123')) as {
      access_token: string
      refresh_token: string
      token_type: string
      expires_in: string
      scope: string | null
    }
    expect(data.token_type).toBe('bearer')
    // `expires_in` 是**字符串**，且比配置**少 1**（配置 1800 → "1799"）。
    expect(data.expires_in).toBe('1799')
    expect(data.scope).toBeNull()
    // 两个令牌都是 32 位十六进制（不是 JWT、没有分段）。
    expect(data.access_token).toMatch(/^[0-9a-f]{32}$/)
    expect(data.refresh_token).toMatch(/^[0-9a-f]{32}$/)

    const rows = await harness.db.connection().query<Record<string, unknown>>(
      'select * from system_oauth2_access_token where access_token = ?',
      [data.access_token],
    )
    const row = rows.rows[0]
    expect(row).toBeDefined()
    expect(Number(row?.user_id)).toBe(0)
    expect(Number(row?.user_type)).toBe(2)
    expect(row?.tenant_id).toBeNull()
    // `jsonb` 在夹具里是文本列：落库的形状必须是 `'{}'`（对象），不是 NULL。
    expect(row?.user_info).toBe('{}')
    expect(row?.scopes).toBe('[]')

    // 刷新令牌表的行同形，且 `expires_time` 比访问令牌的晚（2592000s ≫ 1800s）。
    const refreshRows = await harness.db.connection().query<Record<string, unknown>>(
      'select * from system_oauth2_refresh_token where refresh_token = ?',
      [data.refresh_token],
    )
    expect(Number(refreshRows.rows[0]?.user_id)).toBe(0)
    expect(refreshRows.rows[0]?.tenant_id).toBeNull()
    expect(refreshRows.rows[0]?.scopes).toBe('[]')
  })

  /**
   * `password`：六种失败输入**同一句** `1002000000 登录失败，账号密码不正确`。
   *
   * 六种里包含「两个参数都不给」—— 它不是缺参 400。若把 `username` /
   * `password` 当框架必填，这条会让「用户名没填」与「口令错」变成两种响应，
   * 而外部能靠这个差别枚举用户名。
   */
  test('password 六种失败同一句', async () => {
    const base = 'grant_type=password&client_id=default&client_secret=admin123'
    for (const extra of [
      '',
      '&username=admin',
      '&password=admin123',
      '&username=&password=',
      '&username=nouser&password=admin123',
      '&username=admin&password=wrong',
    ]) {
      expect(await failureOf(token(`${base}${extra}`))).toEqual({
        businessCode: 1002000000,
        kind: undefined,
        message: '登录失败，账号密码不正确',
      })
    }
  })

  /**
   * `password` 成功：`user_id` / `tenant_id` / `user_type` 来自**用户**，
   * `user_info` 是 `{"nickname": …}`。
   *
   * 同时验「用户不存在也跑了一次 verify」（时序防枚举）：那条走的是桩的
   * `verifications` 记录，`password.ts` 的注释里有理由。
   */
  test('password 成功：按用户签发，且用户不存在也跑一次 verify', async () => {
    const data = (await token(
      'grant_type=password&client_id=default&client_secret=admin123&username=admin&password=admin123',
    )) as { access_token: string; scope: string | null }
    const rows = await harness.db.connection().query<Record<string, unknown>>(
      'select * from system_oauth2_access_token where access_token = ?',
      [data.access_token],
    )
    expect(Number(rows.rows[0]?.user_id)).toBe(1)
    expect(Number(rows.rows[0]?.tenant_id)).toBe(2002)
    expect(JSON.parse(String(rows.rows[0]?.user_info))).toEqual({ nickname: '管理员' })
    expect(data.scope).toBeNull()

    // 失败那一侧：用户不存在时也跑了一次 verify（用同一个口令）。
    const before = harness.password.verifications.length
    await failureOf(token(`${'grant_type=password&client_id=default&client_secret=admin123'}${'&username=ghost&password=admin123'}`))
    expect(harness.password.verifications.length).toBe(before + 1)
    expect(harness.password.verifications.at(-1)?.plain).toBe('admin123')
  })

  /**
   * `authorization_code` 在 JVM 上**不签发**（只做参数与客户端校验）。
   *
   * 回 `1002022000 code 不存在`，不是「签发了一枚空令牌」。这条端点的
   * `/authorize` 那一侧也不发 code，所以整条授权码流程在本仓里是不通的 ——
   * 这是照抄 JVM，不是缺陷。
   */
  test('authorization_code → 1002022000 code 不存在', async () => {
    expect(await failureOf(token('grant_type=authorization_code&client_id=default&client_secret=admin123&code=x')))
      .toEqual({ businessCode: 1002022000, kind: undefined, message: 'code 不存在' })
  })
})

describe('/token：refresh_token 四档', () => {
  beforeEach(async () => {
    await insertUser(harness.db, { id: 7, username: 'refresher', nickname: '续期者', tenantId: 2002 })
    await insertRefreshToken(harness.db, {
      refreshToken: 'rt-live',
      clientId: 'default',
      userId: 7,
      scopes: '["user.read"]',
    })
    await insertRefreshToken(harness.db, {
      refreshToken: 'rt-expired',
      clientId: 'default',
      userId: 7,
      expiresInMinutes: -60,
    })
    // 只在**访问令牌表**里的那枚：用来证明「刷新查的是刷新表」。
    await insertAccessToken(harness.db, {
      accessToken: 'at-only',
      refreshToken: 'rt-access-only',
      clientId: 'default',
      userId: 7,
    })
  })

  /**
   * 四档：不存在 → 客户端不符 → 过期 → 签发。
   *
   * 第一条同时是「查的是刷新表」的证据：`rt-access-only` 在**访问令牌表**里
   * 存在，刷新它却回「无效的刷新令牌」。上一版实现按访问令牌表查，于是这一格
   * 会签发成功。
   */
  test('不存在（含只存在于访问令牌表的）→ 400 无效的刷新令牌', async () => {
    for (const tokenText of ['nope', 'rt-access-only']) {
      expect(await failureOf(token(
        `grant_type=refresh_token&client_id=default&client_secret=admin123&refresh_token=${tokenText}`,
      ))).toEqual({ businessCode: undefined, kind: 'validation', message: '无效的刷新令牌' })
    }
  })

  /**
   * 客户端不符 → 400 `刷新令牌的客户端编号不正确`（独立的一句话）。
   *
   * 这一档**先于**过期判定：一枚属于 `default` 且已过期的令牌，用 `cid1`
   * 去打，回的是「编号不正确」。实现里若把过期放前面，这一格会红成
   * `401 刷新令牌已过期`。
   */
  test('客户端不符 → 编号不正确（且先于过期判定）', async () => {
    // `cid1` 的白名单是 NULL，走不到这里 —— 用一个白名单含 refresh 的客户端。
    const second = await openProtocolHarness({
      clients: [],
      users: [{ userId: 7, username: 'refresher', password: 'plain:x' }],
    })
    try {
      for (const clientId of ['other']) {
        await second.db.connection().query(
          `insert into system_oauth2_client
           (id, create_time, client_id, name, logo, status, secret, access_token_validity_seconds,
            refresh_token_validity_seconds, authorized_grant_types, scopes)
           values (9002, '2026-01-01 00:00:00.000000', ?, ?, '', 1, 'sec', 1800, 2592000,
                   '["refresh_token"]', '["user.read"]')`,
          [clientId, clientId],
        )
      }
      await insertRefreshToken(second.db, {
        refreshToken: 'rt-other-expired',
        clientId: 'default',
        userId: 7,
        expiresInMinutes: -60,
      })
      expect(await failureOf(second.call('/system/oauth2/token', {
        method: 'POST',
        query: 'grant_type=refresh_token&client_id=other&client_secret=sec&refresh_token=rt-other-expired',
      }))).toEqual({ businessCode: undefined, kind: 'validation', message: '刷新令牌的客户端编号不正确' })
    } finally {
      await second.dispose()
    }
  })

  /** 过期 → 业务码 `401 刷新令牌已过期`（HTTP 200 的信封，不是 HTTP 401）。 */
  test('过期 → 401 刷新令牌已过期', async () => {
    expect(await failureOf(token(
      'grant_type=refresh_token&client_id=default&client_secret=admin123&refresh_token=rt-expired',
    ))).toEqual({ businessCode: 401, kind: undefined, message: '刷新令牌已过期' })
  })

  /**
   * 签发：**不轮换**（响应里的 `refresh_token` 与请求逐字相同）、原行留着重写、
   * 响应 `scope` 取自**令牌行**而不是请求里的 `scope`。
   */
  test('签发：不轮换、原行不动、scope 取自令牌行', async () => {
    const before = await rowCountOf(harness.db, 'system_oauth2_refresh_token')
    const data = (await token(
      'grant_type=refresh_token&client_id=default&client_secret=admin123&refresh_token=rt-live&scope=user.write',
    )) as { access_token: string; refresh_token: string; scope: string | null }
    // 不轮换。
    expect(data.refresh_token).toBe('rt-live')
    // 刷新表一行没多（刷新路径**不**往刷新表写）。
    expect(await rowCountOf(harness.db, 'system_oauth2_refresh_token')).toBe(before)
    // 响应 scope 取自令牌行（`["user.read"]`），不是请求里的 `user.write`。
    expect(data.scope).toBe('user.read')

    const rows = await harness.db.connection().query<Record<string, unknown>>(
      'select * from system_oauth2_access_token where access_token = ?',
      [data.access_token],
    )
    expect(Number(rows.rows[0]?.user_id)).toBe(7)
    // 刷新表没有 `user_info` 列：新行的 `user_info` 是**重新查用户**得到的。
    expect(JSON.parse(String(rows.rows[0]?.user_info))).toEqual({ nickname: '续期者' })
  })
})

describe('/check-token：五档', () => {
  /**
   * 三档缺参 + 客户端不存在 + 令牌不存在。
   *
   * 最后一档是**业务码 401**（HTTP 200 的信封），与 `/user/*` 的裸 HTTP 401
   * 是两种结果 —— 这一点在本文件最后一条单独钉。
   */
  test('缺参三档 + 客户端不存在 + 令牌不存在', async () => {
    expect(await failureOf(checkToken(''))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 client_id 不能为空',
    })
    expect(await failureOf(checkToken('client_id=default'))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 client_secret 不能为空',
    })
    expect(await failureOf(checkToken('client_id=default&client_secret=admin123'))).toEqual({
      businessCode: undefined,
      kind: 'validation',
      message: '请求参数 token 不能为空',
    })
    expect(await failureOf(checkToken('client_id=nope&client_secret=s&token=t')))
      .toEqual({ businessCode: 1002020000, kind: undefined, message: 'OAuth2 客户端不存在' })
    expect(await failureOf(checkToken('client_id=default&client_secret=admin123&token=nope')))
      .toEqual({ businessCode: 401, kind: undefined, message: '访问令牌不存在' })
  })

  /**
   * 命中：回**访问令牌行**（不是布尔、不是用户）。
   *
   * `scopes` / `userInfo` 是 `jsonb`，本仓描述符声明成文本列 —— 读侧必须解一次。
   * 断言它们是数组 / 对象而不是字符串，正是钉住那一步。
   */
  test('命中 → 回令牌行，两个 jsonb 列已解成数组 / 对象', async () => {
    await insertAccessToken(harness.db, {
      accessToken: 'at-live',
      clientId: 'default',
      userId: 3,
      userType: 2,
      scopes: '["user.read","user.write"]',
      userInfo: '{"nickname":"某人"}',
    })
    const data = (await checkToken('client_id=default&client_secret=admin123&token=at-live')) as Record<string, unknown>
    expect(data.accessToken).toBe('at-live')
    expect(Number(data.userId)).toBe(3)
    expect(data.scopes).toEqual(['user.read', 'user.write'])
    expect(data.userInfo).toEqual({ nickname: '某人' })
  })

  /**
   * `/check-token` 的 **401 是业务码，不是 HTTP 401**。
   *
   * 这条端点没有 `rawResponse`，所以 `handle()` 抛的是带业务符号的错误；
   * `/user/*` 那两条会交回真 `Response`。两种形状各有各的判据，混起来看会让
   * 「给这条端点补一个 `rawResponse`」这类改动静默通过。
   */
  test('令牌不存在走业务符号，不是裸 401', async () => {
    expect(await failureOf(checkToken('client_id=default&client_secret=admin123&token=nope')))
      .toEqual({ businessCode: 401, kind: undefined, message: '访问令牌不存在' })
    // 路由表上这两条**没有** `rawResponse`；`/user/*` 才有（见 protocol-user）。
    const specs = harness.app.routes.filter((route) => route.path.startsWith('/system/oauth2/'))
    for (const path of ['/system/oauth2/check-token', '/system/oauth2/token']) {
      const spec = specs.find((route) => route.path === path)
      expect(spec?.rawResponse).toBeUndefined()
    }
  })
})
