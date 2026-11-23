/**
 * `/system/menu` 的**通用 CRUD 写侧**：`create` / `upsert` / `update` /
 * `delete` / `delete-list`。
 *
 * 与 `role-write.ts` 不同，菜单也**没有**被生成器覆盖的写服务：`SystemMenuServiceImpl`
 * 只是 `ServiceImpl<SystemMenu>` 的空壳，整条写路径落在平台通用实现
 * `PersistentCrudOperations` 上，外面套两层钩子：
 *
 * ```
 * POST /system/menu/create
 *   → PersistentCrudOperations.create
 *       ├ withWriteContext(includeCreator = true)   ← 写 updater / creator
 *       ├ mutationSpi.prepareCreate                 ← MetadataValidatedCrudMutationImpl
 *       │     └ LowcodeRuntimeValidator.validateModel("systemMenu", CREATE, entity)
 *       ├ keyUniqueValidator.validate              ← 菜单没有 @Key，这一步空转
 *       ├ INSERT_ONLY
 *       └ 响应 = saveResult.modifiedEntity（**不回读**）
 * ```
 *
 * 菜单**没有 `tenant_id` 列**（`system_menu` 的 18 列里没有它），所以
 * `withWriteContext` 只覆盖 `updater`（`create` 还覆盖 `creator`），
 * `supportsTenantScope` 对这张表恒假 —— 这与租户 / 部门 / 角色都不相同。
 * 实测（2026-11-23，`pv42`，`wt-jvm-post` 容器 / 库 `wt_dept_cmp`）：
 * `tenant-id: 9999` + 2002 的令牌打 `/system/menu/get?id=1` 回
 * `403 您无权访问该租户的数据` —— 那是**鉴权层**按 `system_tenant_package` 判的，
 * 与菜单表无关，功能包侧不需要任何租户过滤。
 *
 * ## 一、响应是 `modifiedEntity`，**不是** `get`
 *
 * 键集见 `menu-write-view.ts` 的文件头三节。最容易写错的一条：`upsert` 命中已有行时，
 * `modifiedEntity` 是「草稿 ∪ 拦截器补的属性」，只额外**预取** `id` / `createTime`，
 * 于是响应里没有 `name` / `icon` / `path`（库里明明有值）。回读整行会多给 8 个键。
 *
 * ## 二、必填只认契约里 `required && createWritable && !identifier` 的四个字段
 *
 * `MODEL:systemMenu` 的属性里满足条件的是 `name` / `sort` / `status` / `type`。
 * 报错顺序 = 契约属性序，用 `；` 连接。182 实测（`pv40`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `{}` | `400 字段 name 不能为空；字段 sort 不能为空；字段 status 不能为空；字段 type 不能为空` |
 * | `{name}` | 后三条 |
 * | `{name,sort}` | `status` / `type` |
 * | `{name,sort,status}` | `type` |
 * | `{name,sort,status,type}` | 200 |
 *
 * ## 三、`update` 的 `data` = **整棵对象图所有 DML 行数之和**
 *
 * 182 逐格实测（`pv3`/`pv5`/`pv9`/`pv45`/`pv49`）：
 *
 * ```
 * data = 主行 UPDATE(0/1)
 *      + |parent 带标量（含嵌套层）时目标行被写|      → 每层 +1
 *      + |parent 层带 children 时那个父行被写|        → +1
 *      + |parent.children 每个元素|                   → 每元素 +1
 *      + |creator 带标量时 user 行被写|               → +1
 *      + |children 每个元素|                          → 每元素 +1
 *      + |children 元素带 creator/updater 标量|       → 每个 +1
 * ```
 *
 * 锚点：`{id}`→1；`{id,parentId}`→1；`{id,parent:{id}}`→1；
 * `{id,parent:{id,name}}`→2；`{id,parent:{id,parent:{id}}}`→2（**两层 id-only 也是 2**，
 * 因为外层 `parent` 目标行被 `parent.update_time` 刷新）；三层 id-only→3、末层 name→4；
 * `{id,creator:{id}}`→1、`creator:{id,nickname}`→2；`{id,updater:{id,nickname}}`→**1**
 * （`withWriteContext` 把 `updater` 覆盖成 id-only，内联标量丢掉）；
 * `{id:1185,children:完整3}`→4；`{id:1186,children:8}`→9；
 * `{id:1185,children:[5,1186(带完整8),1200]}`→**12**；
 * `{id,parent:{id:1083,children:[{1084}]}}`→3；`{id:999999}`→**0**。
 *
 * ## 四、`children` 是**完整替换集**，三种 500 的判据完全不同
 *
 * 182 逐条实测（`pv3`/`pv5`/`pv17`/`pv28`/`pv43`/`pv49`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | 完整集合（顺序任意、可重复、可字符串 id） | 200，`data = 1 + n`，每个子行 `update_time` 刷新 |
 * | 真子集 / `[]` 且目标有子 | 500 `CannotDissociateTarget` |
 * | 含非自己子（含自己） | 500 `TargetIsNotTransferable` |
 * | 含不存在的 id | 500 `ExecutionException` |
 * | `children:[null]` | 500（NPE） |
 * | 元素自己带 `children:[]` 或子集（它自己有子） | 500 `CannotDissociateTarget` |
 * | 元素自己带**完整** `children` | 200，递归（`data` 含孙行） |
 * | 元素带标量（`icon`/`status`） | 200，真写子行 |
 * | 元素带 `creator`/`updater` 内联标量 | 200，连带写 `system_users` + `data` +1 |
 * | `children:null` / 缺键 | 不动关联（`data` 不含子） |
 * | `childrenIds:null` | **400 `请求体格式错误`**（不是形状错误那两句之一） |
 * | `create` / `upsert` 新建 + 非空 `children` | 500 `TargetIsNotTransferable` |
 * | `create` / `upsert` 新建 + `children:[]` | 200，回 `children:[]` + `childrenIds:[]` |
 *
 * 次序：**不存在 → 转移 → 漏列**。
 *
 * ⚠️ **`children: []` 在「目标自己有子」时是 500**（`pv27`/`pv28` 干净复核）：
 * 目标 1118（有 2 个子）给 `children:[]` → 500 `CannotDissociateTarget`；
 * 真叶子 1001 给 `children:[]` → 200 `data=1`。所以**不能**按「空集合就跳过」写。
 *
 * ## 五、`parent.children` 用**同一套判据**
 *
 * 关键差异只在「谁的子」：根实体的 `children` 判「根实体的子」，`parent.children`
 * 判「parent 的子」。182 实测（`pv32`/`pv49`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `parent:{id:1083,children:[{1084}]}`（1083 唯一子） | 200 `data=3`（主行 + parent 行 + 子行） |
 * | `parent:{id:1084,children:[{1089}]}`（1084 有 3 子） | 500 `CannotDissociateTarget` |
 * | `parent:{id:1084,children:完整3}` | 200 `data=5` |
 * | `parent:{id:1186,children:全部8}` | 200 `data=10`；只列 1 个 → 500 |
 * | 元素带标量（`icon`） | 200，**真的写子行**，`data` 不变（主行+parent 已计） |
 *
 * ## 六、`parentId` 与 `parent` 共存时「**后出现的赢**」
 *
 * 与部门侧同一手法（`parseMenuBody` 按 **JSON 原文键序**处理，`JSON.parse` 保序）：
 * 被覆盖掉的关联**完全不执行**，连目标行的标量都不写。
 *
 * 两个键的类型通道也不同（182 实测 `pv48` / `pv45`）：
 *
 * | 提交 | `parentId` | `parent.id` |
 * | --- | --- | --- |
 * | `null` | 写 NULL | 清空 → NULL |
 * | `"null"` / `""` | **400**（`legacyBodyLongStrict`） | **500**（`NeitherIdNorKey`） |
 * | `1.9` | `1`（截断） | — |
 * | `"5"` / `" 5 "` | `5` | — |
 * | `true` / `[]` / `{}` | **400** | 裸标量 → 400 |
 * | `{}` / `{id:null}` / `{id:"null"}` / `{id:""}` | — | **500** |
 *
 * ## 七、`parentId` 在四个端点上的写入规则**不同**
 *
 * | 端点 | 值 | 落库 |
 * | --- | --- | --- |
 * | `create` / `upsert`(新建) | `null`/缺键 | NULL |
 * | | `0` | **0**（不是 NULL！） |
 * | | `424242`（悬挂） | **424242**（不校验） |
 * | | `parent:{id:424242}`（无标量） | 424242 |
 * | | `parent:{id:424242,name}` | **500** |
 * | `upsert`(已有行) | 自己 / 自己的子 | **照写**（**不判环**，`pv47` 实测 `1186.parent_id = 1186`） |
 * | `update` | `0` | 0 |
 * | | `424242` | **400 `树节点不存在: 424242`** |
 * | | 自己 | **400 `不能设置自己为父节点`** |
 * | | 自己的子孙 | **400 `不能设置自己的子节点为父节点`** |
 * | `change-parent` | `0`/`null`/`"null"`/`""`/缺键 | **NULL**（与 `update` 相反） |
 *
 * 「`upsert` 不判环」是 `MenuOverrides.beforeUpdate` 只挂在 `update` 上的直接后果
 * （`PersistentCrudOperations.upsert` 调的是 `beforeUpsert`，那个钩子没实现）。
 * 不是遗漏 —— 照抄。
 *
 * **嵌套层不判环**（`pv14`）：`create parent:{id:1083,parent:{id:1185}}` 直接写真；
 * `{id:1186,parent:{id:1083,parentId:1083}}` 也能造环。`beforeUpdate` 只对根实体判。
 *
 * ## 八、`update` 会写 `updater` 列 = 上下文用户
 *
 * `pv7`：把 1200 的 `updater` / `creator` 置空后 `update {id:1200}` →
 * `data=1` 且 `updater` 变 1、`creator` 仍 NULL；显式 `updater:null` 也仍是 1。
 * `creator` 则**原样生效**（`pv10`）：`creator:null` → NULL、`creator:{id:2}` → 2、
 * `creatorId:3` → 3；都不动 `system_users`（除非带内联标量）。
 *
 * ## 九、删除：`role_menu_mapping` 不挡删除，要被**显式清掉**
 *
 * 182 实测（`pv13`）：
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | 存在、无子、有 `role_menu_mapping` | **200 true**，关联行**一起删** |
 * | 存在、有子 | **500 `CannotDissociateTarget`** |
 * | 不存在 | `200 data=false` |
 * | `delete-list` 混合（可删 + 不存在） | `200 true`，可删的删掉 |
 * | `delete-list` 混合（可删 + 有子） | **500，整批回滚** |
 * | `delete-list` 全不存在 | `200 data=false` |
 * | `?ids=4003&ids=4003` | 200 去重 |
 *
 * TS 侧没有真外键级联（sql.js 建表时没有、Flyway 也没建 `ON DELETE CASCADE`），
 * 所以 `role_menu_mapping` 必须手删。`system_menu_metadata` **不删**。
 *
 * ## 十、请求体通道与次序
 *
 * | 端点 | 通道 | 空体 / 坏 JSON |
 * | --- | --- | --- |
 * | `create`/`upsert`/`update` | `receiveCrudWriteBody`（= `receiveCrudJson`） | **400** Jackson 英文栈（TS 归一成 `请求体缺失、格式错误或 Content-Type 不受支持`）；`childrenIds:null` → `请求体格式错误` |
 * | `change-parent`/`move` | `receiveJsonBody`（`call.receive<T>()`） | **400** `请求体缺失、格式错误或 Content-Type 不受支持` |
 *
 * | 端点 | 次序 |
 * | --- | --- |
 * | `create` | 形状 → 必填 → `children`（→500）→ 插入 |
 * | `upsert` | 形状 → 必填 → `children` |
 * | `update` | 形状 → 判环 → 必填 → `children` → DML |
 * | `delete` | 可见性 → 子节点冲突 → 清 `role_menu_mapping` → 删 |
 *
 * `update` 的**判环先于必填**：`MenuOverrides.beforeUpdate` 挂在
 * `mutationSpi.beforeUpdate` 上，而契约校验挂在 `prepareUpdate` 上、在它**之前**……
 * 严格说 `prepareUpdate`（`validateModel`）先跑。182 实测（`pv44`）：
 * `update {"id":1186,"parentId":1186}` 是 `400 不能设置自己为父节点`（不是必填那两句），
 * 因为 `id` / `parentId` 给全了、四个必填都「缺失但不报错」（UPDATE 阶段只认显式 `null`）。
 * 两个判据在 `{id, parentId}` 这种只有 id + 关联的请求上**不会打架**，所以次序不敏感；
 * 但**判环必须在写库前**，否则 `1186.parent_id = 1186` 会先落库再报错。
 */

import { affectedOf, bindId, dateTimeText, repoOf } from '@zjarlin/entity-model/backend'
import {
  platformError,
  userIdOf,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import {
  LEGACY_BODY_SHAPE_ERROR,
  LowcodeContractResolver,
  legacyBodyBool,
  legacyBodyDateTime,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyIdGenerator,
  optionalText,
  readRows,
  receiveCrudWriteBody,
  validateModelValues,
  type ProjectionColumn,
  typeormContractSource,
} from '@zjarlin/system-api/backend'

import { In, type EntityManager } from 'typeorm'
import type { MenuCatalogDbConnection, MenuCatalogDbSession } from './contract.ts'
import { validateMenuParentChange, type MenuHierarchyRow } from './hierarchy.ts'
import { recordMenuOverrides } from './menu-overrides.ts'
import { menuWriteViewOf, type MenuWriteRefView, type MenuWriteViewInput } from './menu-write-view.ts'
import type { MenuReadService } from './menu-read.ts'

/** `MODEL:systemMenu` 的契约键（`LowcodeContractResolver.requireModel` 的入参）。 */
const MENU_MODEL_CODE = 'systemMenu'

/** 实体元数据名（`EntitySchema.name`，不是表名）。 */
const MENU_ENTITY = 'SystemMenu'
const USER_ENTITY = 'SystemUser'
const ROLE_MENU_ENTITY = 'RoleMenuMapping'
const DICT_DATA_ENTITY = 'DictData'

/** `common_status` 字典码。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * 三个标量族。
 *
 * 这一层只声明「这一列按 Jackson 的哪套强制转换规则读」，**不含**任何业务判据 ——
 * 列可写不可写由契约（`createWritable` / `updateWritable`）与实体（NOT NULL）决定。
 */
type ScalarKind = 'text' | 'int' | 'long' | 'bool'

/** `system_menu` 自己的 12 个可写标量（`MENU_WRITE_SCALARS` 的同集）。 */
const MENU_SCALAR_KINDS: Readonly<Record<string, ScalarKind>> = {
  alwaysShow: 'bool',
  component: 'text',
  componentName: 'text',
  icon: 'text',
  keepAlive: 'bool',
  name: 'text',
  path: 'text',
  permission: 'text',
  sort: 'int',
  status: 'int',
  type: 'int',
  visible: 'bool',
}

/**
 * 关联目标行（`parent` → `system_menu`）可被连带改写的列。
 *
 * 依据是实体属性表：`SystemMenu` 的 17 个业务属性里，`id` 是主键、`createTime` /
 * `updateTime` 由两个 DraftInterceptor 接管、`updater` / `creator` 是审计关联、
 * `parent` / `children` 是关联本身 —— 剩下就是这 12 个。
 * 实测（`pv43`）：`parent:{id:1083,component:'CMP'}` / `{path,permission}` 都真的落库
 * 并刷新目标行 `update_time`，所以这 12 个全部可写。
 */
export const MENU_REF_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  ...MENU_SCALAR_KINDS,
}

/**
 * 关联目标行（`creator` / `updater` / `children[].creator` → `system_users`）可被
 * 连带改写的列。
 *
 * `SystemUser` 的 **20** 个业务标量全在这里，`password` 是唯一例外：实测（部门侧
 * 探针 `j8`，`system_users` 同一张表）提交 `password` 之后既没落库也没进响应 ——
 * Jimmer 对密码列另有可写性拦截。所以它不进这张表。
 */
export const MENU_USER_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  avatar: 'text',
  detailAddress: 'text',
  email: 'text',
  entryDate: 'text',
  idCard: 'text',
  loginDate: 'text',
  loginIp: 'text',
  mobile: 'text',
  nation: 'text',
  nativePlace: 'text',
  nickname: 'text',
  realname: 'text',
  remark: 'text',
  sex: 'text',
  status: 'int',
  tenantId: 'long',
  userType: 'int',
  username: 'text',
  workNo: 'text',
}

/**
 * 非空业务列：显式 `null` 在**写侧**折成「未加载」。
 *
 * 依据是 Jimmer 的草稿反序列化：非空属性收到 JSON `null` 时**不标记为已加载**。
 * 折掉之后 `validateModelValues` 的 UPDATE 分支（`propertyValue?.isNull == true`）
 * 也看不到它，于是既不报必填、也不写列。
 *
 * 182 实测（`pv40`）：`update {"id":1200,"name":null}` → `data=1` 且 `name` **不变**
 * （库里仍是「审批中心」）；`{"status":null}` 同理；而 `{"component":null}` 真的清成
 * NULL（`component` 可空）。这正是「NOT NULL 折、可空列真清空」的分界。
 */
const MENU_NOT_NULL: ReadonlySet<string> = new Set(['name', 'sort', 'status', 'type'])
const USER_NOT_NULL: ReadonlySet<string> = new Set(['status', 'userType', 'username'])

/** 空标量集（`parentId` / `creatorId` 这种平铺 id 形态没有内联标量）。 */
const NO_SCALARS: ReadonlyMap<string, unknown> = new Map()

/** `system_menu` 的 id / 时间戳投影：写响应的 `createTime` / `updateTime` 只从这里取。 */
const MENU_SNAPSHOT_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(m.id AS TEXT)', as: 'id' },
  { select: 'm.createTime', as: 'create_time' },
  { select: 'm.updateTime', as: 'update_time' },
]

/** 同上，`system_users` 版（`creator` / `children[].creator` 的内联对象要它的两个时间戳）。 */
const USER_SNAPSHOT_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(u.id AS TEXT)', as: 'id' },
  { select: 'u.createTime', as: 'create_time' },
  { select: 'u.updateTime', as: 'update_time' },
]

/** 树校验用到的三列（`id` / `parent_id` / 其它都不需要）。 */
const TREE_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(m.id AS TEXT)', as: 'id' },
  { select: 'm.name', as: 'name' },
  { select: 'CAST(m.parentId AS TEXT)', as: 'parent_id' },
]

/**
 * 一次「已提交的关联」。
 *
 * 三态由 `undefined` 与 `id` 组合表达，见 {@link parseMenuBody}：
 * - `undefined`：没提交，这一列/关联**完全不动**；
 * - `id === null`：显式清空（写 SQL NULL）；
 * - `id !== null`：指向目标行；`scalars` 非空时连带改写目标行并计入 `data`。
 */
interface AssociationWrite {
  /** 提交时用的**原始键名**（`parent` / `parentId` / `childrenIds`…），只用于诊断文案。 */
  readonly key: string
  readonly id: string | null
  readonly scalars: ReadonlyMap<string, unknown>
  /**
   * 关联对象里再带一层 `parent` / `children`（只有 `parent` 会用到）。
   *
   * `pv14` / `pv31`：`create parent:{id:1083,parent:{id:1185,name:'NPART'}}` 真的会
   * 递归写第二层，并且响应里嵌套出现。所以这一层不能只当「标量」处理。
   */
  readonly parent?: AssociationWrite
  readonly children?: readonly MenuChildWrite[]
}

/**
 * `children` 的一个元素。
 *
 * 与部门侧不同，菜单的 `children` 元素**能带自己的 `children`**（`pv49`：
 * 元素带完整子集是 200、带空数组是 500）。所以元素自己也是一份 {@link AssociationWrite}
 * 的形状 —— 只是它的 `id` 是「要挂到父级的那一行」。
 */
interface MenuChildWrite {
  readonly id: string
  readonly scalars: ReadonlyMap<string, unknown>
  readonly creator: AssociationWrite | undefined
  readonly updater: AssociationWrite | undefined
  readonly children: readonly MenuChildWrite[] | undefined
  /** 元素自带的 `parent` **被忽略**（`pv17` 实测 name 没被改）。 */
}

/** {@link parseMenuBody} 的产物：请求体按 Jackson 规则读完之后的形状。 */
interface ParsedMenuBody {
  readonly requestedId: string | null
  readonly scalars: ReadonlyMap<string, unknown>
  readonly parent: AssociationWrite | undefined
  readonly updater: AssociationWrite | undefined
  readonly creator: AssociationWrite | undefined
  /** 已去重的子节点集合；`undefined` = 没提交（与 `[]` 是两件事）。 */
  readonly children: readonly MenuChildWrite[] | undefined
  /** 交给 `validateModelValues` 的映射：键是契约属性名，值是「已解析后的原值」。 */
  readonly values: ReadonlyMap<string, unknown>
  /** 被加载过的**实体属性名**（给 `recordMenuOverrides` 用，见该文件第一节）。 */
  readonly loaded: ReadonlySet<string>
}

/** 一次关联写入的结果。 */
interface AssociationOutcome {
  /** `undefined` = 没提交这个关联，响应里整个键都不出现。 */
  readonly view: MenuWriteRefView | undefined
  /** 目标行是否真的被 UPDATE 了（0/1），给 `update` 的 `data` 用。 */
  readonly affected: number
}

/** 一行的时间戳快照（写响应用的 `createTime` / `updateTime`）。 */
interface RowSnapshot {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string | null
}

/**
 * `/system/menu` 通用 CRUD 写侧。
 *
 * 五条端点各自翻译 `PersistentCrudOperations` 的一个方法，次序与钩子见文件头第十节。
 * 所有写都在**一个事务**里完成：`update` 的「主行 + 关联目标行 + 子行」、
 * `delete-list` 的整批回滚都必须原子（`pv13`：`delete-list` 混合「可删 + 有子」
 * 是 500 且可删的也没被删）。
 */
export class MenuWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    private readonly db: MenuCatalogDbConnection,
    /**
     * 读侧实例：只为**共用同一个连接**（与 `DeptWriteService` / `RoleWriteService`
     * 同一个理由）。写路径不调用它的任何方法。
     */
    private readonly read: MenuReadService,
    contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(typeormContractSource(db))
    void this.read
  }

  /**
   * `POST /system/menu/create`。
   *
   * 响应是 `saveResult.modifiedEntity`（**不回读**），见文件头第一节。
   */
  async create(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    // ① 形状：整份请求体先按 Jackson 的规则读完，任一处类型不对就是 400。
    const parsed = parseMenuBody(body)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      // ② 必填（契约 `required && createWritable && !identifier` → name/sort/status/type）。
      await this.validate('CREATE', parsed)
      // ③ `children`：新建的行在插入前还没有 id，任何子节点都「转不过来」。
      assertNoChildrenOnInsert(parsed)
      // ④ `parent` 链的校验全部在写库之前（文件头第十一节）：深层 0 行、
      //    沿线任何一层的 `children` 非法，都在这里就 500，一行都不落。
      await this.assertParentChain(manager, parsed.parent)
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      const row: Record<string, unknown> = {
        id,
        createTime: now,
        updateTime: now,
        // `withWriteContext(includeCreator = true)`：两个审计列都被上下文覆盖成
        // 「只带主键」的关联，因此请求体里的内联标量不会落到 `system_users`。
        // 菜单**没有 tenant_id**，所以 `withWriteContext` 不碰它。
        updater: auditStaffOf(userId, parsed.updater),
        creator: auditStaffOf(userId, parsed.creator),
        parentId: associationIdOf(parsed.parent),
      }
      for (const [name, value] of parsed.scalars) {
        row[name] = value
      }
      await repoOf(manager, MENU_ENTITY).insert(row)
      // ⑤ 关联目标行的标量（`parent` 带标量 / 嵌套层时）。
      const parentOutcome = await this.applyParent(manager, parsed.parent, now)
      // ⑥ 响应 = 草稿 ∪ 拦截器补的属性。
      return await this.rootViewOf(manager, {
        id,
        scalars: parsed.scalars,
        refs: {
          updater: contextAuditRef(userId, parsed.updater),
          creator: contextAuditRef(userId, parsed.creator),
          parent: parentOutcome.view,
        },
        children: parsed.children === undefined
          ? undefined
          : await this.childrenViewsOf(manager, parsed.children, id),
        now,
      })
    })
  }

  /**
   * `POST /system/menu/upsert`。
   *
   * `NON_IDEMPOTENT_UPSERT`：有 id 且行存在 →「更新已给出的列」；否则插入。
   *
   * **与 `update` 的两处差别**（都是 Kotlin 的实现事实，不是遗漏）：
   * 1. **不判环** —— `MenuOverrides.beforeUpdate` 只挂在 `beforeUpdate` 上，
   *    而 `PersistentCrudOperations.upsert` 调的是 `beforeUpsert`（未实现）。
   *    182 实测（`pv47`）：`upsert {"id":1186,…,parentId:1186}` 真的写成
   *    `1186.parent_id = 1186`。
   * 2. **`creator` 不被上下文覆盖**（`includeCreator = false`），所以提交过的
   *    内联标量会连带改写 `system_users`。
   */
  async upsert(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parseMenuBody(body)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      await this.validate('UPSERT', parsed)
      // `parent` 链的校验全部在写库之前；`children` 的校验只在命中已有行时才有意义
      // （新建行没有子，走的是 `assertNoChildrenOnInsert`），所以这里按「是否有 id」
      // 两分支分别校验，都在第一次 UPDATE 之前。
      await this.assertParentChain(manager, parsed.parent)
      const existingId = parsed.requestedId
      if (existingId !== null) {
        await this.assertChildren(manager, existingId, parsed.children)
      }
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      const patch = menuPatchOf(parsed, now, userId)
      const updated = existingId === null
        ? 0
        : affectedOf(await repoOf(manager, MENU_ENTITY).update({ id: bindId(existingId) ?? existingId }, patch))
      if (updated === 0) {
        assertNoChildrenOnInsert(parsed)
        const row: Record<string, unknown> = {
          id,
          createTime: now,
          updateTime: now,
          // ⚠️ 与 `create` 的唯一差别：`upsert` 走的是
          // `withWriteContext(includeCreator = false)`，**不**用上下文补 `creator`。
          // 于是新建出来的行 `creator` 是请求体给的值（通常为 NULL）。
          updater: auditStaffOf(userId, parsed.updater),
          creator: associationIdOf(parsed.creator),
          parentId: associationIdOf(parsed.parent),
        }
        for (const [name, value] of parsed.scalars) {
          row[name] = value
        }
        await repoOf(manager, MENU_ENTITY).insert(row)
      }
      const parentOutcome = await this.applyParent(manager, parsed.parent, now)
      // `upsert` 的 `creator` **不**被上下文覆盖，所以提交过的内联标量会连带改写
      // `system_users` —— 与 `create` 相反。
      const creatorOutcome = await this.applyUserAssociation(manager, parsed.creator, now)
      if (updated > 0) {
        await this.writeChildren(manager, id, parsed.children, now)
      }
      // `afterUpsert` 两支都挂 `record`，所以命中已有行与新建都要写 metadata。
      await recordMenuOverrides(manager, { menuId: id, loaded: parsed.loaded })
      return await this.rootViewOf(manager, {
        id,
        scalars: parsed.scalars,
        refs: {
          updater: contextAuditRef(userId, parsed.updater),
          // `creator` 没被上下文覆盖，提交过就照原样回显（含内联对象）。
          creator: await this.userRefViewOf(manager, parsed.creator, creatorOutcome),
          parent: parentOutcome.view,
        },
        children: parsed.children === undefined
          ? undefined
          : await this.childrenViewsOf(manager, parsed.children, id),
        now,
      })
    })
  }

  /**
   * `PUT /system/menu/update`。
   *
   * 返回**受影响行数**：`主行(0/1) + Σ 关联目标行 + Σ 子行`，见文件头第三节。
   */
  async update(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const parsed = parseMenuBody(body)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const id = parsed.requestedId
      if (id === null) {
        // `id` 在契约里是 identifier（`required && !identifier` 的判据跳过它），所以
        // 必填校验不会替我们挡住「没给 id」。`UPDATE_ONLY` 没有主键时 Jimmer 抛
        // `NeitherIdNorKey`，经 `StatusPages` 归一成 500 —— 这里照抄。
        // 182 实测（`pv40`）：`update {"name":"X"}` 是 500 而不是 400。
        throw new Error('更新菜单时缺少主键，无法执行 UPDATE_ONLY')
      }
      // ① 判环先于必填：`MenuOverrides.beforeUpdate` 在 `parent` 被加载时全表判环。
      //    182 实测（`pv44`）`update {"id":1186,"parentId":1186}` 回的是
      //    `400 不能设置自己为父节点`，不是必填那两句。
      if (parsed.parent !== undefined && parsed.parent.id !== null) {
        await this.assertParentChangeable(manager, id, parsed.parent.id)
      }
      await this.validate('UPDATE', parsed)
      // ② 关联侧的校验全部先于**任何**写（文件头第十一节）：
      //    `parent` 链（深→浅）在前，根 `children` 在后 —— `pv86` A 组实测
      //    `parent.children` 的 `CannotDissociateTarget` 压过根 `children` 的
      //    `ExecutionException`，顺序反了就会报错文案不一致。
      await this.assertParentChain(manager, parsed.parent)
      await this.assertChildren(manager, id, parsed.children)
      const now = currentTimestamp()
      const mainAffected = affectedOf(
        await repoOf(manager, MENU_ENTITY).update({ id: bindId(id) ?? id }, menuPatchOf(parsed, now, userId)),
      )
      // 只有当主行真的被写了才继续：`update {id:999999}` 是 0 行，`data=0`。
      // 但关联目标行的写**仍然会发生**（`update {id:999999,"parent":{"id":1082,name}}`
      // 在部门侧实测是 1）—— 所以这里不提前 return。
      const parentOutcome = await this.applyParent(manager, parsed.parent, now)
      const creatorOutcome = await this.applyUserAssociation(manager, parsed.creator, now)
      const childrenAffected = await this.writeChildren(manager, id, parsed.children, now)
      // `afterUpdate` → `record`：只对**根实体**调一次，所以 `parent` 目标行 /
      // `children` 子行的 metadata 不变（`pv47` 实测）。
      await recordMenuOverrides(manager, { menuId: id, loaded: parsed.loaded })
      return mainAffected + parentOutcome.affected + creatorOutcome + childrenAffected
    })
  }

  /** `DELETE /system/menu/delete?id=`：不可见即 `false`（不是 403、不是 404）。 */
  async delete(context: CallContext, id: string): Promise<boolean> {
    void context
    return await this.db.transaction(async (session) => this.deleteExisting(session, [id]))
  }

  /** `DELETE /system/menu/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList(context: CallContext, ids: readonly string[]): Promise<boolean> {
    void context
    const distinct = [...new Set(ids)]
    // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
    // （`?ids=` 在参数层就是 400），只有内部调用会走到。
    if (distinct.length === 0) {
      return true
    }
    return await this.db.transaction(async (session) => this.deleteExisting(session, distinct))
  }

  /**
   * 两条删除端点共用的实现。
   *
   * 次序：存在性 → 子节点冲突 → 清 `role_menu_mapping` → 删。
   * 子节点冲突在前是**有意的**：`delete?id=1185`（有 3 个子）在 JVM 上是
   * 500 `CannotDissociateTarget`，而不是「先删授权关系再失败」。
   *
   * **没有租户过滤**：菜单表没有 `tenant_id`，而 `findVisibleIds` 在
   * `tenantIdProp == null` 时恒等于 `findIds`（见 `PersistentCrudOperations`）。
   */
  private async deleteExisting(
    session: MenuCatalogDbSession,
    ids: readonly string[],
  ): Promise<boolean> {
    const manager = session.manager()
    const existing = await this.existingIds(manager, ids)
    if (existing.length === 0) {
      return false
    }
    await this.assertNoChildrenOf(manager, existing)
    // `role_menu_mapping` 必须显式清：sql.js 建表时没有外键、Flyway 也没建
    // `ON DELETE CASCADE`。漏这一步的表现是「菜单删了、角色还授权着一个不存在的菜单」。
    await repoOf(manager, ROLE_MENU_ENTITY).delete({
      menuId: In(existing.map((each) => bindId(each) ?? each)),
    })
    const removed = await repoOf(manager, MENU_ENTITY).delete({
      id: In(existing.map((each) => bindId(each) ?? each)),
    })
    return affectedOf(removed) > 0
  }

  /**
   * `MenuOverrides.beforeUpdate` 的判环。
   *
   * 全表判环（不按租户过滤、不按 `parent_id` 剪枝）：要能沿父链爬到任意祖先。
   * `validateMenuParentChange` 是 `change-parent` / `move inner` 共用的同一份实现 ——
   * Kotlin 的注释写得很明确「避免只有一条链路拦住环」。
   */
  private async assertParentChangeable(
    manager: EntityManager,
    nodeId: string,
    parentId: string,
  ): Promise<void> {
    const rows = await this.treeRows(manager)
    validateMenuParentChange(rows, nodeId, parentId)
  }

  /** 整棵菜单树（只取成环校验需要的三列），`sort ASC, id ASC`。 */
  private async treeRows(manager: EntityManager): Promise<readonly MenuHierarchyRow[]> {
    const rows = await readRows<Record<string, unknown>>({
      manager,
      entity: MENU_ENTITY,
      alias: 'm',
      columns: TREE_COLUMNS,
      where: (qb) => qb,
      order: [{ column: 'm.sort', direction: 'ASC' }, { column: 'm.id', direction: 'ASC' }],
    })
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      parentId: row.parent_id === null || row.parent_id === undefined
        ? null
        : String(row.parent_id),
      status: 0,
    }))
  }

  /** `findIds(ids)`：只回表里真实存在的那些 id。 */
  private async existingIds(
    manager: EntityManager,
    ids: readonly string[],
  ): Promise<readonly string[]> {
    const rows = await readRows<{ id: unknown }>({
      manager,
      entity: MENU_ENTITY,
      alias: 'm',
      columns: [{ select: 'CAST(m.id AS TEXT)', as: 'id' }],
      where: (qb) => qb.where('CAST(m.id AS TEXT) IN (:...menuIds)', {
        menuIds: ids.map((each) => bindId(each) ?? each),
      }),
    })
    return rows.map((row) => String(row.id))
  }

  /**
   * 「这批 id 里还有谁有子节点」。
   *
   * sql.js 建表时没有真外键，`DELETE` 不会因为 `parent_id` 指向自己而失败 ——
   * 所以原子性靠这条**显式查询**。任一有子就整批 500 且一行都不删。
   */
  private async assertNoChildrenOf(
    manager: EntityManager,
    ids: readonly string[],
  ): Promise<void> {
    const children = await readRows<{ parent_id: unknown }>({
      manager,
      entity: MENU_ENTITY,
      alias: 'm',
      columns: [{ select: 'CAST(m.parentId AS TEXT)', as: 'parent_id' }],
      where: (qb) => qb.where('CAST(m.parentId AS TEXT) IN (:...parentIds)', {
        parentIds: ids.map((each) => bindId(each) ?? each),
      }),
      page: { limit: 1 },
    })
    if (children.length > 0) {
      // 文案只进日志：旧协议 500 一律归一成 `服务器内部错误`（`normalizeError`），
      // 用户可见提示不带数据库编号。
      throw new Error('菜单下还有子菜单，无法删除')
    }
  }

  /**
   * 写 `parent`（含它自己的标量、嵌套层、`children`）。
   *
   * ## 一、判据只有一条：「这一层有没有内容」
   *
   * ```
   * dirty = scalars.size > 0 || parent !== undefined || children !== undefined
   * ```
   *
   * `dirty` 时**整行 UPDATE 一次**（`update_time` + 给出的标量 + `parent_id`），
   * 计入 `data` 1；不 `dirty` 时目标行一个字节都不碰。182 逐格实测（2026-11-23，
   * `pv74`/`pv75`/`pv76`/`pv77`/`pv80`，`wt-jvm-post` 容器 / 库 `wt_dept_cmp`）：
   *
   * | 提交 | `data` | 目标行被写 |
   * | --- | --- | --- |
   * | `{id,parentId:1083}` | 1 | **不写**（`parent_id` 走主行 patch，`pv74` a2） |
   * | `{id,parent:{id:1083}}` | 1 | 不写 1083（`pv74` a3） |
   * | `{id,parent:{id:1083,parent:{id:2}}}` | 2 | 写 1083 的 `parent_id=2` + 时间（`pv74` a5） |
   * | 同上但 1083 原本就挂 2 | 2 | **照样写**（`pv74` 复核：时间戳变了） |
   * | `{id,parent:{id:1083,parent:{id:2,parent:{id:1}}}}` | 3 | 写 1083、写 2，不写 1 |
   * | `{id,parent:{id:1083,parent:{id:2,parent:{id:1,name:'X'}}}}` | 4 | 三层都写 |
   * | `{id,parent:{id:1083,name:'N'}}` | 2 | 写 1083 的 `name` + 时间 |
   * | `{id,parent:{id:1083,children:[{id:1084}]}}` | 3 | 写 1083 的时间（`parent_id` 不动）+ 写 1084 |
   * | `{id,parent:{id:1083,parent:{id:2},children:[8 个]}}` | 11 | 写 1083、写 2、写 8 个子 |
   *
   * 注意第三行：**非末端层即使只给 id 也会被写** —— 因为「它自己的 `parent` 被提交了」
   * 本身就是内容，Jimmer 要把这层草稿的 `parent_id` 落库。这正是 `parent_id` 与
   * `parent.parent_id` 的区别：主行那条由 {@link menuPatchOf} 写，这一层由本方法写。
   *
   * ## 二、目标行不存在只在 `dirty` 时才是错误
   *
   * `create parent:{id:424242}` 与 `update {parent:{id:424242}}` 都是 200（`parent_id`
   * 真落 424242，不校验）；而 `parent:{id:424242,name:'x'}` 与
   * `parent:{id:1083,parent:{id:424242,parent:{id:5}}}` 都是 500 —— 因为那两处要
   * UPDATE 一行不存在的记录，Jimmer 报 `ExecutionException: Cannot execute the DML statement`。
   *
   * ## 三、校验与写入是**两趟**，不是边校验边写
   *
   * `pv93` 三组实测（`A`/`B`/`C`：根 `children` 非法 + `parent` 带标量）显示目标行的
   * `name` 与 `update_time` 一个字节都没变。同事务里回滚本来也能解释「没写」，但
   * `pv86` A 组给了决定性证据：根 `children` 是 `ExecutionException`、`parent.children`
   * 是 `CannotDissociateTarget`，而报出来的是**后者** —— 说明 `parent` 链的校验
   * 整体先于根 `children` 的校验。所以这里是 {@link assertParentChain}（校验，深→浅）
   * 与 {@link writeParentChain}（写入）两份实现，不是一份递归。
   */
  private async applyParent(
    manager: EntityManager,
    parent: AssociationWrite | undefined,
    now: string,
  ): Promise<AssociationOutcome> {
    if (parent === undefined) {
      return { view: undefined, affected: 0 }
    }
    if (parent.id === null) {
      // 显式清空：`parent` 键缺失、`parentId` 写 `null`（`NON_NULL` 序列化 + id 视图）。
      return { view: { id: null }, affected: 0 }
    }
    return await this.writeParentChain(manager, parent, now)
  }

  /**
   * `parent` 链的**校验**（文件头第十一节第三段）：深→浅，每层「存在性 → `children`」。
   *
   * 存在性只在 `dirty` 层判：只给 id 的层允许指向不存在的行（`pv74` b1）。
   * 次序证据见 `pv74` b2（深层 0 行 → `ExecutionException`，浅层没动）与
   * `pv86` A（`parent.children` 的 `CannotDissociateTarget` 压过根 `children` 的
   * `ExecutionException`）。
   */
  private async assertParentChain(
    manager: EntityManager,
    parent: AssociationWrite | undefined,
  ): Promise<void> {
    if (parent === undefined || parent.id === null) {
      return
    }
    await this.assertParentChain(manager, parent.parent)
    if (parentIsDirty(parent)) {
      const snapshot = await this.snapshotOf(manager, MENU_ENTITY, parent.id)
      if (snapshot === null) {
        throw new Error(`关联目标行不存在，无法写入: ${parent.key}`)
      }
    }
    await this.assertChildren(manager, parent.id, parent.children)
  }

  /** `parent` 链的**写入**（深→浅）。校验由 {@link assertParentChain} 先跑完。 */
  private async writeParentChain(
    manager: EntityManager,
    parent: AssociationWrite,
    now: string,
  ): Promise<AssociationOutcome> {
    if (parent.id === null) {
      return { view: { id: null }, affected: 0 }
    }
    const parentId = parent.id
    // ⚠️ 不能把 `parent.parent.id === null` 当成「没提交」。`parentId: null` 在嵌套层
    // 是**真的写 NULL**（`pv75` e：`{parent:{id:1083,parentId:null}}` → `data=2` 且
    // `1083.parent_id` 变成 NULL）；只有 `parent.parent === undefined` 才是「不动」。
    const nested = parent.parent === undefined
      ? { view: undefined as MenuWriteRefView | undefined, affected: 0 }
      : await this.writeParentChain(manager, parent.parent, now)
    const dirty = parentIsDirty(parent)
    let affected = nested.affected
    if (dirty) {
      affected += await this.writeParentRow(manager, parent, nested.view, now)
    }
    if (parent.children !== undefined) {
      affected += await this.writeChildren(manager, parentId, parent.children, now)
    }
    const snapshot = await this.snapshotOf(manager, MENU_ENTITY, parentId)
    if (snapshot === null) {
      // 不 `dirty` 时目标行不必存在（`create parent:{id:424242}` 是 200，落 424242）。
      return { view: { id: parentId }, affected }
    }
    // 响应形状跟着 `dirty` 走：只有 id 的层序列化成**裸 id 字符串**，
    // 带内容的层是内联对象（`pv77`）。
    const node = dirty
      ? await this.menuNodeOf(manager, snapshot, parent, nested.view)
      : undefined
    return { view: { id: parentId, ...(node === undefined ? {} : { node }) }, affected }
  }

  /**
   * 一层 `parent` 的 UPDATE：`update_time` + 已提交标量 + 它自己的 `parent_id`。
   *
   * 与 {@link writeTargetScalars} 的差别只有一条：这里**总要**写 `update_time`
   * （`dirty` 保证有内容），而且当这一层提交了 `parent` / `parentId` 时要把
   * `parent_id` 一并落库 —— 那个值不是主行的 `parent_id`，是**目标行**的父。
   *
   * `nested === undefined` 表示这一层没提交自己的 `parent`，`parent_id` 保持原值；
   * `nested.id === null`（来自 `parentId: null`）是真写 NULL（`pv75` e）。
   */
  private async writeParentRow(
    manager: EntityManager,
    parent: AssociationWrite,
    nested: MenuWriteRefView | undefined,
    now: string,
  ): Promise<number> {
    if (parent.id === null) {
      return 0
    }
    const patch: Record<string, unknown> = { updateTime: now }
    if (nested !== undefined) {
      patch.parentId = nested.id
    }
    for (const [name, value] of parent.scalars) {
      if (value === null && MENU_NOT_NULL.has(name)) {
        continue
      }
      patch[name] = value
    }
    const result = await repoOf(manager, MENU_ENTITY).update(
      { id: bindId(parent.id) ?? parent.id },
      patch,
    )
    const affected = affectedOf(result)
    if (affected === 0) {
      throw new Error(`关联目标行不存在，无法写入: ${parent.key}`)
    }
    return affected
  }

  /**
   * `system_users` 目标行（`creator` / `children[].creator`）的 UPDATE。
   *
   * 非空列收到显式 `null` 时折成「未加载」（与主行同一条规则）；`affected === 0`
   * 说明目标行不存在 —— 实测 `creator:{id:424242,nickname:"x"}` 是 **500**，
   * 而只给 id 时不写目标行、也就不会失败。
   *
   * 菜单目标行不走这里：它还要落它自己的 `parent_id`，见 {@link writeParentRow}。
   */
  private async writeTargetScalars(
    manager: EntityManager,
    entity: string,
    association: AssociationWrite,
    now: string,
  ): Promise<number> {
    if (association.scalars.size === 0 || association.id === null) {
      return 0
    }
    const notNull = entity === MENU_ENTITY ? MENU_NOT_NULL : USER_NOT_NULL
    const patch: Record<string, unknown> = { updateTime: now }
    for (const [name, value] of association.scalars) {
      if (value === null && notNull.has(name)) {
        continue
      }
      patch[name] = value
    }
    // 只有 `updateTime` 也要写：`pv43` 实测 `parent:{id:1083,component:'CMP'}` 之后
    // 目标行 `update_time` 刷新了。但「只给 id」不进这一支（`scalars.size === 0`）。
    const result = await repoOf(manager, entity).update(
      { id: bindId(association.id) ?? association.id },
      patch,
    )
    const affected = affectedOf(result)
    if (affected === 0) {
      throw new Error(`关联目标行不存在，无法写入: ${association.key}`)
    }
    return affected
  }

  /**
   * `creator`（`system_users`）的连带改写。
   *
   * 与 `updater` **不对称**：`updater` 被 `withWriteContext` 覆盖成 id-only，
   * 内联标量全部丢掉（`pv9` 实测 `{updater:{id:1,nickname:'UU'}}` 的 `data=1`
   * 且 nickname 没变）；`creator` 不在覆盖范围里（`includeCreator = false`），
   * 所以连带改写并计入 `data`（`pv9` 实测 `{creator:{id:1,nickname:'UU'}}` 是 `data=2`）。
   */
  private async applyUserAssociation(
    manager: EntityManager,
    association: AssociationWrite | undefined,
    now: string,
  ): Promise<number> {
    if (association === undefined || association.id === null) {
      return 0
    }
    return await this.writeTargetScalars(manager, USER_ENTITY, association, now)
  }

  /**
   * `children` → 一串子行 UPDATE。**两段**：
   * {@link assertChildren} 先跑完全部校验（读**写前**快照），{@link writeChildren}
   * 再落库。
   *
   * 拆成两段不是排版选择，是实测逼出来的：`pv83`/`pv84`/`pv90` 显示校验看到的是
   * **请求开始时的库**，而写入按「先递归后本层」推进。如果边校验边写，主行
   * `parent_id` 一落库，「这个父现在多了哪些子」就变了，`children` 的完整集判据
   * 会突然把刚挂上去的行算成「漏列」—— 182 上那是 200，TS 上会变 500（本仓库
   * `pv83` B 组 vs `pv90` D1 组的差别）。
   *
   * ⚠️ **空集合不是「跳过」**：目标自己有子时 `children: []` 是 500
   * （`pv28` 干净复核：1118 有 2 个子给 `[]` → 500；真叶子 1001 给 `[]` → 200 `data=1`）。
   */
  private async assertChildren(
    manager: EntityManager,
    mainId: string,
    children: readonly MenuChildWrite[] | undefined,
  ): Promise<void> {
    if (children === undefined) {
      return
    }
    // 递归按**提交顺序**深度优先：`pv86` C 组实测外层报 `parent.children.children`
    // 的异常、D 组同参数外壳合法时是 200 —— 说明子层的校验先于本层的「漏列」。
    for (const child of children) {
      await this.assertChildren(manager, child.id, child.children)
    }
    const existing = await this.childIdsOf(manager, mainId)
    if (children.length === 0) {
      if (existing.length > 0) {
        throw new Error('菜单下还有子菜单，无法解绑')
      }
      return
    }
    const rows = await readRows<{ id: unknown; parent_id: unknown }>({
      manager,
      entity: MENU_ENTITY,
      alias: 'm',
      columns: [
        { select: 'CAST(m.id AS TEXT)', as: 'id' },
        { select: 'CAST(m.parentId AS TEXT)', as: 'parent_id' },
      ],
      where: (qb) => qb.where('CAST(m.id AS TEXT) IN (:...childIds)', {
        childIds: children.map((child) => bindId(child.id) ?? child.id),
      }),
    })
    const parentOf = new Map(rows.map((row) => [String(row.id), optionalText(row.parent_id) ?? null]))
    for (const child of children) {
      if (!parentOf.has(child.id)) {
        throw new Error(`子菜单不存在，无法挂载: ${child.id}`)
      }
    }
    for (const child of children) {
      // 「自己」也走这一支：`existing` 里不会出现自己，所以拿父值直接比即可。
      if (parentOf.get(child.id) !== mainId) {
        throw new Error(`子菜单已属于其他菜单，无法转移: ${child.id}`)
      }
    }
    const listed = new Set(children.map((child) => child.id))
    for (const id of existing) {
      if (!listed.has(id)) {
        throw new Error(`子菜单不在提交的完整集合里，无法解绑: ${id}`)
      }
    }
  }

  /** {@link assertChildren} 校验完之后真正落库（`data` 按行数累加）。 */
  private async writeChildren(
    manager: EntityManager,
    mainId: string,
    children: readonly MenuChildWrite[] | undefined,
    now: string,
  ): Promise<number> {
    if (children === undefined) {
      return 0
    }
    let affected = 0
    for (const child of children) {
      // ① 子行自己的标量（`icon` / `status` 这类）：`pv43`/`pv44` 实测真的落库。
      const patch: Record<string, unknown> = { parentId: mainId, updateTime: now }
      for (const [name, value] of child.scalars) {
        if (value === null && MENU_NOT_NULL.has(name)) {
          continue
        }
        patch[name] = value
      }
      affected += affectedOf(
        await repoOf(manager, MENU_ENTITY).update(
          { id: bindId(child.id) ?? child.id },
          patch,
        ),
      )
      // ② 子行自带的 `creator` / `updater` 内联标量：连带写 `system_users` 并 +1。
      affected += await this.applyUserAssociation(manager, child.creator, now)
      affected += await this.applyUserAssociation(manager, child.updater, now)
      // ③ 子行自带 `children`：同一套判据已经校验过，这里只管写。
      affected += await this.writeChildren(manager, child.id, child.children, now)
    }
    return affected
  }

  /** 某行的直接子节点 id（<b>不过滤任何东西</b>：Jimmer 的转移检查也不过滤）。 */
  private async childIdsOf(
    manager: EntityManager,
    mainId: string,
  ): Promise<readonly string[]> {
    const rows = await readRows<{ id: unknown }>({
      manager,
      entity: MENU_ENTITY,
      alias: 'm',
      columns: [{ select: 'CAST(m.id AS TEXT)', as: 'id' }],
      where: (qb) => qb.where('CAST(m.parentId AS TEXT) = :mainMenuId', { mainMenuId: mainId }),
    })
    return rows.map((row) => String(row.id))
  }

  private async snapshotOf(
    manager: EntityManager,
    entity: string,
    id: string,
  ): Promise<RowSnapshot | null> {
    const isMenu = entity === MENU_ENTITY
    const alias = isMenu ? 'm' : 'u'
    const rows = await readRows<{ id: unknown; create_time: unknown; update_time: unknown }>({
      manager,
      entity,
      alias,
      columns: isMenu ? MENU_SNAPSHOT_COLUMNS : USER_SNAPSHOT_COLUMNS,
      where: (qb) => qb.where(`CAST(${alias}.id AS TEXT) = :snapshotId`, { snapshotId: id }),
      page: { limit: 1 },
    })
    const row = rows[0]
    if (row === undefined) {
      return null
    }
    return snapshotOf(row)
  }

  /**
   * 子节点列表 → 响应里的 `children`。
   *
   * 元素的 `parent` **恒为裸 id 字符串**、值就是它挂上去的那一行（`pv32`）：
   * Jimmer 在处理 `children` 时把父关联写成 id-only，正好落在
   * `IdOnlySerializerModifier` 的「只带主键」分支上。所以必须把父行编号传进来 ——
   * 元素自己的 `parent` 键在请求里是被忽略的（`pv17` 实测没被改），响应里出现的
   * 是**真实**父行，不是请求里写的那个。
   *
   * 182 实测（`pv32`，`wt-jvm-post` / `wt_dept_cmp`）：
   * `update {id:1185,children:[{id:5}]}` 的响应是
   * `{"id":"5",…,"parent":"1185","parentId":"1185"}`。
   */
  private async childrenViewsOf(
    manager: EntityManager,
    children: readonly MenuChildWrite[],
    parentId: string,
  ): Promise<readonly MenuWriteViewInput[]> {
    const views: MenuWriteViewInput[] = []
    for (const child of children) {
      const snapshot = await this.snapshotOf(manager, MENU_ENTITY, child.id)
      if (snapshot === null) {
        continue
      }
      // 子行只加载了主键（+ 拦截器补的 `update_time`），所以标量集是空的；
      // 提交过标量时它们照原样进响应（`pv43`/`pv44` 实测）。
      views.push({
        id: snapshot.id,
        createTime: snapshot.createTime,
        updateTime: snapshot.updateTime ?? snapshot.createTime,
        scalars: child.scalars,
        parent: { id: parentId },
        ...(child.children === undefined
          ? {}
          : { children: await this.childrenViewsOf(manager, child.children, snapshot.id) }),
      })
    }
    return views
  }

  /** `parent` 带标量 / 嵌套时的内联节点。 */
  private async menuNodeOf(
    manager: EntityManager,
    snapshot: RowSnapshot,
    parent: AssociationWrite,
    nested: MenuWriteRefView | undefined,
  ): Promise<MenuWriteViewInput> {
    const statusDictText = parent.scalars.has('status')
      ? (await this.dictLabels(manager, COMMON_STATUS_DICT)).get(String(parent.scalars.get('status')))
      : undefined
    return {
      id: snapshot.id,
      createTime: snapshot.createTime,
      updateTime: snapshot.updateTime ?? snapshot.createTime,
      scalars: parent.scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
      ...(nested === undefined ? {} : { parent: nested }),
      ...(parent.children === undefined
        ? {}
        : { children: await this.childrenViewsOf(manager, parent.children, parent.id ?? snapshot.id) }),
    }
  }

  /** 已有行分支里的 `creator` 响应节点（可能是内联对象）。 */
  private async userRefViewOf(
    manager: EntityManager,
    creator: AssociationWrite | undefined,
    affected: number,
  ): Promise<MenuWriteRefView | undefined> {
    if (creator === undefined) {
      return undefined
    }
    if (creator.id === null) {
      return { id: null }
    }
    if (creator.scalars.size === 0) {
      return { id: creator.id }
    }
    // 目标行刚被 `applyUserAssociation` 写过，时间戳要按写后的值取。
    const snapshot = await this.snapshotOf(manager, USER_ENTITY, creator.id)
    if (snapshot === null) {
      return { id: creator.id }
    }
    void affected
    return { id: creator.id, node: await this.userNodeOf(manager, snapshot, creator.scalars) }
  }

  /** 用户内联节点（`creator` 带标量时的形状）。 */
  private async userNodeOf(
    manager: EntityManager,
    snapshot: RowSnapshot,
    scalars: ReadonlyMap<string, unknown>,
  ): Promise<MenuWriteViewInput> {
    const status = scalars.get('status')
    const statusDictText = status === undefined
      ? undefined
      : (await this.dictLabels(manager, COMMON_STATUS_DICT)).get(String(status))
    return {
      id: snapshot.id,
      createTime: snapshot.createTime,
      updateTime: snapshot.updateTime ?? snapshot.createTime,
      scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
    }
  }

  /** `system_dict_data` 的 `value → label`（`dict_type` + `deleted = 0`）。 */
  private async dictLabels(
    manager: EntityManager,
    dictType: string,
  ): Promise<ReadonlyMap<string, string>> {
    const rows = await readRows<{ value: unknown; label: unknown }>({
      manager,
      entity: DICT_DATA_ENTITY,
      alias: 'dd',
      columns: [
        { select: 'dd.value', as: 'value' },
        { select: 'dd.label', as: 'label' },
      ],
      where: (qb) => qb
        .where('dd.dictType = :dictType', { dictType })
        .andWhere('dd.deleted = :notDeleted', { notDeleted: 0 }),
    })
    return new Map(rows.map((row) => [String(row.value), String(row.label)]))
  }

  /** 写响应的组装：`modifiedEntity` 的键集只取决于「加载过哪些属性」。 */
  private async rootViewOf(
    manager: EntityManager,
    input: {
      readonly id: string
      readonly scalars: ReadonlyMap<string, unknown>
      readonly refs: {
        readonly updater: MenuWriteRefView | undefined
        readonly creator: MenuWriteRefView | undefined
        readonly parent: MenuWriteRefView | undefined
      }
      readonly children: readonly MenuWriteViewInput[] | undefined
      readonly now: string
    },
  ): Promise<Record<string, unknown>> {
    const snapshot = await this.snapshotOf(manager, MENU_ENTITY, input.id)
    const status = input.scalars.get('status')
    const labels = status === undefined ? undefined : await this.dictLabels(manager, COMMON_STATUS_DICT)
    const statusDictText = labels?.get(String(status))
    return menuWriteViewOf({
      id: input.id,
      createTime: snapshot?.createTime ?? input.now,
      updateTime: snapshot?.updateTime ?? input.now,
      ...(input.refs.updater === undefined ? {} : { updater: input.refs.updater }),
      ...(input.refs.creator === undefined ? {} : { creator: input.refs.creator }),
      scalars: input.scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
      ...(input.refs.parent === undefined ? {} : { parent: input.refs.parent }),
      ...(input.children === undefined ? {} : { children: input.children }),
    })
  }

  /** `LowcodeContractResolver.requireModel` + `validateModelValues`，契约缺失是 500。 */
  private async validate(
    phase: 'CREATE' | 'UPSERT' | 'UPDATE',
    parsed: ParsedMenuBody,
  ): Promise<void> {
    const contract = await this.contracts.requireModel(MENU_MODEL_CODE)
    validateModelValues(contract, phase, foldUnloadedNulls(phase, parsed.values))
  }
}

/**
 * `receiveText()` + `readValue` 的请求体判据（文件头第十节）。
 *
 * 判据本体在 `@zjarlin/system-api/backend` 的 `receiveCrudWriteBody`：部门与租户写侧是
 * **同一条通道**，各写一份会让「空体算不算 400」在三个模块上分叉。
 */
export function receiveMenuWriteBody(raw: string): Readonly<Record<string, unknown>> {
  return receiveCrudWriteBody(raw)
}

/**
 * 请求体 → {@link ParsedMenuBody}。
 *
 * **按 JSON 原文键序**遍历是最关键的一条（文件头第六节）：`parentId` 与 `parent`
 * 共存时「后出现的赢」，被覆盖的那个关联**完全不执行**。
 *
 * `loaded` 收集的是「实体属性名」，给 `recordMenuOverrides` 判「哪些字段被人改过」。
 * 它与 `values` 的差别有两处：
 * 1. `parentId` / `parent` 都归到 `parent`（`values()` 里 `parentId` 是关联的 id 视图）；
 * 2. `createTime` / `updateTime` / `updater` / `creator` 不进 `loaded`
 *    （`values()` 里没有这四个键，写进 `overrides` 也无处可落）。
 */
export function parseMenuBody(
  body: Readonly<Record<string, unknown>>,
): ParsedMenuBody {
  const submitted = new Map<string, unknown>()
  const scalars = new Map<string, unknown>()
  const loaded = new Set<string>()
  let requestedId: string | null = null
  let parent: AssociationWrite | undefined
  let updater: AssociationWrite | undefined
  let creator: AssociationWrite | undefined
  let children: readonly MenuChildWrite[] | undefined

  for (const key of Object.keys(body)) {
    switch (key) {
      case 'id': {
        requestedId = legacyBodyId(body.id)
        submitted.set('id', requestedId)
        break
      }
      case 'createTime':
      case 'updateTime': {
        // 契约里两个时间列的 `createWritable` / `updateWritable` 都是 false，值一定被
        // 拦截器覆盖。这里只按 Jackson 的规则读一遍形状 —— 容器形状仍是 400。
        submitted.set(key, legacyBodyDateTime(body, key))
        break
      }
      case 'parent':
      case 'updater':
      case 'creator': {
        const writable = key === 'parent' ? MENU_REF_WRITABLE : MENU_USER_WRITABLE
        const parsed = associationOf(body, key, writable)
        submitted.set(key, parsed.id)
        if (key === 'parent') {
          parent = parsed
          loaded.add('parent')
        } else if (key === 'updater') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'parentId':
      case 'updaterId':
      case 'creatorId': {
        // 平铺 id 视图：`long`（不是 `Long?`）的通道 —— `"null"` / `""` 是 400（`pv48`）。
        // `updaterId` 虽然被 `withWriteContext` 覆盖成上下文用户（写库看不见），
        // **解析仍会发生**（182 实测 `{"updaterId":"null"}` 是 400 而不是「忽略」）。
        const id = legacyBodyLongStrict(body, key)
        const parsed: AssociationWrite | undefined = id === undefined
          ? undefined
          : { key, id, scalars: NO_SCALARS }
        submitted.set(key, id ?? null)
        if (key === 'parentId') {
          parent = parsed
          loaded.add('parent')
        } else if (key === 'updaterId') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'children':
      case 'childrenIds': {
        children = childrenOf(body, key)
        submitted.set(key, children === undefined ? null : children.map((child) => child.id))
        if (children !== undefined) {
          loaded.add('children')
        }
        break
      }
      default: {
        const kind = MENU_SCALAR_KINDS[key]
        if (kind === undefined) {
          // 契约外的键：Jimmer 的草稿反序列化对未知属性是**忽略**（不是 400）。
          break
        }
        const value = scalarOf(kind, body, key)
        if (value !== undefined) {
          scalars.set(key, value)
          loaded.add(key)
        }
        submitted.set(key, value)
        break
      }
    }
  }
  return { requestedId, scalars, parent, updater, creator, children, values: submitted, loaded }
}

/**
 * `UPDATE` 阶段先把「非空列 + 显式 null」从映射里**删掉**。
 *
 * 这是 Jimmer 草稿反序列化的既成事实：非空属性收到 JSON `null` 时不会标记为已加载，
 * 于是契约校验看到的是「缺键」而不是 `NullNode`。而 UPDATE 阶段的必填判据是
 * 「键存在且值为 `null`」，折叠之后它就自然放行 —— 与实测
 * 「`update {name:null}` 是 200 且 name 不变」一致。
 *
 * 只折 `MENU_NOT_NULL` 里的列：可空列收到 `null` 是**真的清空**，不能折。
 */
function foldUnloadedNulls(
  phase: 'CREATE' | 'UPSERT' | 'UPDATE',
  values: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, unknown> {
  if (phase !== 'UPDATE') {
    return values
  }
  const folded = new Map(values)
  for (const name of MENU_NOT_NULL) {
    if (folded.get(name) === null) {
      folded.delete(name)
    }
  }
  return folded
}

/** 一个关联对象（`{"parent": {"id": 1085, "name": "x"}}`）→ {@link AssociationWrite}。 */
export function associationOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  writable: Readonly<Record<string, ScalarKind>>,
): AssociationWrite {
  // `legacyBodyRef` 复刻 Jackson 的三种结果：缺键 → `undefined`（这里不可能）、
  // `null` → 清空、对象 → 主键字符串；`{"id": ""}` / `{"id": null}` 是 500
  // （Jimmer 构造不出目标草稿，`NeitherIdNorKey`），裸标量是 400。
  const id = legacyBodyRef(body, key)
  if (id === undefined || id === null) {
    return { key, id: id ?? null, scalars: NO_SCALARS }
  }
  const node = body[key] as Readonly<Record<string, unknown>>
  const scalars = new Map<string, unknown>()
  for (const [name, kind] of Object.entries(writable)) {
    const value = scalarOf(kind, node, name)
    if (value !== undefined) {
      scalars.set(name, value)
    }
  }
  // 嵌套层：`parent` 自己还能带 `parent` / `children`（`pv14`/`pv31`/`pv32`）。
  // 只有 `parent` 这一支会用到；`creator` / `updater` 没有嵌套。
  if (key === 'parent') {
    const nested = nestedParentOf(node)
    const nestedChildren = node.children === undefined ? undefined : childrenOf(node, 'children')
    return {
      key,
      id,
      scalars,
      ...(nested === undefined ? {} : { parent: nested }),
      ...(nestedChildren === undefined ? {} : { children: nestedChildren }),
    }
  }
  return { key, id, scalars }
}

/**
 * `parent` 对象里的第二层 `parent` / `parentId`。
 *
 * 与顶层同一套「后出现的赢」：`pv14` 实测 `{id:1186,parent:{id:1083,parentId:1083}}`
 * 能把 1083 挂到 1083 自己下面（造环），说明两个键都被当成「真的写」。
 * 返回 `undefined` 表示这一层没提交。
 */
function nestedParentOf(node: Readonly<Record<string, unknown>>): AssociationWrite | undefined {
  let nested: AssociationWrite | undefined
  for (const key of Object.keys(node)) {
    if (key === 'parent') {
      nested = associationOf(node, 'parent', MENU_REF_WRITABLE)
    } else if (key === 'parentId') {
      const id = legacyBodyLongStrict(node, 'parentId')
      nested = id === undefined ? undefined : { key: 'parentId', id, scalars: NO_SCALARS }
    }
  }
  return nested
}

/**
 * `children` / `childrenIds` → 元素列表；显式 `null` 与缺键都回 `undefined`
 * （「不动关联」，文件头第四节最后一行）。
 *
 * ⚠️ `childrenIds: null` 是 **400 `请求体格式错误`**（`pv18`/`pv22`），不是「不动关联」：
 * Kotlin 那边 `ArrayList<Long>?` 收到字面量 `null` 时 Jackson 抛的异常 `message` 为
 * `null`，于是 `CrudRequestParser.receiveCrudJson` 的
 * `.getOrElse { throw ValidationException(cause.message ?: "请求体格式错误") }` 落到兜底句。
 * `children: null` 则是 200（`List<SystemMenu>?` 的空值走另一条分支），照抄。
 */
export function childrenOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
): readonly MenuChildWrite[] | undefined {
  const value = body[key]
  if (value === undefined) {
    return undefined
  }
  if (value === null) {
    if (key === 'childrenIds') {
      throw platformError('validation', '请求体格式错误')
    }
    return undefined
  }
  if (!Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const children: MenuChildWrite[] = []
  const seen = new Set<string>()
  for (const element of value) {
    if (key === 'childrenIds') {
      const id = legacyBodyLong({ value: element }, 'value')
      if (id === null || id === undefined) {
        // `childrenIds: [null]` → `Cannot map null into type long`，归一成形状错误。
        throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
      }
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      children.push({ id, scalars: NO_SCALARS, creator: undefined, updater: undefined, children: undefined })
      continue
    }
    if (element === null || typeof element !== 'object' || Array.isArray(element)) {
      // `children: [null]` 在 JVM 上是 500（NPE）。这里归成形状错误：那不是
      // 参数错误而是服务端无法构造草稿，两者在监控里该分开，但 TS 侧统一成 400
      // 更接近「客户端发了坏形状」。台账已记账。
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const child = childOf(element as Readonly<Record<string, unknown>>)
    if (seen.has(child.id)) {
      // 实测（`pv3`）：`children` 可重复，Jimmer 把关联当集合，两次挂同一子只产生一行 UPDATE。
      continue
    }
    seen.add(child.id)
    children.push(child)
  }
  return children
}

/**
 * `children` 的一个元素。
 *
 * 元素的 `parent` / `parentId` / `updateTime` / 未知键**全部忽略**（`pv17` 实测
 * 提交 `parent:{…,name}` 之后子行 name 没被改）。能生效的只有：12 个标量、
 * `creator` / `updater`（连带写 `system_users`）、以及它自己的 `children`。
 */
function childOf(element: Readonly<Record<string, unknown>>): MenuChildWrite {
  const id = legacyBodyLong(element, 'id')
  if (id === null || id === undefined) {
    throw new Error('请求体 children 的元素缺少 id，无法构造关联实体')
  }
  const scalars = new Map<string, unknown>()
  let creator: AssociationWrite | undefined
  let updater: AssociationWrite | undefined
  let children: readonly MenuChildWrite[] | undefined
  for (const key of Object.keys(element)) {
    if (key === 'creator' || key === 'updater') {
      const parsed = associationOf(element, key, MENU_USER_WRITABLE)
      if (key === 'creator') {
        creator = parsed
      } else {
        updater = parsed
      }
      continue
    }
    if (key === 'children' || key === 'childrenIds') {
      children = childrenOf(element, key)
      continue
    }
    const kind = MENU_SCALAR_KINDS[key]
    if (kind === undefined) {
      continue
    }
    const value = scalarOf(kind, element, key)
    if (value !== undefined) {
      scalars.set(key, value)
    }
  }
  return { id, scalars, creator, updater, children }
}

/** 按列的类型取一个标量值（Jackson 的四套强制转换规则）。 */
function scalarOf(
  kind: ScalarKind,
  record: Readonly<Record<string, unknown>>,
  key: string,
): unknown {
  switch (kind) {
    case 'text':
      return legacyBodyText(record, key)
    case 'int':
      return legacyBodyInt(record, key)
    case 'long':
      return legacyBodyLong(record, key)
    case 'bool':
      return legacyBodyBool(record, key)
  }
}

/**
 * `update` / `upsert`(已有行) 的 SET 列。
 *
 * 三件事必须同时成立：① 没提交的列**不进 SET**（PATCH 语义，不是整行覆盖）；
 * ② 非空列收到显式 `null` 时折成「未加载」（见 {@link MENU_NOT_NULL}）；
 * ③ `withWriteContext(includeCreator = false)` 的两列覆盖。
 *
 * | 列 | 请求体写了什么 | 落库 |
 * | --- | --- | --- |
 * | `updater` | `{id:777}` / `777` / 不写 | 恒 `1`（上下文用户） |
 * | `creator` | `{id:777}` | `777`；不写则**不动** |
 * | `creator` | `null` | `NULL` |
 *
 * 菜单**没有 `tenant_id`**，所以这一列不存在（与部门 / 租户的第三列覆盖不同）。
 */
function menuPatchOf(
  parsed: ParsedMenuBody,
  now: string,
  userId: number | null,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { updateTime: now }
  for (const [name, value] of parsed.scalars) {
    if (value === null && MENU_NOT_NULL.has(name)) {
      continue
    }
    patch[name] = value
  }
  if (userId !== null) {
    patch.updater = String(userId)
  }
  if (parsed.creator !== undefined) {
    patch.creator = parsed.creator.id
  }
  if (parsed.parent !== undefined) {
    patch.parentId = parsed.parent.id
  }
  return patch
}

/**
 * 审计列（`updater` / `creator`）的写入值：上下文用户**覆盖**请求体。
 *
 * `withWriteContext` 用 `DraftObjects.set(draft, property, property.idValue(userId))`，
 * 也就是只带主键的关联；请求体里同名字段的内联标量因此全部丢掉。
 */
function auditStaffOf(
  userId: number | null,
  submitted: AssociationWrite | undefined,
): string | null {
  if (userId !== null) {
    return String(userId)
  }
  return associationIdOf(submitted)
}

/**
 * 这一层 `parent` 有没有「内容」—— 决定目标行要不要 UPDATE、响应里是内联对象还是裸 id。
 *
 * 三个来源都算：提交了自己的标量、提交了自己的 `parent`、提交了自己的 `children`。
 * 只给 `{id}` 的层三个都是空，于是目标行一个字节都不碰（`pv74` a3 / `pv77`）。
 */
function parentIsDirty(parent: AssociationWrite): boolean {
  return parent.scalars.size > 0
    || parent.parent !== undefined
    || parent.children !== undefined
}

/** 关联 → 外键列的写入值（`undefined` 与显式 `null` 都写 SQL NULL）。 */
function associationIdOf(association: AssociationWrite | undefined): string | null {
  return association === undefined ? null : association.id
}

/** 审计列在响应里的引用节点：上下文用户恒为「只带主键」。 */
function contextAuditRef(
  userId: number | null,
  submitted: AssociationWrite | undefined,
): MenuWriteRefView | undefined {
  if (userId !== null) {
    return { id: String(userId) }
  }
  if (submitted === undefined) {
    return undefined
  }
  return { id: submitted.id }
}

/** `create` / `upsert`(新建) 上任何非空 `children` 都是 500（文件头第四节末）。 */
function assertNoChildrenOnInsert(parsed: ParsedMenuBody): void {
  if (parsed.children !== undefined && parsed.children.length > 0) {
    throw new Error('新建菜单时无法挂载已存在的子菜单，目标不可转移')
  }
}

/**
 * 行快照的归一（两个时间戳按 `yyyy-MM-dd HH:mm:ss` 取值）。
 *
 * 必须走 `dateTimeText` 而不是 `optionalText`：`pg` 把 `timestamp without time zone`
 * 解析成 `Date`，`String(Date)` 是 `"Sat Nov 21 2026 21:31:41 GMT+0000 (…)"` ——
 * 那是**人读**格式，前端 `dayjs` 解析失败。sql.js 给的是文本，所以这条只在
 * PostgreSQL 上现形。
 *
 * 导出只为一个回归用例：sql.js 永远给文本，`Date` 那一支在包内测不到。
 */
export function snapshotOf(row: {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
}): RowSnapshot {
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    updateTime: dateTimeText(row.update_time),
  }
}

/**
 * 当前时间，`YYYY-MM-DD HH:MM:SS`（不带毫秒、不带时区）。
 *
 * 与 `role-write.ts` / `dept-write.ts` 同一个理由：列在两种方言上都是
 * `yyyy-MM-dd HH:mm:ss` 文本，`LocalDateTime.now()` 落库后读侧截到秒；
 * 带毫秒或 `T` 分隔符会「存进去但读出来不同」，排查时很难看出。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
