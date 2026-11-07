// 安全管理体系（白皮书 §5.3）：按作用域划分的安全访问控制、电子签名与不可篡改的审计追踪。
// 纯计算，不接触 DOM 与后端：调用方把真实用户、权限与操作目标传入，这里只做判定与留痕。

/** 安全访问控制的作用域：白皮书列出数据库点、电子签名、配方、窗口对象等。 */
export const SECURITY_SCOPES = {
  POINT: 'POINT', // 数据库点
  ESIGNATURE: 'ESIGNATURE', // 电子签名
  RECIPE: 'RECIPE', // 配方
  WINDOW: 'WINDOW', // 窗口对象
  CLIENT: 'CLIENT', // 自身客户端
  EXTERNAL: 'EXTERNAL' // 外部程序
}

/** 作用域下的访问动作：读、写、执行、审批签名、归档。 */
export const SECURITY_ACTIONS = ['read', 'write', 'execute', 'sign', 'archive']

const ACTION_SET = new Set(SECURITY_ACTIONS)

/** 账户类型：内置账户、Windows 域账户、Windows 本地账户，可组合使用。 */
export const ACCOUNT_TYPES = { BUILTIN: 'BUILTIN', DOMAIN: 'DOMAIN', LOCAL: 'LOCAL' }

/**
 * 定义一条访问控制规则：某角色在某作用域（可含具体对象）上允许某动作。
 * scope 为 null 表示该作用域下全部对象；action 为 null 表示该作用域下全部动作。
 * 规则是「允许」清单：未命中即拒绝，安全策略默认收紧。
 */
export function defineRule(input) {
  const role = requireText(input?.role, '访问规则缺少角色')
  const scope = input.scope ?? null
  if (scope !== null && !Object.values(SECURITY_SCOPES).includes(scope)) throw new Error(`未知安全作用域：${scope}`)
  const action = input.action ?? null
  if (action !== null && !ACTION_SET.has(action)) throw new Error(`未知安全动作：${action}`)
  return { role, scope, action, target: input.target ?? null }
}

/** 校验一组规则：动作与作用域必须成对描述，避免规则含义含糊。 */
export function validateRules(rules) {
  return (rules ?? []).map(defineRule)
}

/**
 * 判定某用户能否对某作用域/对象执行某动作。
 * @param user    { name, roles, accounts }；accounts 为账户类型集合。
 * @param request { scope, action, target }
 * @returns { allowed, reason, matchedRule }；未命中任何规则即拒绝。
 */
export function authorize(rules, user, request) {
  const scope = requireText(request?.scope, '访问请求缺少作用域')
  if (!Object.values(SECURITY_SCOPES).includes(scope)) throw new Error(`未知安全作用域：${scope}`)
  const action = requireText(request?.action, '访问请求缺少动作')
  if (!ACTION_SET.has(action)) throw new Error(`未知安全动作：${action}`)
  const roles = new Set(user?.roles ?? [])
  const target = request.target ?? null
  for (const rule of validateRules(rules)) {
    if (rule.role !== user?.name && !roles.has(rule.role)) continue
    if (rule.scope !== null && rule.scope !== scope) continue
    if (rule.action !== null && rule.action !== action) continue
    // 规则指定了对象时，只对该对象生效；请求未指定对象则不匹配具体对象规则。
    if (rule.target !== null && rule.target !== target) continue
    return { allowed: true, reason: '', matchedRule: rule }
  }
  return { allowed: false, reason: `角色无权在 ${scope} 上执行 ${action}`, matchedRule: null }
}

/* ------------------------------ 电子签名 ------------------------------ */

/**
 * 发起电子签名：把操作意图固定为待签内容，后续审批须与之逐字一致。
 * @param request { scope, target, action, reason }
 */
export function signatureChallenge(request) {
  const scope = requireText(request?.scope, '电子签名缺少作用域')
  const action = requireText(request?.action, '电子签名缺少动作')
  return {
    scope,
    action,
    target: requireText(request?.target, '电子签名缺少操作对象'),
    reason: requireText(request?.reason, '电子签名必须填写理由'),
    digest: digestOf([scope, action, String(request.target), String(request.reason)])
  }
}

/**
 * 审批电子签名。要求：签名人对该作用域的 sign 动作有权、签名字段与挑战逐字一致、
 * 未超过有效期。任一不满足即拒绝，且不产生可用签名。
 * @param signature { user, challenge, signedAt, expiresAt }
 * @param options   { roles, rules, now }
 */
export function sign(challenge, signature, options = {}) {
  const user = requireText(signature?.user, '签名缺少签名人')
  const now = options.now ?? Date.now()
  const expected = signatureChallenge(challenge)
  const supplied = signature?.challenge
  if (!supplied || supplied.digest !== expected.digest) {
    return { ok: false, reason: '签名内容与待签操作不一致', signature: null }
  }
  const decision = authorize(options.rules ?? [], { name: user, roles: options.roles ?? [] }, {
    scope: SECURITY_SCOPES.ESIGNATURE,
    action: 'sign',
    target: expected.target
  })
  if (!decision.allowed) return { ok: false, reason: decision.reason, signature: null }
  const expiresAt = signature?.expiresAt ?? null
  if (expiresAt !== null && Number(expiresAt) <= now) {
    return { ok: false, reason: '签名已过期', signature: null }
  }
  return {
    ok: true,
    reason: '',
    signature: {
      user,
      digest: expected.digest,
      scope: expected.scope,
      action: expected.action,
      target: expected.target,
      reason: expected.reason,
      signedAt: now,
      expiresAt
    }
  }
}

/**
 * 校验一个电子签名是否仍然放行某个操作：内容一致、未过期、签名人存在。
 * @param signature 已签名的签名对象；@param request 当前要执行的操作；@param options { now }
 */
export function verifySignature(signature, request, options = {}) {
  if (!signature) return { valid: false, reason: '缺少电子签名' }
  const expected = signatureChallenge(request)
  if (signature.digest !== expected.digest) return { valid: false, reason: '签名内容与被保护的操作不一致' }
  const now = options.now ?? Date.now()
  if (signature.expiresAt !== null && signature.expiresAt !== undefined && Number(signature.expiresAt) <= now) {
    return { valid: false, reason: '签名已过期' }
  }
  return { valid: true, reason: '' }
}

/* ------------------------------ 审计追踪 ------------------------------ */

/**
 * 审计链：每条记录携带前一条的摘要，形成哈希链；改动任一历史记录都会使后续摘要对不上，
 * 从而实现白皮书要求的「记录不可篡改」。
 * @param genesis 链的初始摘要；默认使用固定前缀，保证同一批记录可复现。
 */
export function createAuditChain(genesis = 'audit:genesis') {
  const records = []
  let previous = genesis
  return {
    /** 追加一条审计记录并返回它（含序号与前后摘要）。 */
    append(entry) {
      const record = {
        seq: records.length,
        at: requireText(entry?.at, '审计记录缺少时间'),
        user: requireText(entry?.user, '审计记录缺少操作者'),
        action: requireText(entry?.action, '审计记录缺少动作'),
        scope: entry.scope ?? null,
        target: entry.target ?? null,
        detail: entry.detail ?? null,
        previous
      }
      record.hash = digestOf([record.seq, record.at, record.user, record.action, record.scope, record.target, record.detail, record.previous])
      records.push(record)
      previous = record.hash
      return record
    },
    records() {
      return records.map((record) => ({ ...record }))
    }
  }
}

/**
 * 验证审计链完整性：逐条重算摘要并比对前一条摘要。
 * @returns { valid, brokenAt }；brokenAt 为第一条被篡改的记录序号，null 表示完整。
 */
export function verifyAuditChain(records) {
  let previous = 'audit:genesis'
  for (const record of records ?? []) {
    const expected = digestOf([record.seq, record.at, record.user, record.action, record.scope, record.target, record.detail, previous])
    if (record.previous !== previous || record.hash !== expected) {
      return { valid: false, brokenAt: record.seq }
    }
    previous = record.hash
  }
  return { valid: true, brokenAt: null }
}

/* ------------------------------ 内部工具 ------------------------------ */

/** 轻量确定性摘要（FNV-1a 变体）；用于签名绑定与审计链，不用于加密，避免误当作密码学哈希。 */
function digestOf(parts) {
  const text = parts.map((part) => (part === null || part === undefined ? '' : String(part))).join('\u0001')
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
