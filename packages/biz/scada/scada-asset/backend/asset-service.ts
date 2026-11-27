/**
 * 资产库的读写语义：`GET /iot/scada-asset/state` 与
 * `POST /iot/scada-asset/delete-resource`。
 *
 * 与 Kotlin `ScadaAssetStore` 的对应关系：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `state()`（`ScadaAssetStore.kt:24`） | {@link ScadaAssetService.state} |
 * | `deleteResource()`（`:840`） | {@link ScadaAssetService.deleteResource} |
 * | `archived()`（`:868`） | {@link ScadaAssetService.archived} |
 * | `changes()`（`:650`） | {@link ScadaAssetService.changes} |
 * | `version()`（`:685`） | {@link ScadaAssetService.version} |
 * | `symbols()`（`:149`） | {@link ScadaAssetService.symbols} |
 * | `authorize(write)`（`:974`） | 私有 `authorizeWrite` |
 * | `lockedState()` / `readState()` | 私有同名方法（`symbolState()` 见下，本轮未搬） |
 * | `archive()` / `recordChange()` / `advance()` | 仓库的 `archiveAsset` / `recordChange` / `advance` |
 *
 * ## 为什么这一轮只搬两条端点
 *
 * 「删除资产」是画布上唯一一条会删数据的入口（画面删除走 `PUT /drawings` 的整批
 * 替换），它 404 的直接后果是一个真实故障：在工程树里点「删除」得到
 * `请求地址不存在`。所以它先迁。
 *
 * 同一轮顺带补 `GET /state`：删除的响应体就是它，而前端删完立刻用这份新状态重绘
 * 目录树。只实现删除会让每次删除之后再多一条 404。
 *
 * `restore-resource` 仍是 `reserved`：恢复要判「当前租户的同标识资产不能被旧内容
 * 覆盖」以及依赖变化，还要跑一遍 `ScadaAssetValidation`（1260 行）的全部校验；
 * 塞进这一轮会让 review 无法只验证「删除」这一件事。回收站（`archived`）是纯读取、
 * 不碰那份校验，所以它与删除同轮落地 —— 前端删完就要能看见自己在回收站里。
 *
 * 同理没做 `symbolsOnly` 那一支（Kotlin 的 `DELETE /symbols` / `POST /symbols/delete`）：
 * 它与本端点的差别在**入参与锁**（不要租户上下文、返回图元快照），
 * 不是同一个请求能走到的地方。所以 `authorizeSymbolWrite()`（`:175`，文案
 * 「需要图元菜单权限」）与 `symbolState()` 这一轮**都没有** TS 对应物 ——
 * 写了但没人调用等于给下一个改这块的人一个假的「已经搬过」的信号。
 *
 * ## 与 Kotlin 的两处有意偏离
 *
 * 1. **聚合锁分方言**：SQLite 上什么都不做，与
 *    `AssemblySqlDialect.kt:57` 的 `if (!sqlite)` 一致（桌面宿主是单连接单实例）。
 * 2. **`content` 的 JSON 序列化在数字形态上可能与 Jackson 不同**
 *    （Jackson 保留 `1.0`，`JSON.stringify` 给 `1`）。影响只落在 `content_snapshot`
 *    的字节与 `digest` 上，不影响任何判定 —— 台账已记账。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import {
  platformError,
  type HttpContext,
  userIdOf,
  visitTenantIdOf,
} from '@zjarlin/platform-http/shared'
import {
  ARCHIVABLE_ASSET_KINDS,
  type ScadaArchivedAssetPage,
  type ScadaAssetChangePage,
  type ScadaAssetState,
  type ScadaAssetVersion,
  type ScadaAssetView,
  type ScadaResourceDelete,
} from '../shared/index.ts'
import { references } from './asset-references.ts'
import { ScadaAssetRepository, versionOfRow, type AssetSession } from './asset-repository.ts'

/** 通配权限码。 */
const WILDCARD_PERMISSION = '*:*'
/** 工程级权限码：能进工程就等于能改本租户的全部资产。 */
const ENGINEERING_PERMISSION = 'scada:engineering:access'
/** 项目图元的前缀；内置图库（随迁移种入）只读。 */
const CUSTOM_SYMBOL_PREFIX = 'custom_'
/** 图元目录的聚合锁键（Kotlin `lockAggregate("iot.scada:symbols")`）。 */
const SYMBOL_LOCK_KEY = 'iot.scada:symbols'

const utf8 = new TextEncoder()

/**
 * 资产库服务。
 *
 * `@Single()` + `@inject(ScadaAssetRepository)`，与 `ScadaPageService` /
 * `ScadaRuntimeService` 同形：路由层从容器取同一个实例，宿主不手工拼装。
 */
@Single()
export class ScadaAssetService {
  constructor(@inject(ScadaAssetRepository) private readonly repository: ScadaAssetRepository) {}

  /**
   * 资产库状态（`GET /state`）。
   *
   * 权限只有一道：**要租户上下文**，不要求工程权限。理由是图元目录对所有登录用户
   * 可见 —— 内置图元已经是库里的真实资产，图纸按 code 引用它们，普通查看者拿不到
   * 就等于画面画不出来（Kotlin `state()` 的注释写着同一条）。读与写的差别留在
   * 删除/保存那几条路径上。
   */
  async state(context: HttpContext): Promise<ScadaAssetState> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      // 读侧也取一次聚合锁（Kotlin `state()` 的 `lockAggregate(lockKey())`）：
      // 不加的话「读到的资产集 + revision」可能来自两个不同的提交之间。
      await this.repository.lockAggregate(session, tenantLockKey(tenantId))
      return this.readState(session, tenantId)
    })
  }

  /**
   * 删除（归档）一个资产。
   *
   * 判定次序**不能换**，每一步的实际后果都不同：
   *
   * 1. **权限**先于一切：没有工程权限时，不能让人靠错误码把「这个 id 存不存在」探出来。
   * 2. **取快照**在聚合锁之后：两个并发删除都读到 `revision=3` 时，后者应当在下一条
   *    409，而不是也去归档一次（那会让变更历史里出现两条 `revision=4` 的 DELETE）。
   * 3. **`kind != 'SCREEN'` 的 404**：画面删除是 `PUT /drawings` 的整批替换，
   *    按 id 删画面必须回「资产不存在」，否则 `layout.start` 会留下一个悬空引用。
   * 4. **修订比对在引用判定之前**：一个过期的删除请求不该因为「恰好还有引用」而
   *    得到 409「资产仍被引用」—— 那句话会让用户去清理一组其实已经清过的引用。
   * 5. **引用判定**的候选集按 kind 分叉（见下面的注释）。
   * 6. **归档 + 变更历史**同生共死，然后 `advance()` 推进聚合修订让运行态重算。
   *
   * 返回**整个**新状态而不是 `void`：前端删完立刻要用新的 `revision` 与 `assets`
   * 重绘目录树。让前端再发一次 `GET /state` 会多一次往返，且中间那一刻可能有人
   * 又改了东西 —— 两次响应互相矛盾。
   */
  async deleteResource(context: HttpContext, input: ScadaResourceDelete): Promise<ScadaAssetState> {
    authorizeWrite(context)
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      // 画面不走这条端点（见上），与 Kotlin 的 `it.kind != "SCREEN"` 逐字一致。
      const existing = previous.assets.find(
        (asset) => asset.id === input.id && asset.kind !== 'SCREEN',
      )
      if (existing === undefined) {
        throw platformError('notFound', '资产不存在')
      }
      if (existing.kind === 'SYMBOL') {
        requireWritableSymbolCode(existing.code)
      }
      requireRevision(input.expectedRevision, existing.revision)
      // 引用候选集按 kind 分叉：删图元要看**全库**（任何租户的图纸都可能按 code
      // 引用它），删租户资产只看本租户快照 —— 租户资产的引用都落在同租户的图纸
      // 与流程里，而快照本身就带着全局图元目录。
      const candidates = existing.kind === 'SYMBOL'
        ? await this.repository.allLiveAssets(session)
        : previous.assets
      const users = candidates.filter(
        (asset) => asset.id !== existing.id && references(asset, existing),
      )
      if (users.length > 0) {
        // 图元被引用时只报条数：全库的资产名会把别的租户的业务命名漏出去。
        const detail = existing.kind === 'SYMBOL'
          ? `${users.length} 项`
          : users.map((asset) => asset.name).join(', ')
        throw platformError('conflict', `资产仍被引用：${detail}`)
      }
      await this.archive(session, existing, tenantId, operatorId)
      await this.repository.advance(session, tenantId)
      return this.readState(session, tenantId)
    })
  }

  /**
   * 回收站分页（`GET /archived`）。
   *
   * 与 Kotlin `archived()` 的三条判定逐字对齐：
   *
   * 1. **`kind === 'SYMBOL'` 走图元菜单权限，其余走租户权限**：图元是全局目录，
   *    看它与改它都是「图元菜单」的范畴（`scada:symbol:access` 也算）；
   *    而租户资产的回收站只要登录 + 租户上下文 —— 普通成员要能看见自己删掉的东西。
   * 2. **kind 必须在八个里、pageNo 1…100000、pageSize 1…100**：三条合成一句
   *    「回收站类型或分页参数无效」。合成一句是 Kotlin 的选择，不拆开 ——
   *    前端只按这句话给一次提示，拆开会让用户依次改三个字段。
   * 3. **不拿聚合锁**：回收站是一次有界的两条查询，没有「读到的快照要与写同一个
   *    会话」的要求（Kotlin 用的是 `database.read`，不是 `database.transaction`
   *    + `lockAggregate`）。加锁只会让回收站页在有人发布时卡住。
   *
   *    这里仍然走 `transact()`：`AssetSession` 只有这一种形态，而给回收站再造一个
   *    不带 `sql` 客户端的会话面，收益只是少一次 `BEGIN`/`COMMIT`。**读的一致性
   *    上两者等价**：PG 的默认隔离级别是 READ COMMITTED，`count(*)` 与分页查询
   *    各自取自己的快照 —— 事务并不会让它们看到同一个瞬间，所以这不构成偏离。
   *    （SQLite 那侧是单连接单实例，两条语句本来就串行。）
   *
   * 校验次序也是语义：权限在参数校验**之前**（Kotlin 同一句 `if (kind == "SYMBOL")
   * authorizeSymbolWrite() else authorize()` 在最前）。反过来会让没有图元权限的人
   * 靠错误码差别把「他有没有权限看图元回收站」摸出来。
   */
  async archived(
    context: HttpContext,
    kind: string,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaArchivedAssetPage> {
    if (kind === 'SYMBOL') {
      authorizeSymbolAccess(context, '需要图元菜单权限')
    } else {
      requireTenant(context)
    }
    if (
      !ARCHIVABLE_ASSET_KINDS.includes(kind)
      || pageNo < 1 || pageNo > 100_000
      || pageSize < 1 || pageSize > 100
    ) {
      throw platformError('validation', '回收站类型或分页参数无效')
    }
    // 图元那一支传 `null`：`(kind='SYMBOL' OR tenant_id=null)` 只剩前一半成立，
    // 于是它不按租户过滤 —— 图元是跨租户共用的全局目录（与 Kotlin 的
    // `if (kind == "SYMBOL") null else tenant()` 同一句）。
    const tenantId = kind === 'SYMBOL' ? null : requireTenant(context)
    return this.repository.transact((session) =>
      this.repository.archivedPage(session, kind, tenantId, pageNo, pageSize))
  }

  /**
   * 资产变更历史（`GET /changes`）。
   *
   * 与 Kotlin `changes()` 的四条判定逐字对齐：
   *
   * 1. **权限**：`symbolsOnly` 走图元菜单权限，其余只要登录 + 租户 —— 普通成员要能
   *    看见自己那份资产的历史（审计不是管理员专属）。
   * 2. **分页参数**：`pageNo` 1…100000、`pageSize` 1…100，文案是「分页参数无效」
   *    （与 `/archived` 的「回收站类型或分页参数无效」不同 —— 那条把 kind 也一起说了）。
   * 3. **`assetId` 形态**：给了就必须是 int64，否则 400「资产标识无效」。**不是**
   *    「按任何字符串都能过滤」：`asset_id` 是 `BIGINT`，一个 `'abc'` 在 PG 上会
   *    让整条语句 42883（`invalid input syntax for type bigint`）→ 500。
   * 4. **图元那一支不按租户过滤**：同 `/archived`，图元是全局目录。
   *
   * 分页范围与 `assetId` 的校验放在**查询之前**：一条必然失败的请求不该先打两次库。
   */
  async changes(
    context: HttpContext,
    symbolsOnly: boolean,
    assetId: string | null,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaAssetChangePage> {
    if (symbolsOnly) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
    } else {
      requireTenant(context)
    }
    if (pageNo < 1 || pageNo > 100_000 || pageSize < 1 || pageSize > 100) {
      throw platformError('validation', '分页参数无效')
    }
    // `assetId` 走 int64 判据（Kotlin `toLongOrNull()`）：`+101` 与两侧空白都收，
    // 而 `'abc'` / `1.0` / 越 int64 一律 400。
    const owner = assetId === null ? null : requireInt64Text(assetId, '资产标识无效')
    const tenantId = symbolsOnly ? null : requireTenant(context)
    return this.repository.transact((session) => this.repository.changesPage(
      session,
      symbolsOnly ? 'symbols' : 'tenant',
      tenantId,
      owner,
      pageNo,
      pageSize,
    ))
  }

  /**
   * 某一版历史的内容快照（`GET /changes/{changeId}`）。
   *
   * 三个 4xx 各指向一种不同的情形，合成一个会让前端无法给出正确提示：
   *
   * | 情形 | 结果 | 前端该做什么 |
   * | --- | --- | --- |
   * | 两个 id 有一个不是数字 | 400 资产标识无效 / 变更标识无效 | 请求拼错了 |
   * | 这一行不存在（或不属于本租户 / 不是图元那一支） | 404 资产历史版本不存在 | 列表过期，重拉 |
   * | 行在但没快照（两张补列之前的旧行） | 409 该历史记录没有内容快照，无法恢复 | 换个版本 |
   *
   * `404` 那一条**不区分**「没有这一行」与「它在别的租户」：区分开就等于给了一个
   * 「这个 changeId 存在吗」的探测口，而这条端点是唯一返回资产原文的读面。
   */
  async version(
    context: HttpContext,
    symbolsOnly: boolean,
    assetId: string,
    changeId: string,
  ): Promise<ScadaAssetVersion> {
    if (symbolsOnly) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
    } else {
      requireTenant(context)
    }
    // Kotlin 是 `assetId.toLongOrNull() ?: throw ValidationException("资产标识无效")`，
    // 顺序也是语义：先判资产号再判变更号（两个都坏时用户先看到前者）。
    const owner = requireInt64Text(assetId, '资产标识无效')
    const changeKey = requireInt64Text(changeId, '变更标识无效')
    const tenantId = symbolsOnly ? null : requireTenant(context)
    const row = await this.repository.transact((session) => this.repository.versionOf(
      session,
      symbolsOnly ? 'symbols' : 'tenant',
      tenantId,
      owner,
      changeKey,
    ))
    if (row === null) {
      throw platformError('notFound', '资产历史版本不存在')
    }
    if (row.contentSnapshot === null || row.contentSnapshot === undefined) {
      throw platformError('conflict', '该历史记录没有内容快照，无法恢复')
    }
    return versionOfRow(row)
  }

  /**
   * 全局图元目录（`GET /symbols`）。
   *
   * 与 `GET /state` 的关系：`state().assets` 里已经**含**这份目录（拼在非图元资产
   * 之后），但那条端点要求租户上下文 —— 而图元库（`scada-symbols`）在「还没选租户」
   * 或者跨租户管理的场景下也要能单独读目录。所以它是一条独立端点，不是重复。
   *
   * 三条判据：
   *
   * 1. **权限是「查看」不是「菜单」**：Kotlin `symbols()` 用的是
   *    `authorizeSymbolRead()`（`:169`，文案「需要图元查看权限」），而
   *    `changes` / `version` / `archived` 用的是写侧那一个（「需要图元菜单权限」）。
   *    两者判据（三个等价码）相同，**只有文案不同** —— 照抄，不要「统一一下」。
   * 2. **不要租户上下文**：图元是跨租户共用的全局目录（`tenant_id=0` 与各租户建的
   *    自定义图元都在这一份里）。要求租户会让「刚登录还没选租户」的会话读不到目录，
   *    而图元库正是那时要打开的页面。
   * 3. **同标识重复 → 409**：真库里那条全局唯一索引
   *    （`uk_iot_scada_global_symbol_code`）是后加的，历史迁移在加索引之前可能已经
   *    种进重复行。判定在仓库里（{@link ScadaAssetRepository.symbols}），
   *    文案要能指向「运行迁移预检」。
   *
   * 不加聚合锁（Kotlin 用 `database.read`）：目录是纯读，一次查询就是一份快照。
   */
  async symbols(context: HttpContext): Promise<ScadaAssetView[]> {
    authorizeSymbolAccess(context, '需要图元查看权限')
    // 仍然走 `transact()`：`AssetSession` 只有这一种形态（与 `archived` 同一处置）。
    // 读的一致性上两者等价 —— 见 `archived()` 的注释。
    return this.repository.transact((session) => this.repository.symbols(session))
  }

  /**
   * 租户快照 `readState()`：状态行 + 非图元资产 + 全局图元目录。
   *
   * 两段拼接的顺序会进响应（前端按它渲染目录树），所以「非图元在前、图元在后」
   * 不是随意选择 —— 与 Kotlin 的 `rows(...) + readSymbols(...)` 同序。
   */
  private async readState(session: AssetSession, tenantId: number): Promise<ScadaAssetState> {
    const state = await this.repository.stateOf(session, tenantId)
    const assets = [
      ...await this.repository.assetsOf(session, tenantId),
      ...await this.repository.symbols(session),
    ]
    return {
      initialized: state !== null,
      revision: state?.revision ?? '0',
      assets,
      layout: state?.layout ?? {},
    }
  }

  /**
   * 写侧快照 `lockedState()`：三件必须按序做的事。
   *
   * 1. 先锁**图元目录**（`iot.scada:symbols`）再锁**本租户**（`iot.scada:<tenant>`）：
   *    次序与 Kotlin 一致，反过来会让两个并发事务互相等对方。
   * 2. `INSERT … ON CONFLICT DO NOTHING` 保证状态行存在：`advance()` 是一句裸
   *    `UPDATE`，行不存在时它命中 0 行、`revision` 悄悄不前进，于是前端拿到的
   *    `revision` 与库里的资产对不上。
   * 3. 然后才读快照 —— 读在插入之前会让第一次的 `initialized` 变成 `false`。
   */
  private async lockedState(session: AssetSession, tenantId: number): Promise<ScadaAssetState> {
    await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
    await this.repository.lockAggregate(session, tenantLockKey(tenantId))
    await this.repository.ensureStateRow(session, tenantId)
    return this.readState(session, tenantId)
  }

  /**
   * `archive()`：归档资产并追加一条 `DELETE` 变更历史。
   *
   * 两条语句必须同事务（由 {@link ScadaAssetRepository.transact} 保证）：
   * 只归档不记录会让审计断链，只记录不归档会让「历史说删了、资产还在」。
   *
   * 历史行的 `revision` 是**归档后**的修订（`existing.revision + 1`）—— 与资产行
   * 那句 `revision = revision + 1` 的结果必然相等，不是另算一次。
   *
   * `tenant_id` 在图元上记 `0`（全局目录），与 Kotlin
   * `if (kind == "SYMBOL") 0L else tenant()` 一致：图元不属于任何业务租户，
   * 记成当前租户会让「谁删的」与「它属于谁」两件事混在一列里。
   */
  private async archive(
    session: AssetSession,
    asset: ScadaAssetView,
    tenantId: number,
    operatorId: number | null,
  ): Promise<void> {
    await this.repository.archiveAsset(session, asset.id)
    const json = JSON.stringify(asset.content)
    const bytes = utf8.encode(json)
    // 摘要只对**内容**计算（不含名称），于是「改名」与「改内容」可以区分；
    // 取前 16 位是因为这一列是 `VARCHAR(32)`，且它只用于两两对比同一份内容。
    const digest = await sha256Hex(bytes)
    await session.recordChange({
      id: legacyIdGenerator.next(),
      assetId: asset.id,
      tenantId: asset.kind === 'SYMBOL' ? 0 : tenantId,
      code: asset.code,
      name: asset.name,
      kind: asset.kind,
      action: 'DELETE',
      // `BigInt` 而不是 `Number`：修订号是 `bigint` 的十进制投影，转 double 会丢精度，
      // 而这里算错的表现是「历史行的修订与资产行差一」。
      revision: String(BigInt(asset.revision || '0') + 1n),
      operatorId,
      digest: digest.slice(0, 16),
      contentBytes: bytes.length,
      contentSnapshot: json,
    })
  }
}

/** `iot.scada:<tenant>` —— 每个租户一把聚合锁。 */
function tenantLockKey(tenantId: number): string {
  return `iot.scada:${tenantId}`
}

/**
 * 写侧权限：只有通配码与工程码（Kotlin `authorize(write = true)`）。
 *
 * 三句话的次序照抄：
 * 1. 先 `tenant()` —— 缺租户是 403「资产需要明确的租户上下文」；
 * 2. 再取主体 —— **没有主体也是 403**（Kotlin `?: throw AuthorizationException()`），
 *    不是「一个权限都没有」。区别在于缺主体时 `permissionsOf` 会把「会话坏了」
 *    伪装成「权限不够」，排查方向完全不同；
 * 3. 最后判两个权限码。
 */
function authorizeWrite(context: HttpContext): void {
  requireTenant(context)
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
}

/** 图元菜单权限码（Kotlin `canReadSymbols()` / `canWriteSymbols()` 里的第三个）。 */
const SYMBOL_PERMISSION = 'scada:symbol:access'

/**
 * 图元目录的读写权限（Kotlin `authorizeSymbolRead()` / `authorizeSymbolWrite()`）。
 *
 * 三个码是等价的：`*:*`、`scada:engineering:access`、`scada:symbol:access`。
 * Kotlin 里读与写用的**是同一组码**（`canReadSymbols()` 与 `canWriteSymbols()`
 * 逐字相同），只有文案不同（「需要图元查看权限」/「需要图元菜单权限」）——
 * 照抄，不因为「读该比写松」而放宽：图元是全局目录，一个租户改它会伤到所有租户，
 * 但看它同样属于「图元菜单」这个功能面。
 *
 * 缺主体也是 403：与 `authorizeWrite` 同一处置，避免把「会话坏了」伪装成
 * 「权限不够」。
 */
function authorizeSymbolAccess(context: HttpContext, message: string): void {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authorization')
  }
  const permissions = principal.permissions
  if (
    !permissions.includes(WILDCARD_PERMISSION)
    && !permissions.includes(ENGINEERING_PERMISSION)
    && !permissions.includes(SYMBOL_PERMISSION)
  ) {
    throw platformError('authorization', message)
  }
}

/**
 * 内置图元的只读判定（Kotlin `requireWritableSymbolCode`）。
 *
 * 内置图元（不带 `custom_` 前缀的那些）是随迁移种入的只读图库：可以查看、引用、
 * 复制，但不允许原地改写或归档 —— 否则升级迁移的幂等判定就再也对不上了。
 * 用户要改就先「复制为项目图元」，那也是前端那条路径的文案所指。
 */
function requireWritableSymbolCode(code: string): void {
  if (!code.startsWith(CUSTOM_SYMBOL_PREFIX)) {
    throw platformError('validation', '内置图库图元只读，请复制为项目图元后再修改')
  }
}

/**
 * 一个十进制 int64（Kotlin `String.toLongOrNull()` 的等价物）。
 *
 * 与 `@zjarlin/system-api` 的 `convertToInt64()` 判据**完全相同**（trim、前导正号、
 * int64 上下界），差别只在文案：那里是 `请求参数 X 格式错误`，而 Kotlin 这三处
 * （`changes` / `version` / `restore-resource`）用的是「资产标识无效」「变更标识无效」。
 *
 * 不复用那一个，是因为改它的文案会牵动所有 CRUD 条件端点 —— 而那些端点在 182 上
 * 逐条实测过是「请求参数 … 格式错误」。反过来，在前端把两句混成一句会让「路径里的
 * 标识非法」看起来像「查询参数拼错了」，那是两种不同的修法。
 *
 * 不经过 `Number`：19 位雪花号转 double 就再也比不回同一行。
 */
function requireInt64Text(value: string, message: string): string {
  const trimmed = value.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) {
    throw platformError('validation', message)
  }
  let parsed: bigint
  try {
    parsed = BigInt(trimmed)
  } catch {
    // 位数过多时 `BigInt` 本身不抛（它会一直扩），但保留这一支以防解析器变更。
    throw platformError('validation', message)
  }
  if (parsed < -(2n ** 63n) || parsed > 2n ** 63n - 1n) {
    throw platformError('validation', message)
  }
  return parsed.toString()
}

/**
 * 乐观锁（Kotlin `requireRevision`）：比的是**字符串**。
 *
 * `revision` 是 `bigint` 的十进制投影，两侧都在字符串域里 —— 转 `number` 会让
 * 19 位修订号（理论上可到）丢精度，而这条判据的失效方式是「永远相等」，
 * 也就是乐观锁静默失效。
 */
function requireRevision(expected: string, actual: string): void {
  if (expected !== actual) {
    throw platformError('conflict', '资产已被其他成员修改，请保留草稿并重新加载')
  }
}

/**
 * 租户上下文：`visitTenantId` 优先，缺了就是 403（Kotlin 同一句文案）。
 *
 * Kotlin 的 `tenant()` 返回 `Long`，所以本包所有租户号都用 `number`（平台主键远小于
 * 2^53，`LoginPrincipal.userId` 也是 `number`）。
 */
function requireTenant(context: HttpContext): number {
  const tenantId = visitTenantIdOf(context)
  if (tenantId === null) {
    throw platformError('authorization', '资产需要明确的租户上下文')
  }
  return tenantId
}

/**
 * SHA-256 的十六进制小写串。
 *
 * 用 `crypto.subtle` 而不是 `node:crypto`：本包的后端半边也要能在浏览器验收夹具里
 * 跑，而 `node:crypto` 在浏览器产物里会被换成 `createHash` 恒为 undefined 的
 * polyfill（`system-user/backend/catalog.ts` 的文件头记着那条实测）。
 */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  let out = ''
  for (const byte of new Uint8Array(digest)) {
    out += byte.toString(16).padStart(2, '0')
  }
  return out
}
