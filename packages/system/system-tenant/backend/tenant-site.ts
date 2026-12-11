/**
 * `GET /system/tenant/get-by-website` —— 登录页按域名找租户。
 *
 * 对应 Kotlin `TenantSiteResolverImpl.resolve(website)`（`TenantSiteResolver.kt`）。
 * 这条端点是**匿名**的（`allowAnonymous`），所以输入校验与输出形状都直接面向
 * 未登录用户，不能依赖任何主体上下文。
 *
 * ## 归一 + 校验的顺序有讲究
 *
 * Kotlin 先 `trim().lowercase().removeSuffix(".")`，**再**判断空与非法字符：
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | `PROBE.Example.Test.` | 归一成 `probe.example.test`，命中 |
 * | `  probe.example.test  ` | trim 后命中 |
 * | `.` | 归一成空串 → 400 `请求参数 website 不能为空` |
 * | （空） | 400 `请求参数 website 不能为空` |
 * | `a/b` / `a?b` / `a#b` | 400 `请求参数 website 格式错误`（`FORBIDDEN_WEBSITE_CHARACTERS`） |
 * | 含空白 / 控制字符 | 400 `请求参数 website 格式错误` |
 * | 长度 > 512 | 400 `请求参数 website 格式错误` |
 *
 * **先归一后判空**是实测出来的：`?website=.` 与 `?website=` 报同一句话，说明
 * `removeSuffix` 在空判之前；把顺序写反会让 `.` 报「格式错误」。
 *
 * ## 匹配不走 `jsonb_array_elements_text`
 *
 * Kotlin 那边是一段 `exists (select 1 from jsonb_array_elements_text(...) …)` 的
 * 原生 SQL（`tenantWebsiteMatchSql(jdbcUrl)` 还按方言分了 PG 与 SQLite 两支）。
 * TS 侧不复制它：
 *
 * 1. 那段 SQL 的语义是「任一元素的 `lower(rtrim(trim(value), '.'))` 等于归一值」，
 *    只能靠 `lower/trim` 表达；而 **`websites` 里的元素在库里已经是干净的域名**
 *    （前端保存时校验过），归一比较在 TS 里做更直接，也不必为方言写两份。
 * 2. 它把「方言判定」带进了业务：`jdbcUrl.startsWith("jdbc:sqlite:")` 是基础设施
 *    细节，业务服务不该知道。TS 侧只读 `status` / `expire_time` / `websites`
 *    三列，然后解 JSON 做归一比较。
 *
 * 代价是「先取出全部候选再过滤」，而候选集是**启用的、未过期的租户**（生产上
 * 是租户数量级，不是用户数量级）。这条代价被显式记账，不是没看到：真要优化时
 * 应该在 `system_tenant` 上建 `websites` 的 GIN 索引 + 用 jsonb 表达式查询，
 * 而不是把方言分支塞回业务服务。
 *
 * ## 冲突判据
 *
 * 命中 **> 1 行**时 Kotlin 抛 `BusinessException(409, "站点绑定存在冲突")`：
 * HTTP 恒 200、`body.code` 是 409。这不是 404，也不该「取第一个」—— 同一个域名
 * 绑到两个租户是配置事故，静默选一个会让用户登进别人的租户。
 */
import { dsl } from '@ts-grm/core'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { TenantSiteSummary } from '../shared/index.ts'

/** `TenantConstants.ENABLED_STATUS`。 */
const ENABLED_STATUS = 1

/** `TenantConstants.FORBIDDEN_WEBSITE_CHARACTERS`。 */
const FORBIDDEN_WEBSITE_CHARACTERS = '/?#'

/** `TenantConstants.MAX_WEBSITE_LENGTH`。 */
const MAX_WEBSITE_LENGTH = 512

/** `TenantConstants.MAX_MATCH_COUNT`：取两行就够判「有没有冲突」。 */
const MAX_MATCH_COUNT = 2

/** `TenantConstants.TENANT_SITE_CONFLICT`。 */
const TENANT_SITE_CONFLICT = 409

/**
 * 本服务只需要读取能力的这一项（与 `TenantDbConnection` 同一收窄理由）。
 *
 * 比租户读侧更窄：这条端点**不看字典**（只回 `id` / `name`），所以连
 * `commonStatusLabels` 那一步都没有。
 */
export type TenantSiteDbConnection = Pick<Db, 'queries'>

/** 模型名（`db.queries()` 的口径，不是表名）。 */
const TENANT_MODEL = 'SystemTenant'

/**
 * 候选行的投影：三列。
 *
 * `id` 由描述符自动 `cast(… as text)`（`bigint`），**不要**在这里手写 —— 那会
 * 与端口里那一份成为两套口径。
 */
const TENANT_SITE_PROPERTIES: readonly string[] = ['id', 'name', 'websites']

/**
 * 站点解析。
 *
 * 两条 SELECT 的写法：
 *
 * - 第一条拿**候选行**：`status = 1 AND (expire_time IS NULL OR expire_time >= now)`。
 *   时间比较交回数据库（`expire_time` 在两种方言里都是时间类型，TS 侧拿字符串比
 *   会在 sql.js 的 TEXT 与 PG 的 timestamp 之间分叉）。
 * - 归一比较在 TS 里做（理由见文件头）。候选里 `websites` 是 `null` 的直接跳过。
 */
@Single()
export class TenantSiteService {
  constructor(@inject(GRM_DB) private readonly db: TenantSiteDbConnection) {}

  /**
   * 按站点标识解析可登录租户。
   *
   * 返回 `null` 表示「没有匹配」—— 调用方回 `data: null`（HTTP 200）。
   * 匹配多行时抛 409 业务错误。
   *
   * 两条判据拆成「结构化的一列 + 一个显式谓词」：`status` 是等值（走
   * `FieldFilter`），有效期那句要 `CURRENT_TIMESTAMP`（**由数据库给时间**，
   * 不由 TS 传 —— 传字符串在 sql.js 的 TEXT 与 PG 的 timestamp 之间会分叉，
   * 那是两个时钟，不是两个格式）。后者交给 `where` 构造器，
   * `dsl.native.str` 拼出的片段是**原生 SQL**而不是绑参。
   */
  async resolve(website: string): Promise<TenantSiteSummary | null> {
    const normalized = normalizeTenantWebsite(website)
    const candidates = await this.db
      .queries<{ readonly id: unknown; readonly name: unknown; readonly websites: unknown }>(
        TENANT_MODEL,
        TENANT_SITE_PROPERTIES,
      )
      .range({
        filters: [{ kind: 'equals', property: 'status', value: ENABLED_STATUS }],
        // `expire_time IS NULL` 表示永久有效；比较用数据库的 `now`。
        where: (table) => {
          const column = table.expireTime as {
            isNull(): unknown
            gte(value: unknown): unknown
          }
          return dsl.or(
            column.isNull() as never,
            column.gte(dsl.native.str`CURRENT_TIMESTAMP`) as never,
          ) as never
        },
        orders: [{ property: 'id', direction: 'asc' }],
        limit: MAX_MATCH_COUNT,
      })
    const matches = candidates.filter((row) => websiteMatches(row.websites, normalized))
    if (matches.length > 1) {
      throw businessError(TENANT_SITE_CONFLICT, '站点绑定存在冲突')
    }
    const [match] = matches
    return match === undefined ? null : { id: String(match.id), name: String(match.name) }
  }
}

/**
 * 站点标识归一（`normalizeTenantWebsite`）。
 *
 * **顺序照抄 Kotlin**：trim → lowercase → 去掉**一个**尾部 `.` → 判空 → 判非法。
 *
 * `removeSuffix(".")` 只去一个：`a..` 会变成 `a.`，那个尾部点留在结果里、
 * 于是它与库里的 `a.` 匹配（而 `a..` 不会匹配 `a`）。这是既有行为，不「顺手修好」——
 * 修好等于让 `a..` 命中 `a`，把用户的配置笔误变成「登进了对的租户」。
 *
 * 大写用小写化而不是 `toLowerCase()`（locale 敏感）：Kotlin 侧是
 * `lowercase(Locale.ROOT)`，实测 `PROBE.Example.Test.` 命中 `probe.example.test`。
 * 用 `toLocaleLowerCase()` 会在土耳其语环境把 `I` 变成 `ı`，那是真实存在的分叉。
 */
export function normalizeTenantWebsite(website: string): string {
  const trimmed = website.trim().toLowerCase()
  const normalized = trimmed.endsWith('.') ? trimmed.slice(0, -1) : trimmed
  if (normalized.length === 0) {
    throw validationError('请求参数 website 不能为空')
  }
  // `\s` 覆盖 Java 的 `Character.isWhitespace` 的常见集合；控制字符单独判（`\p{Cc}`）。
  if (normalized.length > MAX_WEBSITE_LENGTH
    || /\s/u.test(normalized)
    || /\p{Cc}/u.test(normalized)
    || [...normalized].some((character) => FORBIDDEN_WEBSITE_CHARACTERS.includes(character))) {
    throw validationError('请求参数 website 格式错误')
  }
  return normalized
}

/**
 * 一行 `websites` 的原文是否包含归一后的站点。
 *
 * 每个元素都做**同一套**归一（`lower(rtrim(trim(value), '.'))`）：库里可能存着
 * `PROBE.Example.Test.`（人工改过），Kotlin 的 SQL 也做归一，所以这是既有语义
 * 而不是「顺手宽容」。注意 SQL 那边的 `rtrim(..., '.')` 去掉**全部**尾部点，
 * 而入口归一 `removeSuffix(".")` 只去一个 —— 两处不对称是 Kotlin 的现状，
 * 照抄：入口 `a..` → `a.`，库里的 `a..` → `a`，于是不匹配。
 */
function websiteMatches(websites: unknown, normalized: string): boolean {
  const elements = parseWebsites(websites)
  if (elements === undefined) {
    return false
  }
  return elements.some((element) => siteKeyOf(element) === normalized)
}

/** 库里的单个站点元素 → 比较用的 key（`lower(rtrim(trim(value), '.'))`）。 */
function siteKeyOf(value: unknown): string {
  return String(value).trim().toLowerCase().replace(/\.+$/, '')
}

/** `websites` 列 → 元素数组；`null` / 坏 JSON / 非数组都当「没有站点」。 */
function parseWebsites(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) {
    return value
  }
  if (typeof value !== 'string') {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * 参数校验错误（HTTP 恒 200、`body.code = 400`）。
 *
 * 走 `platform-http` 的 `platformError`：错误信封只有适配器一份实现，
 * 不要在这里自己拼 `{ code, msg, data }`。
 */
function validationError(message: string): never {
  throw platformError('validation', message)
}
