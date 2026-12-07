/**
 * 资产库的读写语义。
 *
 * 与 Kotlin `ScadaAssetStore` 的对应关系：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `state()`（`ScadaAssetStore.kt:24`） | {@link ScadaAssetService.state} |
 * | `deleteResource()`（`:840`，`symbolsOnly=false`） | {@link ScadaAssetService.deleteResource} |
 * | `deleteResource(symbolsOnly=true)`（`:840`） | {@link ScadaAssetService.deleteSymbol} |
 * | `restoreResource(symbolsOnly=true)`（`:892`） | {@link ScadaAssetService.restoreSymbol} |
 * | `archived()`（`:868`） | {@link ScadaAssetService.archived} |
 * | `changes()`（`:650`） | {@link ScadaAssetService.changes} |
 * | `version()`（`:685`） | {@link ScadaAssetService.version} |
 * | `symbols()`（`:149`） | {@link ScadaAssetService.symbols} |
 * | `saveSymbol()`（`:162`）/ `saveResource()`（`:195`）的图元支 | {@link ScadaAssetService.saveSymbol} |
 * | `saveDrawings()`（`:85`） | {@link ScadaAssetService.saveDrawings} |
 * | `validateDrawingDevices()`（`:797`） | 私有 `validateDrawingDevices` |
 * | `validateSnapshots()`（`:1164`）的 SCREEN 支 | 私有 `validateScreenSnapshots` |
 * | `persist()`（`:1018`） | 私有 `persist` |
 * | `validateIdentity()`（`:756`） | 文件末尾的 `validateIdentity` |
 * | `validateSnapshots()`（`:1164`）的图元支 | 私有 `validateSymbolSnapshots` |
 * | `verifySnapshotVersion()`（`:1186`） | 私有 `verifySnapshotVersion` |
 * | `normalizedSnapshot()`（`:1226`） | `asset-validation.ts` 的同名导出 |
 * | `symbolState()` / `symbolSaveState()` | 私有 `symbolsState` / `symbolSaveState` |
 * | `authorize(write)`（`:974`）/ `authorizeSymbolWrite()`（`:175`） | `authorizeWrite` / `authorizeSymbolAccess` |
 * | `lockedState()` / `readState()` | 私有同名方法 |
 * | `archive()` / `recordChange()` / `advance()` | 私有 `archive` / `recordChange`；仓库的 `advance` |
 *
 * ## 已搬的端点与仍然 reserved 的那几条
 *
 * 已搬：`GET /state`、`PUT /drawings`、`POST /delete-resource`、`GET /archived`、
 * `GET /changes`、`GET /changes/{changeId}`、`GET /symbols`、`GET /symbols/archived`、
 * `GET /symbols/changes`、`GET /symbols/changes/{changeId}`、`PUT /symbols`、
 * `POST /symbols/delete`、`POST /symbols/restore`。
 *
 * 仍然 reserved 的写侧只剩 `PUT /resource`（资产保存）、`POST /restore-resource`
 * （非图元支）与打包/发布那几条。`PUT /drawings` 在本轮落地的同时把
 * 「`validateDrawingReferences` 的整串画面校验器」「`validateDevice` 的设备归属查询」
 * 「`Guard.requireIntactBlocking` 的引用完整性」三件东西一并补齐了（见
 * {@link ScadaAssetService.saveDrawings}、私有的 `validateDrawingDevices`、
 * {@link requireIntact}），所以 `/resource` 与 `/restore-resource` 现在已经没有
 * 「缺能力」的借口 —— 它们缺的只是那一轮自己的判据（八种 kind 的
 * `validateResource` 分支、恢复的「同标识占用」判定）。
 *
 * ## 图元三条为什么能成一组
 *
 * 它们共用一句话：**「这次写入的都是图元，就不要租户上下文」**。具体是三条：
 *
 * 1. 权限走 `authorizeSymbolWrite()`（三个等价码之一，文案「需要图元菜单权限」），
 *    不要 `tenant()`；
 * 2. 锁只有 `iot.scada:symbols` 一把（`lockedState()` 的租户锁与
 *    `ensureStateRow()` 都不参与）—— 图元写入不推进任何租户的 `iot_scada_state.revision`；
 * 3. 响应是**图元快照**（`assets.filter { it.kind == "SYMBOL" }`），不是租户全量状态。
 *
 * 反过来，`POST /restore-resource` 的非图元支要判「同标识占用」「画面 500 上限」
 * 「`REQUIRED_KINDS` 八种」「把恢复的画面补回 `layout`」，与这三条只共享入参形状。
 *
 * ## 与 Kotlin 的有意偏离
 *
 * 1. **聚合锁分方言**：SQLite 上什么都不做，与
 *    `AssemblySqlDialect.kt:57` 的 `if (!sqlite)` 一致（桌面宿主是单连接单实例）。
 * 2. **`content` 的 JSON 序列化在数字形态上可能与 Jackson 不同**
 *    （Jackson 保留 `1.0`，`JSON.stringify` 给 `1`）。影响只落在 `content_snapshot`
 *    的字节与 `digest` 上，不影响任何判定 —— 台账已记账。
 * 3. **图元支不调 `validateDevice()`**：Kotlin 的 `saveResource` / `restoreResource`
 *    在 `validateResource("SYMBOL", …)` 之后还会走一句 `validateDevice(connection, content)`，
 *    而它只在 `content.source == "DEVICE"` 时才查 `iot_device` / `iot_node`。
 *    那两张表属于 `iot-device` 包，本包没有它们的实体。图元定义里没有 `source`
 *    这个键（`validateSymbolContent` 也不读它），所以前端产不出这种内容；
 *    真要构造一个 `{"source":"DEVICE"}` 的图元，在 TS 上能存进库、在 Kotlin 上会
 *    400/403 —— 这是本轮唯一的**放宽**方向差异，随 `PUT /resource` 那一轮补齐。
 * 4. **图元支不调 `Guard.requireIntactBlocking()`**：不是漏搬。那一句的判据是
 *    `scoped.all { it.kind == "SYMBOL" } → return emptyList()`（`ScadaReferenceGuard.kt:44`），
 *    而图元写入的 `scope` 恰好只圈住本次那条 `SYMBOL`，所以它在图元上**恒为空**。
 *    调用它只会把整库序列化一遍再丢掉结果。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { legacyIdGenerator } from '@zjarlin/system-api/backend'
import { platformError, type HttpContext, userIdOf, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import {
  ARCHIVABLE_ASSET_KINDS,
  GLOBAL_TENANT_ID,
  type ScadaArchivedAssetPage,
  type ScadaAssetChangePage,
  type ScadaAssetState,
  type ScadaAssetVersion,
  type ScadaAssetView,
  type ScadaBundle,
  type ScadaBundleConflict,
  type ScadaBundlePlan,
  type ScadaBundlePlanItem,
  type ScadaBundleResult,
  type ScadaControlPreviewInput,
  type ScadaDrawingSave,
  type ScadaPreviewInput,
  type ScadaResourceDelete,
  type ScadaResourceRestore,
  type ScadaResourceSave,
  type ScadaFlowSummary,
  type ScadaTableExport,
  type ScadaTableInput,
  type ScadaTablePlan,
  type ScadaTableSave,
} from '../shared/index.ts'
import type { ScadaPreviewState } from './asset-preview.ts'
import {
  deepEqual,
  drawingSymbolSnapshots,
  isRecord,
  normalizedSnapshot,
  requireWritableSymbolCode,
  validateApiResource,
  validateDrawingReferences,
  validateHeader,
  validateSize,
  validateSymbolContent,
  validateSymbolSnapshot,
} from './asset-validation.ts'
import { exportFunctionTable, exportVariableTable } from './asset-table.ts'
import { planFunctionTable, parseFunctionTable } from './asset-function-table.ts'
import { requireIntact } from './asset-guard.ts'
import {
  exportBundle as bundleOf,
  fromBundleContent,
  kindLabel,
  requireBundle,
} from './asset-bundle.ts'
import { parseVariableTable, planVariableTable } from './asset-variable-table.ts'
import { references } from './asset-references.ts'
import { ScadaAssetRepository, versionOfRow, type AssetSession } from './asset-repository.ts'
import {
  validateDashboardReferences,
  validateResourceContent,
} from './asset-resource-validation.ts'

/** 通配权限码。 */
const WILDCARD_PERMISSION = '*:*'
/** 工程级权限码：能进工程就等于能改本租户的全部资产。 */
const ENGINEERING_PERMISSION = 'scada:engineering:access'
/** 项目图元的前缀；内置图库（随迁移种入）只读。 */
const CUSTOM_SYMBOL_PREFIX = 'custom_'
/** 图元目录的聚合锁键（Kotlin `lockAggregate("iot.scada:symbols")`）。 */
const SYMBOL_LOCK_KEY = 'iot.scada:symbols'

/**
 * 全局图元目录的条数上限（Kotlin `maximum = 1000` 的图元那一支）。
 *
 * 1000 的构成写在 Kotlin 注释里：内置图库 578 条（批 1 254 + 批 2/3/4 各 108）
 * 随迁移种入，余下 422 留给项目图元。这个数字同时被**保存**与**恢复**两条路径用，
 * 所以提成常量：两处各写一次 `1000` 会让「调上限」变成改两行、且很容易只改一行。
 */
const SYMBOL_MAXIMUM = 1000

/**
 * 一个租户最多保存多少张画面（Kotlin `saveDrawings()` 的第一条判据）。
 *
 * 500 张 × 4 MiB 的单张上限是 `GET /state` 的隐式预算：`/state` 会把整个租户的
 * 资产连同内容一次性交出去，500 是这个形状还能被浏览器吃下的数量级。
 */
const SCREEN_MAXIMUM = 500

/**
 * 一个租户最多保存多少个接口资产（Kotlin `ensureDefaultApis()` 的配额判据）。
 *
 * 与 {@link SCREEN_MAXIMUM} 同量级但不是同一个数：接口是「运行态每个绑定了接口的
 * 图元都会轮询」的东西，500 条 × 15 s 的超时已经能把一个工控机打满。
 */
const API_MAXIMUM = 500

/**
 * 首页要用的九条内置接口声明（Kotlin `DEFAULT_SCADA_PAGE_APIS`，`ScadaAssetStore.kt:1290`）。
 *
 * 逐字抄自 Kotlin，包括**键序**：`content` 会原样落库成为 `iot_scada_asset.content`
 * 的 JSON 文本，而变更历史的 `digest` 是对那份字节算的 —— 键序变了摘要就变了，
 * 「同一条内置接口在 JVM 与 TS 上算不算同一版」会得到一个假的差异。
 *
 * 九条都是 `transport: 'host'`（走宿主注入的请求通道，不打外网）：四条是本组态
 * 自己的发布页读/写，五条是个人资料与权限这一组平台接口。前端
 * `asset-client.ts#ensureDefaultScadaApis()` 在第一次加载资产库之前打一次
 * `POST /default-apis` 把它们补齐，否则首页的「读取发布页面」这类绑定在空租户上
 * 全部是悬空引用。
 */
const DEFAULT_SCADA_PAGE_APIS: readonly {
  readonly code: string
  readonly name: string
  readonly content: Record<string, unknown>
}[] = [
  {
    code: 'scada_page_read',
    name: '读取发布页面',
    content: {
      transport: 'host',
      method: 'GET',
      url: '/iot/scada-asset/pages/{{code}}',
      params: '{{params}}',
    },
  },
  {
    code: 'scada_page_history',
    name: '读取发布历史',
    content: {
      transport: 'host',
      method: 'GET',
      url: '/iot/scada-asset/pages/{{code}}/history',
      params: '{{params}}',
    },
  },
  {
    code: 'scada_page_publish',
    name: '发布页面',
    content: {
      transport: 'host',
      method: 'POST',
      url: '/iot/scada-asset/pages',
      data: '{{data}}',
    },
  },
  {
    code: 'scada_page_rollback',
    name: '回滚发布页面',
    content: {
      transport: 'host',
      method: 'POST',
      url: '/iot/scada-asset/pages/{{code}}/rollback',
      data: '{{data}}',
    },
  },
  {
    code: 'page_api_7d99c3fec2169696c7e3',
    name: '读取个人资料',
    content: {
      transport: 'host',
      method: 'GET',
      url: '/system/user/profile/get',
    },
  },
  {
    code: 'page_api_0a36a5119818202dee10',
    name: '读取当前权限',
    content: {
      transport: 'host',
      method: 'GET',
      url: '/system/auth/get-permission-info',
    },
  },
  {
    code: 'page_api_07bf0a60bd2125c436e2',
    name: '上传头像',
    content: {
      transport: 'host',
      method: 'POST',
      url: '/infra/file/upload',
      requestType: 'multipart',
    },
  },
  {
    code: 'page_api_3153e05ddfb1a9caeb3d',
    name: '更新个人资料',
    content: {
      transport: 'host',
      method: 'PUT',
      url: '/system/user/profile/update',
      data: '{{data}}',
    },
  },
  {
    code: 'page_api_27a2a0246513954b8ac6',
    name: '更新登录密码',
    content: {
      transport: 'host',
      method: 'PUT',
      url: '/system/user/profile/update-password',
      data: '{{data}}',
    },
  },
]

/**
 * 点表拒绝时报几条问题（Kotlin `plan.issues.take(3)`）。
 *
 * 一份 5000 行的点表可能有几千条问题，全塞进响应会让「第 1 行写错了标识」这条
 * 最要紧的信息淹在末尾；三条是「够用户开始修」的数量。
 */
const MAXIMUM_TABLE_ISSUES = 3

/** `Number.MAX_SAFE_INTEGER` —— `assetVersion.revision` 的上界（Kotlin `9007199254740991.0`）。 */
const MAX_SAFE_INTEGER = 9007199254740991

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
   * 写侧权限的**对外可调**形态（Kotlin `authorize(write = true)`）。
   *
   * 只有一处调用方：`ScadaActionService.execute()` 的第一句。它必须与 Kotlin 同
   * 次序 —— 先验权限、再去读「这张画面存不存在」。写成私有就会逼着动作服务
   * 自己复制那三条判据（租户 → 主体 → 两个权限码），而那三条一旦分叉，同一份坏
   * 会话在两条端点上会给出不同的错误码。
   *
   * 为什么不在这一层再加别的判据（`requireTenant` 已在里面）：调用方要的只是
   * 「这条路能不能往下走」，它不该知道权限码长什么样 ——
   * `scada:engineering:access` 这个字面量在 `asset-service.ts` 里出现一次就够了。
   */
  requireWriteAccess(context: HttpContext): void {
    authorizeWrite(context)
  }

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
   * 画面整批保存（`PUT /drawings`；Kotlin `saveDrawings()`，`ScadaAssetStore.kt:85`）。
   *
   * 这是画布**唯一的画面写入口**：`scada-host` 的 `asset-client.ts` 每次点保存都
   * 把「当前全部画面 + 布局」整份交上来（`writeViews → saveDrawings`），而不是逐张
   * 提交。于是这条端点的语义是**整批替换**：交上来的那些写入/改写，没交上来的归档。
   *
   * ## 十二步，次序即语义
   *
   * | 步 | 做什么 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `authorizeWrite`（工程权限） | 先于一切：一次提交能改掉整个租户的画面集 |
   * | 2 | 500 张上限 | 在权限**之后**、解析**之前**：没权限的人不该靠错误码探出条数上限 |
   * | 3 | 逐条取 `id` / `name`、`validateHeader` / `validateSize` | 内容形状先于任何读库 |
   * | 4 | 标识重复 → 400 | 重复的两个 draft 会让下一步的 `associateBy` 静默丢一张 |
   * | 5 | `validateSize(layout)` | 布局也是内容（几 MB 的视图表），同样 4 MiB |
   * | 6 | `lockedState()` → `requireRevision` | 乐观锁比的是**聚合修订**，不是某张画面的 |
   * | 7 | 每张画面三连校验（快照 → 引用 → 设备） | 候选集是「非画面资产 + 本批 draft」，与 `saveTable` 同一拼法 |
   * | 8 | 被删画面仍被大屏引用 → 409 | 与 `deleteResource` 的「资产仍被引用」同一条纪律，只是文案带名字 |
   * | 9 | `requireIntact`（替换后的集合，`scope` = 本批标识） | 整批换完之后不能有悬空引用/环 |
   * | 10 | 「没变化」短路 | 一次空保存不该推进修订、不该多一版历史 |
   * | 11 | 逐条 `persist()`、删掉的 `archive()`、布局写回并推进修订 | 三条都在同一个事务里 |
   * | 12 | `readState()` 回整份新状态 | 响应就是新的 `/state`，前端直接换掉本地目录 |
   *
   * ## 第 10 步为什么必须是**短路**而不是「写了但结果相同」
   *
   * 前端每次点保存都会把 500 张画面全传一遍，其中绝大多数一个字节都没变。
   * 照常落库的后果是三件真事故：
   *
   * 1. 每张没变的画面都 `revision+1` 并写一条 `UPDATE` 历史 —— 一次保存 500 条审计；
   * 2. 聚合修订推进后，所有画布下一次提交都会收到假冲突（409「请保留草稿并重新加载」）；
   * 3. 运行态被 `next_run_at=0` 唤醒，白重算一轮。
   *
   * 判据三条（删空、布局变、任一张新增/改名/改内容）任一成立才算「有变化」，
   * 与 Kotlin 的 `changed` 逐字一致。
   *
   * ## 分批校验的候选集怎么拼
   *
   * `validationAssets = 非 SCREEN 资产 + 本批 draft`（Kotlin 同一句）。三条理由：
   *
   * 1. **旧画面不在里面**：本批没交上来的画面马上要被归档，留着它们参与判定会让
   *    「删掉那张引用了坏位号的画面」永远过不了；
   * 2. **本批 draft 的 id 是 `draft:<code>`**：变量是按 **id** 引用的，新建画面
   *    还没有真实 id，但画面之间不互相引用 id（大屏引用画面是按 **code**），
   *    所以这个假 id 不会被任何判定读到；
   * 3. **图元目录在 `previous.assets` 里**：`readState()` 拼出来的资产已含全局图元，
   *    而 `custom_*` 的引用判定要靠它。
   */
  async saveDrawings(context: HttpContext, input: ScadaDrawingSave): Promise<ScadaAssetState> {
    authorizeWrite(context)
    if (input.views.length > SCREEN_MAXIMUM) {
      throw platformError('validation', '一个租户最多保存 500 个画面')
    }
    const incoming = input.views.map((view) => screenSaveOf(view))
    const codes = incoming.map((item) => item.code)
    if (new Set(codes).size !== codes.length) {
      throw platformError('validation', '画面标识重复')
    }
    validateSize(input.layout)
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      requireRevision(input.expectedRevision, previous.revision)
      const existing = new Map(
        previous.assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => [asset.code, asset]),
      )
      const incomingAssets = incoming.map(
        (item) => draftAssetOf(`draft:${item.code}`, item.code, item.name, item.kind, item.content),
      )
      const validationAssets = [
        ...previous.assets.filter((asset) => asset.kind !== 'SCREEN'),
        ...incomingAssets,
      ]
      // 设备集合按需读一次（Kotlin 是逐个绑定查一次；这里合成一句 `readDevices()`，
      // 判据完全相同 —— 同一句 SQL，只是把「逐条 EXISTS」换成「一次取集合」）。
      // 一次都不需要时（没有直接绑设备的节点）就一次都不发。
      let devices: Promise<Set<string>> | null = null
      const deviceSet = (): Promise<ReadonlySet<string>> =>
        (devices ??= this.repository.deviceIdsOf(session, tenantId))
      for (const item of incoming) {
        // 快照（`validateSnapshots(kind = "SCREEN")`）：画面里的内联图元定义要能对回
        // 库里某个真实版本。次序照抄 —— 先把「配置本身写错了」报出来，再报「引用的
        // 东西不在了」，否则用户去修引用却仍然保存不了。
        await this.validateScreenSnapshots(session, item.content)
        await validateDrawingReferences(item.content, validationAssets)
        await this.validateDrawingDevices(item.content, deviceSet)
      }
      const retained = new Set(codes)
      const removed = [...existing.values()].filter((asset) => !retained.has(asset.code))
      for (const screen of removed) {
        // 409 而不是 400：这不是「请求写错了」，是「现在还不能删」——
        // 用户该做的是先去大屏里取消引用，而不是改这次提交的内容。
        const users = previous.assets.filter(
          (asset) => asset.kind === 'DASHBOARD' && references(asset, screen),
        )
        if (users.length > 0) {
          throw platformError('conflict', `画面仍被大屏引用：${users.map((asset) => asset.name).join(', ')}`)
        }
      }
      // 画面集合整批替换，因此按**替换后**的结果做一次引用完整性检查。
      // `scope` 只圈本批标识：租户里既有的无关脏数据（一张旧画面指向已删位号）
      // 不该阻断「保存另一张画面」。
      requireIntact(
        [
          ...previous.assets.filter((asset) => asset.kind !== 'SCREEN' || !retained.has(asset.code)),
          ...incomingAssets,
        ],
        retained,
      )
      const changed = removed.length > 0
        || !deepEqual(input.layout, previous.layout)
        || incoming.some((item) => {
          const current = existing.get(item.code)
          return current === undefined
            || current.name !== item.name
            || !deepEqual(current.content, item.content)
        })
      if (!changed) {
        return previous
      }
      for (const item of incoming) {
        await this.persist(session, item, existing.get(item.code) ?? null, tenantId, operatorId)
      }
      for (const asset of removed) {
        await this.archive(session, asset, tenantId, operatorId)
      }
      // 布局与修订一起写：分成两句会在中间留下「新布局 + 旧修订」的可读状态，
      // 而那一刻正好有人 `GET /state` 就会拿到一份自相矛盾的快照。
      await this.repository.updateStateLayoutAndAdvance(session, tenantId, JSON.stringify(input.layout))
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
   * 一条接口资产的内容（`GET /apis/{code}`；Kotlin `apiContent()`，`ScadaAssetStore.kt:807`）。
   *
   * ## 为什么返回裸 `content` 而不是包一层
   *
   * 这条端点的调用方是运行态：`scada-host/frontend/project-assets/api-polling.ts`
   * 拿到响应之后立刻 `content.transport` / `content.url`，它要的就是那份声明本身。
   * 包成 `{ content }` 会让每个调用点都多一层解包，而 Kotlin 那句 SQL 也只
   * `SELECT content`。
   *
   * ## 一条 404 不分四种情况
   *
   * 「不在本租户」「已归档」「kind 不是 API」「根本没这个 code」全部回同一句
   * `接口不存在或无权访问`。分开回答会让这条端点变成一个探测口：拿着一个 code
   * 反复问，就能读出别的租户存了哪些接口标识。
   *
   * 判据只有 `authorize()` 的**读**那一半（要租户、不要求工程权限）：接口是画面
   * 运行态要用的东西，普通查看者打开一张绑了接口的画面就得能读到它。
   *
   * 不加聚合锁（Kotlin 就是裸 `database.transaction`）：这条端点会被每个绑定了
   * 接口的图元按周期轮询，加锁会把一次纯读变成排队等写。
   */
  async apiContent(context: HttpContext, code: string): Promise<Record<string, unknown>> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      const content = await this.repository.apiContentOf(session, tenantId, code)
      if (content === null) {
        throw platformError('notFound', '接口不存在或无权访问')
      }
      return content
    })
  }

  /**
   * 为当前租户补齐首页所需的九条内置接口声明（`POST /default-apis`；
   * Kotlin `ensureDefaultApis()`，`ScadaAssetStore.kt:44`）。
   *
   * ## 它是「受控的系统初始化」，不是普通保存
   *
   * 权限只有 `authorize()` 的读那一半（要租户、**不要求工程权限**）：首页第一次
   * 打开时前端就会打一次这条端点，普通查看者也必须能让它成功，否则他连资产库都
   * 加载不出来。但它的写权限面被三条判据钉死了：
   *
   * 1. **只能新增**：显式 `existing = null` 走 `persist()` 的新建支，`id` 无处可传；
   * 2. **不能覆盖**：`code` 或 `name` 任一已被占用就跳过（占用集**含回收站记录**，
   *    见 {@link ScadaAssetRepository.occupiedApisOf}）—— 用户特意归档掉的声明
   *    不会被初始化流程复活；
   * 3. **不能恢复**：全程不调 `restoreAsset()`，归档行原样留在回收站。
   *
   * ## 次序：九条全量校验 → 事务
   *
   * Kotlin 在 `database.transaction` **之前**对九条逐条跑 `validateHeader` /
   * `validateResource("API", …)` / `validateSize`，一条不合格就整批 400，一个字节
   * 都不写。放在事务里会让一次必然失败的初始化先取锁（并且可能已经把前几条写进去了
   * —— 虽然会被回滚，但锁的等待时间白花）。而且这九条是编译期常量：校验它们
   * 在每次请求里都跑一遍只是为了「改错了内置声明能在测试里当场红」。
   *
   * ## 配额判据为什么用 `previous.assets` 里的 API 条数
   *
   * `previous.assets.count { it.kind == "API" } + missing.size > 500` —— 注意
   * 分母是**活**接口（`readState()` 只带 `deleted=0`），而占用集含归档行。两者刻意
   * 不同：归档的接口不占配额（它不在 `/state` 里，不会撑大响应），但它挡住同标识的
   * 复活。判据放在 `missing` 算出来之后：没有缺口时（幂等的第二次调用）不该因为
   * 「已经有 500 条」而 400 —— 否则一条正好满载的租户再也调不通这条端点。
   *
   * ## `advance()` 只在真有新增时
   *
   * 一次「全都已存在」的调用是纯读，推进聚合修订会让所有画布的乐观锁失效
   * （下一次保存收到 409「请保留草稿并重新加载」）。
   */
  async ensureDefaultApis(context: HttpContext): Promise<ScadaAssetState> {
    const tenantId = requireTenant(context)
    for (const asset of DEFAULT_SCADA_PAGE_APIS) {
      validateHeader(asset.code, asset.name, 'API')
      validateApiResource(asset.content)
      validateSize(asset.content)
    }
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      const occupied = await this.repository.occupiedApisOf(session, tenantId)
      const missing = DEFAULT_SCADA_PAGE_APIS.filter(
        (asset) => !occupied.codes.has(asset.code) && !occupied.names.has(asset.name),
      )
      const liveApis = previous.assets.filter((asset) => asset.kind === 'API').length
      if (liveApis + missing.length > API_MAXIMUM) {
        throw platformError('validation', '一个租户最多保存 500 个接口资产')
      }
      for (const asset of missing) {
        // `expectedRevision: '0'` 是新建的基准（`persist()` 不看它，批量写入的
        // 乐观锁在聚合修订上已经判过一次）—— 与 `screenSaveOf()` 同一处置。
        await this.persist(
          session,
          {
            expectedRevision: '0',
            code: asset.code,
            name: asset.name,
            kind: 'API',
            content: asset.content,
          },
          null,
          tenantId,
          operatorId,
        )
      }
      if (missing.length > 0) {
        await this.repository.advance(session, tenantId)
      }
      return this.readState(session, tenantId)
    })
  }

  /**
   * 变量点表导出（`GET /variable-table`；Kotlin `exportVariableTable()`，`:337`）。
   *
   * 判据只有 `authorize()` 的读那一半 —— **要租户、不要求工程权限**。点表是
   * 运维对表用的：普通查看者也要能把当前配置导出来核对，否则「看不了点表」
   * 会被误当成「没权限」。
   *
   * 纯读、不加聚合锁（Kotlin 用 `database.read`）：一次查询就是一份快照。
   *
   * 返回是 `{ text }` 而不是裸字符串：旧协议的信封只认 JSON 对象。前端
   * `variableTable()` 读的正是 `result.text`，包错一层会让它拿到 `undefined`
   * 再被 `?? ''` 静默吞成空表 —— 那个错在页面上看起来是「点表是空的」。
   */
  async variableTable(context: HttpContext): Promise<ScadaTableExport> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => ({
      text: exportVariableTable((await this.readState(session, tenantId)).assets),
    }))
  }

  /**
   * 函数点表导出（`GET /function-table`；Kotlin `exportFunctionTable()`，`:353`）。
   *
   * 与 {@link ScadaAssetService.variableTable} 同形（同一句 `authorize()`、同样纯读、
   * 同样 `{ text }`），差别只在拼表用的是 `exportFunctionTable()` —— 六列、没有
   * 归档与工程属性。
   *
   * 拆成两个方法而不是 `table(kind)`：两条端点的路径不同（`/variable-table` 与
   * `/function-table`），而 Kotlin 的 controller 也是两个 `get {}` 各调各的。
   * 合成一个 `kind` 参数会让路由层多一次「kind 从哪来」的判断，而那个判断
   * 在 Kotlin 里根本不存在。
   */
  async functionTable(context: HttpContext): Promise<ScadaTableExport> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => ({
      text: exportFunctionTable((await this.readState(session, tenantId)).assets),
    }))
  }

  /**
   * 变量点表**校验**（`POST /variable-table`；Kotlin `variableTable()`，`:328`）。
   *
   * 纯读：只回答「这份点表会发生什么」，一个字节都不写。权限与导出同一条
   * （`requireTenant()`）：要能先看计划才能决定要不要提交，而看计划不该要求
   * 比看导出更高的权限 —— 否则「能导出、不能预览」变成一句空话。
   *
   * 三件事必须一起做，少一件结果就不对：
   *
   * 1. `readState()` 的**聚合修订**进计划（`plan.revision`）—— 前端拿它去提交；
   * 2. `readDevices()` 交给计划 —— 少了它，`DEVICE` 行永远不会被判
   *    「设备不属于当前租户或尚未装配」；
   * 3. `deleteMissing` 原样透传 —— 预览与提交必须用同一档语义，否则「预览说删 3 个、
   *    提交删了 5 个」。
   */
  async variableTablePlan(context: HttpContext, input: ScadaTableInput): Promise<ScadaTablePlan> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      const state = await this.readState(session, tenantId)
      return planVariableTable(
        input.text,
        state.assets,
        await this.repository.deviceIdsOf(session, tenantId),
        state.revision,
        input.deleteMissing ?? false,
      )
    })
  }

  /**
   * 函数点表校验（`POST /function-table`；Kotlin `functionTable()`，`:345`）。
   *
   * 与变量表同形，少一条设备归属：函数不绑设备，`readDevices()` 在 Kotlin 那边
   * 也是 `emptySet()` —— 这里干脆不查（多一次两表 JOIN 只为传一个空集）。
   */
  async functionTablePlan(context: HttpContext, input: ScadaTableInput): Promise<ScadaTablePlan> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      const state = await this.readState(session, tenantId)
      return planFunctionTable(input.text, state.assets, state.revision, input.deleteMissing ?? false)
    })
  }

  /** 变量点表提交（`PUT /variable-table`；Kotlin `saveVariableTable()`，`:342`）。 */
  async saveVariableTable(context: HttpContext, input: ScadaTableSave): Promise<ScadaAssetState> {
    return this.saveTable(context, input, 'VARIABLE')
  }

  /** 函数点表提交（`PUT /function-table`；Kotlin `saveFunctionTable()`，`:358`）。 */
  async saveFunctionTable(context: HttpContext, input: ScadaTableSave): Promise<ScadaAssetState> {
    return this.saveTable(context, input, 'FUNCTION')
  }

  /**
   * 两张点表的提交共用实现（Kotlin `saveTable()`，`ScadaAssetStore.kt:375`）。
   *
   * 十三步，次序即语义（照抄，不合并、不提前）：
   *
   * | 步 | 做什么 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `authorizeWrite`（工程权限） | 先于一切：批量改本租户全部位号 |
   * | 2 | `lockedState()`（锁图元 → 锁租户 → 建状态行 → 读快照） | 后面每一步都基于这份快照 |
   * | 3 | `requireRevision` | 乐观锁：拿旧修订提交会被 409 挡在写之前 |
   * | 4 | `readDevices()`（只变量表） | 计划里的「设备归属」判据要它 |
   * | 5 | 计划 → 有问题整批拒绝 | **一行有问题就一行都不写**，`take(3)` 先给最要紧的三条 |
   * | 6 | 计划为空 → 「没有可保存的变量/函数」 | 与 5 分开：一份空表**没有** issues，但它同样不能提交 |
   * | 7 | **再解析一次**拿 content | 计划里的行只有身份（`code`/`name`/`action`），没有内容 |
   * | 8 | 只取 `CREATE` / `UPDATE` 为「变化行」 | `UNCHANGED` 不落库、不记历史、不推进修订 |
   * | 9 | 引用完整性守卫（候选集 + `scope`） | 必须在写库**之前**：写一半再拒绝会留下半份点表 |
   * | 10 | 逐行 `persist()` | 每行一条资产 + 一条历史（`revision` 由库侧自增） |
   * | 11 | `DELETE` 行 `archive()` | 引用方已在计划阶段被拦下（`missingRows()`） |
   * | 12 | 有任何变化才 `advance()` | 一次空提交不该让所有画布的乐观锁失效 |
   * | 13 | `readState()` 回整份新状态 | 响应就是新的 `/state`，前端直接换掉本地目录 |
   *
   * ## 第 9 步的候选集合怎么拼
   *
   * 三部分，缺一部分就会出现「本次写入引入的悬空引用没被拦」：
   *
   * 1. **其他类型的全部资产**（画面、大屏、脚本…）—— 它们可能是引用方；
   * 2. **保留的同类型资产**：`UNCHANGED` 行用库里的原样，`UPDATE` 行用**本次新内容**
   *    （`drafting`）替换 —— 用旧内容判会让「本次把引用改坏」通过；
   * 3. **本次新建的行**（`draft:code` 的草稿身份）—— 它们还没进库，不在前两部分里。
   *
   * `DELETE` 的行**不在**候选集里：提交后它们就归档了，留着它们参与判定会让
   * 「删掉最后一条对某个函数的引用」永远过不了。
   *
   * `scope` 取 `drafting.keys`：只拦本次写入引入的违规（Kotlin 同一处置）。
   * 租户里既有的无关脏数据（一张旧画面指向已删的位号）不该阻断「改一个变量的名称」。
   */
  private async saveTable(
    context: HttpContext,
    input: ScadaTableSave,
    kind: 'VARIABLE' | 'FUNCTION',
  ): Promise<ScadaAssetState> {
    authorizeWrite(context)
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    const deleteMissing = input.deleteMissing ?? false
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      requireRevision(input.expectedRevision, previous.revision)
      const devices = kind === 'VARIABLE'
        ? await this.repository.deviceIdsOf(session, tenantId)
        : new Set<string>()
      const plan = kind === 'VARIABLE'
        ? planVariableTable(input.text, previous.assets, devices, previous.revision, deleteMissing)
        : planFunctionTable(input.text, previous.assets, previous.revision, deleteMissing)
      if (plan.issues.length > 0) {
        // `第 N 行 <原因>`：行号是**原文**行号（注释与表头也算在内），前端据此高亮。
        const detail = plan.issues
          .slice(0, MAXIMUM_TABLE_ISSUES)
          .map((issue) => `第 ${issue.line} 行 ${issue.message}`)
          .join('；')
        throw platformError('validation', `点表校验未通过：${detail}`)
      }
      if (plan.rows.length === 0) {
        throw platformError('validation', kind === 'VARIABLE' ? '点表没有可保存的变量' : '点表没有可保存的函数')
      }
      // 第 7 步：计划里的行没有 content，所以再解析一次。两次解析用的是同一份文本
      // 与同一档 `deleteMissing`，结论必然一致 —— 第 5 步已经保证解析不会抛。
      const parsed = kind === 'VARIABLE'
        ? parseVariableTable(input.text, deleteMissing)
        : parseFunctionTable(input.text, deleteMissing)
      const rows = new Map(parsed.rows.map((row) => [row.code, row]))
      const existing = new Map(
        previous.assets.filter((asset) => asset.kind === kind).map((asset) => [asset.code, asset]),
      )
      // 未变化的行不写入、不增加资产修订；整批没有变化时也不惊动租户修订与后台运行。
      const changed = plan.rows.filter((row) => row.action === 'CREATE' || row.action === 'UPDATE')
      const drafting = new Map(changed.map((row) => {
        const current = existing.get(row.code)
        const content = rows.get(row.code)?.content ?? {}
        return [row.code, draftAssetOf(current?.id ?? `draft:${row.code}`, row.code, row.name, kind, content)]
      }))
      const removed = new Set(plan.rows.filter((row) => row.action === 'DELETE').map((row) => row.code))
      requireIntact(
        [
          ...previous.assets.filter((asset) => asset.kind !== kind),
          ...previous.assets
            .filter((asset) => asset.kind === kind && !removed.has(asset.code))
            .map((asset) => drafting.get(asset.code) ?? asset),
          ...[...drafting.values()].filter((draft) => previous.assets.every((asset) => asset.id !== draft.id)),
        ],
        new Set(drafting.keys()),
      )
      for (const row of changed) {
        const content = rows.get(row.code)?.content ?? {}
        // `expectedRevision` 在这里不参与判定（`persist()` 不看它）：计划已经与
        // `lockedState()` 的同一份快照对齐，逐行再比一次会是「拿批量的锁去比单行的号」。
        await this.persist(
          session,
          { expectedRevision: '0', code: row.code, name: row.name, kind, content },
          existing.get(row.code) ?? null,
          tenantId,
          operatorId,
        )
      }
      // 删除只作用于点表中缺失且未被引用的现有资产；引用方在计划阶段已被拦下。
      const removals = plan.rows.filter((row) => row.action === 'DELETE')
      for (const row of removals) {
        const target = existing.get(row.code)
        if (target !== undefined) {
          await this.archive(session, target, tenantId, operatorId)
        }
      }
      if (changed.length > 0 || removals.length > 0) {
        await this.repository.advance(session, tenantId)
      }
      return this.readState(session, tenantId)
    })
  }

  /**
   * 流程列表（`GET /flows`；Kotlin `flows()`，`ScadaAssetStore.kt:819`）。
   *
   * 判据只有一条：`authorize()` 的**读**那一半 —— 要租户上下文，但不要求工程权限
   * （`authorize(write = false)` 在拿到租户之后直接 return）。理由是流程面板是
   * 组态工作台里普通查看者也要打开的东西：看不到流程列表就无法进入任何流程。
   *
   * 三件容易写错的事：
   *
   * 1. **数据源是 `readState()` 而不是 `assetsOf()`**：Kotlin 是
   *    `readState(connection).assets.filter { it.kind == "FLOW" }`，而 `readState`
   *    的 `assets` 里**含全局图元目录**。这一条不影响结果（图元不是 `FLOW`），
   *    但它决定了聚合锁与状态行的读法：走 `readState` 与 `/state` 是同一次读，
   *    换成 `assetsOf` 会漏掉「状态行不存在时 `initialized=false`」那条语义，
   *    将来若有人拿它去拼别的响应就会不一致。
   * 2. **不加聚合锁**：Kotlin 用的是 `database.transaction { readState(...) }`，
   *    事务里没有 `lockAggregate`。加锁会把一次纯读变成会排队等写的东西，
   *    而列表页会被反复轮询。
   * 3. **`nodeCount` 只数顶层 `nodes`**：`as? List<*>).orEmpty().size`。
   *    `nodes` 缺失、不是列表、为空，三种都给 `0` —— 不是「报错」也不是「null」。
   *
   * 顺序：`readState` 的资产是 `ORDER BY kind,name,id`（非图元）接图元目录，
   * 过滤之后 `FLOW` 之间仍是 `name,id` 序。这个序会进响应（流程面板按它渲染），
   * 所以不重新排序。
   */
  async flows(context: HttpContext): Promise<readonly ScadaFlowSummary[]> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      const state = await this.readState(session, tenantId)
      return state.assets
        .filter((asset) => asset.kind === 'FLOW')
        .map((asset) => ({
          id: asset.id,
          code: asset.code,
          name: asset.name,
          revision: asset.revision,
          nodeCount: nodeCountOf(asset.content),
        }))
    })
  }

  /**
   * 单个流程（`GET /flows/{code}`；Kotlin `flow(code)`，`ScadaAssetStore.kt:832`）。
   *
   * 判据两条，**次序是语义**：
   *
   * 1. **权限/租户**先于查找：`authorize()` 在 `database.transaction` 之前。反过来
   *    （先查再判）会让无租户的会话靠「404 还是 403」探出某个流程标识存不存在。
   * 2. **找不到 → 404 `流程不存在：<code>`**，文案带标识本身（Kotlin 是
   *    `NotFoundException("流程不存在：$code")` 的字符串模板）。把标识去掉会让
   *    「哪个流程打开失败」在日志里丢线索。
   *
   * 返回的是**整份资产**（含 `content`），与列表不同：编辑器要的就是文档。
   * `code` 不在这里校验形状 —— Kotlin 也没有：一个不符合 `FLOW_CODE` 的 code
   * 就是「查不到」，回那句 404 而不是 400。这与 `/pages/{code}` 那条**不同**
   * （那条要 `PAGE_CODE_PATTERN` 判 400），照抄各自的 Kotlin。
   */
  async flow(context: HttpContext, code: string): Promise<ScadaAssetView> {
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      const state = await this.readState(session, tenantId)
      const asset = state.assets.find((item) => item.kind === 'FLOW' && item.code === code)
      if (asset === undefined) {
        throw platformError('notFound', `流程不存在：${code}`)
      }
      return asset
    })
  }

  /**
   * 导出工程包（`GET /bundle`；Kotlin `exportBundle()`，`ScadaAssetStore.kt:432`）。
   *
   * ## 三条判据，`symbolsOnly` 换掉它们全部
   *
   * | | `symbolsOnly = false`（`/bundle`） | `symbolsOnly = true`（`/symbols/bundle`） |
   * | --- | --- | --- |
   * | 权限 | `authorize()`（要租户） | `authorizeSymbolWrite()`（图元菜单权限，**不要租户**） |
   * | 快照 | `readState()`（租户全量） | `symbolState()`（全局图元目录，`revision="0"`、`layout={}`） |
   * | 滤掉什么 | 内置图元（不带 `custom_` 前缀的） | 同上（对外语都一样） |
   *
   * ## 内置图元为什么**不**进工程包
   *
   * 它们随迁移交付、在所有部署里字节相同，带上只是把 520 KB 几何复制一份；
   * 导入到另一台机器还会撞上 `requireWritableSymbolCode()` 那道「内置图元只读」的关卡
   * —— 于是「导出的包导不回来」。这一句在 Kotlin 的注释里写得很清楚，不是优化。
   *
   * ## 为什么 `readState()` 而不加锁
   *
   * Kotlin 是 `database.read { }`：导出是纯读，一次查询就是一份快照。加聚合锁会让
   * 「导出一个大工程」把一个正在保存画面的用户挡住几秒 —— 而导出对一致性要求
   * 只是「不要读到半次提交」，那已经由事务隔离给了。
   *
   * `now` 用 `Date.now()`（Kotlin `System.currentTimeMillis()`）：`exportedAt` 是
   * **给人看的说明**（「这份包是什么时候导的」），不参与任何判定，所以不需要库时钟。
   */
  async exportBundle(context: HttpContext, symbolsOnly: boolean): Promise<ScadaBundle> {
    if (symbolsOnly) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
    } else {
      // `authorize()` 的读那一半：要租户，不要求工程权限 —— 能看工程的人就能备份它。
      requireTenant(context)
    }
    return this.repository.transact(async (session) => {
      const state = symbolsOnly
        ? await this.readSymbolsState(session)
        : await this.readState(session, requireTenant(context))
      // `!it.code.startsWith(CUSTOM_SYMBOL_PREFIX)` 的前缀在白名单里而不是黑名单：
      // 内置图元的标识形如 `pump_centrifugal`、`valve_gate`（没有前缀），
      // 只有项目图元带 `custom_`。见 `requireWritableSymbolCode()`。
      return bundleOf(
        state.assets.filter((asset) => asset.kind !== 'SYMBOL' || asset.code.startsWith(CUSTOM_SYMBOL_PREFIX)),
        state.layout,
        state.revision,
        Date.now(),
      )
    })
  }

  /**
   * 工程包导入计划（`POST /bundle/preview`；Kotlin `planBundle()`，`ScadaAssetStore.kt:449`）。
   *
   * ## 它是**只读**的，但也要锁
   *
   * 不写库、不推进修订，可是判定要用一份一致的快照：`lockAggregate` 之后才
   * `readState()`。Kotlin 的注释把这件事说成「预览只锁定一致性读，不创建租户状态」
   * —— 后半句是重点：这里调的是 `readState()`，**不是** `lockedState()`。
   * 用后者会顺手 `INSERT … ON CONFLICT DO NOTHING` 建状态行，于是「用户在预览页
   * 看了一眼就退出」会把一个空租户标成 `initialized=true`，首页据此以为工程已经
   * 初始化过、不再给引导。
   *
   * ## 冲突是**收集**而不是抛第一个
   *
   * `canImport=false` 时界面上要一次看清「哪几条有问题、分别为什么」。所以三层判据
   * 各收集各的：
   *
   * 1. **类型不一致**（同标识但 kind 不同）—— 逐条 `CONFLICT`；
   * 2. **引用还原失败**（`fromBundleContent()` 抛的「位号不存在」）—— 逐条 `CONFLICT`；
   * 3. **整包级判据**：配额（`CONTROL_LOGIC` 200 / `API` 500）与引用完整性
   *    （`requireIntact` 的说明）—— 前者挂在 `controls` / `apis` 两个合成 code 上，
   *    后者**挂到本次导入的每一条**（环与悬空引用是整体判定，说不清是哪一条的错）。
   *
   * ## 为什么内联「内容校验 / 设备归属」而不是复用 `validateResourceReferences()`
   *
   * 保存路径那一支是**大屏 / 流程 / 其余**三支分派；这里 Kotlin 是四支
   * （`SCREEN` / `VARIABLE` / `DASHBOARD` / `FLOW` + `else` 走大屏那一支）。
   * `else` 那一支看着像 Kotlin 的疏漏（`CONTROL_LOGIC` 走 `validateDashboardDevices`
   * 恒为空），但它不是：`runCatching` 里任一异常都变成一条冲突，而**换成流程那一支
   * 会让 `SCRIPT` 也去查设备**。照抄这一支的宽度，别「顺手修」——
   * 修了会让某些包在 TS 上被拒、在 JVM 上通过。
   */
  async planBundle(
    context: HttpContext,
    bundle: ScadaBundle,
    overwrite: boolean,
    symbolsOnly: boolean,
  ): Promise<ScadaBundlePlan> {
    if (symbolsOnly) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
      // 图元包只能装图元、且不能带业务布局 —— 布局是租户的东西，图元是全局的。
      if (bundle.assets.some((asset) => asset.kind !== 'SYMBOL') || Object.keys(bundle.layout).length > 0) {
        throw platformError('validation', '图元包只能包含 SYMBOL 且不能包含业务布局')
      }
    } else {
      authorizeWrite(context)
    }
    requireBundle(bundle)
    const builtIns = bundle.assets.filter(
      (asset) => asset.kind === 'SYMBOL' && !asset.code.startsWith(CUSTOM_SYMBOL_PREFIX),
    )
    const tenantId = symbolsOnly ? null : requireTenant(context)
    return this.repository.transact(async (session) => {
      let previous: ScadaAssetState
      if (symbolsOnly) {
        await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
        previous = await this.readSymbolsState(session)
      } else {
        await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
        await this.repository.lockAggregate(session, tenantLockKey(tenantId as string))
        previous = await this.readState(session, tenantId as string)
      }
      if (builtIns.length > 0) {
        // 自带内置图元的包**整包不可导入**，而不是静默跳过它们：跳过会让用户以为
        // 「导入了」而图库里什么都没变。四条计数全是 0，`items` 只有这几条冲突行。
        const reason = '内置图元由应用迁移提供，不能通过工程包导入'
        return {
          revision: previous.revision,
          items: builtIns.map((asset) => ({
            code: asset.code,
            name: asset.name,
            kind: asset.kind,
            action: 'CONFLICT',
            reason,
          })),
          creates: 0,
          updates: 0,
          skipped: 0,
          conflicts: builtIns.map((asset) => ({ code: asset.code, name: asset.name, reason })),
          canImport: false,
        }
      }
      // 设备集合惰性读：包里没有一行带设备绑定时，那一声 JOIN 一次都不发。
      let devices: Promise<ReadonlySet<string>> | null = null
      const deviceSet = (): Promise<ReadonlySet<string>> => (devices ??= tenantId === null
        ? Promise.resolve(new Set<string>())
        : this.repository.deviceIdsOf(session, tenantId))
      return await this.planBundleUnlocked(session, previous, bundle, overwrite, deviceSet)
    })
  }

  /**
   * `planBundle()` 在锁内那一半（Kotlin `planBundle()` 的事务体）。
   *
   * 抽成私有方法而不是模块级函数：它要调 {@link validateSnapshots}（私有，理由见那里），
   * 而那一句在计划路径上是**必需的** —— Kotlin `conflictCodes()` 里就跑
   * `validateSnapshots()`，于是「包里带了一个引用不存在的子图元版本」会变成一条
   * 冲突而不是导入到一半才炸。
   *
   * ## 三层收集，各自的粒度不同
   *
   * | 层 | 粒度 | 挂到哪 |
   * | --- | --- | --- |
   * | 类型不一致 | 逐条 | 那一条 `code` 的 `CONFLICT` |
   * | 引用还原失败 | 逐条 | 那一条 `code` 的 `CONFLICT` |
   * | 配额 / 引用完整性 | 整包 | `controls` / `apis` 两个合成 code、或本次导入的每一条 |
   *
   * 逐条那条用 `runCatching`（TS 是 `try/catch`）而不是让异常穿透：一次导入可能有
   * 十条不合格，界面要一次看全。整包那两条也收集 —— Kotlin 的 `conflictCodes()`
   * 同样把它们并进 `conflicts` 而不是抢在前面抛。
   *
   * 最后 `finalItems` 把 `items` 里被冲突覆盖的那些改成 `CONFLICT` 并带上
   * `why`：一条资产可能先被判 `CREATE`、随后在内容校验那里红掉，界面上要看到的是
   * 后者的结论。
   */
  private async planBundleUnlocked(
    session: AssetSession,
    previous: ScadaAssetState,
    bundle: ScadaBundle,
    overwrite: boolean,
    deviceSet: () => Promise<ReadonlySet<string>>,
  ): Promise<ScadaBundlePlan> {
    const existing = new Map(previous.assets.map((asset) => [asset.code, asset]))
    const codes = new Map([...existing.values()].map((asset) => [asset.code, asset.id]))
    const drafts: ScadaAssetView[] = []
    const conflicts: ScadaBundleConflict[] = []
    const items: ScadaBundlePlanItem[] = []
    let creates = 0
    let updates = 0
    let skipped = 0
    for (const asset of bundle.assets) {
      const current = existing.get(asset.code)
      if (current !== undefined && current.kind !== asset.kind) {
        const reason = `目标租户里已有同标识的${kindLabel(current.kind)}，类型不一致`
        conflicts.push({ code: asset.code, name: asset.name, reason })
        items.push({ code: asset.code, name: asset.name, kind: asset.kind, action: 'CONFLICT', reason: '类型不一致' })
        continue
      }
      if (current !== undefined && !overwrite) {
        skipped += 1
        items.push({
          code: asset.code,
          name: asset.name,
          kind: asset.kind,
          action: 'SKIP',
          reason: '已存在同标识资产，默认不覆盖',
        })
        continue
      }
      if (current === undefined) {
        creates += 1
      } else {
        updates += 1
      }
      items.push({
        code: asset.code,
        name: asset.name,
        kind: asset.kind,
        action: current === undefined ? 'CREATE' : 'UPDATE',
      })
      // 计划**不分配真实主键**：覆盖时沿用目标租户已有的身份，新建时用
      // `draft:<code>`。引用映射与候选集合必须用同一个身份，否则会出现
      // 「画面指向真实身份、候选集合里却是 draft」的假冲突。
      //
      // 与提交侧的差别就在这里：提交那一侧必须先分配真实雪花号（见
      // `importBundleUnlocked()`），因为还原后的引用要落进真实的行。
      const id = current?.id ?? `draft:${asset.code}`
      codes.set(asset.code, id)
      drafts.push({ id, code: asset.code, name: asset.name, kind: asset.kind, revision: '0', content: asset.content })
    }
    // 引用还原与逐条校验在这里做一次：缺失标识、非法内容、设备越权都以冲突形式
    // 回报，而不是抛异常。
    const restored: ScadaAssetView[] = []
    for (const draft of drafts) {
      let content: Record<string, unknown>
      try {
        content = fromBundleContent(draft.content, codes)
      } catch (error) {
        conflicts.push({
          code: draft.code,
          name: draft.name,
          reason: messageOf(error, '引用无法还原'),
        })
        continue
      }
      restored.push({ ...draft, content })
    }
    const restoredCodes = new Set(restored.map((asset) => asset.code))
    const universe = [
      ...previous.assets.filter((asset) => !restoredCodes.has(asset.code)),
      ...restored,
    ]
    if (universe.filter((asset) => asset.kind === 'CONTROL_LOGIC').length > 200) {
      conflicts.push({ code: 'controls', name: '控制逻辑', reason: '一个租户最多保存 200 个控制逻辑' })
    }
    if (universe.filter((asset) => asset.kind === 'API').length > 500) {
      conflicts.push({ code: 'apis', name: '接口资产', reason: '一个租户最多保存 500 个接口资产' })
    }
    for (const asset of restored) {
      try {
        validateHeader(asset.code, asset.name, asset.kind)
        validateSize(asset.content)
        await this.validateSnapshots(session, asset.kind, asset.code, asset.name, asset.content)
        await validateBundleContent(asset.kind, asset.content, universe, deviceSet)
      } catch (error) {
        conflicts.push({ code: asset.code, name: asset.name, reason: messageOf(error, '内容不合法') })
      }
    }
    // 引用完整性是一次**整体**判定：环与悬空引用说不清「是哪一条的错」，
    // 所以挂到本次导入的每一条上。Kotlin 也是这个处置。
    try {
      requireIntact(universe, new Set(restored.map((asset) => asset.code)))
    } catch (error) {
      const reason = messageOf(error, '引用完整性不通过').replace(/^画面引用校验未通过：/, '')
      for (const asset of restored) {
        conflicts.push({ code: asset.code, name: asset.name, reason })
      }
    }
    const conflicted = new Map<string, string>()
    for (const conflict of conflicts) {
      if (!conflicted.has(conflict.code)) conflicted.set(conflict.code, conflict.reason)
    }
    const finalItems = items.map((item): ScadaBundlePlanItem => {
      const reason = conflicted.get(item.code)
      return reason === undefined ? item : { ...item, action: 'CONFLICT', reason }
    })
    return {
      revision: previous.revision,
      items: finalItems,
      creates,
      updates,
      skipped,
      conflicts,
      // 没有冲突就可以提交：全部跳过也是合法结果（重复导入是幂等的无操作）。
      canImport: conflicts.length === 0,
    }
  }

  /**
   * `importBundle()` 在锁内那一半（Kotlin `importBundle()` 的事务体）。
   *
   * ## 主键**先分配、再还原引用**
   *
   * 这是与 `planBundleUnlocked()` 唯一的结构性差别：计划用 `draft:<code>`，
   * 提交必须用真实雪花号。顺序不能换 ——
   *
   * 1. 给每条待写资产分配 id（覆盖时沿用已有行的 id），
   * 2. 用**这些 id** 建 `codes` 映射，
   * 3. 再 `fromBundleContent()` 把 `variableCode` 换回 `variableId`。
   *
   * 反过来（先还原再分配）会让同一批次内的画面指向一个不存在的 `variableId`；
   * 而第一批的真实 id 是「还原时还不存在」的，所以只能先发号。
   *
   * ## 一条 `!overwrite` 的同标识资产**先跳过、不进 `drafts`**
   *
   * 于是它也不占 `allocatedIds`，也不参与「整包校验」的候选集。这与 Kotlin 一致：
   * 它已经在目标租户里存在且内容不需要改，本次导入与它无关。
   *
   * ## `created` 数的是「真的写了几条」
   *
   * 含 `overwrite` 的更新 —— Kotlin 那行就是 `created += 1`（名字叫 created，
   * 语义是「本次写入条数」）。所以 `result.created` 等于「计划里的 creates + updates」，
   * 而不是只等于 `creates`。这一条与直觉相反，但与 JVM 逐字一致：
   * 前端拿它拼「工程包已导入：新建 {created}，跳过 {skipped}」这句提示。
   */
  private async importBundleUnlocked(
    session: AssetSession,
    previous: ScadaAssetState,
    bundle: ScadaBundle,
    overwrite: boolean,
    tenantId: string | null,
    operatorId: number | null,
    deviceSet: () => Promise<ReadonlySet<string>>,
  ): Promise<ScadaBundleResult> {
    const symbolsOnly = tenantId === null
    const existing = new Map(previous.assets.map((asset) => [asset.code, asset]))
    const codes = new Map([...existing.values()].map((asset) => [asset.code, asset.id]))
    // 先把能直接写入的资产登记进标识表，供同一批次内的画面与大屏引用。
    let created = 0
    let skipped = 0
    const drafts: ScadaAssetView[] = []
    const allocatedIds = new Map<string, string>()
    for (const asset of bundle.assets) {
      const current = existing.get(asset.code)
      if (current !== undefined && current.kind !== asset.kind) {
        throw platformError('validation', `标识 ${asset.code} 在目标租户里已是${current.kind}，类型不一致`)
      }
      if (current !== undefined && !overwrite) {
        skipped += 1
        continue
      }
      // 先分配真实主键，让同一批次内的画面/大屏引用与最终落库的行指向同一个身份。
      const allocated = current?.id ?? legacyIdGenerator.next()
      codes.set(asset.code, allocated)
      allocatedIds.set(asset.code, allocated)
      drafts.push({ id: allocated, code: asset.code, name: asset.name, kind: asset.kind, revision: '0', content: asset.content })
    }
    // 引用还原：按标识找回目标身份，缺标识即整包拒绝（不落库、不改动目标租户）。
    const restored = drafts.map((draft) => ({
      ...draft,
      content: fromBundleContent(draft.content, codes),
    }))
    if (restored.length === 0) {
      // 全部跳过也是合法结果：**不推进修订、不写布局**，只回当前状态。
      // 重复导入同一份包必须是幂等的无操作 —— 否则用户每点一次「导入」，
      // 所有画布的乐观锁就失效一次。
      return { created: 0, skipped, state: previous }
    }
    // 整包校验：任一资产不合法或引用缺失都不落库，也不改动目标租户已有内容。
    const restoredCodes = new Set(restored.map((asset) => asset.code))
    const universe = [
      ...previous.assets.filter((asset) => !restoredCodes.has(asset.code)),
      ...restored,
    ]
    if (universe.filter((asset) => asset.kind === 'CONTROL_LOGIC').length > 200) {
      throw platformError('validation', '一个租户最多保存 200 个控制逻辑')
    }
    if (universe.filter((asset) => asset.kind === 'API').length > 500) {
      throw platformError('validation', '一个租户最多保存 500 个接口资产')
    }
    for (const asset of restored) {
      validateHeader(asset.code, asset.name, asset.kind)
      validateSize(asset.content)
      await this.validateSnapshots(session, asset.kind, asset.code, asset.name, asset.content)
      await validateBundleContent(asset.kind, asset.content, universe, deviceSet)
    }
    // 整包引用完整性：导入后不得留下悬空引用或循环依赖。
    requireIntact(universe, restoredCodes)
    for (const asset of restored) {
      const current = existing.get(asset.code) ?? null
      // `persist()` 而不是 `insertAsset()`：它自己带快照校验、变更历史与
      // 「内容没变就短路」—— 与 `PUT /resource` 走同一条写库路径，
      // 于是「导入一条图元」与「保存一条图元」在库里产生的行逐字节相同。
      //
      // `expectedRevision` 传 `"0"`：`persist()` 不读这个字段（整包的乐观锁在
      // 聚合修订上），留着它只是复用 `ScadaResourceSave` 的形状 —— Kotlin 同一句。
      // `existing` 传的是「覆盖目标」：`overwrite` 关掉时同标识的行根本不在
      // `restored` 里（上面已经 `skipped += 1` 并 `continue`），所以这里非空即覆盖。
      // `allocatedIds` 里那个号必须传给 `persist()`：引用还原用的就是它。
      await this.persist(
        session,
        {
          expectedRevision: current?.revision ?? '0',
          code: asset.code,
          name: asset.name,
          kind: asset.kind,
          content: asset.content,
        },
        current,
        symbolsOnly ? GLOBAL_TENANT_ID : (tenantId as string),
        operatorId,
        allocatedIds.get(asset.code),
      )
      // 覆盖时 `persist()` 可能短路（内容没变）而**不写库**；Kotlin 仍然 `created += 1`
      // —— 因为站在用户角度「这一条被本次导入处理过了」。照抄，别改成「只在真写了才加」。
      created += 1
    }
    if (symbolsOnly) {
      return { created, skipped, state: await this.readSymbolsState(session) }
    }
    // 画面型的导航布局按本次包内画面补齐：只添加不存在的画面标识。
    const layout: Record<string, unknown> = { ...previous.layout }
    const views = Array.isArray(layout.views) ? layout.views : []
    const existingViews = new Set<string>(views
      .map((view) => (isRecord(view) && typeof view.id === 'string' ? view.id : null))
      .filter((id): id is string => id !== null))
    const added: ScadaAssetView[] = []
    for (const asset of restored) {
      if (asset.kind !== 'SCREEN') continue
      if (existingViews.has(asset.code)) continue
      existingViews.add(asset.code)
      added.push(asset)
    }
    if (added.length > 0) {
      layout.views = [
        ...views,
        ...added.map((asset) => ({ id: asset.code, name: asset.name, editor: 'drawing' })),
      ]
    }
    if (Object.keys(bundle.layout).length > 0 && Object.keys(layout).length === 0) {
      Object.assign(layout, bundle.layout)
    }
    if (created > 0) {
      await this.repository.updateStateLayoutAndAdvance(session, tenantId as string, JSON.stringify(layout))
    }
    return { created, skipped, state: await this.readState(session, tenantId as string) }
  }

  /**
   * 导入工程包（`POST /bundle`；Kotlin `importBundle()`，`ScadaAssetStore.kt:537`）。
   *
   * ## 与 `planBundle()` 共用判定，差别是「冲突 → 异常」
   *
   * 预览把冲突收集进列表，提交把它们变成三句**抛出**：
   *
   * | 冲突类别 | 预览 | 提交 |
   * | --- | --- | --- |
   * | 类型不一致 | 一条 `CONFLICT` | 400 `标识 <code> 在目标租户里已是<kind>，类型不一致` |
   * | 引用还原失败 | 一条 `CONFLICT` | 400（`fromBundleContent()` 自己抛） |
   * | 配额超限 | 挂 `controls` / `apis` | 400 `一个租户最多保存 N 个…` |
   * | 内容/设备不合法 | 一条 `CONFLICT` | 400（校验器自己抛） |
   * | 引用完整性 | 挂到每一条 | 400 `画面引用校验未通过：…` |
   *
   * ## 三处只在提交侧成立的细节
   *
   * 1. **主键先分配、再还原引用**：`allocatedIds` 里放的是真实雪花号，
   *    `codes` 映射用的也是它。这样同一批次内「画面按 code 引用位号」与「落库那一行」
   *    指向同一个身份；用 `draft:` 假 id 会让引用还原后指向一个不存在的行
   *    （预览里用 `draft:` 是可以的，因为它不落库，且候选集也用它）。
   * 2. **`created` 数的是「真的写了几条」**，含 `overwrite` 的更新 —— Kotlin 那行
   *    就是 `created += 1`（名字叫 created，语义是「本次写入条数」）。跳过的不算。
   *    `result.created` 因此与 `plan.creates + plan.updates` 相等，而不是只等于 `creates`。
   * 3. **布局补写只在真有写入时**：`created > 0 && !symbolsOnly`。
   *    一次「全都跳过」的重复导入是幂等无操作，推进修订会让所有画布收一次假冲突。
   */
  async importBundle(
    context: HttpContext,
    bundle: ScadaBundle,
    overwrite: boolean,
    symbolsOnly: boolean,
  ): Promise<ScadaBundleResult> {
    if (symbolsOnly) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
      if (bundle.assets.some((asset) => asset.kind !== 'SYMBOL') || Object.keys(bundle.layout).length > 0) {
        throw platformError('validation', '图元包只能包含 SYMBOL 且不能包含业务布局')
      }
    } else {
      authorizeWrite(context)
    }
    requireBundle(bundle)
    const builtIns = bundle.assets.filter(
      (asset) => asset.kind === 'SYMBOL' && !asset.code.startsWith(CUSTOM_SYMBOL_PREFIX),
    )
    if (builtIns.length > 0) {
      throw platformError(
        'validation',
        `内置图元由应用迁移提供，不能通过工程包导入：${builtIns.map((asset) => asset.code).join(', ')}`,
      )
    }
    const tenantId = symbolsOnly ? null : requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      let previous: ScadaAssetState
      if (symbolsOnly) {
        await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
        previous = await this.readSymbolsState(session)
      } else {
        previous = await this.lockedState(session, tenantId as string)
      }
      let devices: Promise<ReadonlySet<string>> | null = null
      const deviceSet = (): Promise<ReadonlySet<string>> => (devices ??= tenantId === null
        ? Promise.resolve(new Set<string>())
        : this.repository.deviceIdsOf(session, tenantId))
      return await this.importBundleUnlocked(
        session, previous, bundle, overwrite, tenantId, operatorId, deviceSet,
      )
    })
  }

  /**
   * 保存一个图元（`PUT /symbols`；Kotlin `saveSymbol()` → `saveResource()` 的图元支）。
   *
   * ## 六步的次序都是语义
   *
   * | 步 | 判据 | 换了次序会怎样 |
   * | --- | --- | --- |
   * | 1 | `kind !== 'SYMBOL'` → 400 `图元入口只接受 SYMBOL` | 把它放在权限之后，无权限的人就能靠错误码探出「这条端点接受哪些 kind」 |
   * | 2 | `authorizeSymbolWrite()` → 403 `需要图元菜单权限` | 同上：参数校验先跑会让「有没有权限」变成可探测的 |
   * | 3 | `requireWritableSymbolCode()` → 400 内置图元只读 | 放在事务里会让一次必然失败的写入先取锁，挡住别人 |
   * | 4 | `validateHeader` → `validateSymbolContent` → `validateSize` | 形状先于内容先于体积：一句「超过 4 MiB」但标识也非法时，用户先该改标识 |
   * | 5 | 事务：锁 → 读图元快照 → `validateIdentity` → 配额 | `validateIdentity` 要在**锁内**的快照上判，否则两个并发新建能各看到一个「没有同标识」的世界 |
   * | 6 | 快照校验 → 落库/短路 | 见下 |
   *
   * ## 「内容没变」短路
   *
   * Kotlin 在 `persist()` 之前先比一次 `existing.name == input.name && existing.content == input.content`：
   * 相等就**不落库、不记历史、不推进修订**，但仍然要过 `validateSnapshots()`
   * ——「每次提交都过同一道关」，否则一个坏快照能靠「重复提交同一份内容」逃过校验。
   *
   * 返回**只有图元**（Kotlin `saveResource(input).assets.filter { it.kind == "SYMBOL" }`）：
   * 图元库页面拿这份列表直接替换本地目录，带上租户的图纸与变量会让它误以为
   * 那些也是图元。
   */
  async saveSymbol(
    context: HttpContext,
    input: ScadaResourceSave,
  ): Promise<readonly ScadaAssetView[]> {
    if (input.kind !== 'SYMBOL') {
      throw platformError('validation', '图元入口只接受 SYMBOL')
    }
    authorizeSymbolAccess(context, '需要图元菜单权限')
    requireWritableSymbolCode(input.code)
    validateHeader(input.code, input.name, input.kind)
    await validateSymbolContent(input.content)
    validateSize(input.content)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
      const previous = await this.readSymbolsState(session)
      const existing = validateIdentity(previous.assets, input)
      // 配额只在**新建**时判（Kotlin `if (existing == null)`）：改写一条已有的图元
      // 不会让条数变多，而把它一起挡住会让「目录满了之后连改名都不行」。
      if (existing === null && previous.assets.length >= SYMBOL_MAXIMUM) {
        throw platformError('validation', '全局目录最多保存 1000 个图库图元')
      }
      // 图元支跳过 `Guard.requireIntactBlocking()`：它的判据在图元上恒为空
      // （见文件头偏离第 4 条），调用它只是把整库序列化一遍。
      if (existing !== null && existing.name === input.name
        && deepEqual(existing.content, input.content)) {
        await this.validateSymbolSnapshots(session, input.code, input.name, input.content)
        return (await this.symbolSaveState(context, session, previous.assets))
          .assets.filter(isSymbol)
      }
      // `tenant_id` 由调用方给：图元记 0（全局目录），与 Kotlin
      // `if (input.kind == "SYMBOL") 0L else tenant()` 的前半句一致。
      // 做成入参而不是在 `persist` 里读 `kind`：非图元支随 `PUT /resource` 落地时，
      // 它要在**那里**取租户上下文，取不到就 403 —— 那件事不该藏在写库助手里面。
      const saved = await this.persist(session, input, existing, GLOBAL_TENANT_ID, operatorId)
      const symbols = replacingAsset(previous.assets, saved)
      return (await this.symbolSaveState(context, session, symbols)).assets.filter(isSymbol)
    })
  }

  /**
   * 单条资产保存（`PUT /resource`；Kotlin `saveResource()`，`ScadaAssetStore.kt:219`）。
   *
   * 这是资产库写侧**最后一条通用入口**：变量、函数、大屏、流程、脚本、控制逻辑、
   * 接口、图元八种 kind 都从这里进（画面走 `PUT /drawings` 的整批替换，见那条的
   * 注释）。`saveSymbol()` 是它的图元支 —— Kotlin 那边就是一个 `kind == "SYMBOL"`
   * 分叉，这里保留两条方法名，是因为图元支的**返回形状**不同（图元快照 vs 租户
   * 全量状态），而那个差别不该藏在同一个返回类型里。
   *
   * ## 九步，次序即语义
   *
   * | 步 | 判据 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `kind === 'SYMBOL'` → 图元权限 + 内置图元只读；否则工程权限 | 权限先于一切：能改本租户资产是个大权限 |
   * | 2 | `validateHeader` | 标识/名称的形状先于内容：改标识是用户第一个该看到的错 |
   * | 3 | `validateResourceContent(kind, content)` | 内容形状先于任何读库 |
   * | 4 | `validateSize` | 体积在内容之后：一份 4 MiB 的坏内容，先说内容哪里错 |
   * | 5 | 事务：`lockedState()`（图元支只有图元锁） | 后面的判定都要一份一致的快照 |
   * | 6 | `validateIdentity`（存在性 / 乐观锁 / 标识与类型不可改 / 同标识冲突） | 四条判据对应四种修法，次序不能换 |
   * | 7 | 新建时的配额（按 kind 分五档） | 只在新建时判：改写一条已有的不会让条数变多 |
   * | 8 | 引用与设备：大屏 / 流程 / 其余三支 | 判据宽度不同，见 {@link validateResourceReferences} |
   * | 9 | `requireIntact`（候选集 + `scope`）→ 短路 → `persist` → `advance` + `readState` | 见下 |
   *
   * ## 第 9 步的三处细节
   *
   * 1. **候选集是「除了自己之外的全部 + 本次的新内容」**：`previous.assets` 里剔掉
   *    同 id 的那条，再拼一条 `id` 为 `existing?.id ?? 'draft:<code>'` 的草稿。
   *    `scope` 只有 `{input.code}` —— 租户里既有的无关脏数据（一张旧画面指向了
   *    已删除的位号）不该阻断「改一个变量的名称」。
   * 2. **「没变化」短路在 `requireIntact` 之后**：内容没变也仍要过引用守卫 ——
   *    「每次提交都过同一道关」，否则一个坏引用能靠「重复提交同一份内容」逃过。
   * 3. **`advance()` 只在**真有写入时：短路分支直接回 `previous`（一份未改动的状态）。
   *    推进一次会让所有画布的乐观锁失效，而「双击保存」是最常见的用户行为。
   *
   * ## 配额为什么按 kind 分五档
   *
   * `200 / 1000 / 200 / 500 / 1000` 不是随手取的数：大屏 200、控制逻辑 200 与
   * 画面 500 都是「一次 `GET /state` 要能装下」的量级；变量与函数共 1000 是因为
   * 它们共用一张命名空间（同一个 code 不能既当变量又当函数）；图元 1000 是
   * 内置 578 + 项目 422。
   *
   * `else` 那一支（`VARIABLE` / `FUNCTION`）**合并计数**：`counted` 是
   * `{'VARIABLE','FUNCTION'}` 两个 kind 之和，与 Kotlin 的 `setOf(…)` 逐字一致。
   */
  async saveResource(context: HttpContext, input: ScadaResourceSave): Promise<ScadaAssetState> {
    const global = input.kind === 'SYMBOL'
    if (global) {
      authorizeSymbolAccess(context, '需要图元菜单权限')
      // 内置图元随迁移种入，原地改写会让升级种子的幂等判定与真实内容对不上。
      requireWritableSymbolCode(input.code)
    } else {
      authorizeWrite(context)
    }
    validateHeader(input.code, input.name, input.kind)
    await validateResourceContent(input.kind, input.content)
    validateSize(input.content)
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      // 图元支不读租户资产：`symbolState()` 只有图元，且不推进任何租户的修订。
      // 锁也只有图元那一把（Kotlin `if (global) { lockAggregate("iot.scada:symbols"); symbolState() }`）。
      let previous: ScadaAssetState
      if (global) {
        await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
        previous = await this.readSymbolsState(session)
      } else {
        previous = await this.lockedState(session, tenantId)
      }
      const existing = validateIdentity(previous.assets, input)
      if (existing === null) {
        const counted = countedKindsOf(input.kind)
        const maximum = maximumOf(input.kind)
        if (previous.assets.filter((asset) => counted.has(asset.kind)).length >= maximum) {
          throw platformError('validation', maximumMessageOf(input.kind))
        }
      }
      // 引用与设备归属：大屏 / 流程 / 其余三支的判据宽度不同（见那个函数的注释）。
      // 设备集合惰性读 —— 一次都不到时一句 JOIN 都不发。
      let devices: Promise<ReadonlySet<string>> | null = null
      const deviceSet = (): Promise<ReadonlySet<string>> =>
        (devices ??= this.repository.deviceIdsOf(session, tenantId))
      await validateResourceReferences(input.kind, input.content, previous.assets, deviceSet)
      const candidate = draftAssetOf(
        existing?.id ?? `draft:${input.code}`,
        input.code,
        input.name,
        input.kind,
        input.content,
      )
      requireIntact(
        [...previous.assets.filter((asset) => asset.id !== existing?.id), candidate],
        new Set([input.code]),
      )
      if (
        existing !== null && existing.name === input.name
        && deepEqual(existing.content, input.content)
      ) {
        // 内容没变就不会走到 `persist()`，快照校验在这里补上 —— 与 Kotlin 同一句：
        // 「每次提交都过同一道关」，否则一个坏快照能靠重复提交逃过校验。
        if (input.kind === 'SYMBOL') {
          await this.validateSymbolSnapshots(session, input.code, input.name, input.content)
        }
        // 图元支回**图元快照**（工程权限且有租户时是租户全量状态，图元用事务里
        // 已有的那份快照拼）—— `symbolSaveState()` 自己判这两支。
        return global ? this.symbolSaveState(context, session, previous.assets) : previous
      }
      // `tenant_id` 由 kind 决定（图元记 0），与 `persist()` 里那一句同源。
      const saved = await this.persist(session, input, existing, global ? GLOBAL_TENANT_ID : tenantId, operatorId)
      if (global) {
        // 不回表重读图元：`replacing()` 把新写入的那条插到正确位置上，
        // 与「回表按 name,id 排」结果相同，但省掉一次整库 JSON 解析
        // （Kotlin `symbolSaveState(connection, previous.assets.replacing(saved))`）。
        return this.symbolSaveState(context, session, replacingAsset(previous.assets, saved))
      }
      await this.repository.advance(session, tenantId)
      return this.readState(session, tenantId)
    })
  }

  /**
   * 归档一个图元（`POST /symbols/delete`；Kotlin `deleteResource(input, symbolsOnly = true)`）。
   *
   * 与 {@link ScadaAssetService.deleteResource} 的差别只有三处，全是「不要租户」的直接后果：
   *
   * 1. **锁只有图元那一把**：`iot.scada:symbols`。租户锁与 `ensureStateRow()` 都不参与
   *    —— 删图元不该推进任何租户的聚合修订（`advance()` 在这一支不调用）。
   * 2. **引用候选集是**全库（`allLiveAssets()`）：任何租户的图纸都可能按 code 引用它。
   *    报错只给条数（`${n} 项`）—— 全库的资产名会把别的租户的业务命名漏出去。
   * 3. **返回图元快照**而不是租户状态。
   *
   * 三处判定照抄且**不合并**：`kind != 'SYMBOL'` 的 404（这一支的快照里只有图元，
   * 所以实际只可能是「这个 id 不在图元目录里」）、`requireWritableSymbolCode`
   * （内置图元只读）、`requireRevision`（乐观锁）。次序是：找不到 → 只读 → 修订
   * —— 修订比对放在只读之后，是因为「内置图元」是比「你拿的是旧版本」更根本的错误。
   */
  async deleteSymbol(
    context: HttpContext,
    input: ScadaResourceDelete,
  ): Promise<readonly ScadaAssetView[]> {
    authorizeSymbolAccess(context, '需要图元菜单权限')
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
      const previous = await this.readSymbolsState(session)
      const existing = previous.assets.find((asset) => asset.id === input.id)
      if (existing === undefined) {
        throw platformError('notFound', '资产不存在')
      }
      // Kotlin 那句是共享函数里的 `if (existing.kind == "SYMBOL") requireWritableSymbolCode(...)`：
      // 这一支的快照只含图元，所以条件恒真，直接调。
      requireWritableSymbolCode(existing.code)
      requireRevision(input.expectedRevision, existing.revision)
      const candidates = await this.repository.allLiveAssets(session)
      const users = candidates.filter(
        (asset) => asset.id !== existing.id && references(asset, existing),
      )
      if (users.length > 0) {
        throw platformError('conflict', `资产仍被引用：${users.length} 项`)
      }
      // `tenantId` 传 0：图元不属于任何业务租户，历史行的 `tenant_id` 记 0
      // （Kotlin `if (kind == "SYMBOL") 0L else tenant()`，这一支恒为前者）。
      await this.archive(session, existing, GLOBAL_TENANT_ID, operatorId)
      // 归档之后重读目录（Kotlin `symbolState(connection)`）：返回给前端的必须是
      // 删完之后的那一份，不能靠「在本地的旧数组里剔一条」—— 免得漏掉别人刚种的图元。
      const state = await this.readSymbolsState(session)
      return state.assets
    })
  }

  /**
   * 恢复一个归档的图元（`POST /symbols/restore`；Kotlin `restoreResource(input, symbolsOnly = true)`）。
   *
   * 八步，每一步的**代价**都不同，所以次序不能换：
   *
   * | 步 | 判据 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | 权限 | 先于一切（同删除） |
   * | 2 | `id` 必须是 int64 → 400 `资产标识无效` | 先于事务：一个坏 id 不该先 `BEGIN` 再回滚 |
   * | 3 | 锁图元目录 → 读图元快照 | 后续所有判定都基于这一份快照 |
   * | 4 | 归档行取不到 → 404 `已归档的资产不存在` | 这一句**不区分**「没有这行」「不是图元」「已被别人恢复」，合成一个回答是为了不给探测口 |
   * | 5 | 内置图元只读 → 修订比对 | 同删除（只读优先于乐观锁） |
   * | 6 | 同标识已被占用 → 409 `资产标识已被占用，无法恢复：<code>` | 这一步必须在配额之前：占用了就根本不该走到配额判定 |
   * | 7 | 配额 1000 → 内容校验 → 快照校验 → 头/体积 | 与保存同序，只是来源是**归档内容**而不是请求体 |
   * | 8 | `restoreAsset()` + 记录一条 `UPDATE` 历史 | 历史行的修订是**归档后**的 `archived.revision + 1`，与资产行那句 `revision = revision + 1` 必然相等 |
   *
   * 第 6 步的判据在 Kotlin 里是
   * `previous.assets.any { (archived.kind == "SCREEN" || it.kind != "SCREEN") && it.code == archived.code }`
   * —— 那一串 `SCREEN` 分叉只在非图元支有意义（画面与画面可以同名，画面与非画面不行）。
   * 这一支的 `archived.kind` 恒为 `SYMBOL`，条件退化成 `it.code == archived.code`，
   * 所以这里直接写等值比较。
   *
   * `guard.requireIntactBlocking` 与保存一样跳过（恒为空，见文件头偏离第 4 条）。
   */
  async restoreSymbol(
    context: HttpContext,
    input: ScadaResourceRestore,
  ): Promise<readonly ScadaAssetView[]> {
    authorizeSymbolAccess(context, '需要图元菜单权限')
    // Kotlin `input.id.toLongOrNull() ?: throw ValidationException("资产标识无效")`。
    // 规范化后的十进制串（`+7` → `7`）才拿去查库 —— 与 `version()` 同一处置。
    const id = requireInt64Text(input.id, '资产标识无效')
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
      const previous = await this.readSymbolsState(session)
      const archived = await this.repository.archivedAssetOf(session, true, null, id)
      if (archived === null) {
        throw platformError('notFound', '已归档的资产不存在')
      }
      requireWritableSymbolCode(archived.code)
      requireRevision(input.expectedRevision, archived.revision)
      if (previous.assets.some((asset) => asset.code === archived.code)) {
        throw platformError('conflict', `资产标识已被占用，无法恢复：${archived.code}`)
      }
      if (previous.assets.length >= SYMBOL_MAXIMUM) {
        throw platformError('validation', '全局目录最多保存 1000 个图库图元')
      }
      await validateSymbolContent(archived.content)
      await this.validateSymbolSnapshots(session, archived.code, archived.name, archived.content)
      validateHeader(archived.code, archived.name, archived.kind)
      validateSize(archived.content)
      await this.repository.restoreAsset(session, id)
      await this.recordChange(session, {
        assetId: id,
        tenantId: GLOBAL_TENANT_ID,
        code: archived.code,
        name: archived.name,
        kind: archived.kind,
        action: 'UPDATE',
        revision: String(BigInt(archived.revision || '0') + 1n),
        operatorId,
        json: JSON.stringify(archived.content),
      })
      const state = await this.readSymbolsState(session)
      return state.assets
    })
  }

  /**
   * 恢复一条归档的资产（`POST /restore-resource`；Kotlin `restoreResource(input)`，`:892`）。
   *
   * 与 {@link ScadaAssetService.restoreSymbol} 是**同一个 Kotlin 函数**的两个分支
   * （`symbolsOnly`），但两支的判据宽度差得很远，所以是两份实现而不是一个布尔参数：
   *
   * | 面 | 图元支 | 这一支 |
   * | --- | --- | --- |
   * | 权限 | 图元菜单权限（三个等价码） | 工程权限 |
   * | 锁 | 只有 `iot.scada:symbols` 一把 | 图元锁 + 租户锁 + `ensureStateRow()` |
   * | 归还 | 图元快照（`revision` 恒 `'0'`） | 租户全量状态，并推进聚合修订 |
   * | 内容校验 | 只有 `validateSymbolContent` | 八种 kind 的 `validateResourceContent` |
   * | 引用守卫 | 恒为空，跳过 | 真跑 `requireIntact`（候选集含恢复的那条） |
   * | `layout` | 不碰 | 画面支要把视图与导航项补回去 |
   *
   * ## 八步次序
   *
   * | 步 | 判据 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `authorizeWrite`（工程权限） | 先于一切 |
   * | 2 | `id` 必须是 int64 → 400 `资产标识无效` | 先于事务：一个坏 id 不该先 `BEGIN` 再回滚 |
   * | 3 | 锁两把 → 读租户快照 | 后续所有判定都基于这一份快照 |
   * | 4 | 归档行取不到 → 404 `已归档的资产不存在` | 这一句**不区分**「没有这行」「在别的租户」「kind 不在八个里」，合成一个回答是为了不给探测口 |
   * | 5 | `archived.kind == "SYMBOL"` → `requireWritableSymbolCode` | **这一支真会发生**：查询条件是 `(kind='SYMBOL' OR tenant_id=?)`，所以一条全局图元（`tenant_id=0`）在非图元支也能被捞到。内置图元归档行不许复活 |
   * | 6 | 修订比对 → 同标识占用 → 409 `资产标识已被占用，无法恢复：<code>` | 占用在配额之前：占用了就根本不该走到配额判定 |
   * | 7 | 配额 → 内容校验 → 设备 → 快照 → 头/体积 → `requireIntact` | 与 `saveResource` 同序，只是内容来源是**归档行**而不是请求体 |
   * | 8 | `restoreAsset()` + 一条 `UPDATE` 历史 → 画面支补 `layout` → `advance()` + `readState()` | 历史行的修订是 `archived.revision + 1`，与资产行那句 `revision = revision + 1` 必然相等 |
   *
   * ## 第 6 步的同标识占用为什么有一串画面分叉
   *
   * Kotlin 原句是
   * `previous.assets.any { (archived.kind == "SCREEN" || it.kind != "SCREEN") && it.code == archived.code }`
   * —— 一个**非对称**判据：
   *
   * | 恢复的是 | 挡住它的 | 放行的 |
   * | --- | --- | --- |
   * | 画面 | 任何同标识的资产（画面也一样） | 无 |
   * | 非画面 | 同标识的**非画面**资产 | 同标识的**画面** |
   *
   * 反过来写（「画面只挡画面」）会让一张画面与一个变量共用一个标识 —— 而画面在
   * 大屏里按 code 引用、变量按 id 引用，两者共用一个 code 之后 `references()` 的
   * 六条分支里就有两条会同时命中。
   *
   * ## 第 7 步的配额与 `saveResource` **不一样**
   *
   * 保存时 `when` 的 `else` 把 `FLOW` / `SCRIPT` / `CONTROL_LOGIC` 与
   * `VARIABLE`/`FUNCTION` 混在同一档（1000，「变量与函数」那句）。恢复时 Kotlin 是
   * 四条**独立**的 `if`：只有 `VARIABLE`/`FUNCTION` 合并计数，`SYMBOL` / `CONTROL_LOGIC` /
   * `API` 各判各的，而 `FLOW` / `SCRIPT` / `DASHBOARD` **一条配额都不判**。
   *
   * 这不是漏写：恢复是「把已经存在过的东西拿回来」，一个装满 1000 个变量的租户
   * 仍然应该能把归档的流程恢复回来 —— 而新建流程按保存那一支会被挡。
   * 两边共用 `countedKindsOf()` 会让恢复多挡下 `FLOW`/`SCRIPT`，所以这里逐条写。
   */
  async restoreResource(
    context: HttpContext,
    input: ScadaResourceRestore,
  ): Promise<ScadaAssetState> {
    authorizeWrite(context)
    const id = requireInt64Text(input.id, '资产标识无效')
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      // `archivedAssetOf(session, false, tenantId, id)` 的 `kind` 过滤含 `SYMBOL`：
      // Kotlin 那句 `(kind='SYMBOL' OR tenant_id=?)` 里，全局图元（`tenant_id=0`）
      // 靠第一个析取项命中，与本租户号无关。
      const archived = await this.repository.archivedAssetOf(session, false, tenantId, id)
      if (archived === null) {
        throw platformError('notFound', '已归档的资产不存在')
      }
      if (archived.kind === 'SYMBOL') {
        requireWritableSymbolCode(archived.code)
      }
      requireRevision(input.expectedRevision, archived.revision)
      const clash = previous.assets.some(
        (asset) => (archived.kind === 'SCREEN' || asset.kind !== 'SCREEN') && asset.code === archived.code,
      )
      if (clash) {
        throw platformError('conflict', `资产标识已被占用，无法恢复：${archived.code}`)
      }
      // 设备集合惰性读：画面/流程里没有直接绑设备的节点时，那一声 JOIN 一次都不发。
      let devices: Promise<ReadonlySet<string>> | null = null
      const deviceSet = (): Promise<ReadonlySet<string>> =>
        (devices ??= this.repository.deviceIdsOf(session, tenantId))
      if (archived.kind === 'SCREEN') {
        if (previous.assets.filter((asset) => asset.kind === 'SCREEN').length >= SCREEN_MAXIMUM) {
          throw platformError('validation', '一个租户最多保存 500 个画面')
        }
        // 画面的引用判定在候选集上（`previous.assets` 已含全部活资产 + 全局图元），
        // 而恢复的那条**不在**里面 —— 它还没有活行。恢复画面不会让它引用自己。
        await validateDrawingReferences(archived.content, previous.assets)
        await this.validateDrawingDevices(archived.content, deviceSet)
      } else {
        await requireRestoreQuota(previous.assets, archived.kind)
        await validateResourceContent(archived.kind, archived.content)
        if (archived.kind === 'FLOW') {
          await requireFlowDevices(archived.content, deviceSet)
        } else {
          await requireContentDevice(archived.content, deviceSet)
        }
      }
      await this.validateSnapshots(session, archived.kind, archived.code, archived.name, archived.content)
      validateHeader(archived.code, archived.name, archived.kind)
      validateSize(archived.content)
      // 候选集是「全部活资产 + 恢复的这一条」，`scope` 只圈它的标识 ——
      // 租户里既有的无关脏数据不该阻断「恢复一条本来好好的资产」。
      requireIntact([...previous.assets, archived], new Set([archived.code]))
      await this.repository.restoreAsset(session, id)
      await this.recordChange(session, {
        assetId: id,
        tenantId,
        code: archived.code,
        name: archived.name,
        kind: archived.kind,
        action: 'UPDATE',
        revision: String(BigInt(archived.revision || '0') + 1n),
        operatorId,
        json: JSON.stringify(archived.content),
      })
      if (archived.kind === 'SCREEN') {
        // 画面支要把视图与导航项**补回** `layout`：归档时它们被摘掉了，而
        // 「资产活着但目录树里没有入口」在界面上就是「恢复没生效」。
        //
        // 走 `updateLayout()` 而不是 `updateStateLayoutAndAdvance()`：`revision`
        // 下面那一句 `advance()` 会推进，这里再推一次会让运行态白重算两轮。
        const layout = layoutWithRestoredScreen(previous.layout, archived)
        await this.repository.updateLayout(session, tenantId, JSON.stringify(layout))
      }
      await this.repository.advance(session, tenantId)
      return this.readState(session, tenantId)
    })
  }

  /**
   * 开一条「资产库聚合」事务会话，供同一聚合里的其他写共用。
   *
   * 现在唯一的调用方是 `ScadaPageService` 的发布与回滚：Kotlin 的
   * `ScadaPageStore` 拿到的也是 `AssemblyDatabase` 的连接，`lockAggregate` 与
   * `readState` 都作用在**同一个事务**上。如果发布自己开一个事务、再让资产库
   * 另开一个，两边的锁一放一取之间就会插进一次资产写入 —— 发布快照于是混进了
   * 下一个修订的图库内容，而那正是 `iot.scada:<tenant>` 这把锁要防的事。
   */
  async transact<T>(work: (session: AssetSession) => Promise<T>): Promise<T> {
    return await this.repository.transact(work)
  }

  /**
   * 发布/回滚共用的「聚合锁 + 租户快照」。
   *
   * 两句必须在一处：Kotlin `ScadaPageStore.publish()` 里就是
   * `connection.lockAggregate("iot.scada:${tenant()}")` 接
   * `assets.readState(connection)`。拆成两个公开方法也能用，但那样「先锁后读」
   * 这条次序就散在调用方，下一处照着写很容易只抄到 `readState`。
   *
   * 与 {@link lockedState} 的差别是**没有**图元锁、也**不建状态行**：
   * 发布不写资产，不需要 `iot.scada:symbols`；而「第一次发布时库里还没有
   * `iot_scada_state` 行」在 Kotlin 那边也是合法的（`readState` 回 `revision=0`，
   * `expectedStateRevision` 传 `"0"` 就过）。建行会顺手推进一次语义上并不存在的
   * 「第一次初始化」。
   */
  async publishedState(session: AssetSession, tenantId: string): Promise<ScadaAssetState> {
    await this.repository.lockAggregate(session, tenantLockKey(tenantId))
    return await this.readState(session, tenantId)
  }

  /**
   * 试算读库（Kotlin `previewState()`，`ScadaAssetStore.kt:723`）。
   *
   * 八步，**次序即语义**：
   *
   * | 步 | 做什么 | 为什么在这个位置 |
   * | --- | --- | --- |
   * | 1 | `authorizeWrite` | 先于一切：试算能读到设备采样，那不是普通查看者该拿的数据 |
   * | 2 | `validateHeader` / `validateResourceContent` / `validateSize` | 内容形状先于任何读库 —— 一份坏草稿不该先占一次事务与聚合锁 |
   * | 3 | 参数判据（≤16 项、只收数值/文本/布尔） | 同上；两句合成一句文案（Kotlin 也是合成的） |
   * | 4 | 事务 + **只锁租户**（不锁图元、不建状态行） | 试算不写库，见下 |
   * | 5 | `readState()` | 读在锁之后：否则「读到的资产集 + revision」可能来自两个提交之间 |
   * | 6 | `validateIdentity` | 前端带 `id` + `expectedRevision` 来，就说明它以为自己在改一条已有资产 |
   * | 7 | `validateDevice`（`requireContentDevice`） | 绑定别的租户设备是 403，不是「试算时再报」 |
   * | 8 | 拼草稿 + 回 `assets.filter{kind != SCREEN}` | 见下 |
   *
   * ## 第 4 步为什么只锁租户
   *
   * `lockedState()` 会先锁 `iot.scada:symbols` 再锁租户、还会 `ensureStateRow()`。
   * 试算三样都不要：它不读图元目录以外的东西（`readState()` 会读，但读不需要那把锁
   * 来保护 —— 图元写入推进的是图元自己的修订）、它也不该因为「有人试着算了一下」
   * 就给租户建一行 `iot_scada_state`。建行会顺手把 `initialized` 从 `false` 翻成
   * `true`，而那一位是「这个租户有没有开始用组态」的唯一判据。
   *
   * ## 第 8 步为什么滤掉画面
   *
   * 一份工程里 500 张画面可以是几 MB，而表达式/函数/控制逻辑求值一个字节都
   * 用不到画面（画面不参与 `analyzeAssetReferences` 的表达式边）。Kotlin 那句
   * `filter { it.kind != "SCREEN" }` 是性能取舍，不是语义取舍 —— 唯一的语义影响
   * 是「画面里的悬空引用不会让试算失败」，而那一类错误本来也该在保存时报。
   *
   * 草稿 id：新建时 Kotlin 给**字面量** `"draft"`（不是 `draft:<code>`）。
   * 求值器要靠这个 id 把草稿插进引用图（`analyzeAssetReferences(assets)` 按 id 建边），
   * 而 `draft` 在本租户的资产集里不可能撞上真实雪花号。
   */
  async previewState(context: HttpContext, input: ScadaPreviewInput): Promise<ScadaPreviewState> {
    authorizeWrite(context)
    const resource = input.resource
    validateHeader(resource.code, resource.name, resource.kind)
    await validateResourceContent(resource.kind, resource.content)
    validateSize(resource.content)
    // 两句话一条文案（Kotlin 也是 `input.arguments.size > 16 || invalidArgument`）。
    // 只收**有限**数值：`Infinity` / `NaN` 经 JSON 会变成 `null`（前者）或直接
    // 无法表达（后者），而它们一路走到 `typed()` 会得到「运行结果与 number 类型不一致」
    // —— 那是「试算算错了」的口气，而真相是「你传的参数不合法」。
    const invalid = input.arguments.some((value) => {
      if (typeof value === 'number') return !Number.isFinite(value)
      if (typeof value === 'string') return value.length > 16384
      if (typeof value === 'boolean') return false
      return true
    })
    if (input.arguments.length > 16 || invalid) {
      throw platformError('validation', '试算参数最多 16 项，仅接受数值、文本或布尔值')
    }
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      await this.repository.lockAggregate(session, tenantLockKey(tenantId))
      const state = await this.readState(session, tenantId)
      const existing = validateIdentity(state.assets, resource)
      let devices: Promise<ReadonlySet<string>> | null = null
      await requireContentDevice(
        resource.content,
        () => (devices ??= this.repository.deviceIdsOf(session, tenantId)),
      )
      return {
        revision: state.revision,
        assets: state.assets.filter((asset) => asset.kind !== 'SCREEN'),
        resource: draftAssetOf(
          existing?.id ?? 'draft',
          resource.code,
          resource.name,
          resource.kind,
          resource.content,
        ),
        devices: await (devices ?? this.repository.deviceIdsOf(session, tenantId)),
      }
    })
  }

  /**
   * 画面的**运行态写**：只改内部变量的当前值（Kotlin `setInternalVariable()`，`ScadaAssetStore.kt:302`）。
   *
   * 与 `saveResource()` 的三处差别，全是「运行态不该能改结构」的直接后果：
   *
   * 1. **不接受客户端给的内容**：`content` 是「库里那条 + 一个 `value`」拼出来的，
   *    客户端只能定 `value`。走 `saveResource()` 会让运行态具备「改表达式、改设备绑定」
   *    的能力，而画面动作的唯一合法用途是「改一个内部变量的当前值」。
   * 2. **`source` 必须是 `INTERNAL`**：写设备点有另一条路（`WRITE_DEVICE`，要会话），
   *    计算变量是「算出来的」不该被覆盖，接口变量来自外部请求。这条判据的一句话是
   *    `只有内部变量允许由画面动作写入：X`。
   * 3. **内容没变就短路、不推进修订**：`content == existing.content` 返回上一次的快照
   *    而不是 409 —— 运维连点两次同一个值不该让整库的乐观锁失效一次。
   *
   * 四步次序照抄：
   *
   * | 步 | 判据 | 文案 |
   * | --- | --- | --- |
   * | 1 | `authorizeWrite`（工程权限） | `需要工程权限` |
   * | 2 | 按 `code` 找 `VARIABLE` | `变量不存在或不属于当前租户：X` |
   * | 3 | `source === 'INTERNAL'` | `只有内部变量允许由画面动作写入：X` |
   * | 4 | `validateResource` + `validateSize` | 与保存同一个函数、同一句 |
   *
   * 第 4 步不可省：`value` 是任意 JSON，一个 `{"a":1}` 会让变量从 `number` 变成对象，
   * 而 `validateVariableContent()` 的 `internalValueMatches()` 就是查这件事。
   * 之后 `persist()` 会再跑一次快照校验（变量没有内联图元，对它是空操作），
   * 与「每次提交都过同一道关」那条规则一致。
   */
  async setInternalVariable(
    context: HttpContext,
    code: string,
    value: unknown,
  ): Promise<ScadaAssetState> {
    authorizeWrite(context)
    const tenantId = requireTenant(context)
    const operatorId = userIdOf(context)
    return this.repository.transact(async (session) => {
      const previous = await this.lockedState(session, tenantId)
      const variables = previous.assets.filter((asset) => asset.kind === 'VARIABLE' && asset.code === code)
      // `find` 而不是 `singleOrNull`：`code` 在真库上有唯一索引（`tenant_id, kind, code`），
      // 同 code 两行是不该存在的状态。这里用 `find` 与 Kotlin 逐字一致。
      const existing = variables[0]
      if (existing === undefined) {
        throw platformError('notFound', `变量不存在或不属于当前租户：${code}`)
      }
      if (existing.content.source !== 'INTERNAL') {
        throw platformError('validation', `只有内部变量允许由画面动作写入：${code}`)
      }
      const content: Record<string, unknown> = { ...existing.content, value }
      await validateResourceContent('VARIABLE', content)
      validateSize(content)
      if (deepEqual(existing.content, content)) {
        // 内容没变：回上一次的快照，不落库、不推进修订。
        // 这条短路在「操作员连点两次同一个值」时是常态，不是优化：
        // 少了它，每点一次都会让所有画布的乐观锁失效一次。
        return previous
      }
      await this.persist(
        session,
        {
          id: existing.id,
          expectedRevision: existing.revision,
          code: existing.code,
          name: existing.name,
          kind: existing.kind,
          content,
        },
        existing,
        tenantId,
        operatorId,
      )
      await this.repository.advance(session, tenantId)
      return this.readState(session, tenantId)
    })
  }

  /**
   * 控制逻辑试算读库（Kotlin `controlPreviewState()`，`ScadaAssetStore.kt:707`）。
   *
   * 与 {@link previewState} 的四处差别，全是「试算的是**已保存**的那一条」的后果：
   *
   * 1. **不收草稿**，只收 `assetId`：未保存的控制逻辑没有 id，也没有「插进引用图」这回事。
   * 2. **`mode` 白名单在这里**（`fbd` / `sfc`）而不是在求值器里：Kotlin 那句
   *    `请选择功能块图或顺序功能图` 在 store 层，求值器的 `controlInputs()` 里还有
   *    一句同义的兜底（`请选择控制逻辑及图类型`）。**两句都留着** —— 前者是
   *    协议层的参数判据，后者是求值器对「传进来的资源根本不是控制逻辑」的拒绝。
   * 3. **`state` 也过 `validateSize`**：SFC 的临时状态是调用方带上来的 JSON，
   *    一个 4 MiB 的 `since` 表能让求值器遍历几百万个键。它与资产内容同一个上限，
   *    因为 Kotlin 那边就是 `validateSize(input.state.orEmpty())`。
   * 4. **返回全部资产**（不滤画面）：`controlInputs()` 要沿引用图取变量依赖，
   *    而它的分析范围是「除控制逻辑之外的全部资产」，滤掉画面会让画面里按 id
   *    绑定的位号在依赖链上出现断口 —— 虽然控制逻辑不引用画面，但 `assets.mjs`
   *    的 `analyzeAssetReferences()` 是全量入参，少一类资产就可能少一条传递边。
   */
  async controlPreviewState(
    context: HttpContext,
    input: ScadaControlPreviewInput,
  ): Promise<ScadaPreviewState> {
    authorizeWrite(context)
    if (input.mode !== 'fbd' && input.mode !== 'sfc') {
      throw platformError('validation', '请选择功能块图或顺序功能图')
    }
    validateSize(input.state ?? {})
    const tenantId = requireTenant(context)
    return this.repository.transact(async (session) => {
      await this.repository.lockAggregate(session, tenantLockKey(tenantId))
      const state = await this.readState(session, tenantId)
      // `singleOrNull` 而不是 `find`：Kotlin 用 `singleOrNull`，同 id 两行是一个
      // 不该存在的状态（主键唯一），而它在那里的表现为「查不到」→ 404。
      // 这里用 `find` 会让同一份坏数据在两端给出不同答案，所以照抄 `singleOrNull`。
      const matches = state.assets.filter(
        (asset) => asset.id === input.assetId && asset.kind === 'CONTROL_LOGIC',
      )
      const resource = matches.length === 1 ? matches[0] : undefined
      if (resource === undefined) {
        throw platformError('notFound', '控制逻辑不存在或已归档')
      }
      requireRevision(input.expectedRevision, resource.revision)
      return {
        revision: state.revision,
        assets: state.assets,
        resource,
        devices: await this.repository.deviceIdsOf(session, tenantId),
      }
    })
  }

  /**
   * 租户快照 `readState()`：状态行 + 非图元资产 + 全局图元目录。
   *
   * 两段拼接的顺序会进响应（前端按它渲染目录树），所以「非图元在前、图元在后」
   * 不是随意选择 —— 与 Kotlin 的 `rows(...) + readSymbols(...)` 同序。
   */
  private async readState(
    session: AssetSession,
    tenantId: string,
    symbols?: readonly ScadaAssetView[],
  ): Promise<ScadaAssetState> {
    const state = await this.repository.stateOf(session, tenantId)
    const assets = [
      ...await this.repository.assetsOf(session, tenantId),
      // 传了快照就不再回表（Kotlin `symbols ?: readSymbols(connection)`）：
      // 保存路径刚在同一个事务里读过图元，再读一次纯属重复，而且两份可能不一致
      // —— 事务内不会，但「同一份数据读两次」这种写法会让后来的人以为是两批。
      ...(symbols ?? await this.repository.symbols(session)),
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
  private async lockedState(session: AssetSession, tenantId: string): Promise<ScadaAssetState> {
    await this.repository.lockAggregate(session, SYMBOL_LOCK_KEY)
    await this.repository.lockAggregate(session, tenantLockKey(tenantId))
    await this.repository.ensureStateRow(session, tenantId)
    return this.readState(session, tenantId)
  }

  /**
   * 图元快照（`symbolState()`）：**不读状态行、不读租户资产**。
   *
   * 三个字段的取值就是 Kotlin 的 `ScadaAssetState(true, "0", symbols, emptyMap())`：
   *
   * - `initialized` 恒 `true`：图元目录没有「还没初始化」这个状态（内置图元随迁移
   *   种入，目录永远是存在的）；
   * - `revision` 恒 `"0"`：图元写入不推进任何租户的聚合修订，回一个假的递增会让
   *   画布误以为「本租户的资产也变了」而去重拉 `/state`；
   * - `layout` 恒 `{}`：布局是租户的，图元没有。
   *
   * 两个重载合成一个（Kotlin 有 `symbolState(connection)` 与 `symbolState(symbols)`）：
   * 这里只保留「拿一份已有的图元列���拼状态」这一半，读库由调用方显式写
   * `await this.symbolsState(session)`（内部走 `repository.symbols()`，那里带同标识冲突判定）。
   */
  private symbolsState(assets: readonly ScadaAssetView[]): ScadaAssetState {
    return {
      initialized: true,
      revision: '0',
      assets: [...assets],
      layout: {},
    }
  }

  /**
   * 读库取图元目录再拼成状态（Kotlin `symbolState(connection)`）。
   *
   * `repository.symbols()` 会顺带判「全局同标识冲突」（真库里那条全局唯一索引是后加的，
   * 加之前可能已种进重复行）—— 那条 409 的文案指向「运行迁移预检」，所以读路径也要过它。
   *
   * 不叫 `symbolsState(session)` 做成重载：同名同参的两个声明在 TS 里只能表达
   * 「一个签名、一个实现」，而这两个是**真正不同的两件事**（一个拼、一个读库）。
   */
  private async readSymbolsState(session: AssetSession): Promise<ScadaAssetState> {
    return this.symbolsState(await this.repository.symbols(session))
  }

  /**
   * 图元写入后的返回状态（`symbolSaveState()`）。
   *
   * 两支的差别是**给谁看**：
   *
   * | 条件 | 返回 |
   * | --- | --- |
   * | 有租户上下文且是工程权限（`*:*` / `scada:engineering:access`） | 租户全量状态，图元用**事务里已有的那份快照**拼（`readState(session, tenantId, symbols)`，不回表重读） |
   * | 其余 | 图元快照 |
   *
   * 为什么第一支要多读一遍租户资产：图元保存与工程视角的保存共用一条返回契约，
   * 工程端拿到的必须是「整个资产库现在长什么样」。而图元那一支只取 `.assets`
   * 里的 `SYMBOL`，所以两支对 `PUT /symbols` 的**响应**是同一份 —— 这一支的
   * 价值在 `PUT /resource` 的返回（下一轮），保留它是因为它与 Kotlin 同形，
   * 下一个人不必再猜「这里少了一个分支吗」。
   */
  private async symbolSaveState(
    context: HttpContext,
    session: AssetSession,
    symbols: readonly ScadaAssetView[],
  ): Promise<ScadaAssetState> {
    const permissions = context.principal?.permissions ?? []
    const engineering = permissions.includes(WILDCARD_PERMISSION)
      || permissions.includes(ENGINEERING_PERMISSION)
    const tenantId = visitTenantIdOf(context)
    if (tenantId !== null && engineering) {
      // 传了 `symbols` 就不再回表读图元（Kotlin `readState(connection, symbols = symbols)`）。
      return this.readState(session, tenantId, symbols)
    }
    return this.symbolsState(symbols)
  }

  /**
   * 写一条资产并返回落库后的快照（Kotlin `persist()`，`:1018`）。
   *
   * 快照校验在**这里**做而不是调用方：Kotlin 把 `validateSnapshots()` 放在 `persist()`
   * 的第一行，于是「新建」与「改写」共用同一道关，而「内容没变」的短路分支要在
   * 调用方单独补一次（两处都写了，注释互相指向）。
   *
   * 修订号：新建由库侧 `DEFAULT 1` 决定（这里回 `"1"` 是因为响应要立刻用），
   * 改写走 `revision = revision + 1`（由仓库的 SQL 算，进程不参与）。
   *
   * `tenant_id` 是 `kind === "SYMBOL" ? 0 : tenant()` —— 图元是全局目录。
   * 这一轮只有图元能走到这里，非图元支随 `PUT /resource` 落地。
   */
  private async persist(
    session: AssetSession,
    input: ScadaResourceSave,
    existing: ScadaAssetView | null,
    tenantId: string,
    operatorId: number | null,
    allocatedId?: string,
  ): Promise<ScadaAssetView> {
    // `validateSnapshots()` 只有 `SYMBOL` 与 `SCREEN` 两支有内容（`ScadaAssetStore.kt:1163`）：
    // 变量与函数的内容是标量 + 表达式，没有「内联图元快照」这回事。所以这里按 kind
    // 分叉而不是无条件跑 —— 图元那一支会去 `iot_scada_asset` 里逐个核版本，对
    // 点表批量写入的上千行来说那是纯白工。
    if (input.kind === 'SYMBOL') {
      await this.validateSymbolSnapshots(session, input.code, input.name, input.content)
    }
    if (input.kind === 'SCREEN') {
      // `PUT /drawings` 在调用 `persist()` **之前**已经对整批画面跑过同一句
      // （Kotlin `saveDrawings()` 的第 7 步），这里再来一次是**照抄的重复**：
      // Kotlin 的 `persist()` 第一行就是 `validateSnapshots()`，而 `saveDrawings()`
      // 也单独调了一次。理由是要让「写库助手自己保证内容合法」这件事恒成立 ——
      // 少这一句，将来任何新的调用方都会绕过这道关。代价是一次纯内存遍历
      // （快照里没有 `composition` 时 `verify` 只查一次版本）。
      await this.validateScreenSnapshots(session, input.content)
    }
    const json = JSON.stringify(input.content)
    if (existing === null) {
      // `allocatedId` 只有 `POST /bundle` 会传：工程包导入必须**先发号、再还原引用**
      // （见 `importBundleUnlocked()`），于是真正落库的那一行必须用同一个号 ——
      // 否则包里那些按 code 还原出来的 `variableId` 会指向一个不存在的行，
      // 症状是「导入成功、画面里的位号全是 `--`」，而用例几乎抓不到。
      //
      // Kotlin 对应的是 `persist(connection, input, existing, allocatedId)` 的第四参
      // （`ScadaAssetStore.kt:1018` 的 `val id = allocatedId ?: ids.generate(null)`）。
      const id = allocatedId ?? legacyIdGenerator.next()
      await this.repository.insertAsset(session, {
        id,
        tenantId,
        code: input.code,
        name: input.name,
        kind: input.kind,
        content: json,
      })
      await this.recordChange(session, {
        assetId: id,
        tenantId,
        code: input.code,
        name: input.name,
        kind: input.kind,
        action: 'CREATE',
        // 新建的修订固定是 1（Kotlin `recordChange(..., "CREATE", 1, json)`），
        // 与 `iot_scada_asset.revision` 的列默认值同一个数。
        revision: '1',
        operatorId,
        json,
      })
      return {
        id,
        code: input.code,
        name: input.name,
        kind: input.kind,
        revision: '1',
        content: input.content,
      }
    }
    // 「内容与名称都没变」的行**原样返回**，不落库、不写历史、不推进单行修订
    // （Kotlin `persist()` 的 `if (existing.name == input.name && existing.content == input.content) return existing`）。
    //
    // 这一句在 `PUT /drawings` 上是**必需**的，不是优化：一次保存会把租户里
    // 全部画面整份传上来，其中绝大多数一个字节都没变。少了这一句，改一张画面会让
    // 其余 499 张各自 `revision=revision+1` 并各写一条 `UPDATE` 历史 —— 审计面板
    // 被 500 条噪声填满，而且每张画面下一次提交都会撞上一次假冲突。
    //
    // 对本轮之前的两个调用方无害：`saveTable()` 只把 `CREATE`/`UPDATE` 行进交，
    // `saveSymbol()` 在调用前已经自己判过一次相同条件 —— 走到这里都已经是「有变化」。
    //
    // `deepEqual` 而不是 `===`：`content` 是刚 `JSON.parse` 出来的新对象，
    // 引用相等永远是 `false`。键序无关（Kotlin 的 `Map.equals` 也是按 entries 比）。
    if (existing.name === input.name && deepEqual(existing.content, input.content)) {
      return existing
    }
    await this.repository.updateAsset(session, {
      id: existing.id,
      name: input.name,
      content: json,
    })
    // `code` / `kind` 写回的是**请求里的**值：`validateIdentity` 已经判过它们与
    // 旧行相同，所以两者等价；写请求那一份是为了与 Kotlin 逐字对齐。
    const revision = String(BigInt(existing.revision || '0') + 1n)
    await this.recordChange(session, {
      assetId: existing.id,
      tenantId,
      code: input.code,
      name: input.name,
      kind: input.kind,
      action: 'UPDATE',
      revision,
      operatorId,
      json,
    })
    return {
      id: existing.id,
      code: input.code,
      name: input.name,
      kind: input.kind,
      revision,
      content: input.content,
    }
  }

  /**
   * 图元快照校验（`validateSnapshots()` 的图元支，`ScadaAssetStore.kt:1164`）。
   *
   * 两件事：
   *
   * 1. **根图元不得自带 `assetVersion`**：根图元正要被写入，它的版本由这次写入决定，
   *    带一个「我自己是第几版」等于让客户端声明身份。子快照可以带（它们引用的是
   *    别处的真实版本）。
   * 2. **每个子快照都要能对回库里某个真实版本**（`verifySnapshotVersion`）：
   *    画面的图元快照是内联的整份定义，不核的话「引用了某个自定义图元、但内容
   *    是手改的」会静默存进库，而运行期按内联内容渲染 —— 与目录里那一份不一致。
   *
   * 画面支（`kind === "SCREEN"`）不在这一轮：它要 `drawingSymbolSnapshots()` 逐个核，
   * 而那条路径属于 `validateDrawingReferences`（`PUT /drawings`、`POST /pages`）。
   * 这里不写一个「只有图元会走到」的 `switch`：等到写侧搬过来时它会自然出现。
   */
  private async validateSymbolSnapshots(
    session: AssetSession,
    code: string,
    name: string,
    content: Record<string, unknown>,
  ): Promise<void> {
    if (Object.hasOwn(content, 'assetVersion')) {
      throw platformError('validation', '保存根图元不能携带自身 assetVersion')
    }
    // Kotlin `content + mapOf("code" to code, "name" to name)`：请求体里的
    // `code` / `name` 覆盖内容里可能存在的同名字段（前端两个对话框字段不同步时会这样）。
    const root: Record<string, unknown> = { ...content, code, name }
    await validateSymbolSnapshot(root, async (snapshot) => {
      // Kotlin `if (snapshot !== root)`：根图元不核自己（它正要被写入）。
      // 引用比较而不是结构比较 —— `validateSymbolSnapshot` 把根对象原样回传，
      // 建一个新对象会让「哪些是子快照」变得不可判。
      if (snapshot !== root) {
        await this.verifySnapshotVersion(session, snapshot)
      }
    })
  }

  /**
   * 按 kind 分派快照校验（Kotlin `validateSnapshots(connection, kind, code, name, content)`，`:1164`）。
   *
   * 三分支：`SYMBOL` → {@link validateSymbolSnapshots}、`SCREEN` →
   * {@link validateScreenSnapshots}、其余**什么都不做**。第三支不是漏写：
   * 变量/函数/脚本/流程/控制逻辑/接口/大屏的内容里没有「内联图元快照」这回事。
   *
   * 这个分派器只在 `POST /restore-resource` 里用（`persist()` 里是两支内联的 if）。
   * 单独抽出来是因为恢复的 kind 是**数据驱动**的 —— 它来自归档行而不是请求，
   * 写成三行内联 if 会让「为什么 `persist()` 那两处不共用一个函数」变成一个
   * 需要解释两遍的问题；而 `persist()` 那两处的 if 各自带了「`PUT /drawings` 已跑过
   * 一遍」这类上下文，合成一个函数反而丢信息。
   */
  private async validateSnapshots(
    session: AssetSession,
    kind: string,
    code: string,
    name: string,
    content: Record<string, unknown>,
  ): Promise<void> {
    if (kind === 'SYMBOL') {
      await this.validateSymbolSnapshots(session, code, name, content)
      return
    }
    if (kind === 'SCREEN') {
      await this.validateScreenSnapshots(session, content)
    }
  }

  /**
   * 画面快照校验（`validateSnapshots(kind = "SCREEN")`，`ScadaAssetStore.kt:1176`）。
   *
   * ```kotlin
   * if (kind == "SCREEN") drawingSymbolSnapshots(content).forEach { snapshot ->
   *     validateSymbolSnapshot(snapshot) { verifySnapshotVersion(connection, it) }
   * }
   * ```
   *
   * 与图元那一支（{@link validateSymbolSnapshots}）的**两处**不同，都不是笔误：
   *
   * 1. **没有「根」**：画面的内容不是图元，所以 `drawingSymbolSnapshots()` 取出来的
   *    每一个内联快照都是「子」—— 连最外层那个也要核版本。图元那一支要跳过根
   *    （它正要被写入），这里没有可跳过的东西。
   * 2. **没有 `assetVersion` 的禁止**：那句「保存根图元不能携带自身 assetVersion」
   *    只针对图元。画面上的节点快照**必须**带版本，否则 `verifySnapshotVersion()`
   *    会判「自定义图元快照需要真实的资产 id 和整数 revision」。
   *
   * 次序由 `validateSymbolSnapshot()` 自己保证（`validateSymbolContent` → `verify`
   * → 下钻），这里只负责逐个喂进去：顺序 DFS 而不是 `Promise.all` —— 报错次序
   * 是契约（同一份坏快照在两个实现上必须报同一句话）。
   */
  private async validateScreenSnapshots(
    session: AssetSession,
    content: Record<string, unknown>,
  ): Promise<void> {
    for (const snapshot of drawingSymbolSnapshots(content)) {
      await validateSymbolSnapshot(snapshot, async (value) => {
        await this.verifySnapshotVersion(session, value)
      })
    }
  }

  /**
   * 画面的**直接设备绑定**归属校验（Kotlin `validateDrawingDevices()`，`:797`）。
   *
   * 只看一种节点：带 `binding.deviceId` 而**没有** `binding.variableId` 的。
   * 有 `variableId` 的那种由 `validateDrawingReferences()` 判「变量属于本租户」——
   * 变量已经在保存时校验过自己的设备，画面这边再查一次等于同一件事问两遍。
   *
   * 两句文案是两种不同的修法，不能合并：
   *
   * | 判据 | 结局 | 用户该做什么 |
   * | --- | --- | --- |
   * | `deviceId` 不是 int64 文本 | 400 `设备变量需要有效的设备标识` | 重新选一台设备（数据坏了） |
   * | 不在本租户可用设备里 | 403 `变量只能引用当前租户内的设备` | 换一台本租户的设备 |
   *
   * 设备集合由调用方**惰性**提供（`deviceSet()`）：一次提交里没有任何直接绑设备的
   * 节点时，那一句两表 JOIN 一次都不发。Kotlin 是逐个绑定查一次
   * （`validateDevice()` 里的 `SELECT … WHERE d.id=?`），判据相同、成本不同 ——
   * 集合版在一次提交里少发 N-1 句，而这里 N 可能上百。
   *
   * 比较走**规范十进制文本**：库里的 id 是 `bigint`（PG 交回字符串、sql.js 交回
   * number），而请求里的 `deviceId` 是任意文本 —— `"007"` 与 `7` 是同一台设备
   * （Kotlin 的 `toLongOrNull()` 之后按 `long` 比），所以两边都规整成十进制串再比。
   */
  private async validateDrawingDevices(
    content: Record<string, unknown>,
    deviceSet: () => Promise<ReadonlySet<string>>,
  ): Promise<void> {
    const drawing = content.scadaDrawing
    if (!isRecord(drawing)) {
      return
    }
    const objects = [
      ...(Array.isArray(drawing.nodes) ? drawing.nodes : []),
      ...(Array.isArray(drawing.shapes) ? drawing.shapes : []),
    ]
    for (const value of objects) {
      if (!isRecord(value) || !isRecord(value.binding)) {
        continue
      }
      const binding = value.binding
      if (binding.variableId !== undefined && binding.variableId !== null) {
        continue
      }
      if (binding.deviceId === undefined || binding.deviceId === null) {
        continue
      }
      // `binding["deviceId"] as? String ?: throw ValidationException(…)`：
      // 数字型 deviceId 在 JVM 上也是 400（`as? String` 给 null），不是「自动转文本」。
      const deviceId = typeof binding.deviceId === 'string' ? binding.deviceId : null
      const canonical = deviceId === null ? null : int64TextOf(deviceId)
      if (canonical === null) {
        throw platformError('validation', '设备变量需要有效的设备标识')
      }
      if (!(await deviceSet()).has(canonical)) {
        throw platformError('authorization', '变量只能引用当前租户内的设备')
      }
    }
  }

  /**
   * 一份子快照必须对回库里某个真实版本（`verifySnapshotVersion()`，`:1186`）。
   *
   * 四条判定：
   *
   * 1. **内置图元（不带 `custom_`）不能声明 `assetVersion`**：它们的版本随迁移走，
   *    客户端声明一个版本号就成了「伪造升级来源」。不带版本就直接放行 ——
   *    内置图元按 code 就能定位，内容由画面带不带内联定义决定。
   * 2. **`custom_` 图元必须带一个形状正确的版本**：键恰为 `{id, revision}`、
   *    `id` 匹配 `[A-Za-z0-9_-]{1,80}`、`revision` 是 1…2^53-1 的整数。
   *    上限取 `Number.MAX_SAFE_INTEGER` 而不是 int64 上限：这个数字是从 JSON
   *    读出来的 double，超过 2^53 的整数在 JS 里已经不可信（Kotlin 同一句
   *    `9007199254740991.0` 也是这个理由）。
   * 3. **`id` 还要能当主键**（> 0）——「形状正确」与「能查到」是两件事。
   * 4. **内容必须与那一版真实资产一致**（`normalizedSnapshot` 之后深比较）：
   *    版本号对了但内容被改过，就是「客户端拿旧定义冒充版本」。
   *
   * 取数面是 {@link ScadaAssetRepository.symbolVersionOf}（先活行、后变更历史）。
   */
  private async verifySnapshotVersion(
    session: AssetSession,
    snapshot: Record<string, unknown>,
  ): Promise<void> {
    // `code` 一定存在且是字符串：`validateSymbolSnapshot` 在调用 `verify` 之前
    // 已经判过 `code`（`图元快照缺少 code`）。
    const code = String(snapshot.code)
    if (!code.startsWith(CUSTOM_SYMBOL_PREFIX)) {
      if (Object.hasOwn(snapshot, 'assetVersion')) {
        throw platformError('validation', '内置图元不能声明资产版本')
      }
      return
    }
    const version = snapshot.assetVersion
    const keys = isRecord(version) ? Object.keys(version) : []
    const id = isRecord(version) ? version.id : undefined
    const revision = isRecord(version) ? version.revision : undefined
    if (
      keys.length !== 2 || !keys.includes('id') || !keys.includes('revision')
      || typeof id !== 'string' || !SNAPSHOT_ASSET_ID.test(id)
      || typeof revision !== 'number' || !Number.isInteger(revision)
      || revision < 1 || revision > MAX_SAFE_INTEGER
    ) {
      throw platformError('validation', '自定义图元快照需要真实的资产 id 和整数 revision')
    }
    const assetKey = requireInt64Text(id, `图元快照资产 id 无效：${code}`)
    if (BigInt(assetKey) <= 0n) {
      throw platformError('validation', `图元快照资产 id 无效：${code}`)
    }
    const stored = await this.repository.symbolVersionOf(session, assetKey, String(revision))
    if (stored === null) {
      throw platformError('validation', `图元快照版本不存在：${code}`)
    }
    const expected: Record<string, unknown> = { ...stored.content, code: stored.code, name: stored.name }
    const { assetVersion: _dropped, ...actual } = snapshot
    if (!deepEqual(normalizedSnapshot(expected), normalizedSnapshot(actual))) {
      throw platformError('validation', `图元快照内容与真实资产版本不一致：${code}`)
    }
  }

  /**
   * 追加一条变更历史（Kotlin `recordChange()`，`:1056`）。
   *
   * `json` 是**已序列化**的内容：写入与历史共用同一份字节，所以摘要与字节数
   * 必然与落库的 `content` 一致。让这个助手自己再 `JSON.stringify` 一次会让
   * 「保存」与「历史」各自序列化 —— 键序一致时结果相同，不一致时审计就与事实
   * 对不上，而这种差异在测试里几乎抓不到。
   *
   * `tenant_id` 由图元与非图元分叉（图元记 0），`operator_id` 取当前登录用户
   * （后台运行没有登录态时留空）。
   */
  private async recordChange(
    session: AssetSession,
    row: {
      readonly assetId: string
      readonly tenantId: string
      readonly code: string
      readonly name: string
      readonly kind: string
      readonly action: string
      readonly revision: string
      readonly operatorId: number | null
      readonly json: string
    },
  ): Promise<void> {
    const bytes = utf8.encode(row.json)
    // 摘要只对**内容**计算（不含名称），于是「改名」与「改内容」可以区分；
    // 取前 16 位是因为这一列是 `VARCHAR(32)`，且它只用于两两对比同一份内容。
    const digest = await sha256Hex(bytes)
    await session.recordChange({
      id: legacyIdGenerator.next(),
      assetId: row.assetId,
      // 图元恒记 0（调用方已经传了 0，这里再钉一次是 Kotlin 那一句的逐字照抄：
      // `if (kind == "SYMBOL") 0L else tenant()`）。
      tenantId: row.kind === 'SYMBOL' ? GLOBAL_TENANT_ID : row.tenantId,
      code: row.code,
      name: row.name,
      kind: row.kind,
      action: row.action,
      revision: row.revision,
      operatorId: row.operatorId,
      digest: digest.slice(0, 16),
      contentBytes: bytes.length,
      contentSnapshot: row.json,
    })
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
    tenantId: string,
    operatorId: number | null,
  ): Promise<void> {
    await this.repository.archiveAsset(session, asset.id)
    await this.recordChange(session, {
      assetId: asset.id,
      tenantId,
      code: asset.code,
      name: asset.name,
      kind: asset.kind,
      action: 'DELETE',
      // `BigInt` 而不是 `Number`：修订号是 `bigint` 的十进制投影，转 double 会丢精度，
      // 而这里算错的表现是「历史行的修订与资产行差一」。
      revision: String(BigInt(asset.revision || '0') + 1n),
      operatorId,
      json: JSON.stringify(asset.content),
    })
  }
}

/**
 * 恢复一条归档资产时的配额判据（Kotlin `restoreResource()` 的四个独立 `if`，`:930`）。
 *
 * 与 `saveResource()` 的 {@link countedKindsOf} / {@link maximumOf} **不能共用**，
 * 四条差异都是语义：
 *
 * | kind | 保存那一支 | 恢复这一支 |
 * | --- | --- | --- |
 * | `VARIABLE` / `FUNCTION` | 合并 1000 | 合并 1000（唯一相同的一条） |
 * | `SYMBOL` | 1000 | 1000 |
 * | `CONTROL_LOGIC` | 200 | 200 |
 * | `API` | 500 | 500 |
 * | `DASHBOARD` | 200 | **不判** |
 * | `FLOW` / `SCRIPT` | 落到「变量与函数」那 1000 里 | **不判** |
 * | `SCREEN` | 走 `PUT /drawings`，这里到不了 | 500（由调用方判，因为那时还没有 `layout` 的事） |
 *
 * 恢复不判大屏/流程/脚本的配额，是因为恢复是「把已经存在过的东西拿回来」：
 * 一个装满 1000 个变量的租户仍然应该能把归档的流程恢复回来。共用
 * `countedKindsOf()` 会让恢复多挡下 `FLOW`/`SCRIPT` 两类。
 */
async function requireRestoreQuota(
  assets: readonly ScadaAssetView[],
  kind: string,
): Promise<void> {
  const count = (kinds: readonly string[]): number =>
    assets.filter((asset) => kinds.includes(asset.kind)).length
  if (kind === 'VARIABLE' || kind === 'FUNCTION') {
    if (count(['VARIABLE', 'FUNCTION']) >= 1000) {
      throw platformError('validation', '一个租户最多保存 1000 个变量与函数')
    }
    return
  }
  if (kind === 'SYMBOL') {
    if (count(['SYMBOL']) >= SYMBOL_MAXIMUM) {
      throw platformError('validation', '全局目录最多保存 1000 个图库图元')
    }
    return
  }
  if (kind === 'CONTROL_LOGIC') {
    if (count(['CONTROL_LOGIC']) >= 200) {
      throw platformError('validation', '一个租户最多保存 200 个控制逻辑')
    }
    return
  }
  if (kind === 'API') {
    if (count(['API']) >= API_MAXIMUM) {
      throw platformError('validation', '一个租户最多保存 500 个接口资产')
    }
  }
  // `DASHBOARD` / `FLOW` / `SCRIPT`：Kotlin 那一串 `if` 里没有它们。
}

/**
 * 工程包内**单条资产**的内容与设备判据（Kotlin `conflictCodes()` 的 `when`，`ScadaAssetStore.kt:880`）。
 *
 * ## 四支的宽度与保存路径**不同**，这是照抄
 *
 * | kind | 内容校验 | 设备归属 |
 * | --- | --- | --- |
 * | `SCREEN` | 不跑 `validateResourceContent` | `validateDrawingDevices()`（图纸节点） |
 * | `VARIABLE` | `validateResourceContent` | `requireContentDevice()`（`source === "DEVICE"`） |
 * | `DASHBOARD` | `validateResourceContent` | `requireDashboardDevices()`（无 `variableId` 的组件） |
 * | `FLOW` | `validateResourceContent` | `requireFlowDevices()`（`DEVICE_READ` / `DEVICE_WRITE`） |
 * | 其余（含 `CONTROL_LOGIC` / `API` / `SYMBOL` / `SCRIPT`） | `validateResourceContent` | **`requireDashboardDevices()`** |
 *
 * 最后一行看着像 Kotlin 的疏漏（`CONTROL_LOGIC` 去查大屏设备，恒为空），但它**不是**：
 * 换成流程那一支会让 `SCRIPT` 也去查设备，而脚本内容里没有 `nodes[].type`
 * —— `requireFlowDevices()` 对它同样恒为空，可一旦有人给脚本加上 `nodes`，
 * 两支的行为就会分叉。照抄这一支的宽度，别「顺手修」：修了会让某些包在 TS 上被拒、
 * 在 JVM 上通过，而用户没法解释为什么同一个包两台机器结论不同。
 *
 * `SCREEN` 为什么不跑 `validateResourceContent`：`validateResourceContent` 是
 * 「按 kind 分派到八支校验器」的那个总入口，里面**没有** `SCREEN` 支
 * （画面走 `validateDrawingReferences` + `drawingSymbolSnapshots`，见
 * `asset-validation.ts`）。调它只会落到兜底那句 400。Kotlin 同样不调。
 */
async function validateBundleContent(
  kind: string,
  content: Record<string, unknown>,
  universe: readonly ScadaAssetView[],
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  if (kind === 'SCREEN') {
    // 图纸的图元引用在 `universe` 上判（不是当时的租户快照）：导入后的候选集
    // 才是用户会看到的那个世界。
    await validateDrawingReferences(content, universe)
    await requireDrawingDevices(content, deviceSet)
    return
  }
  await validateResourceContent(kind, content)
  if (kind === 'VARIABLE') {
    await requireContentDevice(content, deviceSet)
    return
  }
  if (kind === 'FLOW') {
    await requireFlowDevices(content, deviceSet)
    return
  }
  await requireDashboardDevices(content, deviceSet)
}

/**
 * 图纸节点的**直接**设备绑定（Kotlin `validateDrawingDevices()`，`ScadaAssetStore.kt:797`）。
 *
 * 与 `ScadaAssetService#validateDrawingDevices`（私有方法）是同一份判据，
 * 复制到模块级是因为工程包的逐条校验在**事务体之外的辅助函数**里跑，拿不到
 * `this`。改成「service 私有方法转发到这个函数」会让两个名字指一件事，
 * 所以两边各自实现一次 —— 代价是 20 行重复，收益是「谁在什么时候跑它」一目了然。
 *
 * 只看「有 `deviceId` 而**没有** `variableId`」的节点：有变量的那种由
 * `validateDrawingReferences()` 判「变量属于本租户」，而变量自己在保存时已校验过设备。
 */
async function requireDrawingDevices(
  content: Record<string, unknown>,
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  const drawing = content.scadaDrawing
  if (!isRecord(drawing)) {
    return
  }
  const objects = [
    ...(Array.isArray(drawing.nodes) ? drawing.nodes : []),
    ...(Array.isArray(drawing.shapes) ? drawing.shapes : []),
  ]
  for (const value of objects) {
    if (!isRecord(value) || !isRecord(value.binding)) {
      continue
    }
    const binding = value.binding
    if (binding.variableId !== undefined && binding.variableId !== null) {
      continue
    }
    if (binding.deviceId === undefined || binding.deviceId === null) {
      continue
    }
    await requireDeviceOf(binding.deviceId, deviceSet)
  }
}

/**
 * 一条异常的可读说明。
 *
 * `runCatching { … }.onFailure { add(code to (it.message ?: "兜底句")) }` 的等价物：
 * 非 `Error` 的抛出（`throw "x"`、`throw {…}`）在 JS 里合法，而 `.message` 会是
 * `undefined` —— 那种情况下给兜底句，而不是把 `undefined` 拼进用户可见的文案。
 */
function messageOf(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }
  return fallback
}

/**
 * 把恢复的画面补回 `layout` 的 `views` 与 `navigation.items`
 * （Kotlin `restoreResource()` 的画面支，`:952`）。
 *
 * 两条判据都是「**没有才加**」：`views.none { it["id"] == code }` 与
 * `items.none { it["view"] == code }`。所以这个函数是幂等的 —— 一份已经含有该画面
 * 的布局原样返回。这不只是优化：`layout` 是整份写回的，无脑 append 会让用户
 * 反复恢复/归档同一张画面后，目录树里出现一串重复项。
 *
 * ## `editor` 取值的依据
 *
 * `content` 里有 `scadaDrawing` 才是 `drawing`，否则 `unsupported`。这是**前端
 * 渲染器的能力声明**：没有图纸内容的画面（历史遗留的空壳行）用组态画布打不开，
 * 标成 `unsupported` 会让目录树显示成「不支持的画面」而不是一个空白画布。
 *
 * ## 为什么导航项的图标写死 `dashboard`
 *
 * Kotlin 也写死。`layout.navigation.items` 的 `icon` 是 Element Plus 的图标名，
 * 而恢复路径拿不到「这张画面本来用什么图标」——那个信息不在 `iot_scada_asset` 里。
 * 给一个通用图标比让后端猜（比如按名称猜）更可预期。
 *
 * 返回新对象而不是原地改 `previous.layout`：`previous.layout` 属于那份快照，
 * 原地改会让「短路分支返回 `previous`」那条路径把改动带出去。
 */
function layoutWithRestoredScreen(
  layout: Record<string, unknown>,
  screen: ScadaAssetView,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...layout }
  const views = Array.isArray(next.views) ? next.views : []
  if (!views.some((view) => isRecord(view) && view.id === screen.code)) {
    next.views = [
      ...views,
      {
        id: screen.code,
        name: screen.name,
        editor: Object.hasOwn(screen.content, 'scadaDrawing') ? 'drawing' : 'unsupported',
      },
    ]
  }
  const navigation = isRecord(next.navigation) ? { ...next.navigation } : {}
  const items = Array.isArray(navigation.items) ? navigation.items : []
  if (!items.some((item) => isRecord(item) && item.view === screen.code)) {
    navigation.items = [...items, { icon: 'dashboard', view: screen.code, text: screen.name, link: '' }]
  }
  // 只有真的补过导航项才写回 `navigation`：本来没有这个键、也没有该项时，
  // 多写一个空对象会让 `layout` 的字节与恢复前不同（而它进 `iot_scada_state`）。
  if (Object.keys(navigation).length > 0) {
    next.navigation = navigation
  }
  return next
}

/**
 * 新建时的配额「分母」：哪些 kind 一起算（Kotlin `saveResource()` 的 `counted`）。
 *
 * 只有两处是多个 kind：`VARIABLE` 与 `FUNCTION` 共用 1000 的额度（同一个 code 不能
 * 既当变量又当函数，所以它们本来就是一张命名空间）。其余各算各的 —— 把大屏与
 * 控制逻辑合起来数是错的：两者是两种完全不同的画布。
 */
function countedKindsOf(kind: string): ReadonlySet<string> {
  if (kind === 'DASHBOARD') return new Set(['DASHBOARD'])
  if (kind === 'SYMBOL') return new Set(['SYMBOL'])
  if (kind === 'CONTROL_LOGIC') return new Set(['CONTROL_LOGIC'])
  if (kind === 'API') return new Set(['API'])
  return new Set(['VARIABLE', 'FUNCTION'])
}

/** 对应的上限（Kotlin 同一个 `when` 的第二个分支）。 */
function maximumOf(kind: string): number {
  if (kind === 'DASHBOARD') return 200
  if (kind === 'SYMBOL') return SYMBOL_MAXIMUM
  if (kind === 'CONTROL_LOGIC') return 200
  if (kind === 'API') return API_MAXIMUM
  return 1000
}

/** 对应的文案（Kotlin 同一个 `when` 的第三个分支，逐字）。 */
function maximumMessageOf(kind: string): string {
  if (kind === 'DASHBOARD') return '一个租户最多保存 200 个大屏'
  if (kind === 'SYMBOL') return '全局目录最多保存 1000 个图库图元'
  if (kind === 'CONTROL_LOGIC') return '一个租户最多保存 200 个控制逻辑'
  if (kind === 'API') return '一个租户最多保存 500 个接口资产'
  return '一个租户最多保存 1000 个变量与函数'
}

/**
 * 保存一条资产时的**引用与设备归属**（Kotlin `saveResource()` 第 8 步的三个分支）。
 *
 * 三支的判据宽度不同，这不是笔误：
 *
 * | kind | 引用判定 | 设备判定 |
 * | --- | --- | --- |
 * | `DASHBOARD` | `validateDashboardReferences`：变量按 **id**、画面按 **code** | `validateDashboardDevices`：只查 `binding.deviceId` 且无 `variableId` 的组件 |
 * | `FLOW` | 无（流程引用别的资产靠 `requireIntact` 的整图分析） | `validateFlowDevices`：只查 `DEVICE_READ` / `DEVICE_WRITE` 节点的 `config.deviceId` |
 * | 其余 | 无 | `validateDevice`：只看 `content.source === 'DEVICE'` 的 `content.deviceId` |
 *
 * `DASHBOARD` 的引用判定**必须**在这里（而不是靠整图分析）：整图分析只判「被引用的
 * 那条资产在不在候选集里」，而大屏按 id 引用变量 —— 一个指向**别的租户**的 id
 * 在候选集里找不到，报的会是「悬空引用」；Kotlin 报的是「大屏引用了不存在或不属于
 * 当前租户的变量」。两句文案指向两种完全不同的排查方向。
 *
 * 设备归属用惰性集合（`deviceSet()`）：一次提交里没有任何直接绑设备的节点时，
 * 那一句两表 JOIN 一次都不发。判据与 Kotlin 逐个 `SELECT … WHERE d.id=?` 相同。
 */
async function validateResourceReferences(
  kind: string,
  content: Record<string, unknown>,
  assets: readonly ScadaAssetView[],
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  if (kind === 'DASHBOARD') {
    validateDashboardReferences(content, assets)
    await requireDashboardDevices(content, deviceSet)
    return
  }
  if (kind === 'FLOW') {
    await requireFlowDevices(content, deviceSet)
    return
  }
  await requireContentDevice(content, deviceSet)
}

/**
 * 大屏组件的**直接**设备绑定（Kotlin `validateDashboardDevices()`，`:771`）。
 *
 * 只看「有 `deviceId` 而**没有** `variableId`」的组件：有变量的那种由
 * `validateDashboardReferences()` 判「变量属于本租户」，而变量自己在保存时已经校验
 * 过设备 —— 再查一次等于同一件事问两遍。
 *
 * 单列成函数而不是内联在 {@link validateResourceReferences} 里，是因为
 * `POST /restore-resource` 的画面支要的是 `validateDrawingDevices()`（图纸节点），
 * 大屏这一支只在保存路径上跑；两条路径各自调用自己那一支，别让「谁该查」
 * 靠读一个 if 的上下文推。
 */
async function requireDashboardDevices(
  content: Record<string, unknown>,
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  const widgets = Array.isArray(content.widgets) ? content.widgets : []
  for (const widget of widgets) {
    const binding = isRecord(widget) && isRecord(widget.binding) ? widget.binding : null
    if (binding === null) {
      continue
    }
    if (binding.variableId !== undefined && binding.variableId !== null) {
      continue
    }
    if (binding.deviceId === undefined || binding.deviceId === null) {
      continue
    }
    await requireDeviceOf(binding.deviceId, deviceSet)
  }
}

/**
 * 流程节点里 `DEVICE_READ` / `DEVICE_WRITE` 的设备归属（Kotlin `validateFlowDevices()`，`:782`）。
 *
 * 其它节点（`SCRIPT` / `CONDITION` / `LOG`…）没有设备概念，所以整支跳过。
 * 保存（`PUT /resource`）与恢复（`POST /restore-resource`）都调这一支 ——
 * Kotlin 那两处也是同一个函数。
 */
async function requireFlowDevices(
  content: Record<string, unknown>,
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  const nodes = Array.isArray(content.nodes) ? content.nodes : []
  for (const node of nodes) {
    if (!isRecord(node)) {
      continue
    }
    if (node.type !== 'DEVICE_READ' && node.type !== 'DEVICE_WRITE') {
      continue
    }
    const config = isRecord(node.config) ? node.config : null
    const deviceId = config?.deviceId
    if (deviceId === undefined || deviceId === null) {
      continue
    }
    await requireDeviceOf(deviceId, deviceSet)
  }
}

/**
 * 内容自己带 `source === "DEVICE"` 时判设备归属（Kotlin `validateDevice()`，`:1146`）。
 *
 * 变量是这样，图元/函数/脚本/控制逻辑/接口**产不出**这种内容（它们的 `source`
 * 是别的枚举），所以这一句在它们身上恒为空 —— 与 Kotlin 逐字一致：那一句
 * 也是先判 `if (content["source"] != "DEVICE") return`，不是按 kind 分派。
 */
async function requireContentDevice(
  content: Record<string, unknown>,
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  if (content.source !== 'DEVICE') {
    return
  }
  await requireDeviceOf(content.deviceId, deviceSet)
}

/**
 * 一台设备必须在**本租户可用设备**里（Kotlin `validateDevice()`，`:1146`）。
 *
 * 两句文案是两种不同的修法：
 *
 * | 判据 | 结局 | 用户该做什么 |
 * | --- | --- | --- |
 * | `deviceId` 不是 int64 文本 | 400 `设备变量需要有效的设备标识` | 重新选一台设备（数据坏了） |
 * | 不在本租户可用设备里 | 403 `变量只能引用当前租户内的设备` | 换一台本租户的设备 |
 *
 * 比较走**规范十进制文本**：库里的 id 是 `bigint`（PG 交回字符串、sql.js 交回
 * number），而请求里的 `deviceId` 是任意文本 —— `"007"` 与 `7` 是同一台设备
 * （Kotlin 的 `toLongOrNull()` 之后按 `long` 比）。
 */
async function requireDeviceOf(
  deviceId: unknown,
  deviceSet: () => Promise<ReadonlySet<string>>,
): Promise<void> {
  // `(content["deviceId"] as? String)?.toLongOrNull()`：数字型 deviceId 在 JVM 上
  // 也是 400（`as? String` 给 null），不是「自动转文本」。
  const text = typeof deviceId === 'string' ? deviceId : null
  const canonical = text === null ? null : int64TextOf(text)
  if (canonical === null) {
    throw platformError('validation', '设备变量需要有效的设备标识')
  }
  if (!(await deviceSet()).has(canonical)) {
    throw platformError('authorization', '变量只能引用当前租户内的设备')
  }
}

/**
 * 资产身份的三条判定（Kotlin `validateIdentity()`，`ScadaAssetStore.kt:756`）。
 *
 * 四个判据，四种不同的修法：
 *
 * | 判据 | 结果 | 用户该做什么 |
 * | --- | --- | --- |
 * | 给了 `id` 但快照里没有这一行 | 404 `资产不存在或不属于当前租户` | 目录过期了，重拉 |
 * | 修订对不上 | 409 `资产已被其他成员修改，请保留草稿并重新加载` | 保留草稿、重载 |
 * | `code` 或 `kind` 被改 | 400 `资产标识与类型不可修改；名称可以修改` | 改回标识（要换标识请新建） |
 * | 同标识（且**不是**画面）已存在 | 409 `变量或函数标识已存在` | 换个标识 |
 *
 * 三处细节不是随手写的：
 *
 * 1. **`existing?.revision ?? '0'`**：新建时拿请求里的 `expectedRevision` 与 `"0"` 比
 *    —— 新建的乐观锁基准是「空库」，前端传别的值说明它以为自己在改一条已有资产。
 * 2. **`kind != "SCREEN"` 才查重**：画面允许与其他资产同标识（画面靠 `code` 找的是
 *    `kind='SCREEN'` 那一行），而变量/函数/图元共用一张命名空间。
 * 3. **`existing?.id` 参与排除**：改自己的名字不算「同标识已存在」。
 */
function validateIdentity(
  assets: readonly ScadaAssetView[],
  input: ScadaResourceSave,
): ScadaAssetView | null {
  const existing = input.id === undefined
    ? null
    : assets.find((asset) => asset.id === input.id) ?? null
  if (input.id !== undefined && existing === null) {
    throw platformError('notFound', '资产不存在或不属于当前租户')
  }
  requireRevision(input.expectedRevision, existing?.revision ?? '0')
  if (existing !== null && (existing.code !== input.code || existing.kind !== input.kind)) {
    throw platformError('validation', '资产标识与类型不可修改；名称可以修改')
  }
  const clash = assets.some(
    (asset) => asset.id !== existing?.id && asset.kind !== 'SCREEN' && asset.code === input.code,
  )
  if (clash) {
    throw platformError('conflict', '变量或函数标识已存在')
  }
  return existing
}

/**
 * 用刚写入的快照替换同一标识的旧快照，并重新落位（Kotlin `List<ScadaAsset>.replacing()`，`:1253`）。
 *
 * 三件事，缺一件就会让「保存后的响应」与「回表读到的目录」次序不一致：
 *
 * 1. **先剔掉旧的同 id 行**：改名之后那一行要换位置，留着它会出现两条同 id 的图元；
 * 2. **按 `name, id` 插进对应位置**：新建的图元必须**插进去**（不是追加），因为目录
 *    是按名称排的，追加会让新图元跑到末尾，前端拿它重绘之后立刻又会跳回去；
 * 3. **比较用 UTF-16 码元序**：Kotlin 的 `String.compareTo` 逐 `Char` 比，JS 的
 *    `<`/`>` 逐 UTF-16 码元比 —— 两者**完全一致**。库里的 `ORDER BY name` 是另一种序
 *    （PG 按 collation、SQLite 按字节），只在非 ASCII 名称上可能有差异（Kotlin 注释
 *    里也这么写）。所以这里跟 Kotlin 一样用字符串序，而不是再查一次库。
 *
 * 不直接 `map` 原地替换：新建时 `saved.id` 在旧数组里根本不存在，`map` 会把新行
 * 静默丢掉 —— 表现是「保存成功但目录里没有它」，直到下一次刷新才出现。
 */
function replacingAsset(
  assets: readonly ScadaAssetView[],
  saved: ScadaAssetView,
): ScadaAssetView[] {
  const rest = assets.filter((asset) => asset.id !== saved.id)
  const order = int64Of(saved.id) ?? INT64_MAX
  const index = rest.findIndex(
    (asset) => asset.name > saved.name
      || (asset.name === saved.name && (int64Of(asset.id) ?? INT64_MAX) > order),
  )
  if (index < 0) {
    return [...rest, saved]
  }
  return [...rest.slice(0, index), saved, ...rest.slice(index)]
}

/** `Long.MAX_VALUE` —— `replacing` 里「id 不是数字」时的排序占位（Kotlin 同一个数）。 */
const INT64_MAX = 9223372036854775807n

/**
 * `String.toLongOrNull()` 的非抛版本：能解析就回 `bigint`，否则 `null`。
 *
 * 与 `requireInt64Text()` 的判据相同，但**不抛** —— `replacing` 要拿它当排序键，
 * 一个不是数字的 id 只是「排到最后」，不是请求错误。不复用那一个是因为它一抛就是
 * 400，而排序键不该改变请求的结果。
 */
function int64Of(value: string): bigint | null {
  const trimmed = value.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) {
    return null
  }
  try {
    return BigInt(trimmed)
  } catch {
    return null
  }
}

/**
 * 同一个判据的**文本**版：能解析就回规范十进制串（`"+007"` → `"7"`），否则 `null`。
 *
 * 与 {@link int64Of} 分开是因为用途不同：那边拿 `bigint` 当排序键，这边要拿它和
 * 库里的设备 id 比 —— 而 `deviceIdsOf()` 交回的是字符串集合（PG 的 BIGINT 由 `pg`
 * 交回字符串、sql.js 交回 number 再 `String()`）。`"007"` 与 `"7"` 是同一台设备，
 * 直接用原文比会把一台真设备判成「不属于当前租户」。
 */
function int64TextOf(value: string): string | null {
  const parsed = int64Of(value)
  return parsed === null ? null : parsed.toString()
}

/** 快照里的图元标识（`Regex("[A-Za-z0-9_-]{1,80}")`）—— 比 `custom_*` 更宽，因为它可能是内置图元的 id 形态。 */
const SNAPSHOT_ASSET_ID = /^[A-Za-z0-9_-]{1,80}$/

/** `it.kind == "SYMBOL"` —— 三处过滤器共用。 */
function isSymbol(asset: ScadaAssetView): boolean {
  return asset.kind === 'SYMBOL'
}

/** `iot.scada:<tenant>` —— 每个租户一把聚合锁。 */
function tenantLockKey(tenantId: string): string {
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
/**
 * 流程的节点数（Kotlin `(asset.content["nodes"] as? List<*>).orEmpty().size`）。
 *
 * 三种「不是列表」的输入都给 `0`：缺键、给 `null`、给非列表。照抄 `as? List<*>` +
 * `orEmpty()`：Kotlin 那里一个坏的 `nodes` 不会让列表页 500，只是角标显示 0。
 * 不递归、不数 `connections` —— 它只是列表角标。
 */
function nodeCountOf(content: Record<string, unknown>): number {
  const nodes = content.nodes
  return Array.isArray(nodes) ? nodes.length : 0
}

/**
 * 一份还没落库的资产（Kotlin `ScadaAsset(existing?.id ?: "draft:${code}", …)`）。
 *
 * 引用完整性守卫要的是「本次提交之后的租户资产」：新建行还没有 id，用一个
 * `draft:<code>` 顶上 —— 守卫只按 `code`/`kind`/`content` 判，不看 id 是否真实。
 */
function draftAssetOf(
  id: string,
  code: string,
  name: string,
  kind: string,
  content: Record<string, unknown>,
): ScadaAssetView {
  return { id, code, name, kind, revision: '0', content }
}

/**
 * 一张画面（`views` 的一个元素）→ 一条 `ScadaResourceSave`（Kotlin `saveDrawings()` 的 `map` 体）。
 *
 * 四步**次序是语义**：
 *
 * 1. `id` 必须是字符串 → 否则 400 `画面缺少标识`；
 * 2. `name` 必须是字符串 → 否则 400 `画面缺少名称`；
 * 3. `validateHeader(code, name, "SCREEN")`：标识是 `[A-Za-z0-9_-]{1,80}`（画面允许
 *    连字符与数字开头，因为现场命名有 `1f_main`），名称 1…80 个有效字符；
 * 4. `validateSize(view)`：整份画面内容 4 MiB。
 *
 * 注意第 1、2 步用的是**内容里的** `id` / `name`，而第 3 步校验的名称也是同一个 —
 * 前端传上来的 `{...asset.content, id, name}` 里那两个字段就是「这张画面」的身份，
 * 没有第二处来源。空串能过 `as? String`，但过不了 `validateHeader`（标识规则与
 * 「名称 1 至 80 个有效字符」），所以空串得到的是那两句而不是「缺少」。
 *
 * `expectedRevision` 固定 `"0"`：`persist()` 不看它（批量提交的乐观锁在聚合修订上
 * 已经判过一次），留着这个字段只是复用 `ScadaResourceSave` 的形状。
 */
function screenSaveOf(view: Readonly<Record<string, unknown>>): ScadaResourceSave {
  const code = typeof view.id === 'string' ? view.id : null
  if (code === null) {
    throw platformError('validation', '画面缺少标识')
  }
  const name = typeof view.name === 'string' ? view.name : null
  if (name === null) {
    throw platformError('validation', '画面缺少名称')
  }
  validateHeader(code, name, 'SCREEN')
  validateSize(view)
  return { expectedRevision: '0', code, name, kind: 'SCREEN', content: { ...view } }
}

function requireTenant(context: HttpContext): string {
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
