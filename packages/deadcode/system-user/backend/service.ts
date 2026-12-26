import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { nowUtcText } from '@zjarlin/date-kit/shared'
import { optionalText } from '@zjarlin/scalar-kit/shared'
import {
  captureOverrides,
  declarationValues,
  legacyMenusOf,
  menuRowValues,
  menuRowUrl,
  normalizeComponent,
  ownKeyOfMetadataRow,
  resolveMenuUrl,
  stableMenuId,
  trimSlashes,
  validateCatalog,
} from './catalog.ts'
import type {
  MenuCatalog,
  MenuCatalogApi,
  MenuCatalogDbConnection,
  MenuCatalogDbSession,
  MenuDeclaration,
  MenuMetadataRow,
  MenuRow,
  MenuValues,
} from './contract.ts'
import { isMenuEnabled } from './hierarchy.ts'
import { MENU_CATALOG_LOCK, type MenuCatalogLock } from './lock.ts'

/** 目录 / 页面 / 按钮，与 `catalog.ts` 同一套常量。 */
const TYPE_DIRECTORY = 1
const TYPE_PAGE = 2
const TYPE_BUTTON = 3

/** 同步后一行的「父级 + 状态」，用来在多轮保活里推进。 */
type SettledEntry = readonly [parentId: number, isMenu: boolean]

/** `role_menu_mapping` 的一行边（属性名；两列都是 `bigint` → 端口交回文本）。 */
interface MappingRow {
  readonly roleId: unknown
}

/**
 * 三张表的**模型名**（`db.queries()` / `db.upserts()` 的口径，不是表名）。
 *
 * 与 `menu-read.ts` / `role-write.ts` 同一份名字：来自 `@zjarlin/tgm-ext` 的
 * `modelOfDescriptor()`。名字打错会在端口构造期报「没有对应的描述符」并列出
 * 已登记清单 —— 可诊断的失败，比手写 SQL 里拼错列名好得多。
 */
const MENU_MODEL = 'SystemMenu'
const METADATA_MODEL = 'MenuMetadata'
const MAPPING_MODEL = 'RoleMenuMapping'

/**
 * `system_menu` 的同步读侧投影（**模型属性名**）。
 *
 * 与 `menu-read.ts` 的 `MENU_PROPERTIES` **刻意不同**：那是协议投影（编号转文本、
 * 键序照 Jimmer 输出），这里是**内部快照**（编号留原始类型、由 `toMenuRow` 归一）。
 * 两份形状不同是设计，不是重复 —— 合并会让任一侧为了对方的需求改键名。
 *
 * 编号列仍由端口自动 `cast(… as text)`（描述符声明了 `bigint`，见 `tgm-ext/text.ts`），
 * 所以 `toMenuRow` 里的 `Number(...)` 是**恢复数值**而不是重复的转换 —— 快照的键
 * 是数字（`existing.get(menuId)` 用数字查），与协议投影保留字符串不同。
 */
const MENU_SNAPSHOT_PROPERTIES: readonly string[] = [
  'id',
  'name',
  'permission',
  'type',
  'sort',
  'parentId',
  'path',
  'icon',
  'component',
  'componentName',
  'visible',
  'keepAlive',
]

/**
 * `on conflict (id) do update` 里**要覆盖的列**（模型属性名）。
 *
 * 少一列就会「同步了但那一列没落库」，多一列 `createTime` 就会把审计事实改成
 * 「上次同步时间」。这份清单与 Kotlin `menuDraft()` 的可写列一一对应：
 * `id` 是冲突目标，`createTime` 只在新建时写，`creator` / `updater` 同步不写。
 *
 * 迁移前这份名单必须是**数据库列名**（TypeORM 的 `orUpdate()` 不翻译它，传
 * `updateTime` 会生成 `SET "updateTime" = …` → PG 42703，实测 okm252 / 0.3.31）。
 * `tgm-ext` 的 `upserts().values(rows, conflictOn, overwrite)` 三个参数全部收
 * **属性名**，那条坑在端口里吸收掉了 —— 功能包不再分两种命名。
 */
const MENU_OVERWRITE_PROPERTIES: readonly string[] = [
  'updateTime',
  'name',
  'permission',
  'type',
  'sort',
  'parentId',
  'path',
  'icon',
  'component',
  'componentName',
  'visible',
  'keepAlive',
]

/** `system_menu_metadata` 的投影（模型属性名，键序即 `toMetadataRow` 的读法）。 */
const METADATA_PROPERTIES: readonly string[] = [
  'id',
  'application',
  'menuId',
  'defaults',
  'overrides',
  'applied',
  'active',
]

/**
 * 菜单目录的物化与人工覆盖持久化。
 *
 * 逐条对齐 Kotlin `MenuCatalogService`（342 行）。这块不是「把几行 SQL 翻成 TS」：
 * 它的全部价值在**认领规则**与**保活规则**，两者都是被线上事故逼出来的，
 * 注释里逐条标了对应的一次事故。改写任何一条之前先读完对应注释与
 * `MenuCatalogPersistenceTest` 的用例名。
 */
@Single()
export class MenuCatalogService implements MenuCatalogApi {
  /**
   * 两位都从容器来，宿主不再 `new MenuCatalogService(options.db, new InProcessMenuCatalogLock())`。
   *
   * 这不是写法偏好：`options.db` 是 `platform-db` 的 TypeORM 连接，而这里要的是
   * ts-grm 的 `Db`（{@link MenuCatalogDbConnection} 是 `Pick<Db, 15 项>`）。手工拼装
   * 在宿主 `bun x tsc` 时报
   *
   * ```
   * error TS2345: Argument of type 'DbConnection' is not assignable to parameter of
   *   type 'MenuCatalogDbConnection'. Type 'DbConnection' is missing the following
   *   properties from type 'MenuCatalogDbConnection': connection, queries, selects,
   *   updates, and 10 more.
   * ```
   *
   * 锁从 {@link MENU_CATALOG_LOCK} 取而不是在这里 `new` 一个实现：
   * 实现只有 `DatabaseMenuCatalogLock` 一个（转发给 `GRM_DB.tryLock`，于是
   * 「PostgreSQL 跨进程 / sql.js 进程内」跟着方言走），保留 token 只是为了让用例
   * 能绑一把「永远占用」的锁来验证 400 分支 —— 在真库上制造并发同步既慢又不稳。
   * 两条都由 `tests/service.test.ts` 与 `tests/di.test.ts` 守着。
   */
  constructor(
    @inject(GRM_DB) private readonly db: MenuCatalogDbConnection,
    @inject(MENU_CATALOG_LOCK) private readonly lock: MenuCatalogLock,
  ) {}

  async synchronize(catalog: MenuCatalog): Promise<number> {
    // 校验放在锁外：非法载荷不该占着锁、更不该让并发的合法同步拿不到锁。
    validateCatalog(catalog)
    const result = await this.lock.tryExecute('system-menu-catalog', () =>
      this.db.transaction((session) => this.synchronizeInTransaction(session, catalog)))
    if (result === null) {
      throw platformError('validation', '菜单目录正在同步，请重试')
    }
    return result
  }

  async hasDefaults(menuId: number): Promise<boolean> {
    // 只判「有没有」：`count()` 生成 `COUNT(*)`，比读一行再 `length` 少一次投影
    // （`system_menu_metadata.applied` 是整段 JSON，读它就是白读）。
    const total = await this.db
      .queries(METADATA_MODEL, [])
      .count({ filters: [{ kind: 'equals', property: 'menuId', value: String(menuId) }] })
    return total > 0
  }

  async reset(menuId: number): Promise<boolean> {
    const result = await this.lock.tryExecute('system-menu-catalog', () =>
      this.db.transaction(async (session) => {
        const states = await this.loadMetadataByMenuId(session, menuId)
        const state = states.length === 1 ? states[0] : undefined
        if (state === undefined) {
          return false
        }
        const defaults = decodeValues(state.defaults)
        const effective = state.active
          ? defaults
          : { ...defaults, visible: 'false' }
        await this.persist(session, state.id, state.id, state.application, menuId, defaults, {}, effective, state.active)
        return true
      }))
    if (result === null) {
      throw platformError('validation', '菜单目录正在同步，请重试')
    }
    return result
  }

  private async synchronizeInTransaction(
    session: MenuCatalogDbSession,
    catalog: MenuCatalog,
  ): Promise<number> {
    const existing = await this.loadExisting(session)

    // `menu_id` 上有唯一约束：声明换包（metaId 改名）后 identity 变了，但菜单仍是同一条，
    // 必须接管原元数据行，否则会按新 identity 再插一行撞唯一键、整批同步回滚并 500。
    //
    // 认领依据是「与包名无关的页内身份」：一个功能拆成独立包时只会换 metaId 前缀
    // （`@zjarlin/iot-ui:` → `@zjarlin/biz-alarm-ui:`），component 与按钮文案都不动。
    // 按钮若按「文案 + 权限码」在全站范围里认，只换包名就会命中几十个同名行
    // （`重置` 全站 35 条、`搜索` 31 条，其中 108/247 个按钮根本没有权限码），
    // legacy.length <= 1 当场失败，整批同步 400 回滚。
    const states = new Map<string, MenuMetadataRow>()
    for (const row of await this.loadMetadataByApplication(session, catalog.application)) {
      states.set(row.id, row)
    }
    const statesByMenuId = new Map<number, MenuMetadataRow>()
    for (const state of states.values()) {
      statesByMenuId.set(state.menuId, state)
    }
    // 同一菜单可能被其他应用的元数据接管；清理重复行前先排除任何已声明的 menu_id。
    const claimedMenuIds = await this.loadClaimedMenuIds(session)
    // 旧元数据行的页内身份（去掉 `<应用>:` 与 `<包名>:` 两段前缀），
    // 用来给改了包名的声明找回自己那一行。
    const ownKeyByMenuId = new Map<number, string>()
    for (const state of states.values()) {
      ownKeyByMenuId.set(state.menuId, ownKeyOfMetadataRow(state.id))
    }

    const declarationUrls = declarationUrlsOf(catalog)
    const identities = await this.resolveIdentities(catalog, existing, states, statesByMenuId, ownKeyByMenuId)

    const present = new Set<string>()
    // 被换包接管的 menu_id：旧 identity 行已并入新行，不能再走「已移除」分支把它停用。
    const takenOver = new Set<number>()
    // menuId -> 同步后生效的 (父级, 状态)；只放本次声明的行。
    const settled = new Map<number, SettledEntry>()
    for (const declaration of sortedByType(catalog.menus)) {
      const identity = `${catalog.application}:${declaration.metaId}`
      present.add(identity)
      const menuId = requireIdentity(identities, declaration.metaId)
      const parentId = declaration.parentMetaId === null
        ? 0
        : requireIdentity(identities, declaration.parentMetaId)
      const defaults = declarationValues(declaration, parentId)
      const state = states.get(identity) ?? statesByMenuId.get(menuId)
      const row = existing.get(menuId)
      const current = row === undefined ? undefined : menuRowValues(row)
      // 认领/升级旧行时要比对「库里的完整地址」与声明地址：只比相对 path 看不出
      // 父级搬迁。地址变了，旧行的 `path` 覆盖不能跟过去（它是身份）；显隐不在这里
      // 清 —— 管理员关掉的入口属于同一条菜单声明，换地址后也要保持关闭。
      const currentUrl = row === undefined ? '' : menuRowUrl(row, existing)
      const declarationUrl = declarationUrls.get(declaration.metaId) ?? ''
      const overrides: Record<string, string> = { ...decideOverrides(
        state, current, defaults, declarationUrl, currentUrl,
      ) }
      // 库里的行按 component / 页内身份都认不到、只能新建时，先看**同一地址**上
      // 有没有被显式关掉的旧页面行（种子换过组件名、或页面被重新实现过）。判据是
      // 「这个 path 在库里存在且被关掉」，不是「一行还是两行」：同一地址上的重复行
      // 本来就是历史同步留下的，只要其中任何一行写着关闭，这个入口就是管理员关过的。
      // 不继承 `visible = false` 的话，新行按声明默认 `true` 建出来 —— 管理员关掉的
      // 入口会在每次重启/重新同步后复活成第二条。
      if (state === undefined && current === undefined && declaration.type === TYPE_PAGE
        && declarationUrl !== '') {
        const hiddenAtAddress = [...existing.values()].filter((candidate) => candidate.type === TYPE_PAGE
          && candidate.id !== menuId
          && menuRowUrl(candidate, existing) === declarationUrl
          && !isMenuEnabled(candidate))
        if (hiddenAtAddress.length > 0) overrides.visible = 'false'
      }
      // `component` / `componentName` 永远取源码：它们决定「这一行挂哪个页面」，
      // 人工覆盖在这里没有意义（改了也访问不到），Kotlin 也是无条件覆盖。
      const effective: MenuValues = {
        ...defaults,
        ...overrides,
        component: declaration.component,
        componentName: declaration.componentName,
      }
      const unchanged = state !== undefined
        && state.active
        && state.id === identity
        && sameValues(current, effective)
        && sameValues(decodeValues(state.defaults), defaults)
        && sameValues(decodeValues(state.overrides), overrides)
      if (!unchanged) {
        if (state !== undefined && state.id !== identity) {
          takenOver.add(menuId)
        }
        await this.persist(
          session,
          identity,
          state?.id ?? null,
          catalog.application,
          menuId,
          defaults,
          overrides,
          effective,
          true,
        )
        // 刚写进去的行就是「当前库值」，后续同批声明（以及重复行清理）必须看到它。
        existing.set(menuId, valuesToRow(menuId, effective))
      }
      // 元数据已接管某行后，同地址的旧行就是种子或外部写入留下的残留；不清理的话，
      // 前端 `planMenuRoutes` 会把两条同址路由一起停用（`多个菜单使用同一路径`）。
      await this.removeDuplicateMenus(
        session,
        declaration,
        menuId,
        declarationUrls.get(declaration.metaId) ?? '',
        existing,
        claimedMenuIds,
      )
      // 记录本次同步后的父子与状态。判断目录是否还有孩子时必须用它，不能用 existing：
      // existing 是同步前的快照，页面刚被改挂到新目录时旧 parent_id 还在，会把旧目录
      // 判成「还有孩子」而保活，结果侧栏留下一个点不开的空壳目录。
      settled.set(menuId, [parentId, isMenuEnabled(effective)])
    }

    // 已经不再声明、但菜单行还亮着的目录也要一起复查：早先的版本会把「刚被改挂走的旧目录」
    // 判成还有孩子而保活，留下 visible 的空壳。这里让同步顺手治愈这类历史遗留，
    // 否则那些空壳永远没人管（元数据已是 inactive，不进 active 分支）。
    const removed = [...states.values()].filter((state) => !present.has(state.id)
      && !takenOver.has(state.menuId)
      && (state.active || isMenuStillThere(existing.get(state.menuId))))
    const removedIds = new Set(removed.map((state) => state.menuId))
    // 被保活的已移除目录自己也算活着的父级：嵌套目录（目录套目录）要一层层往上传。
    // 目录深度有限，按「本轮是否有变化」收敛即可。
    const keptAlive = new Set<number>()
    let changed = true
    while (changed) {
      changed = false
      for (const state of removed) {
        if (keptAlive.has(state.menuId)) continue
        const row = existing.get(state.menuId)
        const current = row === undefined ? decodeValues(state.applied) : menuRowValues(row)
        if (current.type !== String(TYPE_DIRECTORY)) continue
        // 过渡期目录可能还被未声明的旧菜单使用；不能因一个包卸载而隐藏其他包的页面。
        const hasRemainingChildren = [...existing.values()].some((menu) => {
          if (removedIds.has(menu.id) && !keptAlive.has(menu.id)) return false
          const settledEntry = settled.get(menu.id)
          const parentId = settledEntry?.[0] ?? menu.parentId ?? 0
          // `?? menu` 的那一半必须过 `isMenuEnabled`：库里的 `visible` 可以是 NULL
          // （早期种子没写），Kotlin 侧一律当 `true`（`menuRowValues` 的 `?: true`）。
          // 直接写 `menu.visible === true` 会把 NULL 判成「不是菜单」，于是挂着
          // 未声明旧页面的目录被当空壳隐藏 —— 整棵子树跟着从侧栏消失。
          const isMenu = settledEntry?.[1] ?? isMenuEnabled(menu)
          return parentId === state.menuId && isMenu
        })
        if (hasRemainingChildren) {
          keptAlive.add(state.menuId)
          changed = true
        }
      }
    }
    for (const state of removed) {
      const row = existing.get(state.menuId)
      const current = row === undefined ? decodeValues(state.applied) : menuRowValues(row)
      const overrides: Record<string, string> = { ...captureOverrides(
        decodeValues(state.overrides), decodeValues(state.applied), current,
      ) }
      // 源码默认就是隐藏的页面，卸载/移除期间强制停用后不能把 `visible:true` 留在覆盖里：
      // 否则重装时 case 1 会原样并回覆盖，显式隐藏的入口又出现在侧栏。
      if (decodeValues(state.defaults).visible === 'false' && overrides.visible === 'true') {
        delete overrides.visible
      }
      const effective: MenuValues = keptAlive.has(state.menuId)
        ? current
        : { ...current, visible: 'false' }
      // 已经停用且没有变化的行不必每次同步都重写一遍。
      if (!state.active && sameValues(effective, current)) continue
      await this.persist(
        session,
        state.id,
        state.id,
        state.application,
        state.menuId,
        decodeValues(state.defaults),
        overrides,
        effective,
        false,
      )
    }
    return present.size
  }

  /**
   * 把每条声明落到一个 `menu_id` 上。
   *
   * 目录可以递归嵌套、父级可能排在自己后面，所以按「父级已有落点」多轮推进。
   * `validateCatalog` 已保证父级存在且不成环，因此轮数有上界，不会在这里死循环。
   */
  private async resolveIdentities(
    catalog: MenuCatalog,
    existing: Map<number, MenuRow>,
    states: Map<string, MenuMetadataRow>,
    statesByMenuId: Map<number, MenuMetadataRow>,
    ownKeyByMenuId: Map<number, string>,
  ): Promise<Map<string, number>> {
    const identities = new Map<string, number>()
    // 页面认领要「component + 完整 URL」两条一起比（见 `matchesLegacyPage`）：
    // 只比父子相对路径比不出地址 —— 声明是 `published`、库里可能是 `/scada/published`。
    const declarationUrls = declarationUrlsOf(catalog)
    let pending = sortedByType(catalog.menus)
    while (pending.length > 0) {
      const ready = pending.filter((menu) => menu.parentMetaId === null || identities.has(menu.parentMetaId))
      const first = pending[0]
      if (ready.length === 0 || first === undefined) {
        throw platformError('validation', `菜单父级无法解析：${first?.metaId ?? ''}`)
      }
      for (const declaration of ready) {
        const identity = `${catalog.application}:${declaration.metaId}`
        const state = states.get(identity)
        const parentId = declaration.parentMetaId === null ? 0 : (identities.get(declaration.parentMetaId) ?? 0)
        const declarationUrl = declarationUrls.get(declaration.metaId) ?? ''
        const legacy = legacyMenusOf(declaration, existing, ownKeyByMenuId, parentId, declarationUrl)
        if (state === undefined && legacy.length > 1) {
          throw platformError('validation', `菜单声明匹配到多个旧菜单：${declaration.metaId}`)
        }
        const menuId = state?.menuId ?? legacy[0]?.id ?? stableMenuId(identity)
        const conflict = state === undefined
          && !statesByMenuId.has(menuId)
          && legacy.length === 0
          && existing.has(menuId)
        if (conflict) {
          throw platformError('validation', `菜单 ID 冲突：${identity}`)
        }
        identities.set(declaration.metaId, menuId)
      }
      const resolved = new Set(ready.map((menu) => menu.metaId))
      pending = pending.filter((menu) => !resolved.has(menu.metaId))
    }
    if (new Set(identities.values()).size !== identities.size) {
      throw platformError('validation', '多个菜单声明映射到同一菜单')
    }
    return identities
  }

  /**
   * 只处理与声明占据**同一地址**、且没有元数据接管的旧菜单行；合并角色授权后删除。
   *
   * 判据是「**同完整 URL**」，不看 `component`、也不比 `parent_id` 是否相等。这一点与
   * `matchesLegacyPage()` 必须分开，两者回答的是不同问题：
   *
   * - `matchesLegacyPage()`：「这一行是不是这条声明的**同一个**页面」（认领旧行用）；
   *   换包会改 component，所以它认不到 —— 那是正确的，认错等于把别人的行接管了。
   * - 本函数：「这一行是不是与声明**抢同一个地址**的残留」（清理用）。
   *   两个页面挂在同一个 `parent + path` 上时，前端路由只能挂一个：
   *   `ui/src/host/routing/index.ts` 发现同址会**把两边都停用**（`多个菜单使用同一路径`），
   *   于是用户看到的是「首页打不开」，而不是「多了一条菜单」。
   *
   * 实测场景（2026-11-22，本机空库跑完 90 条 SQLite 迁移）：首页页面的
   * `component` 从种子里的 `home/index` 换成了 `scada/home/index`（页面搬进
   * `scada-runtime` 包），`path` 仍是 `/home`。旧判据要求 component 相同，
   * 于是种子行 9000000000005 既没被认领、也没被当重复行清理，
   * 与声明行一起留在侧栏 —— 而路由把 `/home` 整体停用。
   * 新判据下它是「同地址的残留」，合并授权后删除，与 Kotlin 侧
   * `removeDuplicateMenus` 的意图一致（那侧同样只比 path + 父级）。
   *
   * **不动目录与按钮**：目录靠 URL 认领，按钮靠父级+文案认领，
   * 同址残留只出现在页面（`type = 2`）。
   *
   * ## 为什么比完整 URL 而不是 `parent_id`
   *
   * 地址相同的两个页面不一定挂在同一个父级行上。实测形态（`aio_studio_dev` 首轮
   * 全链迁移后的状态）：种子里有一棵 `文件管理` 目录树，它的子页 `文件列表` 是
   * `parent + path = (文件管理行, file)`；而源码声明直接挂根级、`path = infra/file`。
   * 两条路由的完整地址都是 `/infra/file`。按 `parent_id` 比时它们不相等，残留行
   * 永远不会被清理，前端 `planMenuRoutes` 就把 `/infra/file` 整个停用。
   *
   * 只比完整 URL 也不会误删：完整 URL 相同 = 同一前端地址，路由里只能挂一条。
   *
   * 「有子菜单的异常行不动」：只删授权不删菜单会留下一个点不开的空壳，
   * 而连带删子树等于替用户做了他没要求的破坏。
   */
  private async removeDuplicateMenus(
    session: MenuCatalogDbSession,
    declaration: MenuDeclaration,
    keeperId: number,
    declarationUrl: string,
    existing: Map<number, MenuRow>,
    claimedMenuIds: ReadonlySet<number>,
  ): Promise<void> {
    // 只有页面参与：目录靠 URL 认领、按钮靠父级+文案认领，重复行问题只出现在页面。
    if (declaration.type !== TYPE_PAGE) return
    // 声明地址解析不出来时无从判断「同址」，宁可不清理也不误删。
    if (declarationUrl === '') return
    const duplicates = [...existing.values()].filter((menu) => menu.id !== keeperId
      && menu.type === TYPE_PAGE
      && !claimedMenuIds.has(menu.id)
      && menuRowUrl(menu, existing) === declarationUrl)
    for (const duplicate of duplicates) {
      // 这里要**全部**孩子（按钮要逐条改挂），所以走 `list()` 而不是带 `limit` 的 `range()`。
      const children = await this.db
        .queriesIn<{ readonly id: unknown }>(session, MENU_MODEL, ['id'])
        .list({
          filters: [{ kind: 'equals', property: 'parentId', value: String(duplicate.id) }],
        })
      // 「菜单目录」组行（`type=2`、`component` 为空）不是页面，只是分组壳。
      // 它的真页面已经被认领到同一地址上（`keeperId` 有组件），所以它现在的孩子
      // 全是「曾经藏在它下面」的重复入口。孩子改挂到保留行、壳本身删掉即可 ——
      // 地址不变、授权与子菜单一条不丢。
      const shell = normalizeComponent(duplicate.component ?? '') === ''
      if (children.length > 0) {
        // 页面的孩子只有按钮（页内权限点）时，按钮跟着页面一起改挂到保留行：
        // 授权、权限码、文案一条不丢。这既包括「菜单目录」壳行（`component` 为空），
        // 也包括与保留行同址的历史种子页面 —— 实测形态是 2021 年的种子行
        // `文件列表`、`文件配置`，它们各自带 2 / 5 个按钮挂在保留行同一地址上。
        if (!shell) {
          const nonButtons = await this.db
            .queriesIn<{ readonly id: unknown }>(session, MENU_MODEL, ['id'])
            .range({
              filters: [
                { kind: 'equals', property: 'parentId', value: String(duplicate.id) },
                { kind: 'notEquals', property: 'type', value: String(TYPE_BUTTON) },
              ],
              limit: 1,
            })
          // 有**子页面**的页面不动：那是另一个页面挂在这条下面，
          // 连带删子树等于替用户做了他没要求的破坏。
          if (nonButtons.length > 0) continue
        }
        // 孩子往哪挂，取决于「这条重复行是不是一个分组壳」：
        //
        // - **壳行**（`type=2` + 空 `component`，例如种子的 1243「文件管理」）：
        //   它下面挂着的是**其它兄弟页面**（1090 文件列表、1237 文件配置），
        //   「文件管理」这个路径段只是它们的共同前缀，不是某一页的孩子。
        //   所以孩子一律**上提到壳的父级**（`/infra`），保持各自的相对路径 ——
        //   挂到保留行下面会把「文件配置」缩进成「文件列表」的子菜单，侧栏里多一层。
        // - **同址的历史页面行**：孩子按定义只有按钮（上面 `nonButtons` 已经挡掉
        //   带子页面的情形），按钮跟着页面走，挂到保留行。
        //
        // 两种情况都不能把保留行自己改挂到自己身上，那会写出一条自环的父级。
        const targetParentId = shell ? String(duplicate.parentId ?? 0) : String(keeperId)
        const adopted = children
          .map((row) => Number(row.id))
          .filter((id) => Number.isFinite(id) && id !== keeperId)
          .map((id) => String(id))
        if (adopted.length > 0) {
          await this.db
            .updatesIn(session, MENU_MODEL)
            .whereIn('id', adopted)
            .set({ parentId: targetParentId })
          // 同一批里排在后面的声明（`sortedByType` 保证页面先于按钮）还要靠这份快照
          // 认领按钮 / 算地址 —— 写成旧值会让刚上提的兄弟页面看起来仍挂在壳下面，
          // 于是它的按钮认领不到、地址也解析成 `/a/b/c`。
          for (const id of adopted) {
            const row = existing.get(Number(id))
            if (row !== undefined) existing.set(Number(id), { ...row, parentId: Number(targetParentId) })
          }
        }
      }
      // 授权先并入保留行（原先那条 `INSERT … SELECT … WHERE NOT EXISTS` 的
      // 差集语义）；再删重复行的授权与菜单，避免顺序问题。
      //
      // 迁移时这条**拆成两步**（读候选 → 写差集）：端口没有「跨行复制」入口，
      // 而手工拼 `insert … select …` 会把表名/列名写回功能包。代价是多一次往返；
      // 原来那条语句的「读快照与写差集之间无窗口」这一点由**本函数所在的事务**
      // 兜住 —— 整批同步在一个事务里，窗口对并发同步不可见（`DatabaseMenuCatalogLock`
      // 也保证同一实例不会同时跑两次）。台账记了这一条权衡。
      const mappings = await this.db
        .selectsIn<MappingRow>(session, MAPPING_MODEL, ['roleId'])
        .where({ menuId: String(duplicate.id) })
      if (mappings.length > 0) {
        // 已存在的关联不重复插：`(role_id, menu_id)` 是复合主键，重复即撞键。
        const kept = await this.db
          .selectsIn<MappingRow>(session, MAPPING_MODEL, ['roleId'])
          .where({ menuId: String(keeperId) })
        const keptRoles = new Set(kept.map((row) => String(row.roleId)))
        const toInsert = mappings
          .map((row) => String(row.roleId))
          .filter((roleId) => !keptRoles.has(roleId))
        if (toInsert.length > 0) {
          await this.db
            .insertsIn(session, MAPPING_MODEL)
            .values(toInsert.map((roleId) => ({ roleId, menuId: String(keeperId) })))
        }
      }
      await this.db.deletesIn(session, MAPPING_MODEL).where({ menuId: String(duplicate.id) })
      // `type = 2`（页面）是判据的一部分：目录/按钮不参与去重，误删会连带丢掉授权。
      await this.db
        .deletesIn(session, MENU_MODEL)
        .where({ id: String(duplicate.id), type: TYPE_PAGE })
      existing.delete(duplicate.id)
    }
  }

  /**
   * 写菜单行：一条 `INSERT … ON CONFLICT (id) DO UPDATE`。
   *
   * 不能「先查再分支 INSERT/UPDATE」：并发同步在同一事务里读到的快照会互相覆盖。
   * Kotlin 侧靠 `sqlClient.save(menuDraft)` 的 upsert 原子性，这里靠同一条语句。
   *
   * ## `create_time` 必须保留、`update_time` 必须刷新
   *
   * `create_time` 是「这条菜单什么时候被创建」的审计事实，每次同步都刷新会让它
   * 变成「上次同步时间」（`tests/service.test.ts` 用 `2020-01-01` 哨兵钉住了它）。
   * 反过来 `update_time` **要**刷新：Kotlin 的 `BaseUpdateTimeDraftInterceptor`
   * 在每次 `save` 时写 `LocalDateTime.now()`，所以「走到 `saveMenuRow`」就等于
   * 「这一行被保存过」。`unchanged` 判定通过时压根不调它 —— 那条路径连
   * `update_time` 都不动，也是 JVM 的实测行为。
   *
   * ## 语句形状：`upserts().values(row, ['id'], MENU_OVERWRITE_PROPERTIES)`
   *
   * 三个参数全部是**模型属性名**（列名由描述符 + 命名策略给）：
   *
   * - 第一参给齐所有列 —— 新行需要 `createTime` / `updateTime`；
   * - 第二参 `['id']` 是冲突目标（主键）；
   * - 第三参是**覆盖白名单**，`createTime` 刻意不在里面，于是已存在的行只被
   *   `updateTime` 与业务列刷新，`createTime` 留在原值。
   *
   * 迁移前这条走 TypeORM 的 `qb.insert().values(row).orUpdate(列名, ['id'])`：
   * `overwrite` 不经 `replacePropertyNames`，所以那一侧必须写**真实列名**
   * （传 `updateTime` 会生成 `SET "updateTime" = EXCLUDED."updateTime"` → PG 42703，
   * 实测 okm252 / typeorm 0.3.31），而 `values()` 要写属性名 —— 一个调用点两种命名。
   * `tgm-ext` 的端口把这条差异吸收在内部，调用点只剩一种命名。
   *
   * `values()` 里显式给 `createTime` 与 `updateTime` 同一个 `nowUtcText()`：新建行的
   * 两列相同（Kotlin 的拦截器也是同一时刻两次取 `now()`，秒级相同）。
   */
  private async saveMenuRow(
    session: MenuCatalogDbSession,
    menuId: number,
    values: MenuValues,
  ): Promise<void> {
    const row = valuesToRow(menuId, values)
    const now = nowUtcText()
    await this.db
      .upsertsIn(session, MENU_MODEL)
      .values({
        id: String(row.id),
        createTime: now,
        updateTime: now,
        name: row.name,
        permission: row.permission,
        type: row.type,
        sort: row.sort,
        parentId: row.parentId === null ? null : String(row.parentId),
        path: row.path,
        icon: row.icon,
        component: row.component,
        componentName: row.componentName,
        visible: row.visible,
        keepAlive: row.keepAlive,
      }, ['id'], MENU_OVERWRITE_PROPERTIES)
  }

  private async persist(
    session: MenuCatalogDbSession,
    identity: string,
    previousId: string | null,
    application: string,
    menuId: number,
    defaults: MenuValues,
    overrides: MenuValues,
    effective: MenuValues,
    active: boolean,
  ): Promise<void> {
    await this.saveMenuRow(session, menuId, effective)
    // 换包接管：先删掉旧 identity 的元数据行，再写新行，同一事务内不会撞 menu_id 唯一键。
    if (previousId !== null && previousId !== identity) {
      await this.db.deletesIn(session, METADATA_MODEL).where({ id: previousId })
    }
    // `menu_id` 上有唯一约束：同一菜单被别的 application 接管时，那一行必须先消失。
    // 原语句是 `where menu_id = ? and id <> ?`；端口没有「不等于」形状，也**不该有**
    // —— 这一处只用到一次，而「按 menuId 取回已接管的 id，再逐个删掉不是自己的那个」
    // 表达的是同一件事，且不引入一个新的判据类型。
    const rivals = await this.db
      .selectsIn<{ readonly id: unknown }>(session, METADATA_MODEL, ['id'])
      .where({ menuId: String(menuId) })
    const rivalIds = rivals
      .map((rival) => String(rival.id))
      .filter((id) => id !== identity)
    if (rivalIds.length > 0) {
      await this.db.deletesIn(session, METADATA_MODEL).whereIn('id', rivalIds)
    }
    // 元数据行按 menu_id upsert：`id` 会变（换包），唯一键在 menu_id 上，
    // 直接 INSERT 会在「同一行已存在但 id 不同」时撞唯一约束。
    //
    // 用 upsert 而不是「先查再分支」：后者在并发同步下读到的快照会互相覆盖
    // （Kotlin 侧也是靠 `ON CONFLICT` 的原子性）。冲突目标是 `menu_id` 的唯一索引，
    // 不是主键 —— 所以必须显式给 `['menuId']`（端口不从主键推断，见 `upsert.ts` 文件头）。
    await this.db
      .upsertsIn(session, METADATA_MODEL)
      .values({
        id: identity,
        application,
        menuId: String(menuId),
        defaults: JSON.stringify(defaults),
        overrides: JSON.stringify(overrides),
        applied: JSON.stringify(effective),
        active,
      }, ['menuId'])
  }

  /**
   * 同步前的菜单快照（`menuId → 行`）。
   *
   * ## 行锁退化成「事务隔离」（**有意偏离**）
   *
   * 迁移前这条读在 PostgreSQL 上带 `FOR UPDATE`（`setLock('pessimistic_write')`），
   * 挡住并发的人工编辑；sql.js 上 TypeORM 直接把 `lockMode` 丢掉。
   * `tgm-ext` 的 `QueryPort` **没有行锁入口**，加一个只为了一处分岐的口子会与
   * 「判据收在一处」的纪律冲突 —— 所以这条锁**没有对应实现**。
   *
   * 实际影响被两条已有的保护吃掉：
   *
   * 1. 整批同步在**一个事务**里（`synchronize()` 外面还有 `DatabaseMenuCatalogLock`），
   *    并发的第二次同步拿不到锁会 400；能并发的只有「人工编辑与同步」，
   *    而那正是 `Overrides` 存在的理由 —— 覆盖值在下一轮同步里被 `captureOverrides`
   *    重新捕获，不会被覆盖掉；
   * 2. `unchanged` 判定让「没有变化」的行根本不写，缩小了竞争窗口。
   *
   * 台账（`docs/features/ts-backend-migration/migration-ledger.md`）记了这一条偏离
   * 与它的兜底。真要恢复强一致，应当给端口加一个**显式**的 `forUpdate()` 而不是
   * 在功能包这里拼 SQL。
   */
  private async loadExisting(session: MenuCatalogDbSession): Promise<Map<number, MenuRow>> {
    const rows = await this.db
      .queriesIn<Record<string, unknown>>(session, MENU_MODEL, MENU_SNAPSHOT_PROPERTIES)
      .list()
    const existing = new Map<number, MenuRow>()
    for (const raw of rows) {
      const row = toMenuRow(raw)
      existing.set(row.id, row)
    }
    return existing
  }

  private async loadMetadataByApplication(
    session: MenuCatalogDbSession,
    application: string,
  ): Promise<MenuMetadataRow[]> {
    const rows = await this.metadataRows(session, { application })
    return rows.map(toMetadataRow)
  }

  private async loadMetadataByMenuId(
    session: MenuCatalogDbSession,
    menuId: number,
  ): Promise<MenuMetadataRow[]> {
    const rows = await this.metadataRows(session, { menuId: String(menuId) })
    return rows.map(toMetadataRow)
  }

  /**
   * 已被任何应用接管的 `menu_id`。
   *
   * 只取这一列而不是整行：`defaults` / `overrides` / `applied` 是三段 JSON，
   * 这张表每个接管的菜单一行，整行读出来是纯浪费。
   */
  private async loadClaimedMenuIds(session: MenuCatalogDbSession): Promise<Set<number>> {
    // 走 `queriesIn` 而不是 `selectsIn`：`SelectPort` 只做「等值 AND / 单列 IN」，
    // 没有「无条件读全表」（那是显式拒绝 —— 在边表上会读到别人的行）。这里要的
    // 恰好是全量，`QueryPort.list()` 不挂条件就是它。
    const rows = await this.db
      .queriesIn<{ readonly menuId: unknown }>(session, METADATA_MODEL, ['menuId'])
      .list()
    return new Set(rows.map((row) => Number(row.menuId)))
  }

  private async metadataRows(
    session: MenuCatalogDbSession,
    match: Readonly<Record<string, string>>,
  ): Promise<Record<string, unknown>[]> {
    return await this.db
      .queriesIn<Record<string, unknown>>(session, METADATA_MODEL, METADATA_PROPERTIES)
      .list({ filters: Object.entries(match).map(([property, value]) => ({ kind: 'equals' as const, property, value })) })
  }

}

/**
 * 「元数据已失配，但菜单行还亮着」—— 用来决定要不要把这一行也拉进「已移除」复查。
 *
 * 行被物理删除时**不**进这一支（与旧判据 `?.status === 1` 的短路一致）：
 * 那种行由 `state.active` 那条分支处理，这里再判一次会让「删行」被误当成
 * 「还亮着」而反复想把它停用。
 *
 * 判据走 {@link isMenuEnabled} 而不是 `visible === true`：`visible` 列可以是 NULL
 * （早期种子没写），Kotlin 侧一律当 `true`（`menuRowValues` 的 `?: true`）。
 */
function isMenuStillThere(row: MenuRow | undefined): boolean {
  return row !== undefined && isMenuEnabled(row)
}

/**
 * 人工覆盖的判定。
 *
 * 四种情形与 Kotlin `when` 逐条对应；顺序有意义（`state != null && current != null`
 * 优先于 `current != null` 那条），换成别的顺序会让「已有元数据但菜单行被删了」
 * 走错分支。
 */
function decideOverrides(
  state: MenuMetadataRow | undefined,
  current: MenuValues | undefined,
  defaults: MenuValues,
  declarationUrl: string,
  currentUrl: string,
): MenuValues {
  if (state !== undefined && current !== undefined) {
    const overrides: Record<string, string> = { ...captureOverrides(
      decodeValues(state.overrides),
      decodeValues(state.applied),
      current,
      addressChanged(declarationUrl, currentUrl),
    ) }
    // 源码把默认值从「显示」改成「显式隐藏」：旧覆盖里的 `visible:true` 是旧默认的
    // 残留，不是「管理员要它显示」的意图（真正的人工隐藏会是 `false`，保留）。
    // 不删掉的话，登录同步每轮都会用它把刚改好的 hidden 页面顶回侧栏。
    if (defaults.visible === 'false'
      && overrides.visible === 'true'
      && decodeValues(state.defaults).visible !== 'false') {
      delete overrides.visible
    }
    return overrides
  }
  if (state !== undefined) {
    // 菜单行被删了：保留旧覆盖，并把它当成「被人工停用」。
    return { ...decodeValues(state.overrides), visible: 'false' }
  }
  if (current !== undefined) {
    // 没有元数据行但是有自己的值：这些值就是人工改过的。
    //
    // `parentId` 例外，而且必须是例外：这一行是**刚被认领的旧行**（按地址/组件接管
    // 种子数据）时，它的父级还是历史位置（实测：`/infra/file` 的真页面原先挂在
    // 「菜单目录」组行下）。把它当人工覆盖会让声明里算出来的新父级永远写不进去 ——
    // 菜单留在旧位置、组行删掉后变成孤儿，侧栏里点不到。
    // 父级是**声明与目录结构**的产物，和显隐/名称/排序不是一类，不参与覆盖捕获。
    //
    // `path` 在地址变化时不参与：库里的行还在旧地址上，继续把旧 path 记成覆盖
    // 会让「声明换了地址」永远落不了库。`visible` 不跳过 —— 走到这里的覆盖只可能是
    // 「库值 = false、源码默认 = true」（`true` 对 `true` 相等，隐藏声明被下一行
    // 排除），也就是**管理员显式关掉**的入口。页面换了地址，这条人工隐藏意图仍属于
    // 同一条菜单声明，必须跟着走；否则源码一改地址，管理员关掉的入口就在新地址上
    // 重新出现。
    // 源码默认就是隐藏（`hidden: true`）的页面更直接：认领旧行时旧行的
    // `visible:true` 一律不算人工意图 —— 否则每次重启/重新同步都会把它复活。
    const moved = addressChanged(declarationUrl, currentUrl)
    const overrides: Record<string, string> = {}
    for (const [key, value] of Object.entries(current)) {
      if (key === 'parentId') continue
      if (moved && key === 'path') continue
      if (key === 'visible' && defaults.visible === 'false') continue
      if (defaults[key] !== value) overrides[key] = value
    }
    return overrides
  }
  return {}
}

/**
 * 声明地址与当前库行地址是否不同。
 *
 * 任一地址解析不出来（悬空父级、成环、非法 path）时返回 `false`：这时既不能证明
 * 地址变了，也不该拿一份残缺数据去丢人工覆盖 —— 宁可保留原值，等下一次能解析时再判。
 */
function addressChanged(declarationUrl: string, currentUrl: string): boolean {
  return declarationUrl !== '' && currentUrl !== '' && declarationUrl !== currentUrl
}

/**
 * 每条声明的完整 URL（`metaId` → 去掉首尾斜杠的地址）。
 *
 * 目录可以嵌套、父级可能排在自己后面，而 `resolveMenuUrl` 是递归解析的，
 * 所以这里给它一份「按 metaId 查声明」的查找表，顺序无关 —— 单层循环即可。
 *
 * 解析不出来（父级悬空、相对路径挂在根级）时得到空串：调用方据此退化为
 * 「只在 component 唯一命中时认领」，绝不拿空串去跟库行做等值比较
 * （否则所有解析失败的声明都会互相认领）。
 */
function declarationUrlsOf(catalog: MenuCatalog): Map<string, string> {
  const byMetaId = new Map(catalog.menus.map((menu) => [menu.metaId, menu]))
  const urls = new Map<string, string>()
  for (const menu of catalog.menus) {
    urls.set(menu.metaId, resolveMenuUrl(menu.path, menu.parentMetaId, (parentMetaId) => {
      const parent = byMetaId.get(String(parentMetaId))
      return parent === undefined ? undefined : { path: parent.path, parent: parent.parentMetaId }
    }))
  }
  return urls
}

/** 按 `type` 升序：目录先落（按钮要等父级），同类型保持原顺序（`Array.sort` 自 2019 起稳定）。 */
function sortedByType(menus: readonly MenuDeclaration[]): MenuDeclaration[] {
  return [...menus].sort((left, right) => left.type - right.type)
}

function requireIdentity(identities: ReadonlyMap<string, number>, metaId: string): number {
  const id = identities.get(metaId)
  if (id === undefined) {
    // `resolveIdentities` 已保证每条声明都有落点；走到这里说明上面漏了一轮。
    throw platformError('validation', `菜单父级无法解析：${metaId}`)
  }
  return id
}

function decodeValues(text: string): MenuValues {
  if (text.length === 0) return {}
  const parsed: unknown = JSON.parse(text)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw platformError('validation', '菜单元数据格式非法')
  }
  const values: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    values[key] = String(value)
  }
  return values
}

function sameValues(left: MenuValues | undefined, right: MenuValues | undefined): boolean {
  if (left === undefined || right === undefined) return left === right
  const leftKeys = Object.keys(left)
  if (leftKeys.length !== Object.keys(right).length) return false
  return leftKeys.every((key) => left[key] === right[key])
}

/**
 * 快照行 → {@link MenuRow}。
 *
 * 键是**模型属性名**（`parentId` / `keepAlive`…），不是列名 —— 列名由
 * `tgm-ext` 的描述符 + 命名策略给，功能包这一层看不到它。
 *
 * 编号列仍由端口 `cast(… as text)`（描述符声明了 `bigint`），所以这里的
 * `Number(...)` 是**恢复数值**：快照的键要用数字（`existing.get(menuId)`）。
 */
function toMenuRow(raw: Record<string, unknown>): MenuRow {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ''),
    permission: nullableText(raw.permission),
    type: Number(raw.type),
    sort: Number(raw.sort),
    parentId: raw.parentId === null || raw.parentId === undefined ? null : Number(raw.parentId),
    path: nullableText(raw.path),
    icon: nullableText(raw.icon),
    component: nullableText(raw.component),
    componentName: nullableText(raw.componentName),
    visible: nullableBoolean(raw.visible),
    keepAlive: nullableBoolean(raw.keepAlive),
  }
}

function toMetadataRow(raw: Record<string, unknown>): MenuMetadataRow {
  return {
    id: String(raw.id),
    application: String(raw.application),
    menuId: Number(raw.menuId),
    defaults: String(raw.defaults ?? '{}'),
    overrides: String(raw.overrides ?? '{}'),
    applied: String(raw.applied ?? '{}'),
    active: raw.active === true || raw.active === 1 || raw.active === '1' || raw.active === 't',
  }
}

/**
 * 字段映射回菜单行。
 *
 * `parentId == 0` 写成 `NULL`：Kotlin 侧 `parent = parentId.takeIf { it != 0L }`，
 * 库里根菜单的 `parent_id` 就是 `NULL`。写成 `0` 会让 `el-tree` 认为它挂在
 * 「编号为 0 的节点」下（而 0 号菜单并不存在），整棵树直接不显示。
 */
function valuesToRow(menuId: number, values: MenuValues): MenuRow {
  const parentId = Number(values.parentId ?? '0')
  return {
    id: menuId,
    name: values.name ?? '',
    permission: values.permission ?? '',
    type: Number(values.type ?? '0'),
    sort: Number(values.sort ?? '0'),
    parentId: parentId === 0 ? null : parentId,
    path: values.path ?? '',
    icon: values.icon ?? '',
    component: values.component ?? '',
    componentName: values.componentName ?? '',
    visible: values.visible === 'true',
    keepAlive: values.keepAlive === 'true',
  }
}

/** 可空文本：`null` / `undefined` → `null`（口径见 `@zjarlin/scalar-kit` 的 `optionalText`）。 */
const nullableText = optionalText

function nullableBoolean(value: unknown): boolean | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = String(value).toLowerCase()
  if (text === 'true' || text === 't' || text === '1') return true
  if (text === 'false' || text === 'f' || text === '0') return false
  return null
}

/**
 * `create_time` 的字面量。
 *
 * Kotlin 用 `LocalDateTime.now()` 由 Jimmer 的拦截器填入；这里必须自己写，
 * 而两个方言的类型不同：PG 的列是 `TIMESTAMP`（无时区），sql.js 存 TEXT。
 * 统一用「不带时区的本地时间字符串」两边都能接受，且与既有种子数据同格式。
 */
