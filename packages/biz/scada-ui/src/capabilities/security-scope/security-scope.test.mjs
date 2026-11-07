import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ACCOUNT_TYPES,
  SECURITY_SCOPES,
  authorize,
  createAuditChain,
  defineRule,
  sign,
  signatureChallenge,
  validateRules,
  verifyAuditChain,
  verifySignature
} from './security-scope.mjs'

// 白皮书 §5.3：按作用域的安全访问控制、电子签名与不可篡改的审计追踪。

test('defineRule 校验作用域与动作，拒绝未知取值', () => {
  const rule = defineRule({ role: 'operator', scope: SECURITY_SCOPES.POINT, action: 'write', target: 'P101' })
  assert.equal(rule.role, 'operator')
  assert.equal(rule.scope, 'POINT')
  assert.equal(rule.target, 'P101')
  assert.throws(() => defineRule({ role: 'x', scope: 'NOPE', action: 'read' }), /未知安全作用域/)
  assert.throws(() => defineRule({ role: 'x', scope: 'POINT', action: 'nope' }), /未知安全动作/)
  assert.throws(() => defineRule({ role: '' }), /缺少角色/)
})

test('authorize 命中允许规则才放行，默认收紧', () => {
  const rules = validateRules([{ role: 'operator', scope: 'POINT', action: 'write' }])
  const operator = { name: 'op1', roles: ['operator'] }
  assert.equal(authorize(rules, operator, { scope: 'POINT', action: 'write' }).allowed, true)
  // 未授予的动作被拒绝。
  assert.equal(authorize(rules, operator, { scope: 'POINT', action: 'read' }).allowed, false)
  // 未授予的作用域被拒绝。
  assert.equal(authorize(rules, operator, { scope: 'RECIPE', action: 'write' }).allowed, false)
})

test('authorize 支持用户名、角色、对象级与通配规则', () => {
  const rules = validateRules([
    { role: 'admin', scope: null, action: null },
    { role: 'operator', scope: 'POINT', action: 'write', target: 'P101' }
  ])
  // admin 全作用域全动作。
  assert.equal(authorize(rules, { name: 'root', roles: ['admin'] }, { scope: 'WINDOW', action: 'archive' }).allowed, true)
  // 对象级规则只对指定对象生效。
  const operator = { name: 'op1', roles: ['operator'] }
  assert.equal(authorize(rules, operator, { scope: 'POINT', action: 'write', target: 'P101' }).allowed, true)
  assert.equal(authorize(rules, operator, { scope: 'POINT', action: 'write', target: 'P102' }).allowed, false)
  // 请求未指定对象时不匹配对象级规则。
  assert.equal(authorize(rules, operator, { scope: 'POINT', action: 'write' }).allowed, false)
  // 规则里角色名与用户名相同也能命中。
  const named = validateRules([{ role: 'op1', scope: 'POINT', action: 'write', target: 'P101' }])
  assert.equal(authorize(named, { name: 'op1', roles: [] }, { scope: 'POINT', action: 'write', target: 'P101' }).allowed, true)
})

test('authorize 对非法请求参数报错', () => {
  assert.throws(() => authorize([], { name: 'u', roles: [] }, { scope: 'BAD', action: 'read' }), /未知安全作用域/)
  assert.throws(() => authorize([], { name: 'u', roles: [] }, { scope: 'POINT', action: 'bad' }), /未知安全动作/)
  assert.throws(() => authorize([], { name: 'u', roles: [] }, { scope: '', action: 'read' }), /缺少作用域/)
})

test('电子签名：内容一致、有权签名且未过期才通过', () => {
  const challenge = signatureChallenge({ scope: 'POINT', target: 'P101', action: 'write', reason: '校准后写入实际值' })
  assert.equal(challenge.digest.length, 8)
  const rules = validateRules([{ role: 'supervisor', scope: 'ESIGNATURE', action: 'sign', target: 'P101' }])
  const result = sign(challenge, { user: 'sup1', challenge }, { roles: ['supervisor'], rules, now: 1000 })
  assert.equal(result.ok, true)
  assert.equal(result.signature.user, 'sup1')
  assert.equal(result.signature.signedAt, 1000)
})

test('电子签名：无签名权限或内容不一致被拒绝', () => {
  const challenge = signatureChallenge({ scope: 'POINT', target: 'P101', action: 'write', reason: 'r' })
  const rules = validateRules([{ role: 'supervisor', scope: 'ESIGNATURE', action: 'sign' }])
  // 无权限
  assert.equal(sign(challenge, { user: 'op1', challenge }, { roles: ['operator'], rules, now: 1 }).ok, false)
  // 内容被篡改：理由不同 → 摘要不同
  const tampered = signatureChallenge({ scope: 'POINT', target: 'P101', action: 'write', reason: '改了理由' })
  const mismatch = sign(challenge, { user: 'sup1', challenge: tampered }, { roles: ['supervisor'], rules, now: 1 })
  assert.equal(mismatch.ok, false)
  assert.match(mismatch.reason, /不一致/)
})

test('电子签名：过期签名被拒绝', () => {
  const challenge = signatureChallenge({ scope: 'RECIPE', target: 'R1', action: 'execute', reason: '下发配方' })
  const rules = validateRules([{ role: 'supervisor', scope: 'ESIGNATURE', action: 'sign' }])
  const expired = sign(challenge, { user: 'sup1', challenge, expiresAt: 500 }, { roles: ['supervisor'], rules, now: 1000 })
  assert.equal(expired.ok, false)
  assert.match(expired.reason, /过期/)
})

test('verifySignature 绑定被保护的操作，内容一致且未过期才放行', () => {
  const request = { scope: 'POINT', target: 'P101', action: 'write', reason: '校准' }
  const challenge = signatureChallenge(request)
  const rules = validateRules([{ role: 'supervisor', scope: 'ESIGNATURE', action: 'sign' }])
  const signature = sign(challenge, { user: 'sup1', challenge, expiresAt: 2000 }, { roles: ['supervisor'], rules, now: 1000 }).signature
  assert.equal(verifySignature(signature, request, { now: 1500 }).valid, true)
  // 被保护的操作变了 → 签名失效
  assert.equal(verifySignature(signature, { ...request, target: 'P102' }, { now: 1500 }).valid, false)
  // 过期后失效
  assert.equal(verifySignature(signature, request, { now: 2001 }).valid, false)
  // 缺少签名
  assert.equal(verifySignature(null, request).valid, false)
})

test('审计链逐条串联且可校验完整性', () => {
  const chain = createAuditChain()
  chain.append({ at: '2026-10-09T00:00:00Z', user: 'op1', action: 'login', scope: 'CLIENT' })
  chain.append({ at: '2026-10-09T00:01:00Z', user: 'op1', action: 'point.write', scope: 'POINT', target: 'P101', detail: { value: 42 } })
  const records = chain.records()
  assert.equal(records.length, 2)
  assert.equal(records[0].seq, 0)
  assert.equal(records[1].previous, records[0].hash)
  assert.deepEqual(verifyAuditChain(records), { valid: true, brokenAt: null })
})

test('审计链检测篡改：改动任一历史记录都会被识破', () => {
  const chain = createAuditChain()
  chain.append({ at: 't1', user: 'u', action: 'a' })
  chain.append({ at: 't2', user: 'u', action: 'b' })
  chain.append({ at: 't3', user: 'u', action: 'c' })
  const records = chain.records()
  records[1] = { ...records[1], action: 'tampered' }
  assert.deepEqual(verifyAuditChain(records), { valid: false, brokenAt: 1 })
})

test('审计链 append 校验必填字段', () => {
  const chain = createAuditChain()
  assert.throws(() => chain.append({ user: 'u', action: 'a' }), /缺少时间/)
  assert.throws(() => chain.append({ at: 't', action: 'a' }), /缺少操作者/)
  assert.throws(() => chain.append({ at: 't', user: 'u' }), /缺少动作/)
})

test('账户类型覆盖内置、域与本地三种', () => {
  assert.deepEqual(Object.values(ACCOUNT_TYPES).sort(), ['BUILTIN', 'DOMAIN', 'LOCAL'])
})

test('综合场景：签名 + 权限 + 审计留痕', () => {
  const rules = validateRules([
    { role: 'operator', scope: 'POINT', action: 'write', target: 'P101' },
    { role: 'supervisor', scope: 'ESIGNATURE', action: 'sign', target: 'P101' }
  ])
  const actor = { name: 'sup1', roles: ['supervisor'] }
  const request = { scope: 'POINT', target: 'P101', action: 'write', reason: '安全联锁解除后写入' }
  const challenge = signatureChallenge(request)
  const signed = sign(challenge, { user: 'sup1', challenge }, { roles: actor.roles, rules, now: 100 })
  assert.equal(signed.ok, true)
  // 写入前的双重校验：签名有效且写入动作有权限
  assert.equal(verifySignature(signed.signature, request, { now: 200 }).valid, true)
  // 写入权限按操作人角色独立判定：supervisor 只被授予签名权，写入由运维角色承担。
  assert.equal(authorize(rules, actor, { scope: 'POINT', action: 'write', target: 'P101' }).allowed, false)
  assert.equal(authorize(rules, { name: 'op1', roles: ['operator'] }, { scope: 'POINT', action: 'write', target: 'P101' }).allowed, true)
  const chain = createAuditChain()
  chain.append({ at: '2026-10-09T01:00:00Z', user: 'sup1', action: 'point.write', scope: 'POINT', target: 'P101', detail: { signature: signed.signature.digest } })
  assert.equal(verifyAuditChain(chain.records()).valid, true)
})
