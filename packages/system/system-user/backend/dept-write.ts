/**
 * `/system/dept` 的**通用 CRUD 写侧**：`create` / `upsert` / `update` /
 * `delete` / `delete-list`。
 *
 * 与 `role-write.ts` 不同，部门**没有**被生成器覆盖的写服务：`SystemDeptServiceImpl`
 * 只是 `ServiceImpl<SystemDept>` 的空壳，整条写路径落在平台通用实现
 * `PersistentCrudOperations` 上，外面套两层钩子：
 *
 * ```
 * POST /system/dept/create
 *   → PersistentCrudOperations.create
 *       ├ withWriteContext(includeCreator = true)   ← 写 tenant_id / updater / creator
 *       ├ mutationSpi.prepareCreate                 ← MetadataValidatedCrudMutationImpl
 *       │     └ LowcodeRuntimeValidator.validateModel("systemDept", CREATE, entity)
 *       ├ keyUniqueValidator.validate               ← 按 Jimmer @Key 查重
 *       ├ INSERT_ONLY
 *       └ 响应 = saveResult.modifiedEntity（**不回读**）
 * ```
 *
 * ## 一、响应是 `modifiedEntity`，**不是** `get`
 *
 * 这是本文件与 `role-write.ts` 最大的结构差异：角色那边回读整行，部门这边
 * 直接把 Jimmer 保存后的 Draft 序列化。于是键集完全不同（182 逐条实测，探针
 * `wf.py` / `wh.py` / `wi.py` / `wj.py` / `wk.py` / `wm.py` / `wn.py` / `wo.py`）：
 *
 * | 键 | `create` / `upsert`（`modifiedEntity`） | `get`（`ResponseFetcher`） |
 * | --- | --- | --- |
 * | `updater` / `creator` | **有**（裸 id 字符串） | 没有 |
 * | `updaterId` / `creatorId` | **有** | 没有 |
 * | `parent` / `personInCharge` | 只在**提交过**该关联时有；只给 id 时是裸字符串 | 有值就恒在（内联对象） |
 * | `children` / `childrenIds` | 只在**提交过** `children`/`childrenIds` 时有 | 从不 |
 * | `status_dictText` | 有；字典查不到时**整个键缺失** | 有；查不到时是 `""` |
 * | 未被提交的列 | **键缺失** | 有值才在 |
 *
 * 最后一行最容易写错：`upsert` 命中已有行时，`modifiedEntity` 不是「回读整行」，
 * 而是「草稿 ∪ 拦截器补的属性」。Jimmer 为了让 `BaseCreateTimeDraftInterceptor`
 * 读到 `original.createTime` 只额外**预取** `id` / `createTime`，于是实测
 * `upsert {"id":105,"status":1,"leafFlag":true}` 的响应里没有 `name`
 * （库里明明是「测试部门」）。回读整行会多给 4 个键，两条都有测试钉着。
 *
 * 键序见 `dept-write-view.ts` 的文件头 —— 它是**契约**，`JSON.stringify` 保序、
 * 对拍按字节比。
 *
 * ## 二、必填只认契约里 `required && createWritable` 的两个字段
 *
 * `MODEL:systemDept` 的 18 个属性里满足条件的是 `leafFlag` 与 `status`
 * （`id` 是 identifier、`createTime` 不可写）。干净库实测：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `{"name":"缺叶","status":1}` | `400 字段 leafFlag 不能为空` |
 * | `{"name":"缺状态","leafFlag":true}` | `400 字段 status 不能为空` |
 * | `{}` | `400 字段 leafFlag 不能为空；字段 status 不能为空` |
 * | `{"status":1,"leafFlag":true}`（缺 `name`） | **200**，`name` 落 NULL |
 *
 * 最后一行是判据：`name` 在契约里 `required: false`，不要按业务直觉给它加必填。
 *
 * ## 三、`update` 的 `data` = **整棵对象图所有 DML 行数之和**
 *
 * | 提交 | `data` |
 * | --- | --- |
 * | `{"id":105}` | `1` |
 * | `{"id":105,"parent":{"id":101}}` | `1`（只挂关联，不动目标） |
 * | `{"id":105,"parent":{"id":102,"name":"x","sort":44}}` | `2`（主行 + 目标行） |
 * | `{"id":105,"children": 完整 6}` | `7` |
 * | `{"id":105,"children": 完整 6,"parent":{"id":102,"name":"x"}}` | `8` |
 * | `{"id":999999}` | **`0`**（不走 403，不插入） |
 * | `{"id":999999,"parent":{"id":102,"name":"x"}}` | **`1`**（主行 0 + 目标 1，**不是加法**） |
 *
 * 目标行不存在时该行记 0（`{"id":105,"parent":{"id":88888888}}` 是 `1`）。
 * 公式：`主行 affected(0/1) + Σ 每个「含标量的关联目标行」(0/1) + Σ 每个 children 子行(0/1)`。
 *
 * ## 四、`children` 是**完整替换集**，两种 500 的判据完全不同
 *
 * 部门 101 的子：`103/104/105/106/107/112`。`update` / `upsert`(已有行) 上：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | 列出全部 6 个（任意顺序 / 可重复） | `200`，6 个子行 `update_time` 全刷新 |
 * | `childrenIds: [103,104,105,106,107,112]` | `200`（等价形态，元素可为字符串） |
 * | 只列 5 个 / `children: []` 且目标有子 | **500 `CannotDissociateTarget`** |
 * | 含一个**已有父**的 id（如 101 列 108） | **500 `TargetIsNotTransferable`** |
 * | 含一个**不存在**的 id | **500 `ExecutionException`** |
 * | 含一个**孤儿**（`parent_id IS NULL`）的 id | **500 `TargetIsNotTransferable`** |
 * | `upsert 101` 部分集 / `update 105 children=[{103}]` | **500**（同上） |
 * | `children: null` / 缺键 | 200，不动关联（`data` 不含子） |
 *
 * 次序：**「不存在」先于「转移」先于「漏列」** —— 实测
 * `[103,104,1]`（不存在 + 漏列）报 `ExecutionException`、
 * `[103,104,108]`（转移 + 漏列）报 `TargetIsNotTransferable`、
 * `[103,104]`（只漏列）才是 `CannotDissociateTarget`。
 *
 * `create`（和 `upsert` 新建）上的 `children` 只有空数组合法：
 * 非空一律是 `TargetIsNotTransferable` —— 新建的行在插入前还没有 id，
 * 任何「已有父」或「孤儿」都挂不上。实测 `create children:[{id:970}]`
 * （970 是 `parent_id IS NULL` 的孤儿）也是这个 500。
 *
 * 两种 500 都归成中文一句话（JVM 回的是带异常栈的英文），台账已记账。
 *
 * ## 五、`parentId` 与 `parent` 共存时「**后出现的赢**」
 *
 * 实测（`q9` / `s6`）：
 *
 * | 提交 | `105.parent_id` | 102 的 `name` |
 * | --- | --- | --- |
 * | `{parent:{102,name}, parentId:101}` | `101` | **未改** |
 * | `{parentId:101, parent:{102,name}}` | `102` | **被改** |
 * | `{parent:{102,name}, parentId:null}` | `NULL` | **未改** |
 *
 * 也就是说**被覆盖掉的那个关联完全不执行**（连目标行的标量都不写）。所以
 * {@link parseDeptBody} 必须按 **JSON 原文键序**处理 —— `JSON.parse` 保序，
 * `Object.keys` 就能复刻「后写的属性覆盖先写的」。按「固定顺序先读平铺再读对象」
 * 会让第一行错成「102 被改名」。
 *
 * 两个键的类型规则也不同：`parentId` 走 `legacyBodyLongStrict`（`"null"` / `""`
 * 是 400），`parent.id` 走 `legacyBodyLong`（`"null"` / `""` 是「没给」→ 500
 * `NeitherIdNorKey`）。
 *
 * ## 六、关联对象带标量会**连带改写目标行**，只给 id 则不碰
 *
 * | 提交 | 目标 `update_time` | 计入 `data` |
 * | --- | --- | --- |
 * | `parent:{id:101}` | **不动** | 否 |
 * | `parent:{id:101,name:"x"}` | 刷新 | 是 |
 * | `parent:{id:101,email:null}` | 刷新 | 是 |
 * | `parent:{id:101,createTime:"2001-…"}` | 刷新（`create_time` 不变） | 是 |
 * | `parent:{id:88888888,name:"x"}`（目标不存在但带标量） | — | **500** |
 *
 * 可写的列由 {@link REF_WRITABLE} 钉死。`personInCharge` 的目标是
 * `system_users`，那张表的**所有**标量列都能被改写（实测
 * `loginDate` / `username` / `tenant_id` / `sex` 都真的落库），**只有 `password`
 * 例外**（`j8`：既不落库也不进响应）。
 *
 * `updater` / `creator` 也是关联，但**目标表的标量不写**：实测
 * `update {"updater":{"id":1,"nickname":"UU"}}` 的 `data=1` 且 user 1 的
 * `nickname` 没变，而 `{"creator":{"id":1,"nickname":"UU"}}` 是 `data=2` 且
 * nickname **真的被改**。两者不对称，照抄。
 *
 * ## 七、`delete` 的级联：删部门会删掉挂在它下面的用户（`admin` 除外）
 *
 * `SystemDeptCrudMutationImpl.beforeDelete` 在真正删除**之前**做一次查询：
 * `select … from system_users where id in (select user_id from system_user_dept where dept_id in :ids)`
 * （再加 `visitTenantId` 过滤），过滤掉 `username == "admin"`，其余**删掉**。
 *
 * 两个只有真库才看得见的边界：
 *
 * 1. **`system_area` 缺审计列时整条路径 500。** 那三张表的 codegen 期望
 *    `create_time` / `update_time` / `creator` / `updater`，而
 *    `V1000.151668242__model_jimmer_generated.sql` 给 `system_area` 只建了
 *    `name / parent_id / id / type`。于是 Jimmer 在删用户前要做的
 *    `findDisconnectingIds` 里带上 `tb_1_.creator = any(?)`，直接
 *    `column tb_1_.creator does not exist` → 500。这是**既有环境缺陷**，
 *    TS 侧不复刻（台账已记账）。
 * 2. **被删用户若还被别的行当审计人引用，整条删除 500**（`creator` 是
 *    `@ManyToOne` 且没有 `@OnDissociate`）。这条 TS 侧要复刻：`system_dept.creator`
 *    / `updater` 指向被删用户时整批回滚。
 *
 * ## 八、`delete` / `delete-list` 的 `data` 与原子性
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | `delete?id=105` | `200 data=true` |
 * | 再删一次 / `id=999999` / `id=110`（表里没有） | `200 data=false` |
 * | `delete?id=101`（有子） | **500 `CannotDissociateTarget`** |
 * | `delete-list?ids=104&ids=101` | **500，且 104 也没被删**（整批回滚） |
 * | `delete-list?ids=104&ids=999999` | `200 data=true`（**不要求全存在**，与 role 相反） |
 * | `delete-list?ids=998&ids=999` | `200 data=false` |
 * | `delete-list?ids=104&ids=104` | `200 data=false`（去重后只剩已删的） |
 * | `delete-list?ids=104,105` | `400 请求参数 ids 格式错误`（**不吃逗号**） |
 *
 * 原子性靠**显式查询**：sql.js 建表时没有真外键，`DELETE` 不会因为 `parent_id`
 * 指向自己而失败。所以先查「这批 id 里哪些还有子」，任一有子就整批 500 且不删。
 *
 * ## 九、请求体形状：`receiveText()` + `readValue`，**不看 Content-Type**
 *
 * 与 `change-parent` / `move` 的 `receive<T>()` **不是同一条通道**：
 *
 * | 提交 | `create` / `upsert` / `update` | `change-parent` / `move` |
 * | --- | --- | --- |
 * | 空体 / 全空白 | `400 No content to map due to end-of-input…` | 那一句统一文案 |
 * | 坏 JSON | `400 Unexpected end-of-input…` / `Unrecognized token…` | 同上 |
 * | 字面量 `null` | **`500`**（`getOrElse(...) must not be null`） | 400 |
 * | `[]` / `123` / `"str"` / `true` | `400 Cannot construct instance of …Draft$Builder` | 400 |
 * | `text/plain` + 合法 JSON | **200** | 400 |
 * | 不带 Content-Type | **200** | 400 |
 *
 * 文案按两端一致处理：JVM 这里回的是 Jackson 的英文栈，前端没有分支按它分类，
 * 本仓既有纪律是归一成中文（`请求体缺失、格式错误或 Content-Type 不受支持`），
 * 台账已记账。判定为 400 的输入集合与 JVM 一致，只有 `null` 那一支不同
 * （JVM 500、这里 400），也记账。
 *
 * ## 十、次序（换顺序就换文案）
 *
 * | 端点 | 次序 |
 * | --- | --- |
 * | `create` | 形状 → 必填 → `children`（→500）→ 唯一键 → 插入 |
 * | `upsert` | 形状 → **403** → 必填 → `children` |
 * | `update` | 形状 → **403** → 必填 → `children` → DML |
 * | `delete` | `findVisibleIds` → 不可见 `false` → 级联 → 删 |
 *
 * `update` 那一行**不是**「必填先于 403」：`PersistentCrudOperations.update` 的
 * 第一条语句就是 `requireWriteAccess(entity)`，而契约校验挂在 `mutationSpi.prepareUpdate`
 * 上（在它之后）。所以 `update {"id":105}` 在别租户的行上回的是 **403**，不是
 * `400 字段 leafFlag 不能为空` —— 这条与下面第二条实测是同一次观察的两个侧面。
 *
 * 两条最有区分度的实测：
 * - `upsert {"id":105}`（缺必填）在别租户下的行上是 **403 而不是 400**；
 * - `update {"id":105}` 在别租户下的行上是 **403**，而 `delete?id=105` 是
 *   `200 data=false`（走 `findVisibleIds`，看不见就是 false）。
 */

import { affectedOf, bindId, dateTimeText, repoOf } from '@zjarlin/entity-model/backend'
import {
  platformError,
  userIdOf,
  visitTenantIdOf,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import {
  LEGACY_BODY_SHAPE_ERROR,
  LowcodeContractResolver,
  legacyBodyBool,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyIdGenerator,
  validateModelValues,
  optionalText,
  readRows,
  type ProjectionColumn,
} from '@zjarlin/system-api/backend'

import { In, type EntityManager } from 'typeorm'
import type { MenuCatalogDbConnection, MenuCatalogDbSession } from './contract.ts'
import type { DeptReadService } from './dept-read.ts'
import {
  deptWriteViewOf,
  userWriteViewOf,
  type DeptWriteRefView,
  type DeptWriteViewInput,
} from './dept-write-view.ts'

/** `MODEL:systemDept` 的契约键（`LowcodeContractResolver.requireModel` 的入参）。 */
const DEPT_MODEL_CODE = 'systemDept'

/** 实体元数据名（`EntitySchema.name`，不是表名）。 */
const DEPT_ENTITY = 'SystemDept'
const USER_ENTITY = 'SystemUser'
const USER_DEPT_ENTITY = 'SystemUserDept'
const USER_ROLE_ENTITY = 'SystemUserRole'
const USER_POST_ENTITY = 'SystemUserPost'
const DICT_DATA_ENTITY = 'DictData'

/** `common_status` / `system_user_sex` 两个字典码。 */
const COMMON_STATUS_DICT = 'common_status'
const USER_SEX_DICT = 'system_user_sex'

/** `UserConstants.PROTECTED_ADMIN_USERNAME`：级联删用户时唯一豁免的那个账号。 */
const PROTECTED_ADMIN_USERNAME = 'admin'

/**
 * 三个标量族。
 *
 * 这一层只声明「这一列按 Jackson 的哪套强制转换规则读」，**不含**任何业务判据 ——
 * 列可写不可写由契约（`createWritable` / `updateWritable`）与实体（NOT NULL）决定。
 */
type ScalarKind = 'text' | 'int' | 'long' | 'bool'

/** `system_dept` 自己的 7 个可写标量（`DEP_WRITE_SCALARS` 的子集，去掉 id 与两个时间）。 */
const DEPT_SCALAR_KINDS: Readonly<Record<string, ScalarKind>> = {
  email: 'text',
  leafFlag: 'bool',
  name: 'text',
  phone: 'text',
  sort: 'int',
  status: 'int',
  tenantId: 'long',
}

/**
 * 关联目标行（`parent` → `system_dept`）可被连带改写的列。
 *
 * 依据是实体属性表：`SystemDept` 的 13 个业务属性里，`id` 是主键、`createTime` /
 * `updateTime` 由两个 DraftInterceptor 接管、`updater` / `creator` 是审计关联、
 * `parent` / `children` / `personInCharge` 是关联本身 —— 剩下就是这 7 个。
 * 实测（文件头第六节）`parent:{id:101,name:"x"}` 会连带改写目标行并计入 `data`，
 * 只给 id 则完全不碰。
 */
export const REF_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  email: 'text',
  leafFlag: 'bool',
  name: 'text',
  phone: 'text',
  sort: 'int',
  status: 'int',
  tenantId: 'long',
}

/**
 * 关联目标行（`personInCharge` / `creator` → `system_users`）可被连带改写的列。
 *
 * `SystemUser` 的 **20** 个业务标量全在这里，`password` 是唯一例外：实测（探针
 * `j8`）提交 `personInCharge:{id:1,password:"X"}` 之后既没落库也没进响应 ——
 * Jimmer 对密码列另有可写性拦截。所以它不进这张表，也就永远不会被传进
 * {@link deptWritePatchOf} 之外的任何写路径。
 */
export const USER_WRITABLE: Readonly<Record<string, ScalarKind>> = {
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
 * 依据是 Jimmer 的草稿反序列化：非空属性收到 JSON `null` 时**不标记为已加载**
 * （否则第二行就会是「库里 status 变 NULL」）。折掉之后 `validateModelValues` 的
 * UPDATE 分支（`propertyValue?.isNull == true`）也看不到它，于是既不报必填、也不写列。
 * 这条只对 `UPDATE` 成立：`CREATE` / `UPSERT` 走的是「缺键或 null 都算缺」。
 */
const DEPT_NOT_NULL: ReadonlySet<string> = new Set(['leafFlag', 'status'])
const USER_NOT_NULL: ReadonlySet<string> = new Set(['status', 'userType', 'username'])

/** 空标量集（`parentId` / `personInChargeId` 这种平铺 id 形态没有内联标量）。 */
const NO_SCALARS: ReadonlyMap<string, unknown> = new Map()

/** `system_dept` 的 id / 时间戳投影：写响应的 `createTime` / `updateTime` 只从这里取。 */
const DEPT_SNAPSHOT_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
  { select: 'd.createTime', as: 'create_time' },
  { select: 'd.updateTime', as: 'update_time' },
]

/** 只取主键的投影（`findVisibleIds` / `findIds` 用）。 */
const DEPT_ID_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(d.id AS TEXT)', as: 'id' },
]

/** 同上，`system_users` 版（`personInCharge` 的内联对象要它的两个时间戳）。 */
const USER_SNAPSHOT_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(u.id AS TEXT)', as: 'id' },
  { select: 'u.createTime', as: 'create_time' },
  { select: 'u.updateTime', as: 'update_time' },
]

/**
 * 一次「已提交的关联」。
 *
 * 三态由 `undefined` 与 `id` 组合表达，见 {@link parseDeptBody}：
 * - `undefined`：没提交，这一列/关联**完全不动**；
 * - `id === null`：显式清空（写 SQL NULL）；
 * - `id !== null`：指向目标行；`scalars` 非空时连带改写目标行并计入 `data`。
 */
interface AssociationWrite {
  /** 提交时用的**原始键名**（`parent` / `parentId` / `childrenIds`…），只用于诊断文案。 */
  readonly key: string
  readonly id: string | null
  readonly scalars: ReadonlyMap<string, unknown>
}

/** {@link parseDeptBody} 的产物：请求体按 Jackson 规则读完之后的形状。 */
interface ParsedDeptBody {
  readonly requestedId: string | null
  readonly scalars: ReadonlyMap<string, unknown>
  readonly parent: AssociationWrite | undefined
  readonly personInCharge: AssociationWrite | undefined
  readonly updater: AssociationWrite | undefined
  readonly creator: AssociationWrite | undefined
  /** 已去重的子节点集合；`undefined` = 没提交（与 `[]` 是两件事）。 */
  readonly children: readonly string[] | undefined
  /** 交给 `validateModelValues` 的映射：键是契约属性名，值是「已解析后的原值」。 */
  readonly values: ReadonlyMap<string, unknown>
}

/** 一次关联写入的结果。 */
interface AssociationOutcome {
  /** `undefined` = 没提交这个关联，响应里整个键都不出现。 */
  readonly view: DeptWriteRefView | undefined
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
 * `/system/dept` 通用 CRUD 写侧。
 *
 * 五条端点各自翻译 `PersistentCrudOperations` 的一个方法，次序与钩子见文件头第十节。
 * 所有写都在**一个事务**里完成：`delete` 的「先查子节点 → 再级联删用户 → 最后删部门」
 * 与 `update` 的「主行 + 关联目标行 + 子行」都必须原子（`delete-list?ids=104&ids=101`
 * 是整批回滚）。
 */
export class DeptWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    private readonly db: MenuCatalogDbConnection,
    /**
     * 读侧实例：只为**共用同一个连接**（与 `DeptTreeWriteService` / `RoleWriteService`
     * 同一个理由）。写路径不调用它的任何方法 —— 它需要的是「同一个 `DbConnection`
     * 上的事务」，而不是读能力。
     */
    private readonly read: DeptReadService,
    contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(db)
    void this.read
  }

  /**
   * `POST /system/dept/create`。
   *
   * 响应是 `saveResult.modifiedEntity`（**不回读**），见文件头第一节。
   */
  async create(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    // ① 形状：整份请求体先按 Jackson 的规则读完，任一处类型不对就是 400。
    const parsed = parseDeptBody(body)
    const tenantId = visitTenantIdOf(context)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      // ② 必填（契约 `required && createWritable && !identifier` → 只有 leafFlag / status）。
      await this.validate('CREATE', parsed)
      // ③ `children`：新建的行在插入前还没有 id，任何子节点都「转不过来」。
      assertNoChildrenOnInsert(parsed)
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      const row: Record<string, unknown> = {
        id,
        createTime: now,
        updateTime: now,
        // `withWriteContext(includeCreator = true)`：两个审计列都被上下文覆盖成
        // 「只带主键」的关联，因此请求体里的内联标量不会落到 `system_users`。
        updater: auditStaffOf(userId, parsed.updater),
        creator: auditStaffOf(userId, parsed.creator),
        parentId: associationIdOf(parsed.parent),
        leaderUserId: associationIdOf(parsed.personInCharge),
      }
      for (const [name, value] of deptColumnsOf(parsed.scalars, tenantId)) {
        row[name] = value
      }
      await repoOf(manager, DEPT_ENTITY).insert(row)
      // ④ 关联目标行的标量（`parent` / `personInCharge` 带标量时）。
      const parentRef = await this.applyAssociation(manager, parsed.parent, 'dept', now)
      const chargeRef = await this.applyAssociation(manager, parsed.personInCharge, 'user', now)
      // ⑤ 响应 = 草稿 ∪ 拦截器补的属性。
      return await this.viewOf(manager, {
        id,
        scalars: deptViewScalarsOf(parsed.scalars, tenantId),
        refs: {
          updater: contextAuditRef(userId, parsed.updater),
          creator: contextAuditRef(userId, parsed.creator),
          parent: parentRef.view,
          personInCharge: chargeRef.view,
        },
        children: parsed.children === undefined
          ? undefined
          : await this.childrenViewsOf(manager, parsed.children),
        now,
      })
    })
  }

  /**
   * `POST /system/dept/upsert`。
   *
   * `NON_IDEMPOTENT_UPSERT`：有 id 且行存在 →「更新已给出的列」；否则插入。
   * 有 id 时**先**判写权限（403），见文件头第十节。
   */
  async upsert(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parseDeptBody(body)
    const tenantId = visitTenantIdOf(context)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      if (parsed.requestedId !== null) {
        await this.assertWriteAccess(manager, parsed.requestedId, tenantId)
      }
      await this.validate('UPSERT', parsed)
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      // 「更新已给出的列」；命中 0 行说明这行不存在 → 走插入分支（`upsert` 的另一半）。
      const patch = deptPatchOf(parsed, now, tenantId, userId)
      const updated = parsed.requestedId === null
        ? 0
        : affectedOf(await repoOf(manager, DEPT_ENTITY).update({ id: bindId(id) ?? id }, patch))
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
          leaderUserId: associationIdOf(parsed.personInCharge),
        }
        for (const [name, value] of deptColumnsOf(parsed.scalars, tenantId)) {
          row[name] = value
        }
        await repoOf(manager, DEPT_ENTITY).insert(row)
      }
      const parentRef = await this.applyAssociation(manager, parsed.parent, 'dept', now)
      const chargeRef = await this.applyAssociation(manager, parsed.personInCharge, 'user', now)
      // `upsert` 的 `creator` **不**被上下文覆盖（`includeCreator = false`），所以
      // 提交过的内联标量会连带改写 `system_users` —— 与 `create` 相反。
      const creatorAffected = await this.applyCreatorScalars(manager, parsed.creator, now)
      if (updated > 0) {
        await this.applyChildren(manager, id, parsed.children, now)
      }
      void creatorAffected
      return await this.viewOf(manager, {
        id,
        scalars: deptViewScalarsOf(parsed.scalars, tenantId),
        refs: {
          updater: contextAuditRef(userId, parsed.updater),
          // `creator` 没被上下文覆盖，提交过就照原样回显（含内联对象）。
          creator: await this.creatorView(manager, parsed.creator),
          parent: parentRef.view,
          personInCharge: chargeRef.view,
        },
        children: parsed.children === undefined
          ? undefined
          : await this.childrenViewsOf(manager, parsed.children),
        now,
      })
    })
  }

  /**
   * `PUT /system/dept/update`。
   *
   * 返回**受影响行数**：`主行(0/1) + Σ 关联目标行(0/1) + Σ 子行(0/1)`，
   * 见文件头第三节的实测表。
   */
  async update(
    context: CallContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const parsed = parseDeptBody(body)
    const tenantId = visitTenantIdOf(context)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      // ① 403 先于必填：`PersistentCrudOperations.update` 的第一条语句就是
      //    `requireWriteAccess(entity)`，契约校验挂在 `prepareUpdate` 上（在它之后）。
      if (parsed.requestedId !== null) {
        await this.assertWriteAccess(manager, parsed.requestedId, tenantId)
      }
      await this.validate('UPDATE', parsed)
      const id = parsed.requestedId
      if (id === null) {
        // `id` 在契约里是 identifier（`required && !identifier` 的判据跳过它），所以
        // 必填校验不会替我们挡住「没给 id」。`UPDATE_ONLY` 没有主键时 Jimmer 抛
        // `IllegalArgumentException`，经 `StatusPages` 归一成 500 —— 这里照抄。
        throw new Error('更新部门时缺少主键，无法执行 UPDATE_ONLY')
      }
      const now = currentTimestamp()
      const mainAffected = affectedOf(
        await repoOf(manager, DEPT_ENTITY).update(
          { id: bindId(id) ?? id },
          deptPatchOf(parsed, now, tenantId, userId),
        ),
      )
      const parentRef = await this.applyAssociation(manager, parsed.parent, 'dept', now)
      const chargeRef = await this.applyAssociation(manager, parsed.personInCharge, 'user', now)
      const creatorAffected = await this.applyCreatorScalars(manager, parsed.creator, now)
      const childrenAffected = await this.applyChildren(manager, id, parsed.children, now)
      // `updater` 被上下文覆盖成 id-only、只带主键的 `parent` 不动目标行、`children`
      // 的空集合不产生 DML —— 这三条是文件头第三节里最容易算多的地方
      // （`{"id":105,"parent":{"id":101}}` 是 1 不是 2）。
      return mainAffected + parentRef.affected + chargeRef.affected + creatorAffected + childrenAffected
    })
  }

  /** `DELETE /system/dept/delete?id=`：不可见即 `false`（不是 403、不是 404）。 */
  async delete(context: CallContext, id: string): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) =>
      this.deleteVisible(session, [id], tenantId))
  }

  /** `DELETE /system/dept/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList(context: CallContext, ids: readonly string[]): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const distinct = [...new Set(ids)]
    // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
    // （`?ids=` 在参数层就是 400），只有内部调用会走到。
    if (distinct.length === 0) {
      return true
    }
    return await this.db.transaction(async (session) =>
      this.deleteVisible(session, distinct, tenantId))
  }

  /**
   * 五条端点共用的删除实现。
   *
   * 次序：`findVisibleIds`（租户过滤）→ 空则 `false` → 子节点冲突 → 级联删用户 →
   * 删部门。子节点冲突在前是**有意的**：`delete?id=101`（有 6 个子）在 JVM 上是
   * 500 `CannotDissociateTarget`，而不是「先删掉挂在上面的用户再失败」——
   * 虽然整批回滚后结果相同，但把冲突提前判定就不会白跑两条 DML。
   */
  private async deleteVisible(
    session: MenuCatalogDbSession,
    ids: readonly string[],
    tenantId: number | null,
  ): Promise<boolean> {
    const manager = session.manager()
    const visible = await this.visibleIdsOf(manager, ids, tenantId)
    if (visible.length === 0) {
      return false
    }
    await this.assertNoChildrenOf(manager, visible)
    await this.cascadeDeleteUsers(manager, visible, tenantId)
    // 部门侧的多对多关联行也要清：`SystemUser.depts` 在 Kotlin 侧是 `@ManyToMany`，
    // Jimmer 的 `deleteByIds` 会连带删掉 `system_user_dept`；TS 侧没有 relation 声明，
    // 所以这一步是手写的。漏了的表现是「部门删了、成员关系还在」，而 admin 的成员行
    // 永远不会被级联删用户那一支带走（它豁免），所以这条**必然**会留下孤儿。
    await repoOf(manager, USER_DEPT_ENTITY).delete({
      deptId: In(visible.map((each) => bindId(each) ?? each)),
    })
    const removed = await repoOf(manager, DEPT_ENTITY).delete({
      id: In(visible.map((each) => bindId(each) ?? each)),
    })
    return affectedOf(removed) > 0
  }

  /** `LowcodeContractResolver.requireModel` + `validateModelValues`，契约缺失是 500。 */
  private async validate(
    phase: 'CREATE' | 'UPSERT' | 'UPDATE',
    parsed: ParsedDeptBody,
  ): Promise<void> {
    const contract = await this.contracts.requireModel(DEPT_MODEL_CODE)
    validateModelValues(contract, phase, foldUnloadedNulls(phase, parsed.values))
  }

  /**
   * `requireWriteAccess`：行**存在**但不在本次访问的租户下 → 403。
   *
   * 三条判据逐字照抄 Kotlin：没有租户上下文时**完全不判**（匿名请求在鉴权层就 401 了）；
   * 行根本不存在时也不判（`{id:999999}` 走的是「影响 0 行」而不是 403）。
   */
  private async assertWriteAccess(
    manager: EntityManager,
    id: string,
    tenantId: number | null,
  ): Promise<void> {
    if (tenantId === null) {
      return
    }
    const exists = await this.idsOf(manager, [id], null)
    if (exists.length === 0) {
      return
    }
    const visible = await this.idsOf(manager, [id], tenantId)
    if (visible.length === 0) {
      throw platformError('authorization', '您无权操作其他租户的数据')
    }
  }

  /** `findIds(ids, scoped)`：`scoped` 为真时带 `tenant_id = ?`。 */
  private async idsOf(
    manager: EntityManager,
    ids: readonly string[],
    tenantId: number | null,
  ): Promise<readonly string[]> {
    const rows = await readRows<{ id: unknown }>({
      manager,
      entity: DEPT_ENTITY,
      alias: 'd',
      columns: DEPT_ID_COLUMNS,
      where: (qb) => {
        const byIds = qb.where('CAST(d.id AS TEXT) IN (:...deptIds)', {
          deptIds: ids.map((each) => bindId(each) ?? each),
        })
        return tenantId === null
          ? byIds
          : byIds.andWhere('d.tenantId = :deptTenantId', { deptTenantId: String(tenantId) })
      },
    })
    return rows.map((row) => String(row.id))
  }

  /** `findVisibleIds`：只回租户内可见的那些 id。 */
  private visibleIdsOf(
    manager: EntityManager,
    ids: readonly string[],
    tenantId: number | null,
  ): Promise<readonly string[]> {
    return this.idsOf(manager, ids, tenantId)
  }

  /**
   * 「这批 id 里还有谁有子节点」。
   *
   * sql.js 建表时没有真外键，`DELETE` 不会因为 `parent_id` 指向自己而失败 ——
   * 所以原子性靠这条**显式查询**（文件头第八节）。任一有子就整批 500 且一行都不删。
   */
  private async assertNoChildrenOf(
    manager: EntityManager,
    ids: readonly string[],
  ): Promise<void> {
    const children = await readRows<{ parent_id: unknown }>({
      manager,
      entity: DEPT_ENTITY,
      alias: 'd',
      columns: [{ select: 'CAST(d.parentId AS TEXT)', as: 'parent_id' }],
      where: (qb) => qb.where('CAST(d.parentId AS TEXT) IN (:...parentIds)', {
        parentIds: ids.map((each) => bindId(each) ?? each),
      }),
      page: { limit: 1 },
    })
    if (children.length > 0) {
      // 文案只进日志：旧协议 500 一律归一成 `服务器内部错误`（`normalizeError`），
      // 用户可见提示不带数据库编号。
      throw new Error('部门下还有子部门，无法删除')
    }
  }

  /**
   * `SystemDeptCrudMutationImpl.beforeDelete` 的翻译：删部门前先删挂在上面的用户
   * （`admin` 除外）。
   *
   * 三个只有真库才看得见的边界，见文件头第七节：
   * 1. 关联来自 `system_user_dept`（`table.depts { id valueIn ids }`），不是
   *    `system_users.dept_id`；
   * 2. 被删用户若还被 `creator` / `updater` / `leader_user_id` 引用，Jimmer 的
   *    `@ManyToOne` 没有 `@OnDissociate` → 整批回滚。Jimmer 侧对 `system_area`
   *    也有一条同样的引用检查，但那张表缺审计列（既有环境缺陷，TS 不复刻）；
   * 3. 三张关联表（`system_user_dept` / `system_user_role` / `system_user_post`）
   *    的行必须显式删除：sql.js 没有外键级联，PostgreSQL 侧 Flyway 也没有建
   *    `ON DELETE CASCADE`。
   */
  private async cascadeDeleteUsers(
    manager: EntityManager,
    deptIds: readonly string[],
    tenantId: number | null,
  ): Promise<void> {
    const memberships = await repoOf(manager, USER_DEPT_ENTITY)
      .createQueryBuilder('ud')
      .select([])
      .addSelect('CAST(ud.userId AS TEXT)', 'user_id')
      .where('ud.deptId IN (:...cascadeDeptIds)', {
        cascadeDeptIds: deptIds.map((each) => bindId(each) ?? each),
      })
      .getRawMany<{ user_id: unknown }>()
    const memberIds = [...new Set(memberships.map((row) => String(row.user_id)))]
    if (memberIds.length === 0) {
      return
    }
    // 租户过滤与 Kotlin 同一位置：`callContextProvider.current.visitTenantId?.let { … }`
    // 是**用户查询的条件**，不是删完再校验 —— 别的租户的用户根本不该被这条路径选中。
    const members = await repoOf(manager, USER_ENTITY)
      .createQueryBuilder('u')
      .select([])
      .addSelect('CAST(u.id AS TEXT)', 'id')
      .addSelect('u.username', 'username')
      .where('CAST(u.id AS TEXT) IN (:...cascadeUserIds)', { cascadeUserIds: memberIds })
      .getRawMany<{ id: unknown; username: unknown }>()
    const visible = new Set(
      tenantId === null
        ? members.map((row) => String(row.id))
        : (await repoOf(manager, USER_ENTITY)
          .createQueryBuilder('u')
          .select([])
          .addSelect('CAST(u.id AS TEXT)', 'id')
          .where('CAST(u.id AS TEXT) IN (:...cascadeUserIds)', { cascadeUserIds: memberIds })
          .andWhere('u.tenantId = :cascadeTenantId', { cascadeTenantId: String(tenantId) })
          .getRawMany<{ id: unknown }>()).map((row) => String(row.id)),
    )
    const doomed = members
      .filter((row) => visible.has(String(row.id)))
      .filter((row) => optionalText(row.username) !== PROTECTED_ADMIN_USERNAME)
      .map((row) => String(row.id))
    if (doomed.length === 0) {
      return
    }
    await this.assertUsersDeletable(manager, doomed)
    // 三张关联表都要显式清：sql.js 没有外键级联，Flyway 建表时也没有
    // `ON DELETE CASCADE`。漏一张的表现是「用户删了、角色还在」。
    for (const entity of [USER_DEPT_ENTITY, USER_ROLE_ENTITY, USER_POST_ENTITY]) {
      await repoOf(manager, entity).delete({ userId: In(doomed) })
    }
    await repoOf(manager, USER_ENTITY).delete({ id: In(doomed) })
  }

  /**
   * 反向引用检查：这批用户还被谁当审计人/负责人指着？
   *
   * 覆盖两张表的四列（`system_dept` 的 `creator` / `updater` / `leader_user_id`、
   * `system_users` 的 `creator` / `updater`）。其他表（role / menu / post / area）
   * 在真库里同样有审计列，但 `system_area` 本来就是「缺审计列」的既有缺陷，
   * 剩下三张在 182 上没有任何一行的审计人指向非 admin 用户，因此**无法实测**，
   * 台账已按「未复刻」记账。
   */
  private async assertUsersDeletable(
    manager: EntityManager,
    userIds: readonly string[],
  ): Promise<void> {
    const checks: readonly (readonly [string, string, readonly string[]])[] = [
      [DEPT_ENTITY, 'd', ['creator', 'updater', 'leaderUserId']],
      [USER_ENTITY, 'u', ['creator', 'updater']],
    ]
    for (const [entity, alias, columns] of checks) {
      for (const column of columns) {
        const hits = await repoOf(manager, entity)
          .createQueryBuilder(alias)
          .select([])
          .addSelect(`${alias}.id`, 'hit')
          .where(`${alias}.${column} IN (:...blockingUserIds)`, { blockingUserIds: userIds })
          .getRawMany()
        if (hits.length > 0) {
          throw new Error(`用户仍被其他数据引用（${alias}.${column}），无法级联删除`)
        }
      }
    }
  }

  /**
   * 写一个关联：`id` 本身落到主行的外键列（由调用方做），这里只处理
   * 「目标行被连带改写」与响应里的那个引用节点。
   */
  private async applyAssociation(
    manager: EntityManager,
    association: AssociationWrite | undefined,
    kind: 'dept' | 'user',
    now: string,
  ): Promise<AssociationOutcome> {
    if (association === undefined) {
      return { view: undefined, affected: 0 }
    }
    if (association.id === null) {
      // 显式清空：`parent` 键缺失、`parentId` 写 `null`（`NON_NULL` 序列化 + id 视图）。
      return { view: { id: null }, affected: 0 }
    }
    const entity = kind === 'dept' ? DEPT_ENTITY : USER_ENTITY
    const affected = await this.writeTargetScalars(manager, entity, association, now)
    if (association.scalars.size === 0) {
      // 只给 id：`IdOnlySerializerModifier` 让它序列化成**裸 id 字符串**，
      // 目标行一个字节都不碰（文件头第六节第一行）。
      return { view: { id: association.id }, affected: 0 }
    }
    const snapshot = await this.snapshotOf(manager, entity, association.id)
    if (snapshot === null) {
      throw new Error(`关联目标行不存在，无法写入: ${association.key}`)
    }
    const view: DeptWriteRefView = {
      id: association.id,
      node: kind === 'dept'
        ? await this.deptNodeOf(manager, snapshot, association.scalars)
        : await this.userNodeOf(manager, snapshot, association.scalars),
    }
    return { view, affected }
  }

  /**
   * 关联目标行的 UPDATE。
   *
   * 非空列收到显式 `null` 时折成「未加载」（与主行同一条规则）；`affected === 0`
   * 说明目标行不存在 —— 实测 `parent:{id:88888888,name:"x"}` 是 **500**，而只给 id
   * 时不写目标行、也就不会失败。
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
    const notNull = entity === DEPT_ENTITY ? DEPT_NOT_NULL : USER_NOT_NULL
    const patch: Record<string, unknown> = { updateTime: now }
    for (const [name, value] of association.scalars) {
      if (value === null && notNull.has(name)) {
        continue
      }
      patch[name] = value
    }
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
   * `creator` 的连带改写（只有 `update` / `upsert`(已有行) 会走到）。
   *
   * 与 `updater` **不对称**是实测结论（文件头第六节末）：`update {"updater":{"id":1,
   * "nickname":"UU"}}` 的 `data=1` 且 nickname 没变，而 `{"creator":{…}}` 是 `data=2`
   * 且真的改了 —— 原因是 `withWriteContext` 把 `updater` 覆盖成 id-only，`creator`
   * 不在它的覆盖范围里（`includeCreator = false`）。
   */
  private async applyCreatorScalars(
    manager: EntityManager,
    creator: AssociationWrite | undefined,
    now: string,
  ): Promise<number> {
    if (creator === undefined || creator.id === null) {
      return 0
    }
    return await this.writeTargetScalars(manager, USER_ENTITY, creator, now)
  }

  /** 已有行分支里 `creator` 的响应节点（可能是内联对象）。 */
  private async creatorView(
    manager: EntityManager,
    creator: AssociationWrite | undefined,
  ): Promise<DeptWriteRefView | undefined> {
    if (creator === undefined) {
      return undefined
    }
    if (creator.id === null) {
      return { id: null }
    }
    if (creator.scalars.size === 0) {
      return { id: creator.id }
    }
    // 目标行刚被 `applyCreatorScalars` 写过，时间戳要按写后的值取。
    const snapshot = await this.snapshotOf(manager, USER_ENTITY, creator.id)
    if (snapshot === null) {
      return { id: creator.id }
    }
    return { id: creator.id, node: await this.userNodeOf(manager, snapshot, creator.scalars) }
  }

  /**
   * `children` → 一串子行 UPDATE。
   *
   * 三种 500 的次序是**契约**（文件头第四节）：
   * 不存在（`ExecutionException`）→ 已有别的父/孤儿（`TargetIsNotTransferable`）→
   * 漏列（`CannotDissociateTarget`）。
   *
   * 结果是：`children` 的唯一合法用法就是「把当前这批子节点原样再列一遍」——
   * 非转移性 + 禁解绑两条一起，任何真实的父子关系变更都必须走
   * `change-parent` / `move`。这也是它看起来「什么都不改」的原因。
   */
  private async applyChildren(
    manager: EntityManager,
    mainId: string,
    children: readonly string[] | undefined,
    now: string,
  ): Promise<number> {
    if (children === undefined) {
      return 0
    }
    const existing = await this.childIdsOf(manager, mainId)
    if (children.length === 0) {
      if (existing.length > 0) {
        throw new Error('部门下还有子部门，无法解绑')
      }
      return 0
    }
    const rows = await readRows<{ id: unknown; parent_id: unknown }>({
      manager,
      entity: DEPT_ENTITY,
      alias: 'd',
      columns: [
        { select: 'CAST(d.id AS TEXT)', as: 'id' },
        { select: 'CAST(d.parentId AS TEXT)', as: 'parent_id' },
      ],
      where: (qb) => qb.where('CAST(d.id AS TEXT) IN (:...childIds)', { childIds: children }),
    })
    const parentOf = new Map(rows.map((row) => [String(row.id), optionalText(row.parent_id) ?? null]))
    for (const id of children) {
      if (!parentOf.has(id)) {
        throw new Error(`子部门不存在，无法挂载: ${id}`)
      }
    }
    for (const id of children) {
      if (parentOf.get(id) !== mainId) {
        throw new Error(`子部门已属于其他部门，无法转移: ${id}`)
      }
    }
    const listed = new Set(children)
    for (const id of existing) {
      if (!listed.has(id)) {
        throw new Error(`子部门不在提交的完整集合里，无法解绑: ${id}`)
      }
    }
    let affected = 0
    for (const id of children) {
      affected += affectedOf(
        await repoOf(manager, DEPT_ENTITY).update(
          { id: bindId(id) ?? id },
          { parentId: mainId, updateTime: now },
        ),
      )
    }
    return affected
  }

  /** 某行的直接子节点 id（<b>不过滤租户</b>：Jimmer 的转移检查也不过滤）。 */
  private async childIdsOf(
    manager: EntityManager,
    mainId: string,
  ): Promise<readonly string[]> {
    const rows = await readRows<{ id: unknown }>({
      manager,
      entity: DEPT_ENTITY,
      alias: 'd',
      columns: [{ select: 'CAST(d.id AS TEXT)', as: 'id' }],
      where: (qb) => qb.where('CAST(d.parentId AS TEXT) = :mainDeptId', { mainDeptId: mainId }),
    })
    return rows.map((row) => String(row.id))
  }

  private async snapshotOf(
    manager: EntityManager,
    entity: string,
    id: string,
  ): Promise<RowSnapshot | null> {
    const isDept = entity === DEPT_ENTITY
    const alias = isDept ? 'd' : 'u'
    const rows = await readRows<{ id: unknown; create_time: unknown; update_time: unknown }>({
      manager,
      entity,
      alias,
      columns: isDept ? DEPT_SNAPSHOT_COLUMNS : USER_SNAPSHOT_COLUMNS,
      where: (qb) => qb.where(`CAST(${alias}.id AS TEXT) = :snapshotId`, { snapshotId: id }),
      page: { limit: 1 },
    })
    const row = rows[0]
    if (row === undefined) {
      return null
    }
    return snapshotOf(row)
  }

  /** 子节点列表 → 响应里的 `children`（每个元素都是部门的写视图）。 */
  private async childrenViewsOf(
    manager: EntityManager,
    children: readonly string[],
  ): Promise<readonly DeptWriteViewInput[]> {
    const views: DeptWriteViewInput[] = []
    for (const id of children) {
      const snapshot = await this.snapshotOf(manager, DEPT_ENTITY, id)
      if (snapshot === null) {
        continue
      }
      // 子行只加载了主键（+ 拦截器补的 `update_time`），所以标量集是空的。
      views.push({
        id: snapshot.id,
        createTime: snapshot.createTime,
        updateTime: snapshot.updateTime ?? snapshot.createTime,
        scalars: NO_SCALARS,
      })
    }
    return views
  }

  /** 部门内联节点（`parent` 带标量时的形状）。 */
  private async deptNodeOf(
    manager: EntityManager,
    snapshot: RowSnapshot,
    scalars: ReadonlyMap<string, unknown>,
  ): Promise<DeptWriteViewInput> {
    const status = scalars.get('status')
    const labels = status === undefined ? undefined : await this.dictLabels(manager, COMMON_STATUS_DICT)
    const statusDictText = labels?.get(String(status))
    return {
      id: snapshot.id,
      createTime: snapshot.createTime,
      updateTime: snapshot.updateTime ?? snapshot.createTime,
      scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
    }
  }

  /** 用户内联节点（`personInCharge` 带标量时的形状）。 */
  private async userNodeOf(
    manager: EntityManager,
    snapshot: RowSnapshot,
    scalars: ReadonlyMap<string, unknown>,
  ): Promise<DeptWriteViewInput> {
    const status = scalars.get('status')
    const sex = scalars.get('sex')
    const statusDictText = status === undefined
      ? undefined
      : (await this.dictLabels(manager, COMMON_STATUS_DICT)).get(String(status))
    const sexDictText = sex === undefined
      ? undefined
      : (await this.dictLabels(manager, USER_SEX_DICT)).get(String(sex))
    return {
      id: snapshot.id,
      createTime: snapshot.createTime,
      updateTime: snapshot.updateTime ?? snapshot.createTime,
      scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
      ...(sexDictText === undefined ? {} : { sexDictText }),
    }
  }

  /**
   * 写响应的组装：`modifiedEntity` 的键集只取决于「加载过哪些属性」。
   *
   * `createTime` / `updateTime` 一律**回读**而不是用写进去的那个常量：两种方言对
   * `timestamp` 的往返（PG 的 `Date` 解析、sql.js 的 TEXT）给出的文本形状略有不同，
   * 回读能保证响应与随后一次 `get` 看到的是同一串字符。
   */
  private async viewOf(
    manager: EntityManager,
    input: {
      readonly id: string
      readonly scalars: ReadonlyMap<string, unknown>
      readonly refs: {
        readonly updater: DeptWriteRefView | undefined
        readonly creator: DeptWriteRefView | undefined
        readonly parent: DeptWriteRefView | undefined
        readonly personInCharge: DeptWriteRefView | undefined
      }
      readonly children: readonly DeptWriteViewInput[] | undefined
      readonly now: string
    },
  ): Promise<Record<string, unknown>> {
    const snapshot = await this.snapshotOf(manager, DEPT_ENTITY, input.id)
    const status = input.scalars.get('status')
    const labels = status === undefined ? undefined : await this.dictLabels(manager, COMMON_STATUS_DICT)
    const statusDictText = labels?.get(String(status))
    return deptWriteViewOf({
      id: input.id,
      createTime: snapshot?.createTime ?? input.now,
      updateTime: snapshot?.updateTime ?? input.now,
      ...(input.refs.updater === undefined ? {} : { updater: input.refs.updater }),
      ...(input.refs.creator === undefined ? {} : { creator: input.refs.creator }),
      scalars: input.scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
      ...(input.refs.parent === undefined ? {} : { parent: input.refs.parent }),
      ...(input.children === undefined ? {} : { children: input.children }),
      ...(input.refs.personInCharge === undefined
        ? {}
        : { personInCharge: input.refs.personInCharge }),
    })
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
}

/**
 * `receiveText()` + `readValue` 的请求体判据（文件头第九节）。
 *
 * 与 `receiveJsonBody`（`receive<T>()`）和 `receiveTextBody`（`readTree`）都不同：
 * **不看** `Content-Type`、空体与坏 JSON 是 400、字面量 `null` 也是 400
 * （JVM 那一支是 500 `getOrElse(...) must not be null`，已记账）。
 *
 * 文案统一成 `请求体缺失、格式错误或 Content-Type 不受支持`：JVM 这里回的是
 * Jackson 的英文栈，而本仓既有纪律是把它归一成中文（`legacy-body.ts` 那四条的同一句）。
 */
export function receiveDeptWriteBody(raw: string): Readonly<Record<string, unknown>> {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 请求体 → {@link ParsedDeptBody}。
 *
 * **按 JSON 原文键序**遍历是最关键的一条（文件头第五节）：`parentId` 与 `parent`
 * 共存时「后出现的赢」，被覆盖的那个关联**完全不执行**（连目标行的标量都不写）。
 * `JSON.parse` 保序，`Object.keys` 就是原文顺序。
 */
export function parseDeptBody(
  body: Readonly<Record<string, unknown>>,
): ParsedDeptBody {
  const submitted = new Map<string, unknown>()
  const scalars = new Map<string, unknown>()
  let requestedId: string | null = null
  let parent: AssociationWrite | undefined
  let personInCharge: AssociationWrite | undefined
  let updater: AssociationWrite | undefined
  let creator: AssociationWrite | undefined
  let children: readonly string[] | undefined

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
        // 拦截器覆盖（`create` 取 now、`upsert` / `update` 保留 `original.createTime`）。
        // 这里只按 Jackson 的规则读一遍形状 —— 容器形状仍是 400。
        submitted.set(key, legacyBodyText(body, key))
        break
      }
      case 'parent':
      case 'personInCharge':
      case 'updater':
      case 'creator': {
        const writable = key === 'parent' ? REF_WRITABLE : USER_WRITABLE
        const parsed = associationOf(body, key, writable)
        submitted.set(key, parsed.id)
        if (key === 'parent') {
          parent = parsed
        } else if (key === 'personInCharge') {
          personInCharge = parsed
        } else if (key === 'updater') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'parentId':
      case 'personInChargeId':
      case 'updaterId':
      case 'creatorId': {
        // 平铺 id 视图：`long`（不是 `Long?`）的通道 —— `"null"` / `""` 是 400（`v52`）。
        // 四个键的解析规则一致，差别只在落到哪个关联上；`updaterId` 虽然被
        // `withWriteContext` 覆盖成上下文用户（写库看不见），**解析仍会发生** ——
        // 182 实测 `{"updaterId":"null"}` 是 400 而不是「忽略」。
        const id = legacyBodyLongStrict(body, key)
        const parsed: AssociationWrite | undefined = id === undefined
          ? undefined
          : { key, id, scalars: NO_SCALARS }
        submitted.set(key, id)
        if (key === 'parentId') {
          parent = parsed
        } else if (key === 'personInChargeId') {
          personInCharge = parsed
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
        submitted.set(key, children ?? null)
        break
      }
      default: {
        const kind = DEPT_SCALAR_KINDS[key]
        if (kind === undefined) {
          // 契约外的键：Jimmer 的草稿反序列化对未知属性是**忽略**（不是 400）。
          // `allScalarFields()` 之外的 `sex_dictText` 这类展示字段也走这一支。
          break
        }
        const value = scalarOf(kind, body, key)
        if (value !== undefined) {
          scalars.set(key, value)
        }
        submitted.set(key, value)
        break
      }
    }
  }
  return { requestedId, scalars, parent, personInCharge, updater, creator, children, values: submitted }
}

/**
 * `UPDATE` 阶段先把「非空列 + 显式 null」从映射里**删掉**。
 *
 * 这是 Jimmer 草稿反序列化的既成事实：非空属性收到 JSON `null` 时不会标记为已加载，
 * 于是契约校验看到的是「缺键」而不是 `NullNode`。而 UPDATE 阶段的必填判据是
 * 「键存在且值为 `null`」（`LowcodeRuntimeValidation.kt` 的 `propertyValue?.isNull == true`），
 * 折叠之后它就自然放行 —— 与实测「`update {status:null}` 是 200 且 status 不变」一致。
 *
 * 只折 `DEPT_NOT_NULL` 里的列：可空列收到 `null` 是**真的清空**，不能折。
 */
function foldUnloadedNulls(
  phase: 'CREATE' | 'UPSERT' | 'UPDATE',
  values: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, unknown> {
  if (phase !== 'UPDATE') {
    return values
  }
  const folded = new Map(values)
  for (const name of DEPT_NOT_NULL) {
    if (folded.get(name) === null) {
      folded.delete(name)
    }
  }
  return folded
}

/** 一个关联对象（`{"parent": {"id": 101, "name": "x"}}`）→ {@link AssociationWrite}。 */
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
  return { key, id, scalars }
}

/**
 * `children` / `childrenIds` → 去重后的 id 列表；显式 `null` 与缺键都回 `undefined`
 * （「不动关联」，文件头第四节最后一行）。
 */
export function childrenOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
): readonly string[] | undefined {
  const value = body[key]
  if (value === null || value === undefined) {
    return undefined
  }
  if (!Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const ids: string[] = []
  for (const element of value) {
    if (key === 'childrenIds') {
      const id = legacyBodyLong({ value: element }, 'value')
      if (id === null || id === undefined) {
        throw new Error('请求体 childrenIds 的元素读不出主键，无法构造关联实体')
      }
      ids.push(id)
      continue
    }
    if (element === null || typeof element !== 'object' || Array.isArray(element)) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const id = legacyBodyLong(element as Readonly<Record<string, unknown>>, 'id')
    if (id === null || id === undefined) {
      throw new Error('请求体 children 的元素缺少 id，无法构造关联实体')
    }
    ids.push(id)
  }
  // 去重：实测 `children: [103,103,…]`（可重复）与不重复是同一个结果 ——
  // Jimmer 把关联当作集合，两次挂同一个子节点只产生一行 UPDATE。
  return [...new Set(ids)]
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
 * `create` 的插入列：**只放请求体给过的**标量 + `tenant_id`（上下文覆盖）。
 *
 * `tenantId` 是唯一一个「没提交也会写」的标量：`withWriteContext` 会
 * `tenantIdProp.put(visitTenantId)`，于是它同时出现在写库列与响应里
 * （文件头第一节里 `updater` / `creator` 恒在是同一个机制）。
 */
function deptColumnsOf(
  scalars: ReadonlyMap<string, unknown>,
  tenantId: number | null,
): readonly (readonly [string, unknown])[] {
  const entries: (readonly [string, unknown])[] = []
  for (const [name, value] of scalars) {
    if (name === 'tenantId') {
      continue
    }
    entries.push([name, value])
  }
  if (tenantId !== null) {
    entries.push(['tenantId', String(tenantId)])
  }
  return entries
}

/** 写响应用的标量集：与 {@link deptColumnsOf} 同一份取值，只是不做 `null` 折叠。 */
function deptViewScalarsOf(
  scalars: ReadonlyMap<string, unknown>,
  tenantId: number | null,
): ReadonlyMap<string, unknown> {
  return new Map(deptColumnsOf(scalars, tenantId))
}

/**
 * `update` / `upsert`(已有行) 的 SET 列。
 *
 * 三件事必须同时成立：① 没提交的列**不进 SET**（PATCH 语义，不是整行覆盖）；
 * ② 非空列收到显式 `null` 时折成「未加载」（见 {@link DEPT_NOT_NULL}）；
 * ③ `withWriteContext(includeCreator = false)` 的三列覆盖（下表）。
 *
 * | 列 | 请求体写了什么 | 落库 |
 * | --- | --- | --- |
 * | `tenant_id` | `9999` / `null` / 不写 | 恒 `2002`（上下文租户） |
 * | `updater` | `{id:777}` / `777` / 不写 | 恒 `1`（上下文用户） |
 * | `creator` | `{id:777}` | `777`；不写则**不动** |
 * | `creator` | `null` | `NULL` |
 *
 * 依据是 Kotlin `E.withWriteContext(includeCreator)`：它把 `tenantIdProp` 与
 * `updater` 恒覆盖成「只带主键」的关联，`creator` 只在 `create` 才覆盖 ——
 * `update` / `upsert` 传的是 `includeCreator = false`，所以请求体里的 `creator`
 * 原样生效（连带改写 `system_users` 见 {@link DeptWriteService.creatorView}）。
 * 182 实测（探针 `probe-tcu.py`）：`update {"id":104}` 空体就把 `updater` 从
 * NULL 刷成 1、`data=1`；`update {"id":104,"tenantId":9999}` 的 `tenant_id`
 * 仍是 2002；`update {"id":104,"creator":{"id":777}}` 的 `creator` 是 777。
 */
function deptPatchOf(
  parsed: ParsedDeptBody,
  now: string,
  tenantId: number | null,
  userId: number | null,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { updateTime: now }
  for (const [name, value] of parsed.scalars) {
    // `tenant_id` 由上下文覆盖，请求体给的值一律丢弃（见上面的表）。
    if (name === 'tenantId') {
      continue
    }
    if (value === null && DEPT_NOT_NULL.has(name)) {
      continue
    }
    patch[name] = value
  }
  if (tenantId !== null) {
    patch.tenantId = String(tenantId)
  } else if (parsed.scalars.has('tenantId')) {
    // 没有租户上下文时 `withWriteContext` 根本不覆盖 —— 请求体给什么写什么
    // （含显式 `null`），只有这种情况下这一列才走 PATCH 语义。
    patch.tenantId = parsed.scalars.get('tenantId')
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
  if (parsed.personInCharge !== undefined) {
    patch.leaderUserId = parsed.personInCharge.id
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

/** 关联 → 外键列的写入值（`undefined` 与显式 `null` 都写 SQL NULL）。 */
function associationIdOf(association: AssociationWrite | undefined): string | null {
  return association === undefined ? null : association.id
}

/** 审计列在响应里的引用节点：上下文用户恒为「只带主键」。 */
function contextAuditRef(
  userId: number | null,
  submitted: AssociationWrite | undefined,
): DeptWriteRefView | undefined {
  if (userId !== null) {
    return { id: String(userId) }
  }
  if (submitted === undefined) {
    return undefined
  }
  return { id: submitted.id }
}

/** `create` / `upsert`(新建) 上任何非空 `children` 都是 500（文件头第四节末）。 */
function assertNoChildrenOnInsert(parsed: ParsedDeptBody): void {
  if (parsed.children !== undefined && parsed.children.length > 0) {
    throw new Error('新建部门时无法挂载已存在的子部门，目标不可转移')
  }
}

/**
 * 行快照的归一（两个时间戳按 `yyyy-MM-dd HH:mm:ss` 取值）。
 *
 * 必须走 `dateTimeText` 而不是 `optionalText`：`pg` 把 `timestamp without time zone`
 * 解析成 `Date`，`String(Date)` 是 `"Sat Nov 21 2026 21:31:41 GMT+0000 (…)"` ——
 * 那是**人读**格式，前端拿到后 `dayjs` 解析失败。sql.js 给的是文本，所以这条只在
 * PostgreSQL 上现形（182 对拍 `create.name-optional` 实测）。
 *
 * 导出只为一个回归用例：sql.js 永远给文本，`Date` 那一支在包内测不到
 * （`tests/dept-write.test.ts` 的「快照时间戳」用例）。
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
 * 与 `role-write.ts` / `dept-tree-write.ts` 同一个理由：列在两种方言上都是
 * `yyyy-MM-dd HH:mm:ss` 文本，`LocalDateTime.now()` 落库后读侧截到秒；
 * 带毫秒或 `T` 分隔符会「存进去但读出来不同」，排查时很难看出。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
