/**
 * 发布页的读写语义。
 *
 * 与 Kotlin `ScadaPageStore` 逐条对齐。读侧三处最容易在迁移中丢掉的判据写在
 * 下面：全局版本回退的**范围**、权限判据的**三种码**、图元补齐的**触发条件**。
 *
 * 写侧（`publish` / `rollback`）守的是另一件事 —— **发布不可变**。它不是一个
 * `INSERT`，而是五条互相依赖的判据：
 *
 * | 判据 | 少了它会怎样 |
 * | --- | --- |
 * | `iot.scada:<tenant>` 与图纸保存**共用**的聚合锁 | 快照混进另一个修订的图库内容 |
 * | `expectedStateRevision`（聚合修订） | 有人刚改了位号，你发布的页面仍然画得出旧量程 |
 * | `expectedRevision`（本页最新发布号） | 两个人同时发布，第二个人静默覆盖第一个 |
 * | `revision = max + 1` 由**库**定 | 两条并发发布拿到同一个版本号，主键冲突变 500 |
 * | 16 MiB 体积上限 | 一次发布把几十 MB 塞进前端首屏 |
 *
 * 回滚也走同一条路：它**不是**删版本，而是拿旧 payload 再发一版（`revision + 1`），
 * 于是追溯链始终是一条单向递增的序列，「回到第 N 版」本身也是一次发布。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import {
  platformError,
  type HttpContext,
  userIdOf,
  visitTenantIdOf,
} from '@zjarlin/platform-http/shared'
import {
  GLOBAL_PAGE_CODES,
  PAGE_CODE_PATTERN,
  type ScadaAssetState,
  type ScadaAssetView,
  type ScadaPagePublish,
  type ScadaPageRelease,
  type ScadaPageResolution,
  type ScadaPageRollback,
  type ScadaPageSummary,
  type ScadaPageTarget,
} from '../shared/index.ts'
import { drawingSymbols, drawingVariables } from './asset-references.ts'
import { ScadaAssetService } from './asset-service.ts'
import { validateDrawingReferences } from './asset-validation.ts'
import { ScadaPageRepository, type PageSession } from './page-repository.ts'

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
  /**
   * 两个依赖，`assets` 那一个是为了**写侧**。
   *
   * 读侧只碰发布表，一个仓库就够；写侧要 `readState()`（聚合修订 + 图库快照）与
   * 那把 `iot.scada:<tenant>` 聚合锁 —— 它在 `ScadaAssetService` 里，而且必须与
   * 图纸保存用的是**同一个**会话（见 `ScadaAssetService.transact()`）。
   *
   * 依赖方向是单向的（`ScadaAssetService` 不认识 `ScadaPageService`），所以容器
   * 里不会成环。
   */
  constructor(
    @inject(ScadaPageRepository) private readonly repository: ScadaPageRepository,
    @inject(ScadaAssetService) private readonly assets: ScadaAssetService,
  ) {}

  /**
   * 读一个发布页的完整快照。
   *
   * 两条分支的差别只在**能不能回退到全局版本**：`home_overview` / `profile`
   * 随应用交付（`tenant_id = 0`），租户没发布过时用默认版本；其余页面严格按租户
   * 隔离，回退等于让一个租户读到另一个租户的内容。
   */
  async read(context: HttpContext, code: string): Promise<ScadaPageRelease> {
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
  async history(context: HttpContext, code: string): Promise<ScadaPageSummary[]> {
    // Kotlin `history()` 是 `assets.authorize(write = true)` 之后才 `validateCode`，
    // 也就是「没工程权限」先于「标识非法」。反过来会让普通账号探测页面标识的合法性。
    const tenantId = requireTenant(context, '页面需要租户上下文')
    requireEngineering(context, '需要工程权限')
    assertPageCode(code)
    return this.repository.history(tenantId, code)
  }

  /**
   * 发布一个新版本（`POST /pages`；Kotlin `ScadaPageStore.publish()`）。
   *
   * 七步，次序即语义：
   *
   * | 步 | 做什么 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `authorize(write = true)`：要租户 + 工程码 | Kotlin 同一句，且**先于**标识校验 |
   * | 2 | `validateCode(input.code)` | 非法标识不该走一趟事务 |
   * | 3 | 名称非空白且 ≤ 100 | 同上；两句都在锁外面，失败时一行都不写 |
   * | 4 | 事务：`lockAggregate("iot.scada:<tenant>")` | **与图纸保存同一把锁**，快照不可混入另一修订 |
   * | 5 | `readState()` → 比 `expectedStateRevision` | 资产库变了就 409，先重载再发 |
   * | 6 | `nextRevision()` → 比 `expectedRevision`、`+1` | 本页已有人发过新版本就 409 |
   * | 7 | `pageAssets()` → 组装 → `assertPageSize()` → `append()` | 体积在**写之前**判，超限不留半行 |
   *
   * 名称落库的是 `input.name.trim()`（校验用未 trim 的原值判 blank 与长度）：
   * Kotlin 的 `ScadaPageRelease(… input.name.trim() …)` 就是这一句。空格不计入
   * 长度上限，所以 `"  x  "` 能过校验、落库是 `"x"`。
   *
   * 两条修订刻意**不合并**：同一份资产可以有多个页面，「资产变了」与「这个页面变了」
   * 是两条独立线索。合并会让人发了别的页面就把你这一页也挡住。
   */
  async publish(context: HttpContext, input: ScadaPagePublish): Promise<ScadaPageRelease> {
    const tenantId = requireEngineeringTenant(context)
    assertPageCode(input.code)
    // `isBlank()` 与 Kotlin 的 `name.isBlank()` 判同一件事；100 是**原值**的长度，
    // 不是 trim 之后的 —— Kotlin 那句也是 `input.name.length > 100`。
    if (input.name.trim().length === 0 || input.name.length > 100) {
      throw platformError('validation', '页面名称应为 1 到 100 个字符')
    }
    const operatorId = userIdOf(context)
    return await this.assets.transact(async (assetSession) => {
      // 发布行与资产库**共用同一个事务会话**：锁、聚合修订、发布表三样必须在
      // 一条连接上（`ScadaPageRepository.sessionOf` 的注释）。
      const session = this.repository.sessionOf(assetSession.session)
      const state = await this.assets.publishedState(assetSession, tenantId)
      requireRevisionOf(input.expectedStateRevision, state.revision)
      const revision = await this.nextRevision(session, tenantId, input.code, input.expectedRevision)
      const release: ScadaPageRelease = {
        code: input.code,
        name: input.name.trim(),
        revision,
        screenCode: input.screenCode,
        stateRevision: state.revision,
        publishedAt: Date.now(),
        // `pageAssets()` 是异步的（它要跑 `validateDrawingReferences`，那里面有
        // 需要回表核版本的分支），所以这里 `await`；Kotlin 那边是同步的一句。
        assets: await pageAssets(state, input.screenCode),
      }
      await this.append(session, tenantId, release, operatorId)
      return release
    })
  }

  /**
   * 回滚到某一版（`POST /pages/{code}/rollback`；Kotlin `ScadaPageStore.rollback()`）。
   *
   * **回滚不是删版本，是再发一版**：新一版的 `revision` 是 `max + 1`，内容取被回滚
   * 那一版的 payload（补一次 `enrich`）。三个后果都是刻意的：
   *
   * 1. 追溯链仍然单向递增 —— 「第 3 版被谁回滚过」在 `history` 里看得见；
   * 2. 被回滚那一版的 payload **原样保留**，回滚本身可再被回滚；
   * 3. 补齐后的图元随**新**快照落库，所以历史版继续按「读时补齐」服务。
   *
   * 权限与标识校验与 `publish` 同序（`authorize(write = true)` 先于 `validateCode`），
   * 但**版本号校验在事务之前**：`input.revision` 是本请求自己的参数，与库无关，
   * 没有理由为它开一次事务。Kotlin 也是这个位置（`database.transaction` 之前）。
   */
  async rollback(
    context: HttpContext,
    code: string,
    input: ScadaPageRollback,
  ): Promise<ScadaPageRelease> {
    const tenantId = requireEngineeringTenant(context)
    assertPageCode(code)
    const sourceRevision = positiveRevisionOf(input.revision)
    const operatorId = userIdOf(context)
    return await this.assets.transact(async (assetSession) => {
      const session = this.repository.sessionOf(assetSession.session)
      const revision = await this.nextRevision(session, tenantId, code, input.expectedRevision)
      const previous = await session.releaseOf(tenantId, code, String(sourceRevision))
      if (previous === null) {
        throw platformError('notFound', '页面尚未发布或版本不存在')
      }
      const release: ScadaPageRelease = {
        // 补齐走**事务内**的图元读，不是池上那条：这一版马上要落库，读到的图元目录
        // 必须与锁内那份一致（Kotlin 的 `enrichRelease(connection, previous)` 同一个连接）。
        ...await this.enrich(previous, (codes) => session.symbolsOf(codes)),
        revision,
        publishedAt: Date.now(),
      }
      await this.append(session, tenantId, release, operatorId)
      return release
    })
  }

  /**
   * 本页面的下一版发布号（Kotlin `nextRevision()`）。
   *
   * 与 `expectedRevision` 不比直接 409：这一条挡的是「别人抢在我前面发布了」。
   * 比对发生在**拿到锁之后**，所以两个并发发布里后到的那个一定失败、而不是
   * 两个都拿到 `max + 1`。SQLite 上没有 advisory lock，靠的是单写连接串行化。
   */
  private async nextRevision(
    session: PageSession,
    tenantId: number,
    code: string,
    expected: string,
  ): Promise<string> {
    const current = await session.maxRevisionOf(tenantId, code)
    requireRevisionOf(expected, current)
    // `BigInt` 而不是 `Number`：`revision` 是 `BIGINT`，虽然发布次数远到不了 2^53，
    // 但既然读侧一律给字符串，`+1` 也走同一条精确路径 —— 混用两种表示会让
    // 「读到字符串、写了数字」这种错误在下一次比较里才暴露。
    return (BigInt(current === '' ? '0' : current) + 1n).toString()
  }

  /** 体积判据 + 落库（Kotlin `append()`）。两句必须在同一处：量的是即将写下去的那份字节。 */
  private async append(
    session: PageSession,
    tenantId: number,
    release: ScadaPageRelease,
    operatorId: number | null,
  ): Promise<void> {
    const payload = JSON.stringify(release)
    assertPageSize(payload)
    await session.appendRelease({ tenantId, release, operatorId, payload })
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
  async resolve(context: HttpContext, screen: string): Promise<ScadaPageResolution> {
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
  private async enrich(
    release: ScadaPageRelease,
    symbolsOf: (codes: readonly string[]) => Promise<ScadaAssetView[]> = (codes) => this.repository.symbols(codes),
  ): Promise<ScadaPageRelease> {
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
    const added = await symbolsOf(missing)
    if (added.length === 0) {
      return release
    }
    const enriched: ScadaPageRelease = { ...release, assets: [...release.assets, ...added] }
    assertReleaseSize(enriched)
    return enriched
  }
}

/**
 * 页面体积上限：16 MiB（Kotlin `ScadaPageStore` 的同一个常量与同一句文案）。
 *
 * 量的是 **UTF-8 字节**而不是 `String.length`：中文图元名一个字占三字节，
 * 按字符数量会漏掉三倍的体积。`TextEncoder` 在 Bun 与浏览器里都在，
 * 不用 `Buffer` —— 这个包的后端半边也要能在浏览器验收夹具里跑。
 */
const PAGE_SIZE_LIMIT = 16 * 1024 * 1024
const utf8 = new TextEncoder()

/**
 * 体积判据（Kotlin 同一句文案）。
 *
 * 收**已经序列化好的原文**而不是对象：发布那一支判的就是「马上要写下去的那份
 * 字节」，再 `stringify` 一次等于量了另一份值 —— `JSON.stringify` 对同一个对象
 * 是稳定的，但那需要读者去确认「两次调用一定相等」，而手上有原文时那是免费的。
 */
function assertPageSize(payload: string): void {
  if (utf8.encode(payload).length > PAGE_SIZE_LIMIT) {
    throw platformError('validation', '页面及其依赖超过 16 MiB，请拆分页面或图元')
  }
}

/** 对象版的同一个判据（读侧 `enrich()` 用：那里手上是拼好的快照，不是原文）。 */
function assertReleaseSize(release: ScadaPageRelease): void {
  assertPageSize(JSON.stringify(release))
}

/**
 * 一页发布快照的资产集（Kotlin `ScadaPageSnapshot.kt` 的 `pageAssets()`）。
 *
 * 四步，次序即语义：
 *
 * 1. 在**本租户快照**里找入口图纸（`kind='SCREEN' && code=screenCode`），找不到
 *    就 404「图纸不存在或不属于当前租户」—— 「不属于当前租户」写在同一句里，
 *    是为了不给「这个 code 存在吗」的探测口；
 * 2. 图纸必须带 `scadaDrawing` 对象，否则 404「图纸没有可运行的二维内容」：
 *    一条没画任何东西的 `SCREEN` 资产发布出去，前端打开就是一块白板；
 * 3. `validateDrawingReferences()` 跑完整串校验（引用、绑定、事件、装饰…）——
 *    发布是**校验的最后一道关**：保存时能过的内容，在别的资产被删之后未必还过；
 * 4. 取「入口图纸 + 按 code 引用的图元 + 按 id 引用的位号」。**只挑这三类**：
 *    设备、接口、脚本、流程都由运行态实时服务，复制进发布包只会过期。
 *
 * 返回顺序是「图纸在前，其余按 `state.assets` 的原序」—— 与 Kotlin 的
 * `listOf(screen) + state.assets.filter { … }` 逐字一致。顺序会进 `payload`
 * 的字节，于是也会进 16 MiB 判据与「同一次发布同一份字节」这件事。
 *
 * 位号按 **id** 挑、图元按 **code** 挑：图纸里位号存的是雪花 id（同一个标识可以
 * 在不同租户有不同定义），图元存的是全局唯一的 code。这两个键不能互换。
 */
async function pageAssets(state: ScadaAssetState, screenCode: string): Promise<ScadaAssetView[]> {
  const screen = state.assets.find((asset) => asset.kind === 'SCREEN' && asset.code === screenCode)
  if (screen === undefined) {
    throw platformError('notFound', '图纸不存在或不属于当前租户')
  }
  const drawing = screen.content.scadaDrawing
  if (drawing === null || typeof drawing !== 'object' || Array.isArray(drawing)) {
    throw platformError('notFound', '图纸没有可运行的二维内容')
  }
  await validateDrawingReferences(screen.content, state.assets)
  const symbols = new Set(drawingSymbols(screen.content))
  const variables = new Set(drawingVariables(screen.content))
  return [
    screen,
    ...state.assets.filter(
      (asset) => (asset.kind === 'SYMBOL' && symbols.has(asset.code))
        || (asset.kind === 'VARIABLE' && variables.has(asset.id)),
    ),
  ]
}

/**
 * 写侧的租户 + 权限（Kotlin `ScadaAssetStore.authorize(write = true)`）。
 *
 * 三句话的次序照抄，与读侧的 `requireTenant` + `requireEngineering` **不共用**：
 *
 * | 步 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | 1 | `tenant()` → 「资产需要明确的租户上下文」 | 同一句文案 |
 * | 2 | `principal ?: throw AuthorizationException()`（无文案） | 同一处置 |
 * | 3 | `*:*` 与 `scada:engineering:access` 都不在 → 「需要工程权限」 | 同一句文案 |
 *
 * 第 1 步的文案与读侧的「页面需要租户上下文」**不同**，而且这是对的：写侧走的是
 * `ScadaAssetStore.authorize()`（发布要读资产库、拿资产库的锁），读侧走的是
 * `ScadaPageStore.authorizeRead()`。统一成一句会让「发布失败」的提示指到
 * 「页面」上，而真正缺的是租户头。
 *
 * 第 2 步单独判主体、而不是用「空权限集」代替：`?? []` 会把「会话坏了」伪装成
 * 「权限不够」，两者的排查方向完全不同（与 `asset-service.authorizeWrite` 同一条）。
 */
function requireEngineeringTenant(context: HttpContext): number {
  const tenantId = requireTenant(context, '资产需要明确的租户上下文')
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authorization')
  }
  const permissions = principal.permissions
  if (
    !permissions.includes(WILDCARD_PERMISSION)
    && !permissions.includes(ENGINEERING_PERMISSION)
  ) {
    throw platformError('authorization', '需要工程权限')
  }
  return tenantId
}

/**
 * `input.revision` → 正整数（Kotlin `toLongOrNull()?.takeIf { it > 0 }`）。
 *
 * `BigInt` 而不是 `Number`：`revision` 是 `BIGINT`，虽然发布次数到不了 2^53，
 * 但一个 19 位的输入用 `Number` 读会**静默改变值**（`9007199254740993` → `…992`），
 * 于是「回滚到第 N 版」会落到另一个版本或落到「不存在」。`Number` 的错误在这里
 * 表现为 404「版本不存在」，用户看不出是精度问题。
 *
 * 三处边界与 Kotlin 的 `toLongOrNull()` 一致：前后空白不算数字（Kotlin 的
 * `toLongOrNull` **不** trim）、`"+3"` 是合法 Long、`"3.0"` 不是。
 */
function positiveRevisionOf(value: string): bigint {
  let parsed: bigint | null = null
  if (/^[+-]?\d+$/.test(value)) {
    try {
      parsed = BigInt(value)
    } catch {
      parsed = null
    }
  }
  if (parsed === null || parsed <= 0n) {
    throw platformError('validation', '发布版本无效')
  }
  return parsed
}

/**
 * 乐观锁的判据（Kotlin `requireRevision()`，409）。
 *
 * 文案逐字保留「内容或发布版本已变化，请刷新后重试」：它同时覆盖两个不同的原因
 * （资产库变了 / 本页有人发过新版），前端只按这一句提示「刷新后重试」，
 * 分成两句会让人去刷新错的东西。
 */
function requireRevisionOf(expected: string, actual: string): void {
  if (expected !== actual) {
    throw platformError('conflict', '内容或发布版本已变化，请刷新后重试')
  }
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

function canRead(context: HttpContext, code: string): boolean {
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
function permissionsOf(context: HttpContext): readonly string[] {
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
function requireEngineering(context: HttpContext, message: string): void {
  const permissions = permissionsOf(context)
  if (!permissions.includes(WILDCARD_PERMISSION) && !permissions.includes(ENGINEERING_PERMISSION)) {
    throw platformError('authorization', message)
  }
}

/** 租户上下文：`visitTenantId` 优先，缺了就是 403（Kotlin 同一句文案）。 */
function requireTenant(context: HttpContext, message: string): number {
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
