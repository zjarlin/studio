import assert from 'node:assert/strict'
import test from 'node:test'
import { sameSessionIdentity, sessionIsActive, sessionWithTenant } from '../../../../../system/system-auth/shared/session.mjs'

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
