/**
 * `system_menu_metadata.overrides` 的人工覆盖捕获 —— Kotlin `MenuOverrides` 的 TS 版。
 *
 * 菜单目录同步（`MenuCatalogService`）把「源码声明」物化成菜单行，并把当时的取值
 * 记在 `applied` 里；用户在后台表单上改过的字段则记进 `overrides`。下次同步时
 * `captureOverrides(previous, applied, current)` 用这两份快照判「哪些字段是人改的」，
 * 从而不覆盖它们。所以**每一次写都必须跑一遍 `record`**，漏一处就是「用户改的东西
 * 下次同步被冲掉」，而那种缺陷在同步之前完全看不出来。
 *
 * ## 一、Kotlin 源码（`lib/system/user/.../menu/MenuOverrides.kt`）的三条判据
 *
 * ```
 * afterUpdate / afterUpsert → record(entity)      // afterCreate 不挂
 * record:
 *   states = query(MenuMetadata where menuId = id, allScalarFields)   // 无行直接 return
 *   current = findById(allScalarFields + add("parent"))               // 行不存在直接 return
 *   submitted = current.values().filterKeys { key ->
 *     key !in setOf("component", "componentName")
 *       && ImmutableObjects.isLoaded(entity, if (key == "parentId") "parent" else key)
 *   }
 *   overrides = previous + submitted
 *   applied   = current.values()
 * ```
 *
 * 三处「看起来该写却不写」的地方，182 逐格实测（2026-11-23，`pv47`/`pv25`/`pv15`：
 * `wt-jvm-post` 容器 / 库 `wt_dept_cmp`，seed 一行 `menu_id=1186, overrides={"k":"A"}`）：
 *
 * | 操作 | `overrides` | 为什么 |
 * | --- | --- | --- |
 * | `update {id}` 只给 id | **不变** | 菜单值一个都没被加载 |
 * | `update {id, component}` / `{componentName}` | **不变** | 被 `key !in` 白名单排除 |
 * | `update {id, name:null}` / `status` / `sort` / `type:null` | **不变** | NOT NULL 列传 `null` 被折成「未加载」 |
 * | `update {id, createTime}` / `updateTime` / `updater` / `creatorId` | **不变** | 那四个键不在 `values()` 里 |
 * | `update` 命中 0 行 | **不写** | `findById` 回 `null` 提前 return |
 * | `upsert` 命中已有行 | 合并 | |
 * | `upsert` **新建** | **照样写** | `afterUpsert` 两支都挂 |
 * | `create` | **完全不动** | `afterCreate` 没挂 |
 * | `delete` | 行**保留** | 删除路径不碰 metadata |
 * | `change-parent` | `+ "parentId":"<id>"` / 归根 `"0"` | |
 * | `move` 重排 | **每个被改写的行各跑一次** | 5/1186/1200 三行 `overrides` 都多出 `sort` |
 * | `parent:{…}` 带标量写目标行 | **目标的 metadata 不变** | `afterUpdate` 只对根实体调一次 |
 * | `children` 元素带标量写子行 | **子行 metadata 不变** | 同上 |
 *
 * ## 二、`values()` 的取值格式与键序
 *
 * 键序来自 Kotlin `MenuValues.kt` 的 `linkedMapOf`，落库是 JSON 文本，键序会被
 * 「同一份声明两次同步是否逐字节相同」的判据读到，所以顺序有意义。
 * 取值格式（`menuRowValues` 已经是同一份实现，直接复用）：
 * `componentName`/`component`/`path`/`icon`/`permission` 用 `?: ''`、
 * `parentId` 用 `(parent?.id ?: 0).toString()`、`visible`/`keepAlive`/`alwaysShow`
 * 用 `(?: true).toString()`。
 *
 * `parentId` 那一条是「归根 → `"0"`」的来源：实测 `update {parentId:null}` 之后
 * `overrides` 里多出 `"parentId":"0"`，**不是** `""` 也不是 `"null"`。
 */

import { optionalText } from '@zjarlin/scalar-kit/shared'
import type { Db } from '@zjarlin/grm-db/backend'
import { saveNamed } from '@zjarlin/grm-db/backend'

import { menuRowValues } from './catalog.ts'
import type { MenuRow } from './contract.ts'

/** 两张表的模型名（`db.queries()` / `db.updates()` 的口径，不是表名）。 */
const METADATA_MODEL = 'MenuMetadata'
const MENU_MODEL = 'SystemMenu'

/**
 * 本文件需要的连接面：谓词读 + 一次按主键的写。
 *
 * 收窄成 `Pick`，不 import 整只 `Db`：覆盖捕获是**写侧里的一个小动作**，
 * 它不该顺手能开事务或建模型。
 *
 * 写那一位是 `@zjarlin/grm-db` 的 `saveNamed`（上游 `SqlClient.save` 的过渡
 * 实现）需要的面：`connection()` 取方言与占位符、`modelNamed()` 把模型名解析成模型、
 * `client()` 只在带 `view` 回读时用（这里不用，但签名要求整份 `SaveDbPort`）。
 */
export type MenuOverrideDbConnection = Pick<Db, 'queries' | 'connection' | 'client' | 'modelNamed'>

/**
 * 不参与覆盖捕获的两个属性。
 *
 * 照抄 Kotlin 的 `key !in setOf("component", "componentName")`。这两个是
 * 「源码声明的组件路径」，人工覆盖它等于把菜单指到一个不存在的页面，
 * 同步时必须一直跟着源码走。
 */
const EXCLUDED_PROPERTIES: ReadonlySet<string> = new Set(['component', 'componentName'])

/**
 * `MenuValues` 里的键 → 实体属性名。
 *
 * 只有 `parentId` 一项不同：`values()` 里的 `parentId` 是**关联**的 id 视图，
 * 判「加载过」要看 `parent` 这个属性（Kotlin: `if (key == "parentId") "parent" else key`）。
 */
function propertyOfValueKey(key: string): string {
  return key === 'parentId' ? 'parent' : key
}

/**
 * `current` 的取数投影：`allScalarFields() + add("parent")`。
 *
 * 写**模型属性名**。编号列（`id` / `parentId`）由描述符声明成 `bigint`，端口自动
 * `cast(… as text)` —— `parentId` 要拼进 `"0"` / `"1185"` 这样的字符串，19 位编号
 * 经 `Number` 中转就再也比不回同一行（与读侧同一条纪律）。
 */
const MENU_VALUE_PROPERTIES: readonly string[] = [
  'id', 'name', 'permission', 'type', 'sort', 'parentId', 'path', 'icon',
  'component', 'componentName', 'visible', 'keepAlive', 'alwaysShow',
]

/** 一次 `record` 的输入：被写的菜单行 + 「这一行上哪些属性被加载过」。 */
export interface MenuOverrideInput {
  readonly menuId: string
  /**
   * 被写实体上已加载的**实体属性名**（不是 `values()` 的键）。
   *
   * 调用方从「请求体给了哪些键」推出来，再按写库层的折叠规则（NOT NULL 列 + 显式
   * `null`）删掉没真正加载的那些 —— 折叠是写库层的知识，不是这里该猜的。
   * 传 `'parent'` 表示关联被加载过（`parentId` 会被计入）。
   */
  readonly loaded: ReadonlySet<string>
}

/**
 * 捕获人工覆盖：`overrides = previous + submitted`，同时重写 `applied`。
 *
 * 无 metadata 行 → 什么都不做（这条菜单由人手工建，没有「源码默认值」可比）。
 * 菜单行不存在 → 也什么都不做（`update {id:999999}` 是 0 行，`findById` 回 null）。
 *
 * 收 `db` 而不是 `EntityManager`：本仓的写侧已经全部改走 `grm-db` 端口，事务会话
 * 由调用方持有，这里只借池上的两个入口（`queries` / `updates`）—— 覆盖捕获
 * 与它所属的那次写**不共事务**这件事是既有行为（Kotlin 的 `afterUpdate` 也跑在
 * 已提交的那条语句之后），本轮不改。
 */
export async function recordMenuOverrides(
  db: MenuOverrideDbConnection,
  input: MenuOverrideInput,
): Promise<void> {
  const states = await db
    .queries<{ readonly id: unknown; readonly overrides: unknown }>(
      METADATA_MODEL,
      ['id', 'overrides'],
    )
    .list({ filters: [{ kind: 'equals', property: 'menuId', value: input.menuId }] })
  if (states.length === 0) {
    return
  }
  const current = await currentValues(db, input.menuId)
  if (current === null) {
    return
  }
  const submitted: Record<string, string> = {}
  for (const [key, value] of Object.entries(current)) {
    if (EXCLUDED_PROPERTIES.has(key) || !input.loaded.has(propertyOfValueKey(key))) {
      continue
    }
    submitted[key] = value
  }
  for (const state of states) {
    const previous = parseValues(state.overrides)
    // `previous + submitted`：JS 的对象展开与 Kotlin 的 `Map + Map` 同语义 ——
    // 已有的键**保留原位**、新键按 `submitted` 的顺序追加。键序会落进 JSON 文本。
    const overrides = { ...previous, ...submitted }
    // 写走 `saveNamed`（= ts-grm 上游 `save` 的过渡实现），与其余写侧同一个入口：
    // 上游落地后只有 `grm-db` 一个包要改。
    await saveNamed(
      db,
      METADATA_MODEL,
      {
        id: String(state.id),
        overrides: JSON.stringify(overrides),
        applied: JSON.stringify(current),
      },
      { root: 'UPDATE' },
    )
  }
}

/** 菜单行的当前取值（`values()` 的 TS 版，键序与实现都复用目录同步那一份）。 */
async function currentValues(
  db: MenuOverrideDbConnection,
  menuId: string,
): Promise<Record<string, string> | null> {
  const rows = await db
    .queries<MenuValueRow>(MENU_MODEL, MENU_VALUE_PROPERTIES)
    .range({ filters: [{ kind: 'equals', property: 'id', value: menuId }], limit: 1 })
  const row = rows[0]
  if (row === undefined) {
    return null
  }
  return menuRowValues(menuRowOf(row))
}

/** 一行 `system_menu`（`db.queries()` 的返回形状：属性名，不是列名）。 */
interface MenuValueRow {
  readonly id: unknown
  readonly name: unknown
  readonly permission: unknown
  readonly type: unknown
  readonly sort: unknown
  readonly parentId: unknown
  readonly path: unknown
  readonly icon: unknown
  readonly component: unknown
  readonly componentName: unknown
  readonly visible: unknown
  readonly keepAlive: unknown
  readonly alwaysShow: unknown
}

/**
 * 投影行 → `MenuRow`。
 *
 * `MenuRow.parentId` 保留 `number | null`（与 `catalog.ts` 的声明一致），
 * 所以这里必须 `Number(...)`：`menuRowValues` 里 `String(menu.parentId ?? 0)`
 * 是唯一用到它的地方，而 `values()` 的输出是文本 —— 精度问题不存在（店号级菜单
 * 编号不是 19 位雪花号），但 `null` 与 `0` 的区别会保留下来。
 */
function menuRowOf(row: MenuValueRow): MenuRow {
  const parentId = row.parentId
  return {
    id: Number(row.id),
    name: String(row.name),
    permission: optionalTextOf(row.permission),
    type: Number(row.type),
    sort: Number(row.sort),
    parentId: parentId === null || parentId === undefined ? null : Number(parentId),
    path: optionalTextOf(row.path),
    icon: optionalTextOf(row.icon),
    component: optionalTextOf(row.component),
    componentName: optionalTextOf(row.componentName),
    visible: optionalBoolOf(row.visible),
    keepAlive: optionalBoolOf(row.keepAlive),
    alwaysShow: optionalBoolOf(row.alwaysShow),
  }
}

/** `overrides` / `applied` 是 TEXT 列（两种方言都回字符串）；坏 JSON 当空表。 */
function parseValues(raw: unknown): Record<string, string> {
  if (raw === null || raw === undefined) {
    return {}
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    // PostgreSQL 侧若把列建成 `jsonb`，`pg` 会直接给对象。
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
    )
  }
  const text = String(raw)
  if (text.trim().length === 0) {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, String(value)]),
    )
  } catch {
    return {}
  }
}

/** 可空文本：`null` / `undefined` → `null`（口径见 `@zjarlin/scalar-kit` 的 `optionalText`）。 */
const optionalTextOf = optionalText

function optionalBoolOf(value: unknown): boolean | null {
  return value === null || value === undefined ? null : Boolean(value)
}

/**
 * `delete` 之后 metadata 行**保留**（182 `pv13`：删掉菜单行后 `system_menu_metadata`
 * 里那一行还在）。所以这里没有 `deleteMenuOverrides` —— 不是忘了写。
 *
 * 反过来，`system_menu_metadata.menu_id` 上有 UNIQUE 约束：同一份声明重新同步时
 * 走的是 `ON CONFLICT (menu_id) DO UPDATE`，不会插出第二行。
 */
