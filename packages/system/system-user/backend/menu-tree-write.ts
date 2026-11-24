/**
 * `/system/menu` 的**树写侧**两个手写端点：`PUT /change-parent` 与 `PUT /move`。
 *
 * 这两个不属于通用 CRUD。`MODEL:systemMenu` 的 `tree` 字段是 `null`（与部门同），
 * 所以走不到 `PersistentCrudTreeOperations`；它们是 `SystemMenuController` 里手写
 * 注册的，实现落在 `MenuServiceImpl.{changeParent,move}`，成环校验复用
 * `MenuHierarchy.kt`（TS 侧 {@link validateMenuParentChange}）。
 *
 * 每一条都来自 182 真库实测（探针 `/tmp/tprobe/pv45.py`、`pv46.py`、`pv51.py`、
 * `pv52.py`、`pv53.py`、`pv54.py`、`pv70.py`；机器 `okm252` → 隧道
 * `127.0.0.1:48097`，容器 `wt-jvm-post`，库 `wt_dept_cmp`，租户 `2002`）。
 *
 * ## 一、错误全是 `ValidationException`（HTTP 200 + `code:400`）
 *
 * 与部门树写侧同一口径：一律 `platformError('validation', …)`，不要用
 * `businessError`。菜单侧一个业务码都没有。
 *
 * ## 二、`call.receive<T>()` 失败只有一句文案
 *
 * `nodeId` / `sourceId` / `targetId` / `dropType` 是命令 DTO 上的**非空**字段，
 * 缺键、`null`、`"null"`、`""`、`true`、`[]` 一律落到 Ktor 的
 * `ContentTransformationException`，被 `PlatformWeb` 翻成同一句
 * `请求体缺失、格式错误或 Content-Type 不受支持`。182 实测（`pv70`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `{}` | 那句形状错误（`change-parent` 与 `move` 都是） |
 * | `{"nodeId":null}` / `{"nodeId":"null"}` / `{"nodeId":""}` / `{"nodeId":true}` | 那句 |
 * | `{"nodeId":1186,"parentId":true}` / `{"parentId":[]}` | 那句（可空字段的**容器**形状也是 400） |
 * | `{"sourceId":1200,"targetId":5}`（缺 `dropType`） | 那句 |
 * | `{"dropType":null}` | 那句；`{"dropType":""}` / `123` | `400 请求参数 dropType 只能是 before、after 或 inner` |
 * | `{"parentId":1.9}` | **截断成 1**，正常执行（不是形状错误） |
 *
 * 所以「非空整数键」不能直接用 `legacyBodyLong`（它把 `"null"` / `""` 读成 `null`），
 * 要先把它当形状问题拦下来 —— 见 {@link requiredLongOf}。
 *
 * ## 三、`change-parent` 的规则
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | 正常 | `true`，写 `parent_id = <id>` + 刷新 `update_time` |
 * | `parentId` 缺键 / `null` / `0` / `"null"` / `""` | **归根**，写 `parent_id = NULL`，`true` |
 * | 悬空 `nodeId` / `parentId` | `400 树节点不存在: <id>` |
 * | `nodeId == parentId` | `400 不能设置自己为父节点` |
 * | `parentId` 是自己的子孙 | `400 不能设置自己的子节点为父节点` |
 *
 * `parentId` 是可空 `Long?`，走 `legacyBodyLong`（`"null"` / `""` → `null`），
 * 与上面非空字段的通道**不同** —— 实测 `pv45` 的 `cp 1186 -> "null"` / `-> ""`
 * 都是 `true` 而不是形状错误。
 *
 * ⚠️ **`change-parent` 的 `0` 与 `update` 的 `0` 方向相反**（`pv45`）：
 * `update {"id":1185,"parentId":0}` 真写 `parent_id = 0`，
 * 而 `change-parent {"nodeId":1185,"parentId":0}` 写 **NULL**。
 *
 * ## 四、`move` 的次序（换顺序就换文案）
 *
 * 1. `dropType ∉ {before, after, inner}` → `400 请求参数 dropType 只能是 before、after 或 inner`
 *    （**大小写敏感**：`INNER` 也是 400，`pv46` 实测）
 * 2. `sourceId` 查不到 → `400 树节点不存在: <sourceId>`；再查 `targetId`
 *    （source 先于 target，实测 `sourceId=424242` 报 `树节点不存在: 424242`）
 * 3. `inner` → 等价于 `changeParent(sourceId → targetId)`，走完整成环校验
 *    （`source == target` 的 `不能设置自己为父节点` 由那一支给出）
 * 4. 否则比对**原始** `parent_id`，不等 → `400 拖拽排序仅支持同级节点`
 *    （`NULL` 与 `0` 是**不同层**，`pv70` 干净库复核过）
 * 5. 同级 → {@link reorderMenuSiblings} 全层压实成 `1..n`，逐行 UPDATE。
 *    `source == target` 在这一支落到 `400 目标节点不在当前层级`
 *
 * ⚠️ **`move inner` 到 `0` 不是归根**（`pv51`）：
 * `{"sourceId":1200,"targetId":0,"dropType":"inner"}` 回 `400 树节点不存在: 0`
 * —— 与 `change-parent` 的「`0` 就是归根」相反，因为 `inner` 走的是
 * `validateMenuParentChange(rows, sourceId, targetId)`，而那里 `targetId` 是**节点编号**
 * 不是「上级编号」，`0` 在表里不存在。照抄。
 *
 * ## 五、`move` 的三支写库范围不同，`metadata` 跟着写
 *
 * | 分支 | 写的列 | 写 `system_menu_metadata` 的行 |
 * | --- | --- | --- |
 * | `inner` | `parent_id` + `update_time`（**只有 source 一行**） | source |
 * | `before` / `after` | `sort` + `update_time`（**整层每一行**，顺序不变也照写） | 整层每一行 |
 *
 * 182 实测（`pv52` / `pv53`）：
 *
 * - `move 1200 before 5`：`1200=1@…474470`、`5=2@…474471`、`1186=3@…474471`，
 *   三行的 `overrides` 各多出 `"sort":"1|2|3"`。
 * - `move 1186 after 5`（排完序与原来一模一样）：三行 `update_time` **仍然全写**，
 *   `overrides` 也仍然各多一条 `sort`。所以不要写「没变化就跳过」的优化。
 * - `move inner 1186 under 1083`：只有 `1186.update_time` 变，
 *   **父行 `1083.update_time` 一位不动**（`2020-01-01 00:00:00` 前后相同），
 *   `1083` 的 `metadata` 也不写。
 *
 * ## 六、写库只动两列，`updater` / `creator` 不碰
 *
 * `pv54`：把 `5` / `1186` / `1200` 的 `updater` 与 `creator` 先置空，再打
 * `change-parent` 与 `move before` —— 三个值都还是 NULL。`create_time` 也不变。
 * 这与通用 CRUD 写侧**相反**（那边 `update` 会把 `updater` 写成上下文用户，
 * 见 `menu-write.ts` 第八节），两条链路各自照抄。
 *
 * ## 七、菜单没有 `tenant_id`，树操作不带租户条件
 *
 * `system_menu` 的 18 列里没有它，所以 `findAllBlocking()` 也不加租户过滤。
 * 实测（`pv42`）：`tenant-id: 9999` 打 `/system/menu/get?id=1` 回的是什么由**鉴权层**
 * 决定（`system_tenant_package`），与菜单表无关 —— 这里不要「顺手」加一条租户谓词，
 * 那会让「超管跨租户看菜单」从 200 变成空树。
 */

import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type QueryOrder } from '@zjarlin/grm-db/backend'
import {
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyLong,
  legacyBodyText,
} from '@zjarlin/system-api/backend'

import type { MenuCatalogDbConnection, MenuCatalogDbSession } from './contract.ts'
import { rowWriter, saveRow } from './write-row.ts'
import type { MenuOverrideDbConnection } from './menu-overrides.ts'

import {
  reorderMenuSiblings,
  validateMenuParentChange,
  type MenuHierarchyRow,
} from './hierarchy.ts'
import { recordMenuOverrides } from './menu-overrides.ts'
import { MenuReadService } from './menu-read.ts'

/** `MenuServiceImpl.move` 的三个 `dropType` 取值；大小写敏感。 */
const VALID_DROP_TYPES = new Set(['before', 'after', 'inner'])

/** `ROOT_TREE_NODE_ID`：`parent_id = 0` 与 `NULL` 在 `change-parent` 里都表示「挂到根」。 */
const ROOT_PARENT_ID = '0'

/** `system_menu` 的模型名（`db.queries()` 的口径，不是表名）。 */
const MENU_MODEL = 'SystemMenu'

/**
 * 树校验 + 重排要用到的五列。
 *
 * `visible` 只为满足 {@link MenuHierarchyRow} 的形状：`validateMenuParentChange` 与
 * `reorderMenuSiblings` 都不看它。照实投影而不是编一个值，是因为「这一列被读出来过」
 * 将来可能被别的判据用到，编出来的值会静默错。
 *
 * 写**模型属性名**。`id` / `parentId` 由描述符声明成 `bigint`，端口自动
 * `cast(… as text)`：这一层的语义全程是「按字符串比较」，裸投影在 `pg` 上会把
 * 19 位编号舍成 `...000`（`'0'` 与 `0` 也是两件事）。
 */
const TREE_PROPERTIES: readonly string[] = ['id', 'name', 'parentId', 'sort', 'visible']

/** 一行 `system_menu` 的树投影（`db.queries()` 的返回形状：属性名，不是列名）。 */
interface MenuTreeRow {
  readonly id: unknown
  readonly name: unknown
  readonly parentId: unknown
  readonly sort: unknown
  readonly visible: unknown
}

/**
 * `findAllBlocking()` 的 `ORDER BY`：`sort ASC, id ASC`。
 *
 * 必须写**表限定的原始列名**：投影里 `id` 被改成文本别名，`ORDER BY id` 会优先
 * 解析成那个别名，于是同级节点的顺序变成字典序 —— `reorderMenuSiblings` 的输入序
 * 会与 JVM 分叉，「并列 `sort` 时谁在前」这类边界立刻给出不同结果
 * （`pv70` 第 1、2 组就是靠这个序定的）。
 */
const TREE_ORDER_BY: readonly QueryOrder[] = [
  { property: 'sort', direction: 'asc' },
  { property: 'id', direction: 'asc' },
]

/**
 * 非空 `Long` 字段（命令 DTO 上的 `nodeId` / `sourceId` / `targetId`）。
 *
 * 与 `legacyBodyLong` 的差别**只在「空」这一档**：`Long?` 的通道把 `"null"` / `""`
 * 读成 `null`，而非空 `Long` 读到 `null` 之后会在 Jackson 构造 DTO 时抛
 * `ContentTransformationException` —— 也就是那一句形状错误。这里把
 * `null` / `undefined` 统一翻成形状错误，而不是返回 `null` 让调用方自己判
 * （调用方判会写出五六种文案）。
 */
function requiredLongOf(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = legacyBodyLong(body, key)
  if (value === null || value === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value
}

/**
 * 非空 `String` 字段（`dropType`）。
 *
 * `dropType: null` → 形状错误（Jackson 拒）；`""` / `123` 都能过 Jackson
 * （`""` 是合法字符串、`123` 走 `String` 强转），然后由 {@link VALID_DROP_TYPES}
 * 判 400。实测 `pv53` 三条分得很清楚。
 */
function requiredTextOf(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = legacyBodyText(body, key)
  if (value === null || value === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value
}

/** 菜单树写侧。 */
@Single()
export class MenuTreeWriteService {
  /**
   * 两位都从容器来。读侧那一位是 `@Single()` 的 `MenuReadService`，与
   * `MenuWriteService` 拿到的是**同一个实例**（`@Single` 是容器级单例）——
   * 所以「读侧服务持有一个 `Db`、写侧服务持有另一个」这类错配在结构上不存在。
   *
   * 写路径不调用读侧的任何方法（`void this.read`），它要的是同一个 `Db` 上的
   * 事务一致性：`change-parent` 与紧随其后的兄弟重排必须看到彼此已提交的状态。
   */
  constructor(
    @inject(GRM_DB) private readonly db: MenuCatalogDbConnection,
    @inject(MenuReadService) private readonly read: MenuReadService,
  ) {
    void this.read
  }

  /**
   * `PUT /system/menu/change-parent`。
   *
   * 返回 `true`（Kotlin 的 `Boolean`），不是受影响行数。
   */
  async changeParent(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    void context
    const nodeId = requiredLongOf(body, 'nodeId')
    // 可空：缺键 / null / "null" / "" 都是「归根」。
    const parentId = legacyBodyLong(body, 'parentId') ?? null
    return await this.db.transaction(async (session) => {
      const rows = await this.treeRows(session)
      validateMenuParentChange(rows, nodeId, parentId)
      await this.writeParent(session, nodeId, parentId)
      // `MenuOverrides.afterUpdate` 对树操作同样生效：`change-parent` 之后
      // `overrides` 会多出 `"parentId":"<id>"`（归根是 `"0"`，`pv52` 实测）。
      await this.record(nodeId, ['parent'])
      return true
    })
  }

  /**
   * `PUT /system/menu/move`。
   *
   * 次序见文件头第四节 —— `dropType` 先于存在性，`source` 先于 `target`。
   */
  async move(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<boolean> {
    void context
    // ① 三个字段先全部解析完（Jackson 也是先读完整份请求体），再判业务。
    const sourceId = requiredLongOf(body, 'sourceId')
    const targetId = requiredLongOf(body, 'targetId')
    const dropType = requiredTextOf(body, 'dropType')
    // ② `dropType` 的取值域在**存在性之前**判定。
    if (!VALID_DROP_TYPES.has(dropType)) {
      throw platformError('validation', '请求参数 dropType 只能是 before、after 或 inner')
    }
    return await this.db.transaction(async (session) => {
      const rows = await this.treeRows(session)
      // ③ source 先查、target 后查 —— 换过来会换文案。
      requireNode(rows, sourceId)
      requireNode(rows, targetId)
      if (dropType === 'inner') {
        // ④ `inner` 就是「换父级」，复用同一份成环校验 —— `source == target` 的
        //    「不能设置自己为父节点」也是从里面出来的，这里**不要**另判一次自指。
        //
        //    `targetId` 在这里被当成**上级编号**传进去，于是 `targetId = 0` 是
        //    `树节点不存在: 0`（`pv51` 实测），与 `change-parent` 的归根语义相反。
        validateMenuParentChange(rows, sourceId, targetId)
        await this.writeParent(session, sourceId, targetId)
        await this.record(sourceId, ['parent'])
        return true
      }
      // ⑤ 同级判定比的是**原始 `parent_id`**，`NULL` 与 `0` 是**不同层**。
      //    `pv70` 干净库复核：`1185.parent_id = NULL` 与 `1083.parent_id = 0`
      //    之间拖拽回 `拖拽排序仅支持同级节点`，两行的 `sort` 都没变。
      const sourceRow = requireNode(rows, sourceId)
      const targetRow = requireNode(rows, targetId)
      if (sourceRow.parentId !== targetRow.parentId) {
        throw platformError('validation', '拖拽排序仅支持同级节点')
      }
      // ⑥ 同级 → 重排。这一支**没有**单独的自指判定：`source == target` 时上面
      //    同级一定成立，然后 `reorderMenuSiblings` 把 source 剔出兄弟集合，
      //    `indexOf(target)` 落空 → `目标节点不在当前层级`（`pv46` 实测）。
      // ⑦ 逐行 UPDATE 而不是一条 `CASE`：每层的 `sort` 各不相同，拼 `CASE` 会让
      //    参数个数与顺序变成手算的（每层最多几十行，往返成本可以接受）。
      const now = currentTimestamp()
      // 走到这里的 `dropType` 只剩 `before` / `after`（上面已把 `inner` 分出去），
      // 收窄成联合类型交给纯逻辑层 —— 在那里再判一次就是两处判据。
      const write = rowWriter(this.db, session)
      for (const [id, sort] of reorderMenuSiblings(
        rows,
        sourceId,
        targetId,
        dropType === 'after' ? 'after' : 'before',
      )) {
        await write(MENU_MODEL, { id, sort, updateTime: now }, 'UPDATE')
        await this.record(id, ['sort'])
      }
      return true
    })
  }

  /**
   * 写 `parent_id`：`0` / `null` 一律落 SQL `NULL`（`pv45` / `pv52` 之后
   * `get` 回 `parentId: null`）。
   *
   * `parent_id` 是**可空**列，所以「归根」写 `null`（→ SQL NULL）；「挂到 0」也是
   * `null`（`ROOT_PARENT_ID` 是低代码侧「没有上级」的约定值）。`update_time` 一起刷新。
   * 不碰 `updater` / `creator` / `create_time`（文件头第六节）。
   */
  private async writeParent(
    session: MenuCatalogDbSession,
    nodeId: string,
    parentId: string | null,
  ): Promise<void> {
    await saveRow(
      this.db,
      session,
      MENU_MODEL,
      {
        id: nodeId,
        parentId: parentId === null || parentId === ROOT_PARENT_ID ? null : parentId,
        updateTime: currentTimestamp(),
      },
      'UPDATE',
    )
  }

  /**
   * 跑一次 `MenuOverrides.record`。
   *
   * `loaded` 只写**这次真的被写过**的属性：`change-parent` / `move inner` 是 `parent`，
   * 重排是 `sort`，别的都不写。写成「整行都算改过」会让 `overrides` 在每次拖拽后
   * 膨胀成整行快照，下次目录同步就再也不覆盖任何字段。
   */
  private async record(menuId: string, loaded: readonly string[]): Promise<void> {
    await recordMenuOverrides(this.overrideDb(), { menuId, loaded: new Set(loaded) })
  }

  /**
   * `recordMenuOverrides` 要的连接面（读一次 + 写一行）。
   *
   * 收窄只在这一处发生：`MenuCatalogDbConnection` 是 16 项，`record` 只用四项 ——
   * 传整只连接进去也能过（结构类型），但那样 `recordMenuOverrides` 的签名就挡不住
   * 「覆盖捕获顺手开了个事务」。
   */
  private overrideDb(): MenuOverrideDbConnection {
    return this.db
  }

  /**
   * `findAllBlocking()`：整棵树，`sort ASC, id ASC`。
   *
   * **不按 `parent_id` 过滤** —— 成环校验要能沿父链爬到任意祖先。
   * 也**不加租户条件**：`system_menu` 没有 `tenant_id` 列（文件头第七节）。
   */
  private async treeRows(session: MenuCatalogDbSession): Promise<readonly MenuHierarchyRow[]> {
    // `queriesIn(session, …)` 而不是池上的 `queries(…)`：事务内的读必须落在同一
    // 会话上，池上的读等于另开一条连接，看不到未提交的写。
    const rows = await this.db
      .queriesIn<MenuTreeRow>(session, MENU_MODEL, TREE_PROPERTIES)
      .list({ filters: [], orders: TREE_ORDER_BY })
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? ''),
      parentId: row.parentId === null || row.parentId === undefined
        ? null
        : String(row.parentId),
      visible: row.visible,
    }))
  }
}

/** 查节点；查不到就是 `树节点不存在: <id>`（Kotlin 同文案、全角冒号）。 */
function requireNode(rows: readonly MenuHierarchyRow[], id: string): MenuHierarchyRow {
  const row = rows.find((candidate) => candidate.id === id)
  if (row === undefined) {
    throw platformError('validation', `树节点不存在: ${id}`)
  }
  return row
}

/**
 * 当前时间，`YYYY-MM-DD HH:MM:SS`（不带毫秒、不带时区）。
 *
 * 与 `role-write.ts` / `dept-write.ts` 同一个理由：列在两种方言上都是
 * `yyyy-MM-dd HH:mm:ss` 文本，JVM 用 `LocalDateTime.now()` 写本地时间；
 * 带毫秒或 `T` 分隔符会「存进去但读出来不同」，排查时很难看出。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
