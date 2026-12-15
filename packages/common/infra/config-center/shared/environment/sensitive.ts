/** 末段命中即遮挡：`*_TOKEN` / `*_KEY` / `*_PASSWORD` 都是值。 */
const SENSITIVE_LAST_SEGMENTS: ReadonlySet<string> = new Set([
  'PASSWORD',
  'PASSWD',
  'SECRET',
  'CREDENTIAL',
  'VAULT',
  'TOKEN',
  'KEY',
])

/** 中间段命中即遮挡：这些词出现在中间也说明整条记录是凭证型配置。 */
const SENSITIVE_MIDDLE_SEGMENTS: ReadonlySet<string> = new Set([
  'PASSWORD',
  'PASSWD',
  'SECRET',
  'CREDENTIAL',
])

/**
 * 只看 `_` 分段而不是后缀字符串：
 *
 * - `JWT_ACCESS_TOKEN_DAYS` 的 `TOKEN` 在中间、末段是 `DAYS`（数值），不能遮；
 * - `ADMIN_LOGIN_PASSWORD_OVERRIDE` 的敏感词在中间、末段是 `OVERRIDE`（就是密码），要遮；
 * - `MINIO_ACCESS_KEY` / `TUNNEL_AGENT_TOKEN` 末段命中，要遮。
 */
const SENSITIVE_EXACT_KEYS: ReadonlySet<string> = new Set(['DATABASE_URL'])

/** 值默认遮罩的键（密码、令牌、密钥、含账号口令的连接串）。 */
export function isSensitiveKey(key: string): boolean {
  const normalized = key.trim().toUpperCase()
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true
  const segments = normalized.split('_')
  const last = segments[segments.length - 1] ?? ''
  if (SENSITIVE_LAST_SEGMENTS.has(last)) return true
  return segments
    .slice(0, -1)
    .some((segment) => SENSITIVE_MIDDLE_SEGMENTS.has(segment))
}
