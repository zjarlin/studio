import { platformError, requirePrincipal, type CallContext } from '@zjarlin/platform-http/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'

// 设置里可以带 1 MB 的 logo 或背景图，base64 后膨胀到约 4 MB；再留出 JSON 字段开销。
const MAX_VALUE_BYTES = 4 * 1024 * 1024

type PreferenceStore = Pick<DbConnection, 'dialect' | 'query'>

/**
 * 登录用户偏好的领域服务。
 *
 * 这里只处理「按 userId + application 读写一份 JSON 对象」；请求路径、信封、
 * 参数解析都在宿主 HTTP 适配层。业务插件通过 `ctx.system.preferences` 使用它，
 * 不直接依赖 `system_user_preference` 表，也不接受客户端传入 userId。
 */
export class UserPreferenceService {
  constructor(private readonly store: PreferenceStore) {}

  /** 读取偏好；没有记录时返回 null，由前端回落到本地缓存与默认值。 */
  async load(context: CallContext, application: string): Promise<Record<string, unknown> | null> {
    const userId = requirePrincipal(context).userId
    const result = await this.store.query<{ value: unknown }>(this.sql(`
      SELECT value
        FROM system_user_preference
       WHERE user_id = ? AND application = ?
       LIMIT 1
    `), [userId, normalizeApplication(application)])
    const raw = result.rows[0]?.value
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      return null
    }
    return parsePreferenceValue(raw)
  }

  /** 保存偏好：整行覆盖。应用标识与 JSON 对象形状在落库前统一校验。 */
  async save(
    context: CallContext,
    application: string,
    value: Record<string, unknown>,
  ): Promise<boolean> {
    const userId = requirePrincipal(context).userId
    const normalizedApplication = normalizeApplication(application)
    const serialized = JSON.stringify(value)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_VALUE_BYTES) {
      throw platformError('validation', '设置内容过大，请缩小图片或减少自定义背景')
    }
    const sql = this.store.dialect === 'postgres'
      ? `
        INSERT INTO system_user_preference (user_id, application, value, update_time)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (user_id, application) DO UPDATE SET
          value = EXCLUDED.value,
          update_time = CURRENT_TIMESTAMP
      `
      : `
        INSERT INTO system_user_preference (user_id, application, value, update_time)
        VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT (user_id, application) DO UPDATE SET
          value = excluded.value,
          update_time = CURRENT_TIMESTAMP
      `
    await this.store.query(this.sql(sql), [userId, normalizedApplication, serialized])
    return true
  }

  private sql(sql: string): string {
    if (this.store.dialect !== 'postgres') {
      return sql
    }
    let index = 0
    return sql.replace(/\?/g, () => `$${++index}`)
  }
}

/** 应用标识由宿主配置提供，最长 128 字符；空白值不能形成第二个空命名空间。 */
export function normalizeApplication(application: string): string {
  const value = application.trim()
  if (value.length === 0 || value.length > 128) {
    throw platformError('validation', '应用标识不能为空')
  }
  return value
}

/** 只接受 JSON 对象；数组、标量与损坏的历史值都视为没有偏好。 */
export function parsePreferenceValue(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null
  } catch {
    return null
  }
}
