import { platformError, requirePrincipal, type CallContext } from '@zjarlin/platform-http/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { bindId, repoOf } from '@zjarlin/entity-model/backend'

// 设置里可以带 1 MB 的 logo 或背景图，base64 后膨胀到约 4 MB；再留出 JSON 字段开销。
const MAX_VALUE_BYTES = 4 * 1024 * 1024

/**
 * `system_user_preference` 的实体元数据名。
 *
 * 走 `EntitySchema.name`（TypeORM 认这个名字），不是表名。
 */
const PREFERENCE_ENTITY = 'SystemUserPreference'

/** 一行偏好的主键：复合键 `(user_id, application)`。 */
interface PreferenceKey {
  readonly userId: string
  readonly application: string
}

/**
 * 登录用户偏好的领域服务。
 *
 * 这里只处理「按 userId + application 读写一份 JSON 对象」；请求路径、信封、
 * 参数解析都在宿主 HTTP 适配层。业务插件通过 `ctx.system.preferences` 使用它，
 * 不直接依赖 `system_user_preference` 表，也不接受客户端传入 userId。
 *
 * ## 为什么读写都走实体层而不是手写 upsert
 *
 * 上一版是两条 SQL：PostgreSQL 用 `EXCLUDED.value`、sql.js 用小写 `excluded.value`
 * —— 同一个语义维护两份方言分支，而**只有大小写不同的那次差别**是 SQLite 的
 * `INSERT ... ON CONFLICT` 要求 `excluded` 小写（PostgreSQL 两种都收）。
 * `repo.upsert()` 在两种方言上都生成 `on-conflict-do-update`
 * （实测 `typeorm@0.3.31`：`PostgresDriver.supportedUpsertTypes` 与
 * `AbstractSqliteDriver.supportedUpsertTypes` 都含 `"on-conflict-do-update"`），
 * 所以这一层分支可以整段删掉。
 */
export class UserPreferenceService {
  constructor(private readonly db: Pick<DbConnection, 'manager' | 'dialect'>) {}

  /** 读取偏好；没有记录时返回 null，由前端回落到本地缓存与默认值。 */
  async load(context: CallContext, application: string): Promise<Record<string, unknown> | null> {
    const key: PreferenceKey = {
      userId: bindId(requirePrincipal(context).userId) ?? '',
      application: normalizeApplication(application),
    }
    // `select([])` 起手 + 显式别名：不加 `select([])` 时 `addSelect` 只是**追加**在
    // 实体默认投影之后，键名会变成 `p_value` 这种前缀形状 —— 那条路径能跑，
    // 但 `row.value` 永远取不到（本用例第一版就是这么静默回 `null` 的）。
    const row = await repoOf(this.db.manager(), PREFERENCE_ENTITY)
      .createQueryBuilder('p')
      .select([])
      .addSelect('CAST(p.userId AS TEXT)', 'user_id')
      .addSelect('p.application', 'application')
      .addSelect('p.value', 'value')
      .where('p.userId = :userId', { userId: key.userId })
      .andWhere('p.application = :application', { application: key.application })
      .limit(1)
      .getRawOne<{ value: unknown }>()
    const raw = row?.value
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
    const userId = bindId(requirePrincipal(context).userId) ?? ''
    const normalizedApplication = normalizeApplication(application)
    const serialized = JSON.stringify(value)
    if (Buffer.byteLength(serialized, 'utf8') > MAX_VALUE_BYTES) {
      throw platformError('validation', '设置内容过大，请缩小图片或减少自定义背景')
    }
    // `updateTime` 写**文本**而不是 `new Date()`：`pg` 会按 UTC 序列化 `Date`，
    // 在 `+08:00` 的机器上落库会差 8 小时（`entity-model/write.ts` 的纪律）。
    // 格式与既有行一致（`CURRENT_TIMESTAMP` 在两种方言上的默认输出都是这个形状）。
    await repoOf(this.db.manager(), PREFERENCE_ENTITY).upsert(
      [{
        userId,
        application: normalizedApplication,
        value: serialized,
        updateTime: currentTimestamp(),
      }],
      ['userId', 'application'],
    )
    return true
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

/**
 * `yyyy-MM-dd HH:mm:ss`（服务器本地时区）。
 *
 * 与其它写侧（`role-write.ts` / `dept-tree-write.ts`）用同一个形状：
 * 两种方言都能接受这个文本（sql.js 存 TEXT、PostgreSQL 隐式转换成 `timestamp`），
 * 而 `Date` 会经过驱动时区解释。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    + ` ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

