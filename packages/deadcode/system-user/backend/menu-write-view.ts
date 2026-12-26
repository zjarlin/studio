/**
 * `/system/menu` **写侧响应**的组装：Jimmer `modifiedEntity` 的形状。
 *
 * 这个文件只做一件事：把「哪些属性被加载了」翻译成一个 JSON 对象。它**不是**
 * 读侧那三份视图（`menu-read.ts`）—— 四条路径的键集互不相同，而且差别不是
 * 可以「顺手统一」的那种。表见 `menu-read.ts` 文件头。
 *
 * ## 一、键序 = 实体属性声明序
 *
 * 顺序由 Jimmer 的对象写出器按 `ImmutableType.props` 走，与请求体的键序无关。
 * 182 实测（2026-11-23，`pv30`/`pv31`/`pv32`，`wt-jvm-post` 容器 / 库 `wt_dept_cmp`）：
 *
 * ```
 * id, createTime, updateTime, updater, creator,
 * component, componentName, icon, keepAlive, name, path, permission,
 * sort, type, visible,
 * parent, children,
 * updaterId, creatorId, parentId, childrenIds,
 * status_dictText
 * ```
 *
 * 前 14 个来自实体声明（`BaseEntity.id`、`BaseDateTime` 的两个时间、
 * `BaseAudit` 的两个审计人，然后是 `SystemMenu` 自己的 11 个标量按字母序 ——
 * `status` 由 `20261124.120000` 删除、`alwaysShow` 由 `20261217.100000` 删除）；
 * `children` 紧跟 `parent`（两个关联的声明序）；后 4 个来自
 * `AssociationJsonCompatibility.AssociationIdPropertyWriter`（按关联声明序追加
 * `<name>Id`）；`status_dictText` 最后，由字典翻译追加。
 *
 * `JSON.stringify` 保序、对拍按字节比，所以下面每个函数的对象字面量顺序都是契约。
 *
 * ## 二、「加载过」是唯一判据
 *
 * 一个键出现与否只取决于两件事：属性**加载过**、值**非 null**（`NON_NULL` 序列化）。
 * 例外只有关联的 id 视图：`parentId` / `childrenIds` 在值为 `null` 时键仍在，
 * `children: []` 也算「在」—— 它们是关联的 id 视图，不是可空标量。
 *
 * 于是 `upsert` 命中已有行时，响应**不是**回读整行，而是「草稿 ∪ 拦截器补的属性」。
 * 182 实测 `pv31`：`upsert {"id":1186,"status":0}` 是 400（缺必填），
 * 而 `upsert {"id":1186,"name":...,"sort":...,"status":...,"type":...}` 的响应里
 * **没有** `icon` / `path` / `component`（库里明明有值）。回读整行会多给 8 个键。
 *
 * ## 三、嵌套 `parent` 递归出现，且**带自己的 `parentId`**
 *
 * 这是与部门侧最不一样的一条。`update {"id":1186,"parent":{"id":1083,"parent":{"id":1185}}}`
 * 的响应（`pv31`）：
 *
 * ```json
 * "parent": {"id":"1083","createTime":"…","updateTime":"…",
 *            "parent":{"id":"1185","createTime":"…","updateTime":"…","name":"NPART"},
 *            "parentId":"1185"}
 * ```
 *
 * 也就是说嵌套节点的键序与顶层**同一套**，只是没有 `updater` / `creator` /
 * `updaterId` / `creatorId`（那四个只在根实体上被 `withWriteContext` 覆盖）。
 * 所以 {@link menuWriteViewOf} 一个递归函数就能覆盖全部层级。
 *
 * `children` 的元素（`pv32`）同理：
 *
 * ```json
 * {"id":"1084","createTime":"…","updateTime":"…","parent":"1083","parentId":"1083"}
 * ```
 *
 * 元素的 `parent` **恒为裸 id 字符串**（不是内联对象）：Jimmer 在处理 `children`
 * 时把父关联写成 id-only，正好落在 `IdOnlySerializerModifier` 的「只带主键」分支上。
 */

/**
 * 菜单行的标量序（`SystemMenu` 的 11 个属性去掉 `id` 与两个时间）。
 *
 * 字母序不是排版选择：它来自 Jimmer 按属性名排序的写出器。`component` 在最前、
 * `keepAlive` 在 `name` 前、`visible` 在最后 —— 手写一个「看起来顺手」的顺序会让
 * 按字节对拍全红。
 *
 * `alwaysShow` 曾排在最前，随 `system_menu.always_show` 一起删除
 * （迁移 `20261217.100000`，它是没有任何读侧消费者的死字段）。
 */
export const MENU_WRITE_SCALARS = [
  'component', 'componentName', 'icon', 'keepAlive', 'name',
  'path', 'permission', 'sort', 'type', 'visible',
] as const

/**
 * 一个已加载的关联。
 *
 * 三态，与 Jimmer 的三种「加载状态」逐一对应：
 *
 * | 状态 | `id` | `node` | 响应 |
 * | --- | --- | --- | --- |
 * | 加载了、目标是 null | `null` | 无 | 键**缺失**（`NON_NULL` 序列化），但 `<name>Id` 写 `null` |
 * | 只加载了主键 | 字符串 | 无 | **裸 id 字符串** |
 * | 加载了整对象 | 字符串 | 有 | 内联对象 |
 *
 * 第二行就是 `IdOnlySerializerModifier` 的效果。182 实测 `pv30`：
 * `create {parent:{id:1185}}` 的响应是 `"parent":"1185"`（字符串），
 * 而 `create {parent:{id:1083,name:"NP"}}` 是内联对象。
 */
export interface MenuWriteRefView {
  readonly id: string | null
  readonly node?: MenuWriteViewInput
}

/**
 * 一个已加载的实体。
 *
 * 刻意不用「实体类」建模：这一层的输入来自三处（请求体、SQL 回读、上一层的
 * 关联），它们的共同点只有「一堆可能加载过、可能没加载过的属性」。
 */
export interface MenuWriteViewInput {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 提交过 `updater` / `creator` 才有；`null` 的 id 表示显式清空。 */
  readonly updater?: MenuWriteRefView
  readonly creator?: MenuWriteRefView
  /** 已解析的标量（属性名 → 值，值域与响应一致：布尔是 boolean）。 */
  readonly scalars: ReadonlyMap<string, unknown>
  /**
   * `common_status` 的翻译；查不到时**不传**（键缺失，不是空串）。
   *
   * 只出现在 `creator` / `updater` 的**内联用户对象**上（`system_users.status`）；
   * 菜单行自己已无 `status` 列（迁移 `20261124.120000`），所以这里的
   * {@link MENU_WRITE_SCALARS} 里也没有它。
   */
  readonly statusDictText?: string
  readonly parent?: MenuWriteRefView
  readonly children?: readonly MenuWriteViewInput[]
}

/**
 * 菜单行 → `modifiedEntity` 的 JSON 对象。
 *
 * 键序见文件头第一节。`children` 的元素递归调用；`parent` 的内联对象也递归调用
 * （见文件头第三节）。
 */
export function menuWriteViewOf(input: MenuWriteViewInput): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: input.id,
    createTime: input.createTime,
    updateTime: input.updateTime,
  }
  appendRef(view, 'updater', input.updater)
  appendRef(view, 'creator', input.creator)
  appendScalars(view, input.scalars)
  appendRef(view, 'parent', input.parent)
  if (input.children !== undefined) {
    view.children = input.children.map((child) => menuWriteViewOf(child))
  }
  // 关联的 id 视图段：按关联声明序（updater, creator, parent, children）。
  appendRefId(view, 'updater', input.updater)
  appendRefId(view, 'creator', input.creator)
  appendRefId(view, 'parent', input.parent)
  if (input.children !== undefined) {
    view.childrenIds = input.children.map((child) => child.id)
  }
  // 字典翻译是序列化**之后**追加的，所以恒在最后。
  if (input.statusDictText !== undefined) {
    view.status_dictText = input.statusDictText
  }
  return view
}

function appendScalars(
  view: Record<string, unknown>,
  scalars: ReadonlyMap<string, unknown>,
): void {
  for (const property of MENU_WRITE_SCALARS) {
    if (!scalars.has(property)) {
      continue
    }
    const value = scalars.get(property)
    // `NON_NULL` 序列化：`null` 与「没加载」在响应里是同一个结果。
    if (value === null || value === undefined) {
      continue
    }
    view[property] = value
  }
}

/**
 * 单值关联：只加载主键时写成**裸 id**，否则写成内联对象。
 *
 * 182 实测 `pv31` `upsert {"id":1186,"creator":null}` 的响应是
 * `…,"creatorId":null,…`，**没有** `creator` 键 —— 显式清空在 `NON_NULL` 下是键缺失。
 */
function appendRef(
  view: Record<string, unknown>,
  name: string,
  ref: MenuWriteRefView | undefined,
): void {
  if (ref === undefined) {
    return
  }
  if (ref.node === undefined) {
    if (ref.id !== null) {
      view[name] = ref.id
    }
    return
  }
  view[name] = menuWriteViewOf(ref.node)
}

/** 关联的 id 视图（`<name>Id`）：只要关联被加载过就写，值为 `null` 时也写。 */
function appendRefId(
  view: Record<string, unknown>,
  name: string,
  ref: MenuWriteRefView | undefined,
): void {
  if (ref === undefined) {
    return
  }
  view[`${name}Id`] = ref.id
}
