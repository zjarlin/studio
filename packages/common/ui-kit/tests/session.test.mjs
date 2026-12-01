import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_TIMEOUT_MS,
  sameSessionIdentity,
  sessionFailureOf,
  sessionExpiry,
  sessionExpiryDelay,
  sessionIsActive,
  sessionTenantDrifted,
  sessionWithTenant,
  tokenExpiry,
  tokenTenantId
} from '../../../system/system-auth/shared/session.mjs'

test('任意数据模式只接受后端令牌，拒绝旧免密和本地认证标记', () => {
  for (const mode of ['api', 'demo']) {
    assert.equal(sessionIsActive(mode, { mode: 'api', accessToken: 'backend-token' }), true)
    assert.equal(sessionIsActive(mode, { accessToken: 'legacy-backend-token' }), true)
    for (const session of [
      {},
      { mode: 'demo', userId: 1, signedOut: false },
      { mode: 'demo', authenticated: true, userId: 1 },
      { mode: 'demo', accessToken: 'old-demo-marker' },
      { mode: 'api', accessToken: '' },
      { mode: 'api', accessToken: '   ' },
      { mode: 'api', accessToken: 'backend-token', signedOut: true }
    ]) {
      assert.equal(sessionIsActive(mode, session), false, JSON.stringify(session))
    }
  }
})

test('跨标签令牌与账号变更使旧身份失效，权限刷新不切换身份', () => {
  const session = { mode: 'api', accessToken: 'backend-token', userId: 1 }
  assert.equal(sameSessionIdentity(session, { ...session, accessToken: 'new-token' }), false)
  assert.equal(sameSessionIdentity(session, { ...session, userId: 2 }), false)
  assert.equal(sameSessionIdentity(session, { ...session, permissions: ['read'] }), true)
})

test('被访问租户变化属于身份切换，必须让页面缓存作废', () => {
  const session = { mode: 'api', accessToken: 'backend-token', userId: 1, tenantId: 7 }
  // 单租户时显式写回同一个租户不算切换。
  assert.equal(sameSessionIdentity(session, { ...session, visitTenantId: 7 }), true)
  // 超管跨租户代访问：登录租户不变，只有被访问租户变。
  assert.equal(sameSessionIdentity(session, { ...session, visitTenantId: 9 }), false)
  assert.equal(
    sameSessionIdentity({ ...session, visitTenantId: 9 }, { ...session, visitTenantId: 7 }),
    false
  )
})

test('身份接口补租户：空值不写、同租户不写、切换时只改租户字段', () => {
  const session = { mode: 'api', accessToken: 'backend-token', userId: 1, permissions: ['read'] }
  // 后端未启用租户（null/undefined/空串/纯空白）一律视为「没有可写信息」，不落盘。
  for (const empty of [undefined, null, '', '   ']) {
    assert.equal(sessionWithTenant(session, empty), null, JSON.stringify(empty))
  }
  // 数字与字符串是同一次身份，不能误判成租户切换而让页面缓存作废。
  assert.equal(sessionWithTenant({ ...session, tenantId: '2002' }, 2002), null)
  assert.equal(sessionWithTenant({ ...session, tenantId: 2002 }, '2002'), null)
  // 补齐后的租户依然是同租户，重复调用必须保持幂等。
  const filled = sessionWithTenant(session, 2002)
  assert.equal(sessionWithTenant(filled, '2002'), null)
})

test('身份接口补租户：写入归一为字符串且不丢其它会话字段', () => {
  const session = {
    mode: 'api',
    accessToken: 'backend-token',
    refreshToken: 'refresh-token',
    userId: 1,
    permissions: ['read'],
    roles: ['super_admin']
  }
  assert.deepEqual(sessionWithTenant(session, 2002), { ...session, tenantId: '2002' })
  assert.deepEqual(sessionWithTenant(session, ' 2002 '), { ...session, tenantId: '2002' })
  // 会话为空对象（首次水合失败）时也要能补上，不能因为展开空值抛错。
  assert.deepEqual(sessionWithTenant({}, '2002'), { tenantId: '2002' })
})

/** 造一枚「结构上像 JWT、内容随便」的令牌；这些用例只走声明段，不验签。 */
const token = (claims) =>
  ['hdr', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.')

const NOW = 1_800_000_000_000
const inSeconds = (ms) => Math.floor(ms / 1000)

test('会话到期判据：令牌过期即失效，即使 signedOut 未写', () => {
  // 判据原先只看「有令牌字符串」—— 令牌过了期、页面又不动（没有请求 → 没有 401），
  // 用户就被永远留在旧壳里。这条钉的是「过期就必须失效」。
  const expired = { mode: 'api', accessToken: token({ exp: inSeconds(NOW) - 1 }) }
  assert.equal(sessionIsActive('api', expired, NOW), false)
  const fresh = { mode: 'api', accessToken: token({ exp: inSeconds(NOW) + 60 }) }
  assert.equal(sessionIsActive('api', fresh, NOW), true)
})

test('会话到期判据：存储的 expiresAt 优先于令牌 exp', () => {
  // 续期后令牌与 `expiresAt` 理应同源；两处不一致时以**会话里记的那个**为准
  // （它是 `expiresTime` 原样落下来的，代表服务端说的到期时刻）。
  const session = { mode: 'api', accessToken: token({ exp: inSeconds(NOW) + 3600 }), expiresAt: NOW - 1 }
  assert.equal(sessionIsActive('api', session, NOW), false)
  assert.equal(sessionIsActive('api', { ...session, expiresAt: NOW + 1 }, NOW), true)
})

test('会话到期判据：无从得知到期时刻时不判过期（保留 401 兜底）', () => {
  // 非 JWT 的替身令牌（嵌入方、夹具、旧免密形态）解不出 exp。凭空判「过期」会把
  // 它们全挡在门外，而服务端 401 本来就是权威 —— 这里只要求「不误杀」。
  for (const accessToken of ['opaque-token', '', 'a.b.c', 'not.a.jwt.at.all']) {
    assert.equal(sessionExpiry({ accessToken }), null, accessToken)
  }
  assert.equal(sessionIsActive('api', { mode: 'api', accessToken: 'opaque-token' }, NOW), true)
})

test('到期延迟：已过期给 0 或负数，超过 setTimeout 上限按上限截断', () => {
  // 30 天令牌约 2.59e9 ms，**大于** `setTimeout` 上限 2^31-1（≈24.8 天）。
  // 不截断的话浏览器/Node 会把超限值静默当成 1ms —— 登录完立刻被判过期。
  const thirtyDays = { mode: 'api', accessToken: token({ exp: inSeconds(NOW + 30 * 86_400_000) }) }
  assert.equal(sessionExpiryDelay(thirtyDays, NOW), MAX_TIMEOUT_MS)
  const soon = { mode: 'api', accessToken: token({ exp: inSeconds(NOW + 5_000) }) }
  assert.equal(sessionExpiryDelay(soon, NOW), 5_000)
  const past = { mode: 'api', accessToken: token({ exp: inSeconds(NOW - 5_000) }) }
  assert.ok(sessionExpiryDelay(past, NOW) <= 0)
  assert.equal(sessionExpiryDelay({ mode: 'api', accessToken: 'opaque' }, NOW), null)
})

test('令牌声明解析：坏串与非 JWT 一律 null，不抛异常', () => {
  assert.equal(tokenExpiry(''), null)
  assert.equal(tokenExpiry('garbage'), null)
  assert.equal(tokenExpiry('a.W10.sig'), null) // 声明段是合法 base64 但不是 JSON
  assert.equal(tokenTenantId(undefined), null)
  assert.equal(tokenTenantId(token({})), null)
  assert.equal(tokenTenantId(token({ tenantId: '2002' })), 2002)
  assert.equal(tokenExpiry(token({ exp: inSeconds(NOW) })), inSeconds(NOW) * 1000)
})

test('会话失效判据：401 与「已判定分叉的 403」才算，普通业务 403 不算', () => {
  // 这条守的是「别把业务拒绝当会话失效」：`不可导出` 也是 403，
  // 判错就会把用户踢回登录页，而他重登一次照样导不出。
  assert.equal(sessionFailureOf({ status: 401 }), true)
  assert.equal(sessionFailureOf({ code: 401 }), true)
  assert.equal(sessionFailureOf({ code: '401' }), true)
  assert.equal(sessionFailureOf({ status: 403, tenantDrift: true }), true)
  assert.equal(sessionFailureOf({ code: 403, tenantDrift: true }), true)
  // 普通 403 / 其它错误 / 非对象一律不认。
  assert.equal(sessionFailureOf({ status: 403 }), false)
  assert.equal(sessionFailureOf({ code: 403, msg: '不可导出' }), false)
  assert.equal(sessionFailureOf({ status: 500 }), false)
  assert.equal(sessionFailureOf(null), false)
  assert.equal(sessionFailureOf(undefined), false)
  assert.equal(sessionFailureOf('403'), false)
})

test('会话租户与令牌租户分叉：只有两边都有值时才算分叉', () => {
  // 这条闭环是 2026-11-30 实测的：令牌签发时库里是租户 1，之后并库成 2002，
  // 前端把 `user.tenantId`(2002) 写进会话，之后每条请求都 403。
  assert.equal(sessionTenantDrifted({ accessToken: token({ tenantId: 1 }), tenantId: '2002' }), true)
  assert.equal(sessionTenantDrifted({ accessToken: token({ tenantId: 2002 }), tenantId: '2002' }), false)
  assert.equal(sessionTenantDrifted({ accessToken: token({ tenantId: 2002 }), tenantId: 2002 }), false)
  // 任一侧缺失都不判：老令牌没有 tenantId、登录首帧还没有会话租户。
  assert.equal(sessionTenantDrifted({ accessToken: token({}), tenantId: '2002' }), false)
  assert.equal(sessionTenantDrifted({ accessToken: token({ tenantId: 1 }) }), false)
  assert.equal(sessionTenantDrifted({ accessToken: 'opaque', tenantId: '2002' }), false)
})

test('到期延迟：装载即已过期返回非正值（看门狗据此当场清会话）', () => {
  // `armExpiryTimer` 对 `delay <= 0` 直接 `invalidateSession()`。这条钉住
  // 「判据确实把这个时刻报成已过期」，否则看门狗会退化成“先等 0ms 再判断”
  // —— 只差一帧，但浏览器带着死令牌冷启动时那一帧就够它再发一轮请求。
  const expired = { mode: 'api', accessToken: token({ exp: inSeconds(NOW) - 1 }) }
  const delay = sessionExpiryDelay(expired, NOW)
  assert.equal(typeof delay, 'number')
  assert.ok(delay <= 0, `期望 <= 0，实际 ${delay}`)
  // 存储的 expiresAt 已过、令牌 exp 还在未来：以存储为准，同样报已过期。
  const storedExpired = { mode: 'api', accessToken: token({ exp: inSeconds(NOW) + 3600 }), expiresAt: NOW - 1 }
  assert.ok(sessionExpiryDelay(storedExpired, NOW) <= 0)
})
