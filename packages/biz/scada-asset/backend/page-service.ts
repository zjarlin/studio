/**
 * 发布页的读取语义。
 *
 * 与 Kotlin `ScadaPageStore` 的读侧逐条对齐，三处最容易在迁移中丢掉的判据都写在
 * 下面：全局版本回退的**范围**、权限判据的**三种码**、图元补齐的**触发条件**。
 *
 * 写侧（`publish` / `rollback`）与资产库（回收站、变更历史、点表、流程执行）仍是
 * Kotlin 独占 —— 它们与本轮目标（首页能打开）无关，而在这个包里塞半套写侧
 * 会让「发布不可变 + 聚合锁」这条最重要的不变量看起来已经实现了。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type CallContext, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import {
  GLOBAL_PAGE_CODES,
  PAGE_CODE_PATTERN,
  type ScadaAssetView,
  type ScadaPageRelease,
  type ScadaPageResolution,
  type ScadaPageSummary,
  type ScadaPageTarget,
} from '../shared/index.ts'
import { ScadaPageRepository } from './page-repository.ts'

/** 工程级权限码：能进工程就等于能看所有发布页。 */
const ENGINEERING_PERMISSION = 'scada:engineering:access'
/** 通配权限码。 */
const WILDCARD_PERMISSION = '*:*'

/**
 * 发布页读取服务。
 *
 * 权限只有三道，与 Kotlin `ScadaPageStore.canRead()` 逐字一致：
 * `*:*`、`scada:engineering:access`、`scada:page:<code>:view`。
 * 少一道的实际后果不是「多看到一个页面」，而是普通账号点进首页就 403 ——
 * 首页需要的正是 `scada:page:home_overview:view`。
 *
 * ## 由容器装配
 *
 * `@Single()` + `@inject(ScadaPageRepository)`：路由层从容器取**同一个**实例，
 * 宿主不再手工 `new ScadaPageService(new ScadaPageRepository(options.db))`。
 * 仓库那一层已经 `@inject(GRM_DB)` 拿到 ts-grm 连接，所以宿主不需要知道本包
 * 收窄了哪几个端口 —— 这正是「宿主是薄装配层」的判据。
 */
@Single()
export class ScadaPageService {
  constructor(@inject(ScadaPageRepository) private readonly repository: ScadaPageRepository) {}

  /**
   * 读一个发布页的完整快照。
   *
   * 两条分支的差别只在**能不能回退到全局版本**：`home_overview` / `profile`
   * 随应用交付（`tenant_id = 0`），租户没发布过时用默认版本；其余页面严格按租户
   * 隔离，回退等于让一个租户读到另一个租户的内容。
   */
  async read(context: CallContext, code: string): Promise<ScadaPageRelease> {
    // 顺序逐字对齐 Kotlin `authorizeRead()`：标识形状 → 租户 → 权限。
    // 换成「先租户后形状」的实际后果是「非法标识 + 无租户头」从 400 变成 403，
    // 而前端按 400 提示「页面标识非法」、按 403 提示「没有权限」—— 会指错方向。
    assertPageCode(code)
    const tenantId = requireTenant(context, '页面需要租户上下文')
    if (!canRead(context, code)) {
      throw platformError('authorization', '没有此页面的访问权限')
    }
    const release = GLOBAL_PAGE_CODES.includes(code)
      ? await this.repository.latestGlobalRelease(tenantId, code)
      : await this.repository.latestRelease(tenantId, code)
    if (release === null) {
      throw platformError('notFound', '页面尚未发布或版本不存在')
    }
    return this.enrich(release)
  }

  /** 发布历史摘要。写权限的语义与 Kotlin 一致：只有工程角色能看版本选择器。 */
  async history(context: CallContext, code: string): Promise<ScadaPageSummary[]> {
    // Kotlin `history()` 是 `assets.authorize(write = true)` 之后才 `validateCode`，
    // 也就是「没工程权限」先于「标识非法」。反过来会让普通账号探测页面标识的合法性。
    const tenantId = requireTenant(context, '页面需要租户上下文')
    requireEngineering(context, '需要工程权限')
    assertPageCode(code)
    return this.repository.history(tenantId, code)
  }

  /**
   * 按标识解析唯一可打开的发布页。
   *
   * 匹配范围是「入口图纸标识」或「图纸里引用的某个资产 id」，只取每页的**当前有效
   * 版本**：历史版不能成为跳转目标，否则画布上点一下会跳进一个已被回滚的页面。
   *
   * `UNAVAILABLE` 同时覆盖「不存在」「无权限」「没有匹配」三种原因 ——
   * Kotlin 这么做是为了不泄漏未授权页面的存在性，这里保持同一口径。
   *
   * ## 为什么先按 `screen_code` 匹配、只对没命中的补读快照
   *
   * `screen_code` 是**列**，按它匹配不用读 `payload`；而「图纸引用了这个资产 id」
   * 只存在于 `payload.assets[].id` 里。Kotlin 把后一半写成 SQL 里的 `json_each` /
   * `jsonb_array_elements` 两个方言分支，本包**不复制**那条分支：本机只实测过
   * sql.js，PostgreSQL 那一条写出来是没法在这里验证的代码（它不在迁移里，也没有
   * 可连的 PG 实例）。所以分工是「列能判的用列判，判不了的再取一次快照」——
   * 一条代码路径，两种方言上行为逐字相同。
   *
   * 补读用的是 `currentReleases` 已经定下的那个 `revision`，不是「最新」：
   * 两次查询之间有人发布时，按最新再查一次会让候选集与摘要对不上。
   */
  async resolve(context: CallContext, screen: string): Promise<ScadaPageResolution> {
    // 与 Kotlin 同序：先判标识形状，再要租户与权限。
    if (screen.length === 0 || screen.length > 160) {
      throw platformError('validation', '目标图纸标识应为 1 到 160 个字符')
    }
    const tenantId = requireTenant(context, '页面需要租户上下文')
    const candidates: ScadaPageTarget[] = []
    for (const page of await this.repository.currentReleases(tenantId)) {
      // 权限与匹配都是纯谓词，`AND` 可交换，顺序不影响结果集；与 Kotlin 同序只为
      // 让「候选集为什么少了一个」在源码里一眼可读。
      if (!canRead(context, page.summary.code)) continue
      if (page.summary.screenCode === screen) {
        candidates.push(targetOf(page.summary))
        continue
      }
      const release = await this.repository.releaseAt(
        page.tenantId,
        page.summary.code,
        page.summary.revision,
      )
      if (release !== null && matchesEntryAsset(release, screen)) {
        candidates.push(targetOf(page.summary))
      }
    }
    if (candidates.length === 0) {
      return { status: 'UNAVAILABLE' }
    }
    if (candidates.length > 1) {
      return { status: 'AMBIGUOUS' }
    }
    return { status: 'RESOLVED', target: candidates[0]! }
  }

  /**
   * 按图纸引用补齐缺失的图元定义。
   *
   * 历史背景（Kotlin `enrichRelease` 的注释）：内置图元曾经写在前端代码里，已发布的
   * 快照只带了项目图元（`custom_*`）。图元改由迁移种入库之后，这些历史快照仍然
   * 必须能画出来 —— 所以读取时按图纸引用 `code` 从库里补，**不重写已存 payload**：
   * 发布是不可变的追溯链，改写历史等于让「回滚到第 N 版」失效。
   *
   * 只补缺失项；快照里已有的定义（包括 `symbolSnapshot` 内联的固定版本）一律原样保留。
   *
   * 补齐之后要**再量一次体积**：Kotlin `enrichRelease()` 是在拼好新快照之后
   * `mapper.writeValueAsString(enriched).toByteArray(UTF_8).size > 16 MiB` 才抛
   * `页面及其依赖超过 16 MiB，请拆分页面或图元`。这一步只能放在「真的补了东西」
   * 的分支里 —— 快照原本就超限时读侧也要能读出来（超限是**发布**侧拦的），
   * 挪到前面会让一页已经发布成功的内容从此打不开。
   *
   * 边界差几个字节是接受的：Kotlin 那边量的是 Jackson 序列化（键序按声明），
   * 这里量的是 `JSON.stringify`（键序按插入序）。16 MiB 这个量级上，
   * 字段顺序带来的差值远小于「一条业务规则该有的精度」，而要让两边逐字节相等
   * 就得在这里复刻一份 Jackson 的写出顺序 —— 那是把一个判据变成一个方言。
   */
  private async enrich(release: ScadaPageRelease): Promise<ScadaPageRelease> {
    const screens = release.assets.filter((asset) => asset.kind === 'SCREEN')
    if (screens.length === 0) {
      return release
    }
    const present = new Set(
      release.assets.filter((asset) => asset.kind === 'SYMBOL').map((asset) => asset.code),
    )
    const referenced = new Set<string>()
    for (const screen of screens) {
      for (const code of drawingSymbols(screen.content)) {
        referenced.add(code)
      }
    }
    const missing = [...referenced].filter((code) => !present.has(code))
    if (missing.length === 0) {
      return release
    }
    const added = await this.repository.symbols(missing)
    if (added.length === 0) {
      return release
    }
    const enriched: ScadaPageRelease = { ...release, assets: [...release.assets, ...added] }
    assertPageSize(enriched)
    return enriched
  }
}

/**
 * 页面体积上限：16 MiB（Kotlin `ScadaPageStore` 的同一个常量与同一句文案）。
 *
 * 量的是 **UTF-8 字节**而不是 `String.length`：中文图元名一个字占三字节，
 * 按字符数量会漏掉三倍的体积。`TextEncoder` 在 Bun 与浏览器里都在，
 * 不用 `Buffer` —— 这个包的后端半边会打进浏览器产物（前后端不分离形态）。
 */
const PAGE_SIZE_LIMIT = 16 * 1024 * 1024
const utf8 = new TextEncoder()

function assertPageSize(release: ScadaPageRelease): void {
  if (utf8.encode(JSON.stringify(release)).length > PAGE_SIZE_LIMIT) {
    throw platformError('validation', '页面及其依赖超过 16 MiB，请拆分页面或图元')
  }
}

/**
 * 图纸里**按 code 引用、且没有内联快照**的图元。
 *
 * `symbolSnapshot` 非空的节点自带固定版本定义，不该被库里更新的一版顶掉 ——
 * 那是「发布时定版」的语义，与「补齐历史快照」是两件事。
 */
export function drawingSymbols(content: Record<string, unknown>): string[] {
  const drawing = content.scadaDrawing
  if (drawing === null || typeof drawing !== 'object' || Array.isArray(drawing)) {
    return []
  }
  const nodes = (drawing as Record<string, unknown>).nodes
  if (!Array.isArray(nodes)) {
    return []
  }
  const codes: string[] = []
  for (const node of nodes) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) continue
    const value = node as Record<string, unknown>
    if (value.symbolSnapshot !== null && value.symbolSnapshot !== undefined) continue
    if (typeof value.symbol === 'string' && value.symbol.length > 0) {
      codes.push(value.symbol)
    }
  }
  return codes
}

/** 页面标识的合法形状；Kotlin `validateCode` 的文案逐字保留。 */
function assertPageCode(code: string): void {
  if (!PAGE_CODE_PATTERN.test(code)) {
    throw platformError(
      'validation',
      '页面标识以小写字母开头，仅含小写字母、数字、下划线或短横线，最多 64 位',
    )
  }
}

function canRead(context: CallContext, code: string): boolean {
  const permissions = permissionsOf(context)
  return permissions.includes(WILDCARD_PERMISSION)
    || permissions.includes(ENGINEERING_PERMISSION)
    || permissions.includes(`scada:page:${code}:view`)
}

/**
 * 权限码集合；**没有主体是 403，不是「空权限」**。
 *
 * Kotlin 每一处都写 `context.current.principal?.permissions ?: throw AuthorizationException()`，
 * 也就是「没登录主体 → 403 没有该操作权限」。用 `?? []` 把它变成「一个权限都没有」，
 * 症状是同一个请求从 403 变成 `resolve` 的 `UNAVAILABLE` 或 `read` 的
 * 「没有此页面的访问权限」—— 状态码一样、文案不同，但更重要的是
 * `UNAVAILABLE` 会把「会话坏了」伪装成「这个页面不存在」。
 */
function permissionsOf(context: CallContext): readonly string[] {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authorization')
  }
  return principal.permissions
}

/**
 * 写侧权限：只有通配码与工程码。
 *
 * 与读侧**不是**同一套 —— 没有 `scada:page:<code>:view`。Kotlin 的
 * `authorize(write = true)` 也是这么分的：能看一个页面不等于能发它的新版本。
 */
function requireEngineering(context: CallContext, message: string): void {
  const permissions = permissionsOf(context)
  if (!permissions.includes(WILDCARD_PERMISSION) && !permissions.includes(ENGINEERING_PERMISSION)) {
    throw platformError('authorization', message)
  }
}

/** 租户上下文：`visitTenantId` 优先，缺了就是 403（Kotlin 同一句文案）。 */
function requireTenant(context: CallContext, message: string): number {
  const tenantId = visitTenantIdOf(context)
  if (tenantId === null) {
    throw platformError('authorization', message)
  }
  return tenantId
}

/**
 * 第二支匹配：图纸引用了这个 id。
 *
 * 三个条件都要（照抄 Kotlin 那条 SQL 的 `WHERE`）：快照里必须存在一个
 * `kind='SCREEN'` 资产、它的 `code` 等于发布行的 `screen_code`（即它是**入口**图纸，
 * 不是随便一张被引用的画面）、且它的 `id` 等于被点的标识。只比 `id` 会让
 * 「某个图元的 id 恰好等于另一个页面的跳转键」也命中 —— 那是一次错误的跳转。
 */
function matchesEntryAsset(release: ScadaPageRelease, screen: string): boolean {
  const entry = release.assets.find(
    (asset) => asset.kind === 'SCREEN' && asset.code === release.screenCode,
  )
  return entry !== undefined && entry.id === screen
}

function targetOf(summary: ScadaPageSummary): ScadaPageTarget {
  return {
    code: summary.code,
    name: summary.name,
    revision: summary.revision,
    screenCode: summary.screenCode,
  }
}

/** 供用例与宿主确认「哪些页面能回退全局版本」只在这一处定义。 */
export { GLOBAL_PAGE_CODES }
