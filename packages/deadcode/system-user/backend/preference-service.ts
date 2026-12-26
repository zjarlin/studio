import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { bindId } from '@zjarlin/entity-model/backend'
import { nowUtcText } from '@zjarlin/date-kit/shared'

// 设置里可以带 1 MB 的 logo 或背景图，base64 后膨胀到约 4 MB；再留出 JSON 字段开销。
const MAX_VALUE_BYTES = 4 * 1024 * 1024

/**
 * 匿名（未登录）用户共用的默认用户编号。
 *
 * 未登录时没有令牌可辨认个人，但「默认用户大家都是一样的」要求网络上的匿名访问
 * 共享同一份服务端偏好：任意电脑、任意浏览器都读到同一份默认值，改一处大家跟着变。
 * 用数值字符串 `'0'` 而不是空串，是为了和真实用户编号（从 1 起）区分，并且
 * PG `BIGINT` / SQLite `INTEGER` 两边都是合法值。
 */
const ANONYMOUS_USER_ID = '0'

/**
 * `system_user_preference` 的模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。
 *
 * 这张表是**复合主键** `(user_id, application)`，建不出 ts-grm 模型
 * （`model()` 只收一个 `idKey`），所以读写都走**按描述符**的端口
 * （`db.selects()` / `db.upserts()`）—— 它们只读描述符，不要求模型存在。
 */
const PREFERENCE_MODEL = 'SystemUserPreference'

/** 一行偏好的主键：复合键 `(user_id, application)`。 */
interface PreferenceKey {
    readonly userId: string
    readonly application: string
}
/**
 * 本服务需要的连接面。
 *
 * 收窄到两项：读偏好（`selects`）与覆盖写（`upserts`）。清单是枚举的，所以
 * `Db` 上多一个入口时这里不会自动获得它 —— 偏好服务不该有 `writes()` 的刀。
 *
 * 事务内的版本（`selectsIn` / `upsertsIn`）**不需要**：偏好是「一次读一行、
 * 一次写一行」的独立操作，没有跨语句的不变式要守。
 */
export type UserPreferenceDbConnection = Pick<Db, 'selects' | 'upserts'>

/**
 * 用户偏好的领域服务。
 *
 * 这里只处理「按 userId + application 读写一份 JSON 对象」；请求路径、信封、
 * 参数解析都在宿主 HTTP 适配层。业务插件通过 `ctx.system.preferences` 使用它，
 * 不直接依赖 `system_user_preference` 表，也不接受客户端传入 userId。
 *
 * 未登录（`context.principal` 为空）落到匿名共享用户 `'0'`；登录用户按自身
 * `userId` 隔离。存在主体但 `userId` 为空/空白属于身份异常，直接抛鉴权错误，
 * **绝不**回落到共享键，否则异常身份会读写到所有匿名用户的默认设置。
 *
 * ## 为什么读写都走按描述符的端口
 *
 * 迁移前这里是 TypeORM 的 `repo.upsert([…], ['userId','application'])` ——
 * 那条路径要模型元数据，而这张表是复合主键，`modelOfDescriptor()` 显式拒绝它
 * （`tgm-ext/backend/model.ts` 的文件头）。所以换成
 * `db.upserts('SystemUserPreference').values({…}, ['userId','application'])`：
 * 语义逐条相同（冲突时覆盖提交过的列、冲突列自身不进 SET），但只读描述符。
 *
 * 读侧同理：`selects('SystemUserPreference', ['userId','application','value'])`
 * 投影 `bigint` 的 `user_id` 会自动 `cast(… as text)`（见 `tgm-ext/backend/select.ts`），
 * 所以金库里 19 位的用户编号回来是精确十进制字符串。
 *
 * ## 为什么构造函数改成容器装配
 *
 * `@Single()` + `@inject(GRM_DB)`：宿主在 `assembly.ts` 里
 * `root.di.bindInstance(GRM_DB, db)` 之后，`root.di.get(UserPreferenceService)`
 * 拿到的就是容器里那条已经 `await ready()` 过的 `Db`。手工 `new` 拼装会绕开它
 * （也是迁移前 `installSystemService` 里 `new UserPreferenceService(db)` 的问题：
 * 那个 `db` 是 `platform-db` 的 TypeORM 连接，不是 ts-grm 的 `Db`）。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const USER_PREFERENCE_SERVICE: ServiceToken<UserPreferenceService> =
  Symbol.for('zjarlin.system-user.preference') as ServiceToken<UserPreferenceService>

@Single(USER_PREFERENCE_SERVICE)
export class UserPreferenceService {
    constructor(@inject(GRM_DB) private readonly db: UserPreferenceDbConnection) { }

    /** 读取偏好；没有记录时返回 null，由前端回落到本地缓存与默认值。 */
    async load(context: HttpContext, application: string): Promise<Record<string, unknown> | null> {
        const key: PreferenceKey = {
            userId: userIdOf(context),
            application: normalizeApplication(application),
        }
        // 两张等值条件（复合主键全给）：`selects().where()` 生成
        // `where user_id = $1 and application = $2`，行序自由但这里只取第一行。
        const rows = await this.db
            .selects<{ readonly value: unknown }>(
                PREFERENCE_MODEL,
                ['userId', 'application', 'value'],
            )
            .where({ userId: key.userId, application: key.application })
        const raw = rows[0]?.value
        if (typeof raw !== 'string' || raw.trim().length === 0) {
            return null
        }
        return parsePreferenceValue(raw)
    }

    /** 保存偏好：整行覆盖。应用标识与 JSON 对象形状在落库前统一校验。 */
    async save(
        context: HttpContext,
        application: string,
        value: Record<string, unknown>,
    ): Promise<boolean> {
        const userId = userIdOf(context)
        const normalizedApplication = normalizeApplication(application)
        const serialized = JSON.stringify(value)
        if (Buffer.byteLength(serialized, 'utf8') > MAX_VALUE_BYTES) {
            throw platformError('validation', '设置内容过大，请缩小图片或减少自定义背景')
        }
        // `updateTime` 写**文本**而不是 `new Date()`：`pg` 会按 UTC 序列化 `Date`，
        // 在 `+08:00` 的机器上落库会差 8 小时（`entity-model/write.ts` 的纪律）。
        // 格式与既有行一致（`CURRENT_TIMESTAMP` 在两种方言上的默认输出都是这个形状）。
        //
        // 冲突目标显式给 `['userId','application']` 而不是让端口从主键推断：
        // 「这次按哪个唯一键判定冲突」是调用方的语义（`tgm-ext/backend/upsert.ts` 文件头）。
        await this.db.upserts(PREFERENCE_MODEL).values(
            {
                userId,
                application: normalizedApplication,
                value: serialized,
                updateTime: nowUtcText(),
            },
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

/** 解析调用方的主体为偏好行的 `user_id`：匿名共享 `'0'`，登录用户按 userId 隔离。 */
function userIdOf(context: HttpContext): string {
    const principal = context.principal
    if (principal === undefined || principal === null) {
        return ANONYMOUS_USER_ID
    }
    const userId = bindId(principal.userId)?.trim() ?? ''
    if (userId.length === 0) {
        throw platformError('authentication', '当前登录身份缺少用户编号')
    }
    return userId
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
