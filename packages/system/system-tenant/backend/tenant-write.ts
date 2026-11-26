/**
 * `/system/tenant` 与 `/system/tenant-package` 的写侧五端点：
 * `create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 两条 `routeKey` 在 Kotlin 侧都是**纯** `CrudController<T>`：没有
 * `TenantServiceImpl` 覆盖、没有树能力、没有 `MenuOverrides` 那种生命周期 SPI。
 * 所以这里的每一条都是平台通用实现 `PersistentCrudOperations` 的翻译，外面套
 * `MetadataValidatedCrudMutationImpl` 的 `MODEL:tenant` / `MODEL:tenantPackage`
 * 契约校验 —— 与 `post-write.ts` 同构，但**多一层**：租户实体有两个可写关联
 * （`contactUser` → `system_users`、`tenantPackage` → `system_tenant_package`），
 * 而这两个目标行自己又带四个关联（`depts` / `currentArea` / `roles` / `posts`）
 * 与四个集合写通道 —— 一次 `update` 可能改到六张表。
 *
 * ## 一、响应是 `modifiedEntity`，不是回读整行
 *
 * 键集与键序的逐格实测表在 `tenant-write-view.ts` 的文件头。三条最容易写错的：
 *
 * 1. **只出现提交过的列**。`upsert {"id":121,"name":"x","status":0}` 的响应里没有
 *    `accountCount` / `websites`（库里明明有值，实测 `p45`）。
 * 2. **`updater` / `creator` 与 `updaterId` / `creatorId` 同时出现**，值是裸 id
 *    字符串；读侧（`get`）根本没有这四个键。
 * 3. **`contactUser` / `contactUserId` 只在提交过该关联时出现**，与读侧
 *    「恒在（值可为 `null`）」相反。
 *
 * ## 二、`upsert` 一律按 CREATE 阶段校验
 *
 * 实测 `POST /system/tenant/upsert {"id":121}` → `400 字段 name 不能为空`；
 * `{}` → `400 字段 name 不能为空；字段 status 不能为空`（`p50`/`p81`/`pb12`）。
 * 也就是说「只改状态」的租户 upsert 在 JVM 上根本不成立。按直觉写成「有 id 就按
 * UPDATE 校验」会把这两条 400 变成 200 + 真改库。
 *
 * ## 三、`update` 的 `data` 是四段之和（`pb24` 全 25 格 + `pc22`~`pc29` 逐条对拍）
 *
 * ```
 * data = 主行 affected(0|1)
 *      + Σ 单值关联「被写了」(0|1)          // 只给 id 是 0，给了任何可数键是 1
 *      + Σ 集合关联 distinct(新增) + distinct(删除)
 *      + Σ 有可数键的元素个数（同一元素多个键只算 1，同名 id 只算 1；递归到元素自己的关联）
 * ```
 *
 * 三条陷阱，逐条有实测：
 *
 * - **集合的「新增」按 distinct 计**：`roles:[{id:9},{id:9}]` 与 `roles:[{id:9}]`
 *   同为 `+1`（`pc23-2`）。旧交接里「按原始个数计插入」是错的。
 * - **元素是否计数看「有没有可数键」，不看值变没变**：`roles:[{id:2,name:"ROLE2"}]`
 *   提交的是原值仍 `+1`（`pc26`F）；`roles:[{id:2,zzz:1}]` 未知键不算（`pc26`M）。
 * - **`createTime` / `updateTime` / `updater` / 关联都算可数键**，即使它们写不进列
 *   （`pc26`G/H、`pc28`b/c/e）。
 *
 * 单值关联那一项**不是 SQL 的 affected**：目标行不存在时 Jimmer 会 INSERT 并照样
 * 计 1（`pc2`A），而目标行存在时也是 1。判据就是「这次提交有没有内容可写」。
 *
 * ## 四、关联目标行是 **upsert** 语义，不是 UPDATE
 *
 * | 提交 | 目标行 |
 * | --- | --- |
 * | 只给 `{id}` | **完全不碰**（`pc21`A/B：`update_time` 不刷新） |
 * | 给了任一可写标量 + 目标不存在 | **INSERT**（`pc10`A：`system_users` 真插入） |
 * | 给了任一可写标量 + 目标存在 | UPDATE（`update_time` 刷新） |
 * | 给了标量但 NOT NULL 列没给全 + 目标不存在 | **500**（PG 的 NOT NULL 违例，`pc36`D） |
 *
 * INSERT 分支里 `updater` / `creator` **只认内联提交的 id-only 值**，不写上下文
 * 用户，也不写上下文租户（`pc10`A：新行 `updater`/`creator`/`tenant_id` 全 NULL；
 * `pc36`A 的角色元素同理）。这与主行的 `withWriteContext` 相反，不要统一。
 *
 * ## 五、`create` 与 `upsert` 在顶层审计列上相反
 *
 * | 提交 | `create` | `upsert` |
 * | --- | --- | --- |
 * | `creatorId: 42` | **忽略**（上下文用户赢，`pc6`D → 1） | 写 42（`pc16`A/B） |
 * | `creator: {id:2,nickname:"X"}` | **完全不动** user2（`pc13`C） | **真的改** user2（`pc7`B） |
 * | `creator: {id:3}`（`update`） | — | 写 3 且不动 user3（关联值写进 `creator` 列，`pc15`C） |
 * | `updater: {id:1,nickname:"X"}` | 不动 user1 | 不动 user1（`pc13`D） |
 *
 * 差异来自 `withWriteContext(includeCreator = create)`：`create` 把 `creator`
 * 折成上下文用户；`upsert` / `update` 传 `false`，请求体里的值原样生效，连带目标行。
 * 而 `updater` 永远被上下文覆盖 —— 所以它的内联标量从不落库（`pc3`D）。
 *
 * ## 六、删除：租户随便删，套餐必须查引用
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | `tenant/delete?id=2002`（`system_users.tenant_id` 指向它） | `200 data=true`，用户行保留（`pc32`S） |
 * | `tenant-package/delete?id=111`（`system_tenant.package_id` 指向它） | **500 `CannotDissociateTarget`**，一行不删（`pc32`T） |
 * | `delete-list` 混合「被引用 + 孤儿」 | 500，整批回滚（`pc13`G） |
 * | `delete?id=0` / `-1` / 不存在 | `200 data=false` |
 * | `delete-list` 全不存在 | `200 data=false` |
 * | 缺 `id` / `?id=` / `?id=abc` | `400 请求参数 id 不能为空` / `格式错误` |
 *
 * 所以只有套餐侧要查 `system_tenant.package_id IN (...)`。租户侧不查：
 * `system_users.tenant_id` 与 `system_tenant.contact_user_id` 都是
 * `ForeignKeyType.FAKE`，Jimmer 不会为它们做解绑检查。
 *
 * ## 七、`expireTime` 是 `LocalDateTime?`，数字是 400
 *
 * 判据全在 `legacyBodyDateTime`（`system-api/backend/legacy-body.ts`）。
 * **不要**在这里重判：`"2099-01-01 00:00"`（空格省秒）是 400，而
 * `"2099-01-01T00:00"` 是 200（`pb19`/`pb29`），两条差一个字符。
 * 同理 `entryDate` 是 `LocalDate`（只认 `yyyy-MM-dd`，数字当 epoch 毫秒）、
 * `loginDate` 是 `LocalDateTime`（`""` 是 400），各走各的函数。
 *
 * ## 八、页面实际提交的形状（决定哪几条最常走）
 *
 * `TenantForm.vue` 提交的是 `packageId` / `contactName` / `accountCount` /
 * `expireTime` / `website` / `username` / `password` —— 其中 `packageId` 与
 * `website` / `username` / `password` **不在**契约属性里（契约是
 * `tenantPackageId` / `websites` / 关联内联的用户字段），所以它们在 JVM 上被
 * 静默忽略。这里照抄（未知键忽略），不改前端契约 —— 那是页面的活，判据是
 * 「同一请求两端同结果」。
 */
import { javaHashSetOrder, longSetLiteralOf } from '@zjarlin/entity-model/backend'
import {
  platformError,
  userIdOf,
  type HttpContext,
} from '@zjarlin/platform-http/shared'
import { GRM_DB, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { saveModelOnSession } from '@zjarlin/grm-db/backend'
import {
  LEGACY_BODY_SHAPE_ERROR,
  LowcodeContractResolver,
  currentTimestamp,
  dateTimeText,
  grmContractSource,
  legacyBodyBool,
  legacyBodyDateTime,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLocalDate,
  legacyBodyLong,
  legacyBodyLongArray,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyBodyTextArray,
  legacyIdGenerator,
  receiveCrudWriteBody,
  validateModelValues,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
} from '@zjarlin/system-api/backend'
import { commonStatusLabels, dictionaryPortIn, userSexLabels } from './tenant-dictionary.ts'
import {
  DEPT_ELEMENT_SCALARS,
  MENU_ELEMENT_SCALARS,
  PACKAGE_WRITE_SCALARS,
  POST_ELEMENT_SCALARS,
  ROLE_WRITE_SCALARS,
  TENANT_WRITE_SCALARS,
  USER_WRITE_SCALARS,
  tenantNodeViewOf,
  tenantUserWriteViewOf,
  tenantWriteViewOf,
  packageWriteViewOf,
  type TenantUserAssociationView,
  type TenantWriteRefView,
} from './tenant-write-view.ts'

/**
 * `MODEL:tenant` / `MODEL:tenantPackage` 的契约键。
 *
 * 两个 `contractKey` 里的 `modelCode` 与 Kotlin `@LowcodeModel(code = …)` 一致；
 * `requireModel` 读不到行时抛 500（契约缺失是部署事故，不是业务错误）。
 */
const TENANT_MODEL_CODE = 'tenant'
const PACKAGE_MODEL_CODE = 'tenantPackage'

/**
 * 本模块需要的连接表面。
 *
 * 与读侧的 {@link TenantDbConnection}（只有 `queries`）分开：写侧要开事务、要按
 * 模型名取模型、要往建不出模型的复合主键边表插 / 删 / 读。名单是**枚举**的 ——
 * `Db` 上多一个入口时这里不会自动获得它（`writes()` / `useDriver()` 那类刀不该
 * 出现在业务里）。
 *
 * `connection()` 只为 `saveModelOnSession()` 而收：它要从连接取命名策略与占位符
 * 风格（见 `@zjarlin/grm-db` 的 `save/one.ts` 里的 `executorOfSession()`）。
 */
export type TenantWriteDbConnection = Pick<
  Db,
  | 'queries'
  | 'queriesIn'
  | 'modelNamed'
  | 'connection'
  | 'transaction'
  | 'deletesIn'
  | 'insertsIn'
  | 'selectsIn'
>

/** 模型名（`EntityDefinition.name` / `db.modelNamed()` 的口径，不是表名）。 */
const TENANT_ENTITY = 'SystemTenant'
const PACKAGE_ENTITY = 'SystemTenantPackage'
const USER_ENTITY = 'SystemUser'
const ROLE_ENTITY = 'SystemRole'
const DEPT_ENTITY = 'SystemDept'
const POST_ENTITY = 'Post'
const MENU_ENTITY = 'SystemMenu'
const USER_ROLE_ENTITY = 'SystemUserRole'
const USER_DEPT_ENTITY = 'SystemUserDept'
const USER_POST_ENTITY = 'SystemUserPost'
const ROLE_MENU_ENTITY = 'RoleMenuMapping'

/**
 * 落库列里 **NOT NULL** 的那几个标量。
 *
 * 依据是 DDL（`V20260926_110007__system_tenant_baseline.sql` 与同批 SQLite 基线），
 * 不是契约的 `required` —— 契约里没有 `nullable` 字段，「显式 `null` 折成未加载」
 * 这条 Jimmer 行为只能由写库层提供。
 */
const TENANT_NOT_NULL: ReadonlySet<string> = new Set(['name', 'status'])
const PACKAGE_NOT_NULL: ReadonlySet<string> = new Set(['name', 'status'])
const USER_NOT_NULL: ReadonlySet<string> = new Set(['status', 'userType', 'username'])
const ROLE_NOT_NULL: ReadonlySet<string> = new Set(['code', 'status'])
const DEPT_NOT_NULL: ReadonlySet<string> = new Set(['leafFlag', 'status'])
const POST_NOT_NULL: ReadonlySet<string> = new Set(['code', 'status'])
const MENU_NOT_NULL: ReadonlySet<string> = new Set(['name', 'sort', 'status', 'type'])

/**
 * 一个标量列的 Jackson 读取通道。
 *
 * 值的判定**不在这里做**：每一条都对应 `system-api/backend/legacy-body.ts` 里的
 * 一个函数（`legacyBodyText` / `legacyBodyInt` / …），它们的注释里逐条记着 182
 * 实测的 Jackson 行为（`1.9` 截断成 `1`、`"7"` 收、`{"sort":true}` 是 400、
 * `"null"` 字面量在数值列等于没提交）。自己再写一遍就是第二份会分叉的判据。
 */
type ScalarKind =
  | 'text' | 'int' | 'long' | 'bool' | 'datetime' | 'date'
  /** `@Serialized List<Long>`（`menuIds` / `roleIds` / `dataScopeDeptIds`）。 */
  | 'longArray'
  /** `@Serialized List<String>`（`websites`）。 */
  | 'textArray'
  /** `@Serialized Set<Long>`（`SystemRole.dataScopeDeptIds`）：落库序走 `HashSet`。 */
  | 'longSet'

/** 一个可被连带改写的列。 */
interface WritableColumn {
  /** 模型属性名（驼峰）：`saveModel()` 的写入键就是它，列名由命名策略给。 */
  readonly property: string
  readonly kind: ScalarKind
}

/** 一次关联写入的目标实体种类。 */
type TargetKind = 'user' | 'package' | 'role' | 'dept' | 'post' | 'menu'

/** 集合关联名（`depts` / `roles` / `posts` / `menus` / `children`）。 */
type CollectionName = 'depts' | 'roles' | 'posts' | 'menus' | 'children'

/** 一种目标实体的写库知识。 */
interface TargetProfile {
  readonly entity: string
  readonly writable: readonly WritableColumn[]
  readonly notNull: ReadonlySet<string>
  /** 响应里的标量序（实体属性声明序，去掉 `id` 与两个时间）。 */
  readonly scalarOrder: readonly string[]
  /** 该实体的集合关联（关联名 → 边表实体 + 边表的两列）；`children` 没有边表。 */
  readonly collections: Readonly<Partial<Record<CollectionName, CollectionEdge>>>
}

/** 集合关联的边表。 */
interface CollectionEdge {
  readonly entity: string
  /** 边表里指向「当前行」的列（`user_id` / `role_id`）。 */
  readonly owner: string
  /** 边表里指向「元素」的列（`role_id` / `dept_id` / `post_id` / `menu_id`）。 */
  readonly target: string
}

/** 六个目标实体 → 写库知识。列集合逐条来自 182 实测（见文件内各表的注释）。 */
const TARGETS: Readonly<Record<TargetKind, TargetProfile>> = {
  user: {
    entity: USER_ENTITY,
    // 20 个业务标量全可写，**含 `password`**：实测 `pc17-G` 提交
    // `contactUser:{id:2,password:"PW"}` 真的落库。与部门侧「关联内 `password`
    // 被 Jimmer 拦掉」的结论相反（那边是 `MODEL:systemDept` 的 `excludePaths`
    // 命中了 `personInCharge.password`，是读侧配置，不是写侧能力）。
    writable: [
      col('avatar', 'text'), col('detailAddress', 'text'), col('email', 'text'),
      col('entryDate', 'date'), col('idCard', 'text'), col('loginDate', 'datetime'),
      col('loginIp', 'text'), col('mobile', 'text'), col('nation', 'text'),
      col('nativePlace', 'text'), col('nickname', 'text'), col('password', 'text'),
      col('realname', 'text'), col('remark', 'text'), col('sex', 'text'),
      col('status', 'int'), col('tenantId', 'long'), col('userType', 'int'),
      col('username', 'text'), col('workNo', 'text'),
    ],
    notNull: USER_NOT_NULL,
    scalarOrder: USER_WRITE_SCALARS,
    collections: {
      depts: { entity: USER_DEPT_ENTITY, owner: 'userId', target: 'deptId' },
      roles: { entity: USER_ROLE_ENTITY, owner: 'userId', target: 'roleId' },
      posts: { entity: USER_POST_ENTITY, owner: 'userId', target: 'postId' },
    },
  },
  package: {
    entity: PACKAGE_ENTITY,
    writable: [
      col('name', 'text'), col('remark', 'text'), col('status', 'int'), col('menuIds', 'longArray'),
    ],
    notNull: PACKAGE_NOT_NULL,
    scalarOrder: PACKAGE_WRITE_SCALARS,
    collections: {},
  },
  role: {
    entity: ROLE_ENTITY,
    writable: [
      col('name', 'text'), col('code', 'text'), col('status', 'int'), col('sort', 'int'),
      col('remark', 'text'), col('type', 'int'), col('dataScope', 'int'),
      col('dataScopeDeptIds', 'longSet'), col('tenantId', 'long'),
    ],
    notNull: ROLE_NOT_NULL,
    scalarOrder: ROLE_WRITE_SCALARS,
    collections: {
      menus: { entity: ROLE_MENU_ENTITY, owner: 'roleId', target: 'menuId' },
    },
  },
  dept: {
    entity: DEPT_ENTITY,
    writable: [
      col('name', 'text'), col('leafFlag', 'bool'), col('status', 'int'), col('sort', 'int'),
      col('phone', 'text'), col('email', 'text'), col('tenantId', 'long'),
    ],
    notNull: DEPT_NOT_NULL,
    scalarOrder: DEPT_ELEMENT_SCALARS,
    // `parent` / `personInCharge` 是**单值**关联，落在 `parent_id` / `leader_user_id`
    // 两列上；`children` 是 `@OneToMany(mappedBy = "parent")`，没有边表。
    collections: {},
  },
  post: {
    entity: POST_ENTITY,
    writable: [
      col('name', 'text'), col('code', 'text'), col('status', 'int'), col('sort', 'int'),
      col('remark', 'text'),
    ],
    notNull: POST_NOT_NULL,
    scalarOrder: POST_ELEMENT_SCALARS,
    collections: {},
  },
  menu: {
    entity: MENU_ENTITY,
    writable: [
      col('alwaysShow', 'bool'), col('component', 'text'), col('componentName', 'text'),
      col('icon', 'text'), col('keepAlive', 'bool'), col('name', 'text'), col('path', 'text'),
      col('permission', 'text'), col('sort', 'int'), col('status', 'int'), col('type', 'int'),
      col('visible', 'bool'),
    ],
    notNull: MENU_NOT_NULL,
    scalarOrder: MENU_ELEMENT_SCALARS,
    collections: {},
  },
}

/**
 * `system_area` 的写知识：**一个可写列都没有**。
 *
 * `currentArea` 指向的实体不在本包的 `SYSTEM_ENTITIES` 里（没有读视图、没有写视图），
 * 平台对它的语义就是「只把 id 写进 `current_area_id` 列」。JVM 上带标量时是 500
 * （`pc27`G/H：`system_area` 缺 `create_time` 列，既有环境的建表缺陷），TS 侧不复刻。
 */
const AREA_PROFILE: TargetProfile = {
  entity: 'Area',
  writable: [],
  notNull: new Set(),
  scalarOrder: [],
  collections: {},
}

function col(property: string, kind: ScalarKind): WritableColumn {
  return { property, kind }
}

/** 内联对象里的两个审计关联（`updater` / `creator` 与它们的平铺 id 形态）。 */
interface AuditWrites {
  readonly updater?: AssociationWrite | undefined
  readonly creator?: AssociationWrite | undefined
}

/**
 * 一次「已提交的关联」。
 *
 * 三态由 `undefined` 与 `id` 组合表达：
 * - `undefined`：没提交，这一列/关联**完全不动**；
 * - `id === null`：显式清空（写 SQL NULL）；
 * - `id !== null`：指向目标行；`scalars` / `nested` 非空时按 §四 的 upsert 语义写。
 */
interface AssociationWrite {
  /** 提交时用的原始键名（`contactUser` / `contactUserId`…），只用于诊断文案。 */
  readonly key: string
  readonly id: string | null
  readonly scalars: ReadonlyMap<string, unknown>
  /** 目标行那一侧还提交了哪些关联（只有 `contactUser` / `creator` 这类会带）。 */
  readonly nested?: UserNestedWrites | ElementNestedWrites | undefined
  /**
   * 目标行**自己的** `updater` / `creator`（`BaseAudit` 的两个 `@ManyToOne`）。
   *
   * 与主行相反：这里的值**真的落库**（`pc94`E：`roles:[{id:2,updater:{id:9}}]`
   * 让 `system_role.updater` 变成 9），且带标量时目标用户行也被改写并计 1
   * （`pc86`A：`data=4`、user9 的 `nickname` 真的变）。主行的 `updater` 则被
   * 上下文覆盖、内联标量从不落库（`pc76`A：`data=1`）。
   */
  readonly audit?: AuditWrites | undefined
  /** **有可识别内容**（决定目标行是否被写、以及 `data` 是否 +1）。 */
  readonly counted: boolean
  /**
   * 关联值写进「主行外键列」还是「目标行的关联列」。
   *
   * `top`：顶层 `contactUser` / `tenantPackage` / `updater` / `creator`；
   * `column`：`depts[].parent` / `personInCharge` 与 `contactUser.currentArea`
   * 这种——它们最终落到**目标行的某列**上，不是主行。
   */
  readonly position: 'top' | 'column'
}

/** 用户行内联对象里的三个集合 + 一个单值关联。 */
interface UserNestedWrites {
  readonly depts?: readonly ElementWrite[] | undefined
  readonly roles?: readonly ElementWrite[] | undefined
  readonly posts?: readonly ElementWrite[] | undefined
  readonly currentArea?: AssociationWrite | undefined
}

/** 一个集合元素：id + 提交过的可写标量 + 元素自己的关联 + 它自己的审计人。 */
interface ElementWrite {
  readonly id: string
  readonly scalars: ReadonlyMap<string, unknown>
  readonly nested?: ElementNestedWrites | undefined
  /**
   * 元素自己的 `updater` / `creator`。
   *
   * `roles:[{id:2,updater:{id:9}}]` 在 JVM 上真的写 `system_role.updater = 9`
   * （`pc75`A），带标量时连 user9 一起改并让 `data` 多 1（`pc86`A）。
   */
  readonly audit?: AuditWrites | undefined
  readonly counted: boolean
}

/** 元素自己的关联（角色有 `menus`，部门有 `parent` / `personInCharge` / `children`）。 */
interface ElementNestedWrites {
  readonly menus?: readonly ElementWrite[] | undefined
  readonly parent?: AssociationWrite | undefined
  readonly personInCharge?: AssociationWrite | undefined
  readonly children?: readonly ElementWrite[] | undefined
}

/** 解析后的租户写请求体。 */
export interface ParsedTenantBody {
  readonly id: string | null
  /** 契约可写的标量（值已按 Jackson 规则读好，已是落库形状）。 */
  readonly scalars: ReadonlyMap<string, unknown>
  readonly contactUser: AssociationWrite | undefined
  readonly tenantPackage: AssociationWrite | undefined
  readonly updater: AssociationWrite | undefined
  readonly creator: AssociationWrite | undefined
  /** 交给 `validateModelValues` 的映射（键是契约属性名，值是响应的形状）。 */
  readonly values: ReadonlyMap<string, unknown>
}

/** 解析后的套餐写请求体。 */
export interface ParsedPackageBody {
  readonly id: string | null
  readonly scalars: ReadonlyMap<string, unknown>
  readonly updater: AssociationWrite | undefined
  readonly creator: AssociationWrite | undefined
  readonly values: ReadonlyMap<string, unknown>
}

/** 一行的时间戳快照。 */
interface RowSnapshot {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string | null
}

/** 一次顶层关联写入的结果。 */
interface RefOutcome {
  /** 落到主行外键列上的值（`null` = SQL NULL；`undefined` = 没提交）。 */
  readonly id: string | null | undefined
  /** 响应里那一格；`undefined` = 键缺失。 */
  readonly view: TenantWriteRefView | undefined
  /** 这一棵子树（目标行 + 它自己的关联 + 边表增删）一共写了多少行。 */
  readonly rows: number
}

/**
 * 每张表在 `queries()` 里的投影属性。
 *
 * 都是三个：`id` 与两个时间戳 —— 写侧回读快照（「这行存在吗 / 它原来什么时候建的」）
 * 与响应装配只需要这三列。`id` 不手写 `CAST`：描述符把它声明成 `bigint`，
 * 读端口自动投影成精确文本（见 `grm-db/backend/text.ts`）。
 */
const SNAPSHOT_PROPERTIES: readonly string[] = ['id', 'createTime', 'updateTime']

/**
 * `/system/tenant` 的写侧。
 *
 * 五条端点共用一份解析与一份视图；`create` / `upsert` / `update` 的差别集中在
 * 「主行是 INSERT 还是 PATCH」「`creator` 认不认请求体」两处（§五）——
 * 所以写库只有 `writeTenantRow` 一条路径，三个端点各传一个 `mode`。
 */
@Single()
export class TenantWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: TenantWriteDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」（与 `PostWriteService` 同一条）。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /system/tenant/create`。 */
  async create(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parseTenantBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(TENANT_MODEL_CODE)
    validate('CREATE', contract, parsed.values, TENANT_NOT_NULL)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const id = parsed.id ?? legacyIdGenerator.next()
      const existing = await snapshotOf(this.db, session, TENANT_ENTITY, id)
      if (existing !== null) {
        // 主键已存在：Jimmer 抛 `SaveException$NotUnique`（`pc55`H）。
        throw new Error(`租户主键已存在，无法创建: ${id}`)
      }
      const written = await this.writeTenantRow(session, {
        mode: 'insert',
        id,
        createTime: now,
        now,
        userId,
        includeCreator: true,
        parsed,
      })
      return await this.tenantViewOf(session, {
        id,
        createTime: now,
        updateTime: now,
        userId,
        // `create` 恒有 `creator`（`includeCreator = true`）。
        creator: userId === null ? undefined : { id: userId },
        scalars: parsed.scalars,
        contactUser: written.contactUser.view,
        tenantPackage: written.tenantPackage.view,
      })
    })
  }

  /**
   * `POST /system/tenant/upsert`：有 `id` 且行存在 → PATCH，否则 INSERT。
   * 两条分支都按 **CREATE 阶段**校验（§二）。
   */
  async upsert(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parseTenantBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(TENANT_MODEL_CODE)
    validate('UPSERT', contract, parsed.values, TENANT_NOT_NULL)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null
        ? null
        : await snapshotOf(this.db, session, TENANT_ENTITY, parsed.id)
      if (existing === null) {
        const id = parsed.id ?? legacyIdGenerator.next()
        const written = await this.writeTenantRow(session, {
          mode: 'insert',
          id,
          createTime: now,
          now,
          userId,
          includeCreator: false,
          parsed,
        })
        return await this.tenantViewOf(session, {
          id,
          createTime: now,
          updateTime: now,
          userId,
          // `upsert` 的 `includeCreator = false`：提交过才有 `creator`（§五）。
          creator: written.creatorView,
          scalars: parsed.scalars,
          contactUser: written.contactUser.view,
          tenantPackage: written.tenantPackage.view,
        })
      }
      const written = await this.writeTenantRow(session, {
        mode: 'patch',
        id: existing.id,
        createTime: existing.createTime,
        now,
        userId,
        includeCreator: false,
        parsed,
      })
      return await this.tenantViewOf(session, {
        id: existing.id,
        createTime: existing.createTime,
        updateTime: now,
        userId,
        creator: written.creatorView,
        scalars: parsed.scalars,
        contactUser: written.contactUser.view,
        tenantPackage: written.tenantPackage.view,
      })
    })
  }

  /**
   * `PUT /system/tenant/update`：返回**受影响行数**（§三的四段之和）。
   *
   * 缺 `id` / `id:null` / `id:""` 在 JVM 上是 500 `NeitherIdNorKey`（`pc10`C~E）；
   * 这里回一句中文 500 —— 与部门、岗位同一处置，台账已记账。
   */
  async update(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const parsed = parseTenantBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(TENANT_MODEL_CODE)
    validate('UPDATE', contract, parsed.values, TENANT_NOT_NULL)
    if (parsed.id === null) {
      throw new Error('更新租户时缺少主键，无法执行 UPDATE_ONLY')
    }
    const tenantId = parsed.id
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const written = await this.writeTenantRow(session, {
        mode: 'patch',
        id: tenantId,
        createTime: null,
        now,
        userId,
        includeCreator: false,
        parsed,
      })
      return written.tally
    })
  }

  /** `DELETE /system/tenant/delete?id=`：不存在回 `false`（不是 403、不是 404）。 */
  async delete(id: string): Promise<boolean> {
    return await this.db.transaction(async (session) => deleteTenants(this.db, session, [id]))
  }

  /** `DELETE /system/tenant/delete-list?ids=`：整批原子，且不要求全存在。 */
  async deleteList(ids: readonly string[]): Promise<boolean> {
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(async (session) => deleteTenants(this.db, session, distinct))
  }

  /**
   * 一次写：主行 + 两个单值关联 + 关联目标行里的四个集合，返回 `data` 与响应素材。
   *
   * 次序**是契约**：关联目标行先写（主行的外键要用它的 id），再写主行。
   * 唯一的例外是 `patch` 且主行不存在 —— 那种情况下 Jimmer 照样写关联目标行
   * （`pc47`A/B/C/D：主行不存在但用户行/套餐行被改），所以这里也不提前 return。
   *
   * `data` = 主行 affected + 每个顶层关联子树的「被写行数」。子树的计数是
   * {@link writeAssociation} 递归出来的：目标行 0/1、它自己的单值关联目标行 0/1、
   * 每个集合的边表增删。等价于「这条 `update` 一共改了多少行」。
   */
  private async writeTenantRow(
    session: OrmSession,
    input: {
      readonly mode: 'insert' | 'patch'
      readonly id: string
      readonly createTime: string | null
      readonly now: string
      readonly userId: string | null
      /**
       * `withWriteContext(includeCreator = create)` 的那一位（§五）。
       *
       * `true` 只在 `create` 上：`creator` 被上下文用户覆盖，请求体里的
       * `creator` / `creatorId` 一格都不写（`pc63`F/L、`pc80`4/5）。
       * `false`（`upsert` 与 `update`）：请求体里的 `creator` 原样生效，
       * 连带目标用户行（`pc63`K、`pca`C、`pc80`6）。
       */
      readonly includeCreator: boolean
      readonly parsed: ParsedTenantBody
    },
  ): Promise<{
    readonly tally: number
    readonly creatorView: TenantWriteRefView | undefined
    readonly contactUser: RefOutcome
    readonly tenantPackage: RefOutcome
  }> {
    const { parsed } = input
    const contactUser = await applyRef(this.db, session, 'user', parsed.contactUser, input.now)
    const tenantPackage = await applyRef(this.db, session, 'package', parsed.tenantPackage, input.now)
    // `creator` 在 `upsert` / `update` 上是**真的关联写**（探针 `pca`C：`update
    // creator:{id:9,nickname:"CC"}` 把 user9 的 nickname 改成 CC 且 `data=2`；
    // `pc80`6：`creator:{id:9}` 只给 id 时 user9 不动、只多主行那 1 格）。
    // `create` 例外：上下文用户直接覆盖，请求体里的 `creator` 一格都不写
    // （`pc80`4：提交 `creator:{id:9,nickname:"CC"}`，user9 仍是 N9）。
    const creatorRows = !input.includeCreator && parsed.creator !== undefined
      && parsed.creator.id !== null
      ? await writeAssociation(this.db, session, 'user', parsed.creator, input.now)
      : 0
    const creatorView = await creatorViewOf(
      this.db,
      session,
      parsed.creator,
      input.includeCreator,
      input.userId,
    )

    const patch: Record<string, unknown> = { updateTime: input.now }
    if (input.mode === 'insert') {
      patch.createTime = input.createTime ?? input.now
      // `create` / `upsert`(新建) 的 `updater` 恒为上下文用户（没有上下文时写 NULL）。
      patch.updater = input.userId
    } else if (input.userId !== null) {
      patch.updater = input.userId
    }
    for (const name of TENANT_WRITE_SCALARS) {
      if (!parsed.scalars.has(name)) {
        continue
      }
      const value = parsed.scalars.get(name)
      if (value === null && TENANT_NOT_NULL.has(name)) {
        // NOT NULL 列给 `null` = 「不动这一列」（`pc5`F：`name:null` 回 200 且列不变）。
        continue
      }
      patch[name] = value
    }
    // `creator`：`create` 恒为上下文用户；`upsert` / `update` 认请求体（§五）。
    if (input.includeCreator) {
      patch.creator = input.userId
    } else if (parsed.creator !== undefined) {
      patch.creator = parsed.creator.id
    }
    if (contactUser.id !== undefined) {
      patch.contactUserId = contactUser.id
    }
    if (tenantPackage.id !== undefined) {
      patch.packageId = tenantPackage.id
    }

    // `insert` 走真 INSERT：`UPDATE` 对不存在的行回 0 行，`data` 会变成 0 而不是 1
    // （`pc63`E/F 实测 `create` / `upsert`(新建) 的 `data` 是对象，主行那 1 格恒在）。
    //
    // `patch` 用 `root: 'UPDATE'` 而不是 `UPSERT`：`upsert` 端点自己已经查过一次
    // 「行存在吗」，这里再让 `save` 查一次就是第三次往返，而且分支判据会变成
    // 两份（一份在端点、一份在 `save`）。`UPDATE` 对不存在的行回
    // `affected.$total = 0`，正是 `pc47` 那批「主行不存在但关联被改」的 `data = 0`。
    const affected = input.mode === 'insert'
      ? await insertTenantRow(this.db, session, input.id, patch)
      : (await saveModelOnSession(this.db, session)(
        this.db.modelNamed(TENANT_ENTITY),
        { id: input.id, ...patch },
        { root: 'UPDATE' },
      )).affected.$total
    return {
      tally: affected + contactUser.rows + tenantPackage.rows + creatorRows,
      creatorView,
      contactUser,
      tenantPackage,
    }
  }

  /** 顶层写响应的组装。 */
  private async tenantViewOf(
    session: OrmSession,
    input: {
      readonly id: string
      readonly createTime: string
      readonly updateTime: string
      readonly userId: string | null
      readonly creator: TenantWriteRefView | undefined
      readonly scalars: ReadonlyMap<string, unknown>
      readonly contactUser: TenantWriteRefView | undefined
      readonly tenantPackage: TenantWriteRefView | undefined
    },
  ): Promise<Record<string, unknown>> {
    const labels = await commonStatusLabels(dictionaryPortIn(this.db, session))
    const status = input.scalars.get('status')
    const statusDictText = status === undefined ? undefined : labels.get(String(status))
    return tenantWriteViewOf({
      id: input.id,
      createTime: input.createTime,
      updateTime: input.updateTime,
      ...(input.userId === null ? {} : { updater: { id: input.userId } }),
      ...(input.creator === undefined ? {} : { creator: input.creator }),
      scalars: input.scalars,
      ...(input.contactUser === undefined ? {} : { contactUser: input.contactUser }),
      ...(input.tenantPackage === undefined ? {} : { tenantPackage: input.tenantPackage }),
      ...(statusDictText === undefined ? {} : { statusDictText }),
    })
  }
}

/**
 * `/system/tenant-package` 的写侧。
 *
 * 与租户同构，两处差别是实测出来的：
 *
 * 1. **没有可写关联**（`MODEL:tenantPackage` 的 `fetchPaths` 是空数组），所以
 *    `data` 只有「主行 affected」一段。
 * 2. **`delete` 必须先查引用**：`system_tenant.package_id` 指着它时 Jimmer 抛
 *    `CannotDissociateTarget`（§六），而租户侧不用查。
 */
@Single()
export class TenantPackageWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: TenantWriteDbConnection,
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /system/tenant-package/create`。 */
  async create(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parsePackageBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(PACKAGE_MODEL_CODE)
    validate('CREATE', contract, parsed.values, PACKAGE_NOT_NULL)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const id = parsed.id ?? legacyIdGenerator.next()
      const existing = await snapshotOf(this.db, session, PACKAGE_ENTITY, id)
      if (existing !== null) {
        throw new Error(`租户套餐主键已存在，无法创建: ${id}`)
      }
      // `create` 的 `creatorId` 被上下文覆盖（`pc63`L：提交 42 落库仍是 1）。
      await saveModelOnSession(this.db, session)(
        this.db.modelNamed(PACKAGE_ENTITY),
        packageValuesOf(parsed, id, now, userId, userId),
        { root: 'INSERT' },
      )
      return await this.packageViewOf(session, {
        id,
        createTime: now,
        updateTime: now,
        userId,
        creator: userId === null ? undefined : { id: userId },
        scalars: parsed.scalars,
      })
    })
  }

  /** `POST /system/tenant-package/upsert`：与岗位同一条判据，两条分支都按 CREATE 校验。 */
  async upsert(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const parsed = parsePackageBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(PACKAGE_MODEL_CODE)
    validate('UPSERT', contract, parsed.values, PACKAGE_NOT_NULL)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null
        ? null
        : await snapshotOf(this.db, session, PACKAGE_ENTITY, parsed.id)
      if (existing === null) {
        const id = parsed.id ?? legacyIdGenerator.next()
        const creator = parsed.creator?.id ?? null
        await saveModelOnSession(this.db, session)(
          this.db.modelNamed(PACKAGE_ENTITY),
          packageValuesOf(parsed, id, now, userId, creator),
          { root: 'INSERT' },
        )
        return await this.packageViewOf(session, {
          id,
          createTime: now,
          updateTime: now,
          userId,
          creator: creator === null ? undefined : { id: creator },
          scalars: parsed.scalars,
        })
      }
      const patch = packagePatchOf(parsed, now, userId)
      await saveModelOnSession(this.db, session)(
        this.db.modelNamed(PACKAGE_ENTITY),
        { id: existing.id, ...patch },
        { root: 'UPDATE' },
      )
      return await this.packageViewOf(session, {
        id: existing.id,
        createTime: existing.createTime,
        updateTime: now,
        userId,
        creator: parsed.creator === undefined ? undefined : { id: parsed.creator.id },
        scalars: parsed.scalars,
      })
    })
  }

  /** `PUT /system/tenant-package/update`：返回受影响行数（0/1）。 */
  async update(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const parsed = parsePackageBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(PACKAGE_MODEL_CODE)
    validate('UPDATE', contract, parsed.values, PACKAGE_NOT_NULL)
    if (parsed.id === null) {
      throw new Error('更新租户套餐时缺少主键，无法执行 UPDATE_ONLY')
    }
    const now = currentTimestamp()
    return await this.db.transaction(async (session) =>
      (await saveModelOnSession(this.db, session)(
        this.db.modelNamed(PACKAGE_ENTITY),
        { id: parsed.id, ...packagePatchOf(parsed, now, userId) },
        { root: 'UPDATE' },
      )).affected.$total)
  }

  /** `DELETE /system/tenant-package/delete?id=`：被租户引用时 500（§六）。 */
  async delete(id: string): Promise<boolean> {
    return await this.db.transaction(
      async (session) => await deletePackages(this.db, session, [id]),
    )
  }

  /** `DELETE /system/tenant-package/delete-list?ids=`：整批原子。 */
  async deleteList(ids: readonly string[]): Promise<boolean> {
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      return true
    }
    return await this.db.transaction(
      async (session) => await deletePackages(this.db, session, distinct),
    )
  }

  /** 写响应的组装。 */
  private async packageViewOf(
    session: OrmSession,
    input: {
      readonly id: string
      readonly createTime: string
      readonly updateTime: string
      readonly userId: string | null
      readonly creator: TenantWriteRefView | undefined
      readonly scalars: ReadonlyMap<string, unknown>
    },
  ): Promise<Record<string, unknown>> {
    const labels = await commonStatusLabels(dictionaryPortIn(this.db, session))
    const status = input.scalars.get('status')
    const statusDictText = status === undefined ? undefined : labels.get(String(status))
    return packageWriteViewOf({
      id: input.id,
      createTime: input.createTime,
      updateTime: input.updateTime,
      ...(input.userId === null ? {} : { updater: { id: input.userId } }),
      ...(input.creator === undefined ? {} : { creator: input.creator }),
      scalars: input.scalars,
      ...(statusDictText === undefined ? {} : { statusDictText }),
    })
  }
}

// ---------------------------------------------------------------------------
// 删除
// ---------------------------------------------------------------------------

/**
 * 主行 INSERT，返回 `data` 那一格（恒为 1）。
 *
 * `insert` 只带「提交过的列 + 两个时间戳 + 审计列 + id」，没提交的列交给 DDL 默认 /
 * NULL —— `name` / `status` 由契约的 `required` 保证一定提交过。
 *
 * 走 `root: 'INSERT'` 而不是 `UPSERT`：`create` / `upsert`(新建) 前面已经查过
 * 「主键存在吗」并会抛错，这里再查一次只会多一次往返，而且会把「主键被并发插入」
 * 从库层的唯一约束错误变成一次静默 UPDATE。
 */
async function insertTenantRow(
  db: TenantWriteDbConnection,
  session: OrmSession,
  id: string,
  patch: Record<string, unknown>,
): Promise<number> {
  await saveModelOnSession(db, session)(
    db.modelNamed(TENANT_ENTITY),
    { id, ...patch },
    { root: 'INSERT' },
  )
  return 1
}

/**
 * 租户删除：**不查引用**。
 *
 * `system_users.tenant_id` 与 `system_tenant.contact_user_id` 都是
 * `ForeignKeyType.FAKE`，Jimmer 不会为它们做解绑检查 —— 实测
 * `tenant/delete?id=2002`（user 2 的 `tenant_id` 指向它）回 `200 data=true`，
 * 用户行原样保留（`pc32`S / `pc55`J）。
 */
async function deleteTenants(
  db: TenantWriteDbConnection,
  session: OrmSession,
  ids: readonly string[],
): Promise<boolean> {
  // 走按描述符的删除端口而不是 `save`：`save` 的每种模式都要求「一行的完整主键」，
  // 而这里是「一批主键」，且要的是 `affected > 0` 这个布尔。`deletesIn()` 只读描述符，
  // 条件仍写属性名（`id`），列名由命名策略给。
  const removed = await db.deletesIn(session, TENANT_ENTITY).whereIn('id', ids)
  return removed > 0
}

/**
 * 套餐删除：**必须先查引用**。
 *
 * `Tenant.tenantPackage` 是 `@ManyToOne` 且没有 `@OnDissociate`，于是
 * `system_tenant.package_id` 还指着它时 Jimmer 抛 `CannotDissociateTarget`
 * （`pc55`K），整批一行不删。TS 侧靠显式查询复刻 —— sql.js 建表时没有真外键，
 * `DELETE` 自己不会失败。
 */
async function deletePackages(
  db: TenantWriteDbConnection,
  session: OrmSession,
  ids: readonly string[],
): Promise<boolean> {
  const referenced = await db
    .queriesIn<{ id: unknown }>(session, TENANT_ENTITY, ['id'])
    .range({ filters: [{ kind: 'oneOf', property: 'packageId', value: ids }], limit: 1 })
  if (referenced.length > 0) {
    throw new Error('租户套餐仍被租户引用，无法解绑')
  }
  const removed = await db.deletesIn(session, PACKAGE_ENTITY).whereIn('id', ids)
  return removed > 0
}

// ---------------------------------------------------------------------------
// 请求体解析
// ---------------------------------------------------------------------------

/**
 * `receiveText()` + `readValue` 的请求体判据，见 `receiveCrudWriteBody`。
 *
 * 本包**不自己实现**：判据与部门、岗位写侧是同一条通道（三个 Controller 的写端点
 * 都走 `PersistentCrudOperations.receiveCrudEntity`），各写一份会让「空体算不算
 * 400」在两个模块上分叉。
 */
export function receiveTenantWriteBody(raw: string): Readonly<Record<string, unknown>> {
  return receiveCrudWriteBody(raw)
}

/**
 * 请求体 → {@link ParsedTenantBody}。
 *
 * **按 JSON 原文键序**遍历是关键的一条（`pb23` D）：`contactUserId` 与
 * `contactUser` 共存时「后出现的赢」（`pc13`A/B 双向验证），被覆盖的那个关联
 * **完全不执行**。`JSON.parse` 保序，`Object.keys` 就是原文顺序。
 */
export function parseTenantBody(
  body: Readonly<Record<string, unknown>>,
): ParsedTenantBody {
  const submitted = new Map<string, unknown>()
  const scalars = new Map<string, unknown>()
  let requestedId: string | null = null
  let contactUser: AssociationWrite | undefined
  let tenantPackage: AssociationWrite | undefined
  let updater: AssociationWrite | undefined
  let creator: AssociationWrite | undefined

  for (const key of Object.keys(body)) {
    switch (key) {
      case 'id': {
        requestedId = legacyBodyId(body.id)
        submitted.set('id', requestedId)
        break
      }
      case 'createTime':
      case 'updateTime': {
        // 契约里两个时间列的 `createWritable` / `updateWritable` 都是 false，
        // 值一定被拦截器覆盖（`create` 取 now、`update` 保留 original.createTime）。
        // 这里只按 Jackson 的规则读一遍形状 —— 容器形状仍是 400。
        submitted.set(key, legacyBodyDateTime(body, key))
        break
      }
      case 'contactUser': {
        const parsed = associationOf(body, key, TARGETS.user, 'top', userNestedOf)
        submitted.set(key, parsed.id)
        contactUser = parsed
        break
      }
      case 'tenantPackage': {
        const parsed = associationOf(body, key, TARGETS.package, 'top', undefined)
        submitted.set(key, parsed.id)
        tenantPackage = parsed
        break
      }
      case 'updater':
      case 'creator': {
        // 两个审计关联是 `BaseAudit` 的 `@ManyToOne SystemUser`：内联只接受 id-only
        // （带标量在 JVM 上是 500 `CannotDissociateTarget`… 实测 `pb1`；
        // 目标不存在时会 INSERT 那个用户，`pb35`），所以这里也允许标量，
        // 由 {@link applyRef} 走同一条 upsert 路径。
        const parsed = associationOf(body, key, TARGETS.user, 'top', undefined)
        submitted.set(key, parsed.id)
        if (key === 'updater') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'contactUserId':
      case 'tenantPackageId':
      case 'updaterId':
      case 'creatorId': {
        // 平铺 id 视图：`long`（不是 `Long?`）的通道 —— `"null"` / `""` 是 400
        // （`pc24`）。
        const id = legacyBodyLongStrict(body, key)
        const parsed: AssociationWrite | undefined = id === undefined
          ? undefined
          : { key, id, scalars: NO_SCALARS, counted: false, position: 'top' }
        submitted.set(key, id)
        if (key === 'contactUserId') {
          contactUser = parsed
        } else if (key === 'tenantPackageId') {
          tenantPackage = parsed
        } else if (key === 'updaterId') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      default: {
        const kind = TENANT_SCALAR_KINDS[key]
        if (kind === undefined) {
          // 契约外的键：Jimmer 的草稿反序列化对未知属性是**忽略**（不是 400）。
          // 页面的 `packageId` / `website` / `username` / `password` 都走这一支
          // （§八）。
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
  return { id: requestedId, scalars, contactUser, tenantPackage, updater, creator, values: submitted }
}

/** 套餐的请求体解析（同一条遍历，只是没有可写关联）。 */
export function parsePackageBody(
  body: Readonly<Record<string, unknown>>,
): ParsedPackageBody {
  const scalars = new Map<string, unknown>()
  const submitted = new Map<string, unknown>()
  let requestedId: string | null = null
  let updater: AssociationWrite | undefined
  let creator: AssociationWrite | undefined

  for (const key of Object.keys(body)) {
    switch (key) {
      case 'id': {
        requestedId = legacyBodyId(body.id)
        submitted.set(key, requestedId)
        break
      }
      case 'createTime':
      case 'updateTime': {
        submitted.set(key, legacyBodyDateTime(body, key))
        break
      }
      case 'updater':
      case 'creator': {
        const parsed = associationOf(body, key, TARGETS.user, 'top', undefined)
        submitted.set(key, parsed.id)
        if (key === 'updater') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'updaterId':
      case 'creatorId': {
        const id = legacyBodyLongStrict(body, key)
        const parsed: AssociationWrite | undefined = id === undefined
          ? undefined
          : { key, id, scalars: NO_SCALARS, counted: false, position: 'top' }
        submitted.set(key, id)
        if (key === 'updaterId') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      default: {
        const kind = PACKAGE_SCALAR_KINDS[key]
        if (kind === undefined) {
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
  return { id: requestedId, scalars, updater, creator, values: submitted }
}

/** `system_tenant` 自己的 7 个可写标量。 */
const TENANT_SCALAR_KINDS: Readonly<Record<string, ScalarKind>> = {
  accountCount: 'int',
  contactMobile: 'text',
  contactName: 'text',
  expireTime: 'datetime',
  name: 'text',
  status: 'int',
  websites: 'textArray',
}

/** `system_tenant_package` 的 4 个可写标量。 */
const PACKAGE_SCALAR_KINDS: Readonly<Record<string, ScalarKind>> = {
  menuIds: 'longArray',
  name: 'text',
  remark: 'text',
  status: 'int',
}

/** 空标量集（平铺 id 形态没有内联标量）。 */
const NO_SCALARS: ReadonlyMap<string, unknown> = new Map()

/**
 * 内联对象里的 `updater` / `creator` → {@link AuditWrites}。
 *
 * 四个键都要认（`updater` / `creator` 对象形态与 `updaterId` / `creatorId` 平铺形态），
 * 且**不看目标实体有没有那么一列** —— 菜单没有 `updater` 列，但
 * `menus:[{id:3,updater:{id:9}}]` 在 JVM 上照样把这个关联构造出来并被静默丢掉
 * （`pc65`B/F：`roles:[{id:2,updaterId:9}]` 与 `updater:{id:9}` 同为 `data=3`）。
 *
 * 文件里出现两个键时**后出现的赢**（与 {@link singleRefOf} 同一条判据）。
 */
function auditWritesOf(node: Readonly<Record<string, unknown>>): AuditWrites | undefined {
  const writes: { updater?: AssociationWrite; creator?: AssociationWrite } = {}
  for (const key of Object.keys(node)) {
    switch (key) {
      case 'updater':
      case 'creator': {
        const id = legacyBodyRef(node, key)
        if (id === undefined) {
          break
        }
        if (id === null) {
          writes[key] = { key, id: null, scalars: NO_SCALARS, counted: false, position: 'top' }
          break
        }
        const inner = node[key] as Readonly<Record<string, unknown>>
        const scalars = new Map<string, unknown>()
        for (const column of TARGETS.user.writable) {
          const value = scalarOf(column.kind, inner, column.property)
          if (value !== undefined) {
            scalars.set(column.property, value)
          }
        }
        // 审计关联自己也能带 `roles` / `depts` / `posts` / `currentArea`
        // （`pc80`1：`roles:[{id:2,updater:{id:9,roles:[{id:2}]}}]` 真的写
        // `system_user_role`，`data` 因此多两格）。
        const nested = userNestedOf(inner)
        const counted = scalars.size > 0
          || nested !== undefined
          || hasAny(inner, ['createTime', 'updateTime', 'updater', 'creator', 'updaterId', 'creatorId'])
        writes[key] = {
          key,
          id,
          scalars,
          ...(nested === undefined ? {} : { nested }),
          counted,
          position: 'top',
        }
        break
      }
      case 'updaterId':
      case 'creatorId': {
        const id = legacyBodyLongStrict(node, key)
        if (id === undefined) {
          break
        }
        const name = key === 'updaterId' ? 'updater' : 'creator'
        writes[name] = { key, id, scalars: NO_SCALARS, counted: false, position: 'top' }
        break
      }
      default:
        break
    }
  }
  if (writes.updater === undefined && writes.creator === undefined) {
    return undefined
  }
  return writes
}

/**
 * 一个关联对象 → {@link AssociationWrite}。
 *
 * `legacyBodyRef` 复刻 Jackson 的三种结果：缺键 → `undefined`（这里不可能）、
 * `null` → 清空、对象 → 主键字符串；`{"id": ""}` / `{"id": null}` 是 500
 * （Jimmer 构造不出目标草稿，`NeitherIdNorKey`，`pc1`F），裸标量是 400。
 *
 * `nestedOf` 只对会带内联关联的位置传：顶层 `contactUser` 带四个关联、
 * `creator` / `updater` / `tenantPackage` 的内联对象里出现 `roles` 之类是未知键
 * （Jimmer 忽略，`pc43`B6/B7：`data=1` 且不写边表）——所以它们传 `undefined`。
 */
function associationOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  target: TargetProfile,
  position: 'top' | 'column',
  nestedOf: ((node: Readonly<Record<string, unknown>>) => UserNestedWrites | undefined) | undefined,
): AssociationWrite {
  const id = legacyBodyRef(body, key)
  if (id === undefined || id === null) {
    return { key, id: id ?? null, scalars: NO_SCALARS, counted: false, position }
  }
  const node = body[key] as Readonly<Record<string, unknown>>
  const scalars = new Map<string, unknown>()
  for (const column of target.writable) {
    const value = scalarOf(column.kind, node, column.property)
    if (value !== undefined) {
      scalars.set(column.property, value)
    }
  }
  const nested = nestedOf === undefined ? undefined : nestedOf(node)
  const audit = auditWritesOf(node)
  // 「可数键」= 除 `id` 之外的任何**已识别**键（§三第三条）：`createTime` /
  // `updateTime` / `updater` / `creator` 与四个关联都算。
  const counted = scalars.size > 0
    || nested !== undefined
    || audit !== undefined
    || hasAny(node, ['createTime', 'updateTime'])
  return {
    key,
    id,
    scalars,
    ...(nested === undefined ? {} : { nested }),
    ...(audit === undefined ? {} : { audit }),
    counted,
    position,
  }
}

/** `contactUser` 内联对象里的四个关联。 */
function userNestedOf(node: Readonly<Record<string, unknown>>): UserNestedWrites | undefined {
  const depts = elementsOf(node, 'depts', 'deptIds', TARGETS.dept, deptNestedOf)
  const roles = elementsOf(node, 'roles', 'roleIds', TARGETS.role, roleNestedOf)
  const posts = elementsOf(node, 'posts', 'postIds', TARGETS.post, undefined)
  const currentArea = singleRefOf(node, 'currentArea', 'currentAreaId', AREA_PROFILE)
  if (depts === undefined
    && roles === undefined
    && posts === undefined
    && currentArea === undefined) {
    return undefined
  }
  return {
    ...(depts === undefined ? {} : { depts }),
    ...(roles === undefined ? {} : { roles }),
    ...(posts === undefined ? {} : { posts }),
    ...(currentArea === undefined ? {} : { currentArea }),
  }
}

/**
 * 一个单值关联列（`currentArea` / `parent` / `personInCharge`）。
 *
 * 三件事与 {@link associationOf} 不同，都是实测出来的：
 *
 * 1. **目标实体不需要 `TARGETS` 条目**：`currentArea` 指向 `system_area`，
 *    它没有写视图、也不做 upsert —— 只把 id 写进列（`pc27`G/H、
 *    `pc59`B/C/D：`data` 只多 1，目标行完全不动）。
 * 2. **`parent` / `personInCharge` 的目标不存在时照样写那个 id**
 *    （`pc34`2/3/4/5：`88888888` / `999999` 都落库），与 `system_menu.parent`
 *    在 `role-write.ts` 里的「查不到写 NULL」**相反**。
 * 3. **带标量时目标行被真的改写并计 1**（`pc69`C/D/E、`pc71`）——
 *    这部分仍走 {@link writeTargetRow}。
 */
function singleRefOf(
  node: Readonly<Record<string, unknown>>,
  key: string,
  idName: string,
  target: TargetProfile,
): AssociationWrite | undefined {
  let winner: string | undefined
  for (const name of Object.keys(node)) {
    if (name === key || name === idName) {
      winner = name
    }
  }
  if (winner === undefined) {
    return undefined
  }
  if (winner === idName) {
    const id = legacyBodyLongStrict(node, idName)
    return { key: idName, id: id ?? null, scalars: NO_SCALARS, counted: false, position: 'column' }
  }
  const raw = node[key]
  if (raw === null) {
    return { key, id: null, scalars: NO_SCALARS, counted: false, position: 'column' }
  }
  const id = legacyBodyRef(node, key)
  if (id === undefined || id === null) {
    return { key, id: null, scalars: NO_SCALARS, counted: false, position: 'column' }
  }
  // 内联标量按**目标实体**的可写列取（`parent` 是部门、`personInCharge` 是用户、
  // `currentArea` 的可写列为空）。`pc90`F：`parent:{id:100,name:"PN"}` 真的改
  // d100 且 `data` 多 1 —— 所以这里不能像最初那样写死成空集合。
  const inner = node[key] as Readonly<Record<string, unknown>>
  const scalars = new Map<string, unknown>()
  for (const column of target.writable) {
    const value = scalarOf(column.kind, inner, column.property)
    if (value !== undefined) {
      scalars.set(column.property, value)
    }
  }
  const audit = auditWritesOf(inner)
  const counted = scalars.size > 0
    || audit !== undefined
    || hasAny(inner, ['createTime', 'updateTime'])
  return {
    key,
    id,
    scalars,
    ...(audit === undefined ? {} : { audit }),
    counted,
    position: 'column',
  }
}

/** 角色元素里的 `menus` / `menuIds`。 */
function roleNestedOf(node: Readonly<Record<string, unknown>>): ElementNestedWrites | undefined {
  const menus = elementsOf(node, 'menus', 'menuIds', TARGETS.menu, undefined)
  return menus === undefined ? undefined : { menus }
}

/**
 * 部门元素里的三个关联。
 *
 * - `parent` / `personInCharge` 是 `@ManyToOne` + `ForeignKeyType.FAKE`：指向
 *   不存在 / 0 / -1 的目标时**照样写那个 id**（`pc34`2/3/4/5）。
 * - `children` 是 `@OneToMany(mappedBy = "parent")` + **不可转移**：非空数组一律
 *   500 `TargetIsNotTransferable`（`pc55`F / `pc25`8）；`[]` 在目标行有子时是
 *   500 `CannotDissociateTarget`（`pc55`G），无子时合法且 `+1`（`pc59`I）。
 */
function deptNestedOf(node: Readonly<Record<string, unknown>>): ElementNestedWrites | undefined {
  const parent = singleRefOf(node, 'parent', 'parentId', TARGETS.dept)
  const personInCharge = singleRefOf(node, 'personInCharge', 'personInChargeId', TARGETS.user)
  const children = elementsOf(node, 'children', 'childrenIds', TARGETS.dept, undefined)
  if (parent === undefined && personInCharge === undefined && children === undefined) {
    return undefined
  }
  return {
    ...(parent === undefined ? {} : { parent }),
    ...(personInCharge === undefined ? {} : { personInCharge }),
    ...(children === undefined ? {} : { children }),
  }
}

/**
 * 一个集合关联（`roles` / `deptIds` 这类）→ 去重后的元素列表。
 *
 * 三种形状实测（`pc18`）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `[{id:2}]` / `[{id:2,name:"x"}]` | 元素（内联对象） |
 * | `[2]` / `["2"]` | **400**（`Cannot construct instance of …Draft$Builder`） |
 * | `[null]` | **500**（`NullPointerException`） |
 * | `{"…": null}` | 视为「没提交」（`roles:null` → `data=1`，`pc18`D） |
 * | `{}` | **400**（`Cannot deserialize … from Object value`） |
 *
 * 去重的判据是 **id**：同一个 id 出现两次时**后者赢**（`pc30`：`[{id:2,name:"FIRST"},
 * {id:2,name:"SECOND"}]` 落库 `SECOND`，且 `data` 按去重后的元素算）。
 */
function elementsOf(
  node: Readonly<Record<string, unknown>>,
  key: string,
  idName: string | undefined,
  target: TargetProfile,
  nestedOf: ((element: Readonly<Record<string, unknown>>) => ElementNestedWrites | undefined) | undefined,
): readonly ElementWrite[] | undefined {
  const candidates: string[] = []
  if (Object.hasOwn(node, key)) {
    candidates.push(key)
  }
  if (idName !== undefined && Object.hasOwn(node, idName)) {
    candidates.push(idName)
  }
  if (candidates.length === 0) {
    return undefined
  }
  // 「后出现的赢」：请求体里两个键的相对顺序决定用哪个。
  let winner: string | undefined
  for (const name of Object.keys(node)) {
    if (candidates.includes(name)) {
      winner = name
    }
  }
  if (winner === undefined) {
    return undefined
  }
  const raw = node[winner]
  if (raw === null || raw === undefined) {
    return undefined
  }
  if (!Array.isArray(raw)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const byId = new Map<string, ElementWrite>()
  for (const element of raw) {
    if (element === null) {
      // Jimmer: `roles:[null]` → `NullPointerException`（`pc18`B）。
      throw new Error(`请求体 ${winner} 的元素不是对象，无法构造关联实体`)
    }
    if (typeof element !== 'object' || Array.isArray(element)) {
      // 裸标量元素（`[2]` / `["2"]`）是 Jackson 的 400（`pc18`A）。
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const record = element as Readonly<Record<string, unknown>>
    const id = legacyBodyLong(record, 'id')
    if (id === null || id === undefined) {
      // 元素缺 id：Jimmer 抛 `UnloadedException`（`pb25`）。
      throw new Error(`请求体 ${winner} 的元素缺少 id，无法构造关联实体`)
    }
    const scalars = new Map<string, unknown>()
    for (const column of target.writable) {
      const value = scalarOf(column.kind, record, column.property)
      if (value !== undefined) {
        scalars.set(column.property, value)
      }
    }
    const nested = nestedOf === undefined ? undefined : nestedOf(record)
    const audit = auditWritesOf(record)
    const counted = scalars.size > 0
      || nested !== undefined
      || audit !== undefined
      || hasAny(record, ['createTime', 'updateTime'])
    // 「后者赢」：同一个 id 再出现就整条替换（标量集合也换，不是合并）。
    byId.set(id, {
      id,
      scalars,
      ...(nested === undefined ? {} : { nested }),
      ...(audit === undefined ? {} : { audit }),
      counted,
    })
  }
  return [...byId.values()]
}

/** 请求体里是否出现过这几个键中的任意一个。 */
function hasAny(body: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
  return keys.some((key) => Object.hasOwn(body, key))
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
    case 'datetime':
      return legacyBodyDateTime(record, key)
    case 'date':
      return legacyBodyLocalDate(record, key)
    case 'longArray':
      return legacyBodyLongArray(record, key)
    case 'textArray':
      return legacyBodyTextArray(record, key)
    case 'longSet':
      return legacyBodyLongArray(record, key)
  }
}

// ---------------------------------------------------------------------------
// 关联目标行的写库
// ---------------------------------------------------------------------------

/**
 * 写一个**顶层**单值关联（`contactUser` / `tenantPackage` / `creator`）。
 *
 * 与 {@link writeAssociation} 的差别只有两点：清空态要给响应一格 `null`
 * （`pc65`：`contactUser:null` → `contactUserId:null`），以及这里负责把目标行的
 * 内联节点回读出来填进响应（`writeAssociation` 只管写库与计数）。
 *
 * 目标行是 **upsert** 语义（§四）：只给 `{id}` 时**完全不碰**，给了任一可识别键
 * 时按目标行存不存在决定 UPDATE / INSERT。
 */
async function applyRef(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  association: AssociationWrite | undefined,
  now: string,
): Promise<RefOutcome> {
  if (association === undefined) {
    return { id: undefined, view: undefined, rows: 0 }
  }
  if (association.id === null) {
    // 显式清空：值那一格缺键（`NON_NULL`），`<name>Id` 写 `null`。
    return { id: null, view: { id: null }, rows: 0 }
  }
  const rows = await writeAssociation(db, session, kind, association, now)
  // 回读内联节点：`association.counted` 为假时目标行根本没碰，响应里只能是裸 id。
  const node = association.counted
    ? await nodeOf(db, session, kind, association.id, association)
    : undefined
  return {
    id: association.id,
    view: node === undefined ? { id: association.id } : { id: association.id, node },
    rows,
  }
}

/**
 * 一个关联提交 → 目标行（连同它自己的关联与审计人）被写了几行。
 *
 * 这是 `data` 的**唯一**来源，递归定义：
 *
 * ```
 * rows(关联) = 目标行自己是否被写(0|1)
 *            + Σ rows(它提交的子关联)
 * ```
 *
 * 与 `syncCollection` 的边表增删相加就是一次 `update` 的 `data`。
 * 逐格实测见 `pc87`（16 格）、`pc93`（12 格）、`pcc`（14 格）。
 */
async function writeAssociation(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  association: AssociationWrite,
  now: string,
): Promise<number> {
  const written = await writeTargetRow(db, session, kind, association, now)
  let rows = written ? 1 : 0
  rows += await syncNested(db, session, kind, association, now)
  const audit = association.audit
  if (audit !== undefined) {
    // 审计人**也走同一条路径**：带标量时目标用户行被真的改写并计 1
    // （`pc86`A：`roles:[{id:2,updater:{id:9,nickname:"U9"}}]` → `data=4`
    // 且 user9 的 `nickname` 变成 `U9`）；只给 id 时是 0（`pc75`A → `data=3`）。
    for (const name of ['updater', 'creator'] as const) {
      const node = audit[name]
      if (node !== undefined && node.id !== null) {
        rows += await writeAssociation(db, session, 'user', node, now)
      }
    }
  }
  return rows
}

/**
 * 目标行本身的写库（不含它自己的关联）。返回「这一行被写了吗」。
 *
 * 判据是 `association.counted`：「这次提交有没有可识别的内容」—— 只给 id 时
 * 完全不碰目标行（`pc21`A/B）。注意 `createTime` / `updateTime` 也算「有内容」
 * （`pc26`G / `pc39`F / `pc69`D：`update_time` 真的刷新），但 `create_time`
 * 本身被拦截器保住不写。
 */
async function writeTargetRow(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  association: AssociationWrite,
  now: string,
): Promise<boolean> {
  if (association.id === null || !association.counted) {
    return false
  }
  const profile = TARGETS[kind]
  const snapshot = await snapshotOf(db, session, profile.entity, association.id)
  const patch: Record<string, unknown> = {}
  for (const column of profile.writable) {
    if (!association.scalars.has(column.property)) {
      continue
    }
    const value = association.scalars.get(column.property)
    if (value === null && profile.notNull.has(column.property)) {
      // NOT NULL 列给 `null` = 跳过该列（`pc33`2/3/4/9 实测：`code:null` / `status:null`
      // / `leafFlag:null` 都不写 NULL、也不报错）。
      continue
    }
    patch[column.property] = serializedOf(column, value)
  }
  if (snapshot === null) {
    // INSERT 分支：只写「提交过的列 + 两个时间戳 + 内联的 id-only 审计值」。
    await saveModelOnSession(db, session)(
      db.modelNamed(profile.entity),
      {
        id: association.id,
        createTime: now,
        updateTime: now,
        ...auditColumnsOf(association),
        ...patch,
      },
      { root: 'INSERT' },
    )
    return true
  }
  patch.updateTime = now
  // 目标行的 `updater` / `creator` 列取内联提交的 id（`pc65`B/D：
  // `updater:{id:9}` 真的把 9 写进 `system_role.updater`），上下文用户**不**参与
  // —— 与主行的 `withWriteContext` 相反。
  Object.assign(patch, auditColumnsOf(association))
  await saveModelOnSession(db, session)(
    db.modelNamed(profile.entity),
    { id: association.id, ...patch },
    { root: 'UPDATE' },
  )
  return true
}

/**
 * `updater` / `creator` 两个**列**的值，只取内联提交的 id。
 *
 * 「审计人目标行要不要写」不在这里判断 —— 那是 {@link writeAssociation} 的
 * 递归（`pc86`A 的 user9 真的被改）。这里只回答「这一行的这两列写什么」。
 */
function auditColumnsOf(association: AssociationWrite): Record<string, unknown> {
  const columns: Record<string, unknown> = {}
  for (const name of ['updater', 'creator'] as const) {
    const node = association.audit?.[name]
    if (node !== undefined) {
      columns[name] = node.id
    }
  }
  return columns
}

/**
 * 目标行自己的关联（用户的 `depts` / `currentArea` / `roles` / `posts`、
 * 角色的 `menus`、部门的 `parent` / `personInCharge` / `children`）。
 *
 * 返回这些子关联让多少行被写（§三：单值关联写目标行、集合写边表增删）。
 */
async function syncNested(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  association: AssociationWrite,
  now: string,
): Promise<number> {
  if (association.id === null || association.nested === undefined) {
    return 0
  }
  const nested = association.nested
  if (kind === 'user') {
    const userNested = nested as UserNestedWrites
    let rows = 0
    for (const name of ['depts', 'roles', 'posts'] as const) {
      const elements = userNested[name]
      if (elements === undefined) {
        continue
      }
      rows += await syncCollection(db, session, 'user', name, association.id, elements, now)
    }
    const area = userNested.currentArea
    if (area !== undefined) {
      // `currentArea` 只写 `current_area_id` 列，**不查目标表**（`pcb`E：
      // `currentArea:{id:5}` → `data=2`，`system_area` 一行不动）。带标量时
      // JVM 直接 500（`system_area` 缺列的既有环境缺陷，见 §四），TS 侧不复刻。
      //
      // `area.id` 是**字符串**，直接绑参：`bigint` 列接受字符串（`pg` 把 `$1` 当
      // `unknown` 按列类型转，sql.js 按 INTEGER 亲和力转）。这里曾经有一个
      // `bindId2()` 包一层，它的存在理由是 TypeORM 的 `Repository.update()` 会对
      // 主键做 `Number()` 匹配 —— ts-grm 按属性名绑参、不做这个转换，所以恒等
      // 包装没有存在必要，删掉比留一个「看起来在防什么」的函数清楚。
      await saveModelOnSession(db, session)(
        db.modelNamed(USER_ENTITY),
        { id: association.id, currentAreaId: area.id, updateTime: now },
        { root: 'UPDATE' },
      )
    }
    return rows
  }
  if (kind === 'dept') {
    const deptNested = nested as ElementNestedWrites
    let rows = 0
    for (const [name, column] of [
      ['parent', 'parentId'],
      ['personInCharge', 'leaderUserId'],
    ] as const) {
      const ref = deptNested[name]
      if (ref === undefined) {
        continue
      }
      // 元素行自己的列先写（`parent_id` / `leader_user_id`）。这一步不是额外的
      // `data` —— 元素行被写的那 1 格已经由 `writeTargetRow` 算过。
      await saveModelOnSession(db, session)(
        db.modelNamed(DEPT_ENTITY),
        { id: association.id, [column]: ref.id, updateTime: now },
        { root: 'UPDATE' },
      )
      if (ref.id !== null) {
        // 目标行**只在带内容时**被写（`pcc`5：`parent:{id:100}` → `data=4`，
        // d100 完全不动；`pcc`6 + 第二个单值关联仍是 4）。
        const targetKind: TargetKind = name === 'parent' ? 'dept' : 'user'
        rows += await writeAssociation(db, session, targetKind, ref, now)
      }
    }
    if (deptNested.children !== undefined) {
      // `children` 只做两件事：校验不可转移 / 不可解绑。它**不改 `data` 的第二段**
      // （`pcc`3：`depts:[{103,children:[]}]` 与 `pcc`1 同为元素 1 格，`data=4`）。
      await assertChildrenFree(db, session, association.id, deptNested.children)
    }
    return rows
  }
  if (kind === 'role') {
    const menus = (nested as ElementNestedWrites).menus
    if (menus === undefined) {
      return 0
    }
    return await syncCollection(db, session, 'role', 'menus', association.id, menus, now)
  }
  return 0
}

/** 把一个集合元素折成「关联写」，好复用目标行那条路径。 */
function elementAsAssociation(element: ElementWrite): AssociationWrite {
  return {
    key: 'element',
    id: element.id,
    scalars: element.scalars,
    ...(element.nested === undefined ? {} : { nested: element.nested }),
    ...(element.audit === undefined ? {} : { audit: element.audit }),
    counted: element.counted,
    position: 'top',
  }
}

/**
 * 一个集合关联的同步：写边表差异 + 递归处理元素自己的行与关联。
 *
 * 返回这一段让多少行被写：`distinct(新增) + distinct(删除) + Σ 元素子树`。
 *
 * 四条实测锚点（`pc93` 12 格 / `pc99` 7 格）：
 *
 * | 提交 | `data` | 边表 |
 * | --- | --- | --- |
 * | `roles:[{3}]`，base `{}` | 3（主 1 + 元素 0 + 边 1 + user2 被写 1） | 加 3 |
 * | `roles:[{3,name}]`，base `{}` | 4（元素 1） | 加 3 |
 * | `roles:[{9}]`，base `{}` | 4（元素 0 + 边 1） | 加 9（目标不存在也照样写边） |
 * | `roles:[{9},{3}]` | 5（边 2 + 两个元素各 0） | 加 9、3 |
 * | `roles:[{3,4}]` 两个都带 `name` | **500**（第二个元素的 INSERT 撞 NOT NULL，`code` 没给） | — |
 *
 * 边表按 **distinct id** 计（`roles:[{id:9},{id:9}]` 与单个同为 1 格）；元素的
 * 「自己被写」看 `counted`，判据是「有没有可识别键」而不是值变没变。
 */
async function syncCollection(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  name: CollectionName,
  ownerId: string,
  elements: readonly ElementWrite[],
  now: string,
): Promise<number> {
  const edge = TARGETS[kind].collections[name]
  if (edge === undefined) {
    return 0
  }
  const elementKind = kindOfCollection(name)
  // 边表是**复合主键**（建不出模型），所以读 / 写都走按描述符的端口：
  // `selectsIn` 读「现在挂着谁」，`deletesIn` / `insertsIn` 写差集。
  // 条件与投影都写属性名（`owner` / `target` 来自 {@link TARGETS} 的声明）。
  //
  // 投影用的属性名就是 `edge.target`，所以回读的键**也是** `edge.target`（`roleId`
  // / `deptId` / `postId` / `menuId`），不是 `id`：`select.ts` 的别名恒等于属性名
  // （`{ [edge.target]: unknown }`）。早先这里写成 `row.id`，拿到的是 `undefined`，
  // `before` 于是等于 `new Set(['undefined'])` —— 已存在的边被算成「新增」，
  // 再 `insert` 一次就撞复合主键。实测（`bun test tests/tenant-write`）：
  // ```
  // error: UNIQUE constraint failed: system_user_dept.user_id, system_user_dept.dept_id
  //   code: "SQLITE_CONSTRAINT_PRIMARYKEY"
  //   at syncCollection (backend/tenant-write.ts:1907:46)
  // ```
  const existing = await db
    .selectsIn<Record<string, unknown>>(session, edge.entity, [edge.target])
    .where({ [edge.owner]: ownerId })
  const before = new Set(existing.map((row) => String(row[edge.target])))
  const after = new Set(elements.map((element) => element.id))
  const added = [...after].filter((id) => !before.has(id))
  const removed = [...before].filter((id) => !after.has(id))

  let rows = 0
  for (const element of elements) {
    rows += await writeAssociation(db, session, elementKind, elementAsAssociation(element), now)
  }
  for (const id of removed) {
    await db.deletesIn(session, edge.entity).where({ [edge.owner]: ownerId, [edge.target]: id })
  }
  if (added.length > 0) {
    // 成批一条语句（`insert.ts` 文件头：逐行发在 PG 上是 N 次往返）。
    await db.insertsIn(session, edge.entity).values(
      added.map((id) => ({ [edge.owner]: ownerId, [edge.target]: id })),
    )
  }
  // 边表增删各算一行（`pc93`1/3：`base{} → [{3}]` 比 `base{3} → [{3}]` 多 1）。
  return rows + added.length + removed.length
}

/**
 * `children`（`@OneToMany(mappedBy = "parent")`）的两个**拒绝**条件。
 *
 * 它既不可转移也不可解绑，而且**不计 `data`**（`pcc`3：`depts:[{103,children:[]}]`
 * 与 `depts:[{103}]` 的 `data` 都是元素那 1 格）。
 *
 * 实测：
 * - 非空数组一律 500 `TargetIsNotTransferable`（`pc55`F / `pc78`3）；
 * - `[]` 且目标行还有子 → 500 `CannotDissociateTarget`（`pc77`A2/B2/B5）；
 * - `[]` 且目标行无子 → 合法，一行都不写（`pc78`1）。
 */
async function assertChildrenFree(
  db: TenantWriteDbConnection,
  session: OrmSession,
  mainId: string,
  children: readonly ElementWrite[],
): Promise<void> {
  if (children.length > 0) {
    throw new Error('部门下的子部门不支持转移，无法挂载')
  }
  const existing = await db
    .queriesIn<{ id: unknown }>(session, DEPT_ENTITY, ['id'])
    .range({ filters: [{ kind: 'equals', property: 'parentId', value: mainId }], limit: 1 })
  if (existing.length > 0) {
    throw new Error('部门下还有子部门，无法解绑')
  }
}


/** 集合关联名 → 元素实体种类。 */
function kindOfCollection(name: CollectionName): TargetKind {
  switch (name) {
    case 'depts': return 'dept'
    case 'roles': return 'role'
    case 'posts': return 'post'
    case 'menus': return 'menu'
    case 'children': return 'dept'
  }
}

/**
 * 目标行在响应里的内联节点。
 *
 * 一律**回读**（不是用提交值）：`createTime` / `updateTime` 由写库层决定，
 * `menuIds` / `websites` / `dataScopeDeptIds` 的落库形状（JSON 文本 vs 数组）
 * 与提交值也不同。回读保证「写响应」与随后一次 `get` 是同一串字符。
 */
async function nodeOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  id: string,
  association: AssociationWrite,
): Promise<Readonly<Record<string, unknown>> | undefined> {
  const snapshot = await snapshotOf(db, session, TARGETS[kind].entity, id)
  if (snapshot === null) {
    return undefined
  }
  if (kind === 'user') {
    return await userNodeOf(db, session, snapshot, association)
  }
  const labels = await commonStatusLabels(dictionaryPortIn(db, session))
  const status = association.scalars.get('status')
  const statusDictText = status === undefined ? undefined : labels.get(String(status))
  const associations = await elementAssociationsOf(db, session, kind, association)
  return tenantNodeViewOf({
    id: snapshot.id,
    createTime: snapshot.createTime,
    updateTime: snapshot.updateTime ?? snapshot.createTime,
    scalars: association.scalars,
    scalarOrder: TARGETS[kind].scalarOrder,
    ...(associations.length === 0 ? {} : { associations }),
    ...(statusDictText === undefined ? {} : { statusDictText }),
  })
}

/** 用户的完整内联节点（20 个标量 + 四个关联 + 两个字典键）。 */
async function userNodeOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  snapshot: RowSnapshot,
  association: AssociationWrite,
): Promise<Readonly<Record<string, unknown>>> {
  const nested = association.nested as UserNestedWrites | undefined
  const port = dictionaryPortIn(db, session)
  const [statusLabels, sexLabels] = await Promise.all([
    commonStatusLabels(port),
    userSexLabels(port),
  ])
  const status = association.scalars.get('status')
  const sex = association.scalars.get('sex')
  const associations = nested === undefined
    ? []
    : await userAssociationsOf(db, session, nested)
  return tenantUserWriteViewOf({
    id: snapshot.id,
    createTime: snapshot.createTime,
    updateTime: snapshot.updateTime ?? snapshot.createTime,
    scalars: association.scalars,
    associations,
    ...(sex === undefined ? {} : optionalLabel('sexDictText', sexLabels.get(String(sex)))),
    ...(status === undefined
      ? {}
      : optionalLabel('statusDictText', statusLabels.get(String(status)))),
  })
}

/**
 * 用户的四个关联在响应里的两格。
 *
 * 键序是 `depts` → `currentArea` → `roles` → `posts`（`SystemUser.kt` 的声明序，
 * 不是字母序），`pc14` / `pc20` 逐字节实测。
 */
async function userAssociationsOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  nested: UserNestedWrites,
): Promise<readonly TenantUserAssociationView[]> {
  const views: TenantUserAssociationView[] = []
  if (nested.depts !== undefined) {
    views.push(await collectionViewOf(db, session, 'depts', 'deptIds', 'dept', nested.depts))
  }
  if (nested.currentArea !== undefined) {
    views.push(singleRefViewOf('currentArea', 'currentAreaId', nested.currentArea))
  }
  if (nested.roles !== undefined) {
    views.push(await collectionViewOf(db, session, 'roles', 'roleIds', 'role', nested.roles))
  }
  if (nested.posts !== undefined) {
    views.push(await collectionViewOf(db, session, 'posts', 'postIds', 'post', nested.posts))
  }
  return views
}

/** 一个单值关联在响应里的两格（`currentArea` / `parent` / `personInCharge`）。 */
function singleRefViewOf(
  name: string,
  idName: string,
  association: AssociationWrite,
): TenantUserAssociationView {
  return {
    name,
    idName,
    id: association.id ?? '',
    ...(association.id === null || !association.counted
      ? {}
      : { node: { id: association.id } }),
  }
}

/** 一个集合关联在响应里的两格（值 + id 视图）。 */
async function collectionViewOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  name: string,
  idName: string,
  kind: TargetKind,
  elements: readonly ElementWrite[],
): Promise<TenantUserAssociationView> {
  const values: (string | Readonly<Record<string, unknown>>)[] = []
  for (const element of elements) {
    if (!element.counted) {
      values.push(element.id)
      continue
    }
    const snapshot = await snapshotOf(db, session, TARGETS[kind].entity, element.id)
    if (snapshot === null) {
      values.push(element.id)
      continue
    }
    values.push(await elementNodeOf(db, session, kind, snapshot, element))
  }
  return { name, idName, id: elements.map((element) => element.id), values }
}

/**
 * 一个内联元素的响应节点。
 *
 * 元素内部的关联顺序照 `SystemRole.kt` / `SystemDept.kt` 的声明序：
 * 角色的 `menus` 在标量之后；部门的 `parent` → `children` → `personInCharge`
 * （`pc14` / `pc20`F 逐字节实测）。
 */
async function elementNodeOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  snapshot: RowSnapshot,
  element: ElementWrite,
): Promise<Readonly<Record<string, unknown>>> {
  const labels = await commonStatusLabels(dictionaryPortIn(db, session))
  const status = element.scalars.get('status')
  const statusDictText = status === undefined ? undefined : labels.get(String(status))
  const associations = await elementAssociationsOf(db, session, kind, elementAsAssociation(element))
  return tenantNodeViewOf({
    id: snapshot.id,
    createTime: snapshot.createTime,
    updateTime: snapshot.updateTime ?? snapshot.createTime,
    scalars: element.scalars,
    scalarOrder: TARGETS[kind].scalarOrder,
    ...(associations.length === 0 ? {} : { associations }),
    ...(statusDictText === undefined ? {} : { statusDictText }),
  })
}

/** 元素 / 目标行自己的关联在响应里的格子（按实体声明序排）。 */
async function elementAssociationsOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  kind: TargetKind,
  association: AssociationWrite,
): Promise<readonly TenantUserAssociationView[]> {
  const nested = association.nested as ElementNestedWrites | undefined
  if (nested === undefined) {
    return []
  }
  const views: TenantUserAssociationView[] = []
  if (nested.menus !== undefined) {
    views.push(await collectionViewOf(db, session, 'menus', 'menuIds', 'menu', nested.menus))
  }
  if (nested.parent !== undefined) {
    views.push(singleRefViewOf('parent', 'parentId', nested.parent))
  }
  if (nested.children !== undefined) {
    views.push(
      await collectionViewOf(db, session, 'children', 'childrenIds', 'dept', nested.children),
    )
  }
  if (nested.personInCharge !== undefined) {
    views.push(singleRefViewOf('personInCharge', 'personInChargeId', nested.personInCharge))
  }
  return views
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

/** 行的 `id` / 两个时间戳；不存在回 `null`。 */
async function snapshotOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  entity: string,
  id: string,
): Promise<RowSnapshot | null> {
  // 投影只要三列，且 `id` 由描述符的 `bigint` 自动 `cast(… as text)`
  // （见 `grm-db/backend/text.ts`）—— 19 位编号裸投影在两种方言上都会舍入。
  const rows = await db
    .queriesIn<{ id: unknown; createTime: unknown; updateTime: unknown }>(
      session,
      entity,
      SNAPSHOT_PROPERTIES,
    )
    .range({ filters: [{ kind: 'equals', property: 'id', value: id }], limit: 1 })
  const row = rows[0]
  if (row === undefined) {
    return null
  }
  // 必须走 `dateTimeText`：`pg` 把 `timestamp without time zone` 解析成 `Date`，
  // `String(Date)` 是 `"Sat Nov 21 2026 …"`（前端 `dayjs` 解析不了）。
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    updateTime: dateTimeText(row.updateTime) ?? null,
  }
}

/** 上下文用户编号；没有登录上下文时是 `null`（写 `updater` / `creator` 为 NULL）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/**
 * 契约校验前先把「NOT NULL 列 + 显式 `null`」折掉。
 *
 * Jimmer 把非空属性给 `null` 折成**未加载**，于是校验器看到的是「键缺失」→
 * `isAbsent()` → 必填报错；而同一次请求里可空列的 `null` 会原样落到校验器眼里
 * 并在写库时真的写 NULL。折叠是**写库层**的知识（哪一列 NOT NULL），契约层没有
 * `nullable` 字段，所以只能在这里做。
 */
function validate(
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  values: ReadonlyMap<string, unknown>,
  notNull: ReadonlySet<string>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of values) {
    if (value === null && notNull.has(name)) {
      continue
    }
    folded.set(name, value)
  }
  validateModelValues(contract, phase, folded)
}

/**
 * 一个标量值 → 驱动能接受的落库形状。
 *
 * 三类的差别都来自「列是 JSON 文本，而提交值是 JS 数组」：
 * - `longArray` / `longSet`：`@Serialized List<Long>` / `Set<Long>`，落库是
 *   **数字字面量**的 JSON 文本（`[1,2]`）。用 {@link longSetLiteralOf} 手拼而不是
 *   `JSON.stringify`：后者会把 19 位编号舍成 `...776000`（double 只有 53 位尾数）。
 * - `textArray`：`@Serialized List<String>`，落库是原样 `JSON.stringify` 的文本 ——
 *   元素已是字符串或 `null`，没有精度问题（`pc51`B / `pc52`D）。
 * - 其余原样：布尔 / 数字 / 文本列。
 */
function serializedOf(column: WritableColumn, value: unknown): unknown {
  if (value === null || value === undefined) {
    return null
  }
  if (column.kind === 'longArray' || column.kind === 'longSet') {
    if (!Array.isArray(value)) {
      return value
    }
    const elements = value as readonly (string | null)[]
    // `dataScopeDeptIds` 是 `Set`：落库序是 Java `HashSet` 的桶序（`pc51`A：
    // `[200,100,8,17,300,5,999]` → `[17,100,5,999,200,8,300]`）。
    // `menuIds` 是 `List`：顺序按提交（`pc51`C：`[3,1,2]` 落库就是 `[3,1,2]`）。
    return column.kind === 'longSet'
      ? longSetLiteralOf(javaHashSetOrder(elements))
      : longSetLiteralOf(elements)
  }
  if (column.kind === 'textArray') {
    return JSON.stringify(value)
  }
  return value
}

/** `{ key: value }` 或 `{}`（`undefined` 时缺键，不是写 `undefined`）。 */
function optionalLabel(key: string, value: string | undefined): Record<string, string> {
  return value === undefined ? {} : { [key]: value }
}

/**
 * `upsert` / `update` 的套餐赋值集：提交过的标量 + `updater` / `update_time` 的
 * 上下文覆盖 + 请求体里的 `creator`（`includeCreator = false` 认请求体）。
 */
function packagePatchOf(
  parsed: ParsedPackageBody,
  now: string,
  userId: string | null,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { updateTime: now }
  if (userId !== null) {
    patch.updater = userId
  }
  for (const column of TARGETS.package.writable) {
    if (!parsed.scalars.has(column.property)) {
      continue
    }
    const value = parsed.scalars.get(column.property)
    if (value === null && PACKAGE_NOT_NULL.has(column.property)) {
      continue
    }
    patch[column.property] = serializedOf(column, value)
  }
  if (parsed.creator !== undefined) {
    patch.creator = parsed.creator.id
  }
  return patch
}

/**
 * `create` / `upsert`(新建) 的套餐插入值。
 *
 * `creator` 由调用方给：`create` 恒为上下文用户（`pc63`L：提交 `creatorId:42`
 * 落库仍是 1），`upsert` 认请求体（`pc63`K：42 落库）。
 */
function packageValuesOf(
  parsed: ParsedPackageBody,
  id: string,
  now: string,
  updater: string | null,
  creator: string | null,
): Record<string, unknown> {
  const values: Record<string, unknown> = {
    id,
    createTime: now,
    updateTime: now,
    updater,
    creator,
    name: '',
    status: 0,
    remark: null,
    menuIds: null,
  }
  for (const column of TARGETS.package.writable) {
    if (!parsed.scalars.has(column.property)) {
      continue
    }
    const value = parsed.scalars.get(column.property)
    if (value === null && PACKAGE_NOT_NULL.has(column.property)) {
      continue
    }
    values[column.property] = serializedOf(column, value)
  }
  return values
}

/**
 * 写响应里的 `creator` 格（`upsert` / `update` 的 `includeCreator = false` 语义）。
 *
 * 两条实测分支：
 * - `insert` 分支：`create` 恒有 `creator`（上下文用户）；`upsert`(新建) 只在
 *   **提交过** `creator` / `creatorId` 时才有（`pc63`E：没提交就没有这个键）。
 * - `patch` 分支：提交过才有，且提交的 id-only 时写裸 id、带标量时写内联对象
 *   （`pc40`G/I）。
 */
async function creatorViewOf(
  db: TenantWriteDbConnection,
  session: OrmSession,
  creator: AssociationWrite | undefined,
  includeCreator: boolean,
  userId: string | null,
): Promise<TenantWriteRefView | undefined> {
  if (includeCreator) {
    return userId === null ? undefined : { id: userId }
  }
  if (creator === undefined) {
    return undefined
  }
  if (creator.id === null) {
    return { id: null }
  }
  const node = creator.counted
    ? await nodeOf(db, session, 'user', creator.id, creator)
    : undefined
  return node === undefined ? { id: creator.id } : { id: creator.id, node }
}
