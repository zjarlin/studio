/**
 * `/system/user` 的**模型层**：对外可见的行形状与写入形状。
 *
 * 与 Kotlin `generated/entity/SystemUser.kt` + `generated/dto/*.kt` 同一位置、同一职责 ——
 * 只有「数据长什么样」，没有一句业务判断、没有一次库访问。读侧与写侧都从这里取类型，
 * 于是「读的行缺一个键」「写的行多一个键」这类漂移在编译期就现形。
 *
 * ## 两种形状，两份契约，不要合并
 *
 * | 形状 | 端点 | 键数 |
 * | --- | --- | --- |
 * | {@link UserView} | `page` / `get` / `create` / `upsert` / `POST list-by-condition` | 32（全量投影，另加可选的 `currentArea`） |
 * | {@link UserSimpleView} | `simple-list` / `list-all-simple`（只有这两个真存在） | 5（精简投影） |
 *
 * ### 为什么 `create` / `upsert` 也用全量投影，而部门是 `modifiedEntity`
 *
 * 这是本轮最容易按「跟部门一样」写错的一处。`UserServiceImpl.create` 的最后一句是
 * `findResponseRequired(saved.modifiedEntity.id)`，`upsert` 收尾同样是
 * `findResponseRequired(...)` —— **保存完再按 id 回读一次**，回读走 `responseFetcher`。
 * 部门那边 `PersistentCrudOperations.create` 直接返回 `saveResult.modifiedEntity`
 * （草稿 ∪ 拦截器补的属性），两者结构不同。
 *
 * 实测（`okm252`，JVM `:48095` / 库 `wt_user_probe`，2026-11-24）：
 *
 * ```
 * create keys: ['id','createTime','updateTime','avatar','detailAddress','email','entryDate',
 *   'idCard','loginDate','loginIp','mobile','nation','nativePlace','nickname','realname',
 *   'remark','sex','status','tenantId','userType','username','workNo','deptName','depts',
 *   'roles','posts','deptIds','currentAreaId','roleIds','postIds','sex_dictText',
 *   'status_dictText']                                                        # 32 个
 * get keys: 与 create 逐键相同
 * get = create? True                                                          # 逐字节相等
 * ```
 *
 * 所以 `create` / `upsert` 的响应就是「回读后的整行」，**没有** `updater` / `creator` /
 * `updaterId` / `creatorId` 那四个键（部门有、用户没有）。少写这一段就会让对拍在
 * 「响应键集」上整片红，且纠错方向是反的 —— 会以为是读侧漏了投影。
 *
 * ### 六个别名里只有两个真存在
 *
 * 契约 `MODEL:systemUser.enabledOperations` 是
 * `["DELETE","DELETE_LIST","GET","LIST_BY_CONDITION"]` —— **没有 `SIMPLE_LIST`**、
 * 也没有 `PAGE` / `CREATE` / `UPSERT` / `UPDATE`。但 `/system/user/simple-list` 与
 * `/system/user/list-all-simple` 在 JVM 上是真路由（`SystemUserController.
 * installUserEndpoints` 手写了两条 `get(...)`），而 `list` / `list-all` /
 * `list-simple` 是 **404**。
 *
 * 实测匿名矩阵（`okm252`，JVM `:48088`，GET/POST/PUT/DELETE 四格）：
 *
 * ```
 * /system/user/simple-list             200|401  405|-  405|-  405|-
 * /system/user/list-all-simple         200|401  405|-  405|-  405|-
 * /system/user/list                    404|404  404|404 404|404 404|404
 * /system/user/list-all                404|404  ...
 * /system/user/list-simple             404|404  ...
 * ```
 *
 * 这与角色 / 部门 / 岗位的六个别名**都不一样**：照抄那三个模块会凭空造出四条真路由，
 * 表现出来是匿名探测从 404 变成 401。
 */

/**
 * 提交给读端点的条件集合：参数名 → 原始字符串值。
 *
 * 全是字符串，解析（trim / 逗号切分 / `name[]` 回退）在 `parameterConditions`
 * 里做一次；本层只当搬运工，避免出现第二份会分叉的解析。
 */
export type UserConditions = Readonly<Record<string, readonly string[]>>

/**
 * 用户行形状（`page` / `get` / `create` / `upsert` / `POST list-by-condition`）。
 *
 * 键序即响应里的键顺序（`JSON.stringify` 保序，对拍按字节比）：
 *
 * ```
 * id, createTime, updateTime, avatar, detailAddress, email, entryDate, idCard,
 * loginDate, loginIp, mobile, nation, nativePlace, nickname, realname, remark,
 * sex, status, tenantId, userType, username, workNo,
 * deptName, depts, [currentArea], roles, posts,
 * deptIds, currentAreaId, roleIds, postIds, [sex_dictText], [status_dictText]
 * ```
 *
 * `[currentArea]` / `[sex_dictText]` / `[status_dictText]` 是**有值才出现**的三个：
 * `currentArea` 只在 `currentAreaId` 非空且目标行存在时才有（悬挂 id 实测缺键，
 * 而 `currentAreaId` 仍是那个字符串），两份字典翻译也只在字典里查得到时才有。
 *
 * ## 关联数组的顺序不是「契约」，是 DB 计划
 *
 * `depts` / `roles` / `posts` 各自的顺序 = **一条不带 `ORDER BY` 的主机表查询**
 * （`system_dept` / `system_role` / `system_post`）的返回顺序，与该用户的边行子集取交集。
 * 2026-11-24 实测（`okm252` / JVM `:48095` / 库 `wt_user_probe`）：
 *
 * | 用户 | 边行 ctid 序 | `get` 顺序 | `page` 顺序 |
 * | --- | --- | --- | --- |
 * | `dl01` | 101(0,13), 105(0,60), 103(0,61) | `103,105,101` | 同 |
 * | `2125187632598831104` | 101(0,18), 105(0,19), 103(0,20) | `103,105,101` | 同 |
 *
 * 两列**不同**，说明顺序不是边表插入序 —— 它是 PG 对 `system_dept` 的堆序
 * （`ctid` 序），而单值 `= $1` 与多值 `= any($1)` 会翻转计划。**不要加 `ORDER BY`**：
 * 加了之后「与 JVM 逐字节相同」在别的库上立刻不成立。
 *
 * `simple-list` 一族还有一处独立：同一用户的 `depts` 内部顺序与全量投影**不同**
 * （实测 `simple-list` 是 `101,103` 而 `get` 是 `103,101`），因为两条路径的 `IN`
 * 参数集合不同、PG 计划不同。所以 {@link UserSimpleView.depts} 与
 * {@link UserView.depts} **不能共用同一份顺序**。
 *
 * 前 20 个是实体声明序：`BaseEntity.id` + `BaseDateTime` 两个时间 + `SystemUser`
 * 自己的 19 个标量（`BaseAudit` 的两个审计人**不出现** —— `fetchPaths` 不含它们）；
 * 接着 `deptName`（`@Formula(dependencies = ["depts.name"])`）与三个关联数组、
 * 三个关联 id 视图；`currentAreaId` 由 `fetchPaths` 显式列出；最后两份字典翻译。
 *
 * `null` 值**整个键不出现**（Jimmer 的 `NON_NULL` 序列化）；`currentAreaId` 是唯一
 * 例外 —— 它在 `fetchPaths` 里，实测 `"currentAreaId": null` 恒在。这条区别很细：
 * 按「null 就省键」统一处理会把这一格对拍成差异，且极难看出是它。
 */
export interface UserView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly avatar?: string
  readonly detailAddress?: string
  readonly email?: string
  readonly entryDate?: string
  readonly idCard?: string
  readonly loginDate?: string
  readonly loginIp?: string
  readonly mobile?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly nickname?: string
  readonly realname?: string
  readonly remark?: string
  readonly sex?: string
  readonly status: number
  readonly tenantId?: string
  readonly userType: number
  readonly username: string
  readonly workNo?: string
  /** `@Formula(dependencies = ["depts.name"])`：`depts` 的 name 用 `", "` 连接。 */
  readonly deptName: string
  readonly depts: readonly UserDeptView[]
  /**
   * `currentAreaId` 指向的地区行；**只在目标存在时才有这个键**。
   *
   * 形状 `{id, createTime, updateTime, name, type}` —— 时间戳来自一条**手写
   * 小查询**而不是 `Area` 实体：`system_area` 在两个环境里 schema 不一致
   * （真库 4 列、sqlite 迁移 8 列），实体刻意只声明 4 列（见
   * `entity-model/backend/entities.ts` 的 `Area` 注释）。取不到两列时整个键缺失，
   * `currentArea` 只剩 `{id, name, type}`。
   */
  readonly currentArea?: UserAreaView
  readonly roles: readonly UserRoleView[]
  readonly posts: readonly UserPostView[]
  readonly deptIds: readonly string[]
  /** 在 `fetchPaths` 里：值为 null 时**键在、值 null**（其余可空列是缺键）。 */
  readonly currentAreaId: string | null
  readonly roleIds: readonly string[]
  readonly postIds: readonly string[]
  /** `system_user_sex` 的翻译；键序在 `status_dictText` **之前**。 */
  readonly sex_dictText?: string
  readonly status_dictText?: string
}

/**
 * 用户行里内联的地区（`fetchPaths = ['currentArea']`）。
 *
 * 键序按实测：`id, createTime, updateTime, name, type`。两个时间戳是**可选**的：
 * 真库 `system_area` 只有 `id / name / type / parent_id` 四列，
 * 而 sqlite 的 Flyway 基线有 8 列 —— 读侧手写一条小查询取它们，取不到就省略这两个
 * 键（不是写空串、也不是 `null`）。
 */
export interface UserAreaView {
  readonly id: string
  readonly createTime?: string
  readonly updateTime?: string
  readonly name?: string
  readonly type: number
}

/** 用户行里内联的部门：`SIMPLE_USER_FETCHER` 的 `depts { name() }` 只多取 name。 */
export interface UserDeptView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly email?: string
  readonly leafFlag: boolean
  readonly name?: string
  readonly phone?: string
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly status_dictText?: string
}

/** 用户行里内联的角色：`allScalarFields()` 的标量 + 字典翻译。 */
export interface UserRoleView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  readonly dataScope?: number
  readonly name?: string
  readonly remark?: string
  /**
   * `@Serialized Set<Long>` 的可选字段，**夹在 `remark` 与 `sort` 之间**。
   *
   * 键序不是美观问题：`JSON.stringify` 保序、对拍按字节比，而 JVM 的属性序是
   * 「`allScalarFields()` 的字母序」—— `dataScopeDeptIds` 正好落在 `remark` 之后。
   * 位置挪一格，同一个角色在两端的响应就不是逐字节相同。
   *
   * 只有非空时才有这个键（Jimmer 的 `NON_NULL` 序列化；库里 `data_scope_dept_ids`
   * 为 NULL 的角色 —— 实测 `super_admin` / `common` 都是 —— 整键不出现）。
   * 元素可以合法地是 `null`（见 `role-read.ts` 的 `deptIdsOf`）。
   */
  readonly dataScopeDeptIds?: readonly (string | null)[]
  readonly sort?: number
  readonly status: number
  readonly tenantId?: string
  readonly type?: number
  readonly status_dictText?: string
}

/** 用户行里内联的岗位：`allScalarFields()` 的标量 + 字典翻译。 */
export interface UserPostView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  readonly status: number
  readonly status_dictText?: string
}

/**
 * 精简行形状（`simple-list` / `list-all-simple`）。
 *
 * `SIMPLE_USER_FETCHER` 只 fetch `realname` / `nickname` / `depts { name() }`，
 * 加上 `allScalarFields` 的 `id` 与关联 id 视图 `deptIds`，共 5 个键。
 *
 * 实测（`okm252`）：
 *
 * ```
 * {"id":"…","nickname":"昵称","realname":"真名",
 *  "depts":[{"id":"101","name":"深圳总公司"}],"deptIds":["101"]}
 * ```
 *
 * 三个「不按直觉」的地方：
 *
 * 1. **过滤 `status = 1`**。这条曾经被相反地记过（「实测停用用户仍在列表里」），
 *    2026-11-24 复核证伪：`findSimpleList` 里那句 `where(table.status eq ENABLED_STATUS)`
 *    就是唯一实现，182 实测 137 行（`status = 1` 且租户 2002），把某一行的 `status`
 *    改成 0 它立刻从列表里消失。**照 Kotlin 源码写。**
 * 2. **`nickname` / `realname` 是缺键而不是空串**：`NON_NULL` 序列化，两者都 NULL 时
 *    两个键都不出现（实测 `uprobe1` 那行只有 `id` / `depts` / `deptIds` 三个键）。
 * 3. **顺序是 `id ASC`**：`findSimpleList` 有 `orderBy(table.id.asc())`，实测
 *    `['1','2125179612334608384','…']` 严格升序。
 */
export interface UserSimpleView {
  readonly id: string
  readonly nickname?: string
  readonly realname?: string
  readonly depts: readonly UserSimpleDeptView[]
  readonly deptIds: readonly string[]
}

/** 精简行里内联的部门：只有 `id` 与 `name`。 */
export interface UserSimpleDeptView {
  readonly id: string
  readonly name?: string
}

/** `/system/user/page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface UserPage {
  readonly list: readonly UserView[]
  readonly total: string
}

/**
 * `PUT /system/user/update-password` 的请求体（Kotlin `UserPasswordCommand`）。
 *
 * 两个字段都可空：`id` 缺省走「用户不存在」（业务码 `1002003003`），
 * `password` 缺省走 `密码不能为空`。
 */
export interface UserPasswordCommand {
  readonly id?: string | null
  readonly password?: string | null
}

/** `PUT /system/user/update-status` 的请求体（Kotlin `UserStatusCommand`）。 */
export interface UserStatusCommand {
  readonly id?: string | null
  readonly status?: number | null
}

/**
 * 契约里用户的**业务错误码**（`UserConstants`，逐字照抄）。
 *
 * 用户模块在 JVM 上有一批专用码，和平台通用的 400 / 403 不是一回事：
 * 前端按这些码给不同的 toast，混成 400 会让「账号已存在」显示成「参数错误」。
 */
export const USER_BUSINESS_CODE = {
  /** `用户账号已经存在` */
  USERNAME_EXISTS: 1002003000,
  /** `手机号已经存在` */
  MOBILE_EXISTS: 1002003001,
  /** `邮箱已经存在` */
  EMAIL_EXISTS: 1002003002,
  /** `用户不存在` */
  NOT_EXISTS: 1002003003,
  /** `用户密码校验失败` */
  PASSWORD_FAILED: 1002003005,
  /**
   * `注册功能已关闭`（`USER_REGISTER_DISABLED`）。
   *
   * 由 `UserRegistrationServiceImpl.requireRegistrationEnabled()` 抛出：配置表里
   * `system.user.register-enabled` **严格等于字符串 `true`** 才放行，查不到、
   * 空值、`TRUE`、`1` 一律视为关闭。SQLite 侧没有这条种子行，所以缺省就是关闭。
   */
  USER_REGISTER_DISABLED: 1002003011,
  /**
   * `导入用户数据不能为空！`（`USER_IMPORT_LIST_IS_EMPTY`）。
   *
   * 只有 Excel 导入的第 1 步会抛它：模板一行数据都没有时**不是**回 0，
   * 而是回这个业务码 —— 与岗位/角色那两个通用路径相反（那两个回 `data: 0`）。
   */
  IMPORT_LIST_IS_EMPTY: 1002003004,
  /**
   * `初始密码不能为空`（`USER_IMPORT_INIT_PASSWORD`）。
   *
   * `system.user.init-password` 这条配置缺失或全空白时抛。实测真库里有
   * `123456`（`infra_config.value`），所以正常路径走不到；但把它漏掉会让
   * 「配置被删了」表现成 `密码不能为空`（另一句话、另一个码），排查时先怀疑导入文件。
   */
  IMPORT_INIT_PASSWORD: 1002003009,
} as const

/**
 * `UserConstants.REGISTER_ENABLED_CONFIG_KEY`：用户注册开关在 `infra_config` 的键。
 *
 * 真值只有一条：`system.user.register-enabled`。PG 的基础数据迁移里种了 `true`，
 * SQLite 没有 —— 这与 Kotlin 「查不到即关闭」的判据一致，不要为了「两边都能注册」
 * 补一条迁移。
 */
export const REGISTER_ENABLED_CONFIG_KEY = 'system.user.register-enabled'

/** `UserConstants.ENABLED_STATUS`。 */
export const ENABLED_STATUS = 1

/** `UserConstants.MIN_PASSWORD_LENGTH` / `MAX_PASSWORD_LENGTH`。 */
export const MIN_PASSWORD_LENGTH = 4
export const MAX_PASSWORD_LENGTH = 16

/** `UserConstants.MAX_NICKNAME_LENGTH`。 */
export const MAX_NICKNAME_LENGTH = 30

/**
 * `UserConstants.PROTECTED_ADMIN_USERNAME`：级联删用户时唯一豁免的那个账号。
 *
 * 这是 JVM 常量表里**协议层的缺省值**，与 `system-auth` 的
 * `DEFAULT_ADMIN_USERNAME` 同值。真实判据在 `dept-write.ts` 里从容器取
 * （宿主按 `.env` 的 `ADMIN_USERNAME` 绑），这里只用来兜底并避免
 * `'admin'` 在业务代码里再散落一次。
 *
 * 不从 `@zjarlin/system-auth/backend` import 那个常量：本文件是**模型层**，
 * 只描述「数据长什么样」，引入认证后端的整条 barrel 会让一个纯类型文件的
 * 求值图多出 Elysia 与口令端口。
 */
export const PROTECTED_ADMIN_USERNAME = 'admin'

/** `common_status` 与 `system_user_sex` 两个字典码。 */
export const COMMON_STATUS_DICT = 'common_status'
export const USER_SEX_DICT = 'system_user_sex'

/**
 * `UserConstants.ADMIN_USER_TYPE` = 2。
 *
 * 用户在 JVM 上有三个取值（真库分布：`1` 211 行、`2` 4 行、`9` 2 行），
 * `2` 是「后台管理员」—— 登录、注册、短信登录三处都写它。Excel 导入**应当**也写它，
 * 但 `SystemUserExcelImpl.toImportedSystemUser` 没写，于是
 * `user_type INTEGER NOT NULL` 直接炸成 500（台账记「JVM 已知缺陷」）。
 * 本实现的导入按**意图**补 2，不复刻那个 500。
 */
export const ADMIN_USER_TYPE = 2

/** `UserConstants.USER_INITIAL_PASSWORD_KEY`：初始密码那条系统参数的键。 */
export const USER_INITIAL_PASSWORD_KEY = 'system.user.init-password'
