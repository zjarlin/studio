import { bindId, repoOf } from '@zjarlin/entity-model/backend'
import { platformError } from '@zjarlin/platform-http/shared'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  captureOverrides,
  declarationValues,
  legacyMenusOf,
  menuRowValues,
  ownKeyOfMetadataRow,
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
import { supportsRowLock, type MenuCatalogLock } from './lock.ts'
import { type ProjectionColumn, readRows } from '@zjarlin/system-api/backend'

/** 目录 / 页面 / 按钮，与 `catalog.ts` 同一套常量。 */
const TYPE_DIRECTORY = 1
const TYPE_PAGE = 2

/** 同步后一行的「父级 + 状态」，用来在多轮保活里推进。 */
type SettledEntry = readonly [parentId: number, status: number]

/**
 * 三张表的实体元数据名与 SQL 别名。
 *
 * 实体名是 `EntitySchema.name`（TypeORM 认这个名字），不是表名；写表名会得到
 * `EntityMetadataNotFoundError`。别名必须与下面两张投影表里的前缀一致 ——
 * TypeORM 只翻译「别名 + 属性名」，别名写错时属性名会被原样拼进 SQL。
 */
const MENU_ENTITY = 'SystemMenu'
const MENU_ALIAS = 'm'
const METADATA_ENTITY = 'MenuMetadata'
const METADATA_ALIAS = 'mm'
const MAPPING_ENTITY = 'RoleMenuMapping'
const MAPPING_ALIAS = 'rm'

/**
 * `system_menu` 的同步读侧投影。
 *
 * 与 `menu-read.ts` 的 `MENU_COLUMNS` **刻意不同**：那是协议投影（`CAST(id AS TEXT)`、
 * 键序照 Jimmer 输出），这里是**内部快照**（编号留原始类型、由 `toMenuRow` 归一）。
 * 两份形状不同是设计，不是重复 —— 合并会让任一侧为了对方的需求改键名。
 */
const MENU_ROW_COLUMNS: readonly ProjectionColumn[] = [
  { select: `${MENU_ALIAS}.id`, as: 'id' },
  { select: `${MENU_ALIAS}.name`, as: 'name' },
  { select: `${MENU_ALIAS}.permission`, as: 'permission' },
  { select: `${MENU_ALIAS}.type`, as: 'type' },
  { select: `${MENU_ALIAS}.sort`, as: 'sort' },
  { select: `${MENU_ALIAS}.parentId`, as: 'parent_id' },
  { select: `${MENU_ALIAS}.path`, as: 'path' },
  { select: `${MENU_ALIAS}.icon`, as: 'icon' },
  { select: `${MENU_ALIAS}.component`, as: 'component' },
  { select: `${MENU_ALIAS}.componentName`, as: 'component_name' },
  { select: `${MENU_ALIAS}.status`, as: 'status' },
  { select: `${MENU_ALIAS}.visible`, as: 'visible' },
  { select: `${MENU_ALIAS}.keepAlive`, as: 'keep_alive' },
  { select: `${MENU_ALIAS}.alwaysShow`, as: 'always_show' },
]

/**
 * `ON CONFLICT (id) DO UPDATE SET` 里要覆盖的列，**必须是数据库列名**。
 *
 * 少一列就会「同步了但那一列没落库」，多一列 `create_time` 就会把审计事实改成
 * 「上次同步时间」。这份清单与 Kotlin `menuDraft()` 的可写列一一对应：
 * `id` 是冲突目标，`create_time` 只在新建时写，`updater` / `creator` 同步不写。
 *
 * **`overwrite` 不过 `replacePropertyNames`**（实测 typeorm 0.3.31）：传属性名
 * （`updateTime`）会生成 `SET "updateTime" = EXCLUDED."updateTime"`，PostgreSQL 报
 * 42703。所以这里写列名，而 `values()` 里写属性名。
 */
const MENU_OVERWRITE_COLUMNS: string[] = [
  'update_time',
  'name',
  'permission',
  'type',
  'sort',
  'parent_id',
  'path',
  'icon',
  'component',
  'component_name',
  'status',
  'visible',
  'keep_alive',
  'always_show',
]

/** `system_menu_metadata` 的投影；键名照 `toMetadataRow` 读的原始列名。 */
const METADATA_COLUMNS: readonly ProjectionColumn[] = [
  { select: `${METADATA_ALIAS}.id`, as: 'id' },
  { select: `${METADATA_ALIAS}.application`, as: 'application' },
  { select: `${METADATA_ALIAS}.menuId`, as: 'menu_id' },
  { select: `${METADATA_ALIAS}.defaults`, as: 'defaults' },
  { select: `${METADATA_ALIAS}.overrides`, as: 'overrides' },
  { select: `${METADATA_ALIAS}.applied`, as: 'applied' },
  { select: `${METADATA_ALIAS}.active`, as: 'active' },
]

/**
 * 菜单目录的物化与人工覆盖持久化。
 *
 * 逐条对齐 Kotlin `MenuCatalogService`（342 行）。这块不是「把几行 SQL 翻成 TS」：
 * 它的全部价值在**认领规则**与**保活规则**，两者都是被线上事故逼出来的，
 * 注释里逐条标了对应的一次事故。改写任何一条之前先读完对应注释与
 * `MenuCatalogPersistenceTest` 的用例名。
 */
export class MenuCatalogService implements MenuCatalogApi {
  constructor(
    private readonly db: MenuCatalogDbConnection,
    private readonly lock: MenuCatalogLock,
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
    // 只判「有没有」，不下发列：`getCount()` 生成 `COUNT(1)`，比读一行再 `length` 少一次
    // 投影与列名翻译（`system_menu_metadata.applied` 是整段 JSON，读它就是白读）。
    const total = await repoOf(this.db.manager(), METADATA_ENTITY)
      .createQueryBuilder(METADATA_ALIAS)
      .where(`${METADATA_ALIAS}.menuId = :menuId`, { menuId: String(menuId) })
      .getCount()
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
          : { ...defaults, status: '0', visible: 'false' }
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
    const lockRows = supportsRowLock(this.db.dialect)
    const existing = await this.loadExisting(session, lockRows)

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
      const overrides = decideOverrides(state, current, defaults)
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
      // 元数据已接管某行后，同 component/路径/父级的旧行就是种子或外部写入留下的重复；
      // 不合并的话，同步只维护自己那行，另一行会永久留在侧栏。
      await this.removeDuplicateMenus(session, declaration, menuId, parentId, existing, claimedMenuIds)
      // 记录本次同步后的父子与状态。判断目录是否还有孩子时必须用它，不能用 existing：
      // existing 是同步前的快照，页面刚被改挂到新目录时旧 parent_id 还在，会把旧目录
      // 判成「还有孩子」而保活，结果侧栏留下一个点不开的空壳目录。
      settled.set(menuId, [parentId, Number.parseInt(effective.status ?? '0', 10)])
    }

    // 已经不再声明、但菜单行还亮着的目录也要一起复查：早先的版本会把「刚被改挂走的旧目录」
    // 判成还有孩子而保活，留下 visible 的空壳。这里让同步顺手治愈这类历史遗留，
    // 否则那些空壳永远没人管（元数据已是 inactive，不进 active 分支）。
    const removed = [...states.values()].filter((state) => !present.has(state.id)
      && !takenOver.has(state.menuId)
      && (state.active || existing.get(state.menuId)?.status === 1))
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
          const status = settledEntry?.[1] ?? menu.status
          return parentId === state.menuId && status === 1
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
      const overrides = captureOverrides(decodeValues(state.overrides), decodeValues(state.applied), current)
      const effective: MenuValues = keptAlive.has(state.menuId)
        ? current
        : { ...current, status: '0', visible: 'false' }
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
        const legacy = legacyMenusOf(declaration, existing, ownKeyByMenuId, parentId)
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
   * 判据是「同路径 + 同父级」，**不看 `component`**。这一点与 `matchesLegacyPage()`
   * 必须分开，两者回答的是不同问题：
   *
   * - `matchesLegacyPage()`：「这一行是不是这条声明的**同一个**页面」（认领旧行用）；
   *   换包会改 component，所以它认不到 —— 那是正确的，认错等于把别人的行接管了。
   * - 本函数：「这一行是不是与声明**抢同一个地址**的残留」（清理用）。
   *   两个页面挂在同一个 `parent + path` 上时，前端路由只能挂一个：
   *   `ui/src/router.ts` 发现同址会**把两边都停用**（`多个菜单使用同一路径`），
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
   * 「有子菜单的异常行不动」：只删授权不删菜单会留下一个点不开的空壳，
   * 而连带删子树等于替用户做了他没要求的破坏。
   */
  private async removeDuplicateMenus(
    session: MenuCatalogDbSession,
    declaration: MenuDeclaration,
    keeperId: number,
    parentId: number,
    existing: Map<number, MenuRow>,
    claimedMenuIds: ReadonlySet<number>,
  ): Promise<void> {
    // 只有页面参与：目录靠 URL 认领、按钮靠父级+文案认领，重复行问题只出现在页面。
    if (declaration.type !== TYPE_PAGE) return
    const path = trimSlashes(declaration.path)
    const duplicates = [...existing.values()].filter((menu) => menu.id !== keeperId
      && menu.type === TYPE_PAGE
      && !claimedMenuIds.has(menu.id)
      && trimSlashes(menu.path ?? '') === path
      && (menu.parentId ?? 0) === parentId)
    for (const duplicate of duplicates) {
      const manager = session.manager()
      // 有子菜单的异常行不动，避免只删授权不删菜单。
      const hasChildren = await repoOf(manager, MENU_ENTITY)
        .createQueryBuilder(MENU_ALIAS)
        .where(`${MENU_ALIAS}.parentId = :parentId`, { parentId: String(duplicate.id) })
        .getExists()
      if (hasChildren) continue
      // 授权先并入保留行（`NOT EXISTS` 的差集语义）；再删重复行的授权与菜单，
      // 避免外键顺序问题。
      //
      // 这一条**保留 SQL**：`INSERT … SELECT … WHERE NOT EXISTS` 是「跨行复制」
      // 语义，用 `QueryBuilder` 表达要先把候选行读进内存再逐条 insert —— 在 204 条
      // 授权上会多两次往返，且「读到的快照」与「写进去的差集」之间会出现窗口。
      const mappings = await repoOf(manager, MAPPING_ENTITY)
        .createQueryBuilder(MAPPING_ALIAS)
        .select([])
        .addSelect(`${MAPPING_ALIAS}.roleId`, 'role_id')
        .where(`${MAPPING_ALIAS}.menuId = :menuId`, { menuId: String(duplicate.id) })
        .getRawMany<{ role_id: unknown }>()
      if (mappings.length > 0) {
        // 已存在的关联不重复插：`(role_id, menu_id)` 是复合主键，重复即撞键。
        const kept = await repoOf(manager, MAPPING_ENTITY)
          .createQueryBuilder(MAPPING_ALIAS)
          .select([])
          .addSelect(`${MAPPING_ALIAS}.roleId`, 'role_id')
          .where(`${MAPPING_ALIAS}.menuId = :keeperId`, { keeperId: String(keeperId) })
          .getRawMany<{ role_id: unknown }>()
        const keptRoles = new Set(kept.map((row) => String(row.role_id)))
        const toInsert = mappings
          .map((row) => String(row.role_id))
          .filter((roleId) => !keptRoles.has(roleId))
        if (toInsert.length > 0) {
          await repoOf(manager, MAPPING_ENTITY).insert(
            toInsert.map((roleId) => ({ roleId, menuId: String(keeperId) })),
          )
        }
      }
      await repoOf(manager, MAPPING_ENTITY).delete({ menuId: String(duplicate.id) })
      // `type = 2`（页面）是判据的一部分：目录/按钮不参与去重，误删会连带丢掉授权。
      await repoOf(manager, MENU_ENTITY).delete({ id: String(duplicate.id), type: TYPE_PAGE })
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
   * ## 为什么用 `orUpdate(columns, conflictTarget)` 而不是 `repo.upsert()`
   *
   * 实测（`okm252`，typeorm 0.3.31，sql.js 1.16 + pg 15.19）：
   *
   * | 写法 | 结果 |
   * | --- | --- |
   * | `repo.upsert(row, ['id'])` | ❌ 覆盖 `create_time`（两种方言都覆盖） |
   * | `qb.insert().values(row).orUpdate({ conflictTarget: ['id'], overwrite })` | ❌ 忽略 `conflictTarget`，生成 `ON CONFLICT DO UPDATE` → PG 42601 |
   * | `qb.insert().values(row).orUpdate(overwrite 用属性名, ['id'])` | ❌ `overwrite` 不翻译属性名 → `SET "updateTime" = …` → PG 42703 |
   * | `qb.insert().values(row).orUpdate(列名, ['id'])` | ✅ 两个参数都不经 `replacePropertyNames`，所以**必须传真实列名** |
   *
   * 最后一行就是这里的写法：`overwrite` 与 `conflictTarget` 用**数据库列名**，
   * `values()` 用**实体属性名**（那条路径会翻译）。`values()` 里显式给
   * `createTime` 与 `updateTime` 同一个 `nowText()`：新建行的 `update_time` 与
   * `create_time` 相同（Kotlin 的拦截器也是同一时刻两次取 `now()`，秒级相同），
   * 而已有行只被 `overwrite` 里的 `update_time` 刷新，`create_time` 留在原值。
   */
  private async saveMenuRow(
    session: MenuCatalogDbSession,
    menuId: number,
    values: MenuValues,
  ): Promise<void> {
    const row = valuesToRow(menuId, values)
    const now = nowText()
    await repoOf(session.manager(), MENU_ENTITY)
      .createQueryBuilder()
      .insert()
      .into(MENU_ENTITY)
      .values([{
        id: bindId(row.id) ?? row.id,
        createTime: now,
        updateTime: now,
        name: row.name,
        permission: row.permission,
        type: row.type,
        sort: row.sort,
        parentId: row.parentId === null ? null : bindId(row.parentId),
        path: row.path,
        icon: row.icon,
        component: row.component,
        componentName: row.componentName,
        status: row.status,
        visible: row.visible,
        keepAlive: row.keepAlive,
        alwaysShow: row.alwaysShow,
      }])
      .orUpdate(MENU_OVERWRITE_COLUMNS, ['id'])
      .execute()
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
    const manager = session.manager()
    const repo = repoOf(manager, METADATA_ENTITY)
    // 换包接管：先删掉旧 identity 的元数据行，再写新行，同一事务内不会撞 menu_id 唯一键。
    if (previousId !== null && previousId !== identity) {
      await repo.delete({ id: previousId })
    }
    // `menu_id` 上有唯一约束：同一菜单被别的 application 接管时，那一行必须先消失。
    await repo
      .createQueryBuilder()
      .delete()
      .where('menu_id = :menuId AND id <> :identity', { menuId: String(menuId), identity })
      .execute()
    // 元数据行按 menu_id upsert：`id` 会变（换包），唯一键在 menu_id 上，
    // 直接 INSERT 会在「同一行已存在但 id 不同」时撞唯一约束。
    //
    // 用 `upsert(…, ['menuId'])` 而不是「先查再分支」：后者在并发同步下读到的快照
    // 会互相覆盖（Kotlin 侧也是靠 `ON CONFLICT` 的原子性）。冲突目标是 `menu_id`
    // 的唯一索引，不是主键 —— 所以必须显式给 `['menuId']`。
    await repo.upsert([{
      id: identity,
      application,
      menuId: String(menuId),
      defaults: JSON.stringify(defaults),
      overrides: JSON.stringify(overrides),
      applied: JSON.stringify(effective),
      active,
    }], ['menuId'])
  }

  /**
   * 同步前的菜单快照（`menuId → 行`）。
   *
   * 支持行锁的数据库在读取时锁住菜单行，防止同步覆盖并发的人工编辑；SQLite 写冲突
   * 由事务回滚。`FOR UPDATE` 走 `setLock('pessimistic_write')`：TypeORM 在
   * `sql.js` 上会把 `lockMode` 直接忽略（`AbstractSqliteDriver` 不支持行锁），
   * 所以**不需要再按方言分两条语句** —— 方言判据仍然由 {@link supportsRowLock}
   * 提供，因为它决定的是「要不要请求锁」，而不是「怎么拼 SQL」。
   *
   * **必须在事务会话的 manager 上跑**：池上的 `manager()` 每次可能借到不同连接，
   * 锁会落在一个已经还回去的连接上，等于没锁。
   */
  private async loadExisting(
    session: MenuCatalogDbSession,
    lockRows: boolean,
  ): Promise<Map<number, MenuRow>> {
    const rows = await readRows<Record<string, unknown>>({
      manager: session.manager(),
      entity: MENU_ENTITY,
      alias: MENU_ALIAS,
      columns: MENU_ROW_COLUMNS,
      where: (qb) => (lockRows ? qb.setLock('pessimistic_write') : qb),
    })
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
    const rows = await this.metadataRows(session, (qb) => qb
      .where(`${METADATA_ALIAS}.application = :application`, { application }))
    return rows.map(toMetadataRow)
  }

  private async loadMetadataByMenuId(
    session: MenuCatalogDbSession,
    menuId: number,
  ): Promise<MenuMetadataRow[]> {
    const rows = await this.metadataRows(session, (qb) => qb
      .where(`${METADATA_ALIAS}.menuId = :menuId`, { menuId: String(menuId) }))
    return rows.map(toMetadataRow)
  }

  /**
   * 已被任何应用接管的 `menu_id`。
   *
   * 只取这一列而不是整行：`defaults` / `overrides` / `applied` 是三段 JSON，
   * 这张表每个接管的菜单一行，整行读出来是纯浪费。
   */
  private async loadClaimedMenuIds(session: MenuCatalogDbSession): Promise<Set<number>> {
    const rows = await readRows<{ menu_id: unknown }>({
      manager: session.manager(),
      entity: METADATA_ENTITY,
      alias: METADATA_ALIAS,
      columns: [{ select: `${METADATA_ALIAS}.menuId`, as: 'menu_id' }],
      where: (qb) => qb,
    })
    return new Set(rows.map((row) => Number(row.menu_id)))
  }

  private metadataRows(
    session: MenuCatalogDbSession,
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
  ): Promise<Record<string, unknown>[]> {
    return readRows<Record<string, unknown>>({
      manager: session.manager(),
      entity: METADATA_ENTITY,
      alias: METADATA_ALIAS,
      columns: METADATA_COLUMNS,
      where,
    })
  }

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
): MenuValues {
  if (state !== undefined && current !== undefined) {
    return captureOverrides(decodeValues(state.overrides), decodeValues(state.applied), current)
  }
  if (state !== undefined) {
    // 菜单行被删了：保留旧覆盖，并把它当成「被人工停用」。
    return { ...decodeValues(state.overrides), status: '0', visible: 'false' }
  }
  if (current !== undefined) {
    // 没有元数据行但是有自己的值：这些值就是人工改过的。
    const overrides: Record<string, string> = {}
    for (const [key, value] of Object.entries(current)) {
      if (defaults[key] !== value) overrides[key] = value
    }
    return overrides
  }
  return {}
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

function toMenuRow(raw: Record<string, unknown>): MenuRow {
  return {
    id: Number(raw.id),
    name: String(raw.name ?? ''),
    permission: nullableText(raw.permission),
    type: Number(raw.type),
    sort: Number(raw.sort),
    parentId: raw.parent_id === null || raw.parent_id === undefined ? null : Number(raw.parent_id),
    path: nullableText(raw.path),
    icon: nullableText(raw.icon),
    component: nullableText(raw.component),
    componentName: nullableText(raw.component_name),
    status: Number(raw.status),
    visible: nullableBoolean(raw.visible),
    keepAlive: nullableBoolean(raw.keep_alive),
    alwaysShow: nullableBoolean(raw.always_show),
  }
}

function toMetadataRow(raw: Record<string, unknown>): MenuMetadataRow {
  return {
    id: String(raw.id),
    application: String(raw.application),
    menuId: Number(raw.menu_id),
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
    status: Number(values.status ?? '0'),
    visible: values.visible === 'true',
    keepAlive: values.keepAlive === 'true',
    alwaysShow: values.alwaysShow === 'true',
  }
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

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
function nowText(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
