import { defineEntity, traitsOf } from "./define.ts"
import {
  AUDIT_STAFF,
  BASE_AUDIT,
  CREATE_TIME,
  LOGICAL_DELETED,
  SNOWFLAKE_ID,
  TENANT,
  UPDATE_TIME,
  type ColumnTrait,
} from "./traits.ts"

/**
 * 系统域实体（{@link SYSTEM_ENTITIES} 里 18 张表，逐列对齐 Kotlin `audit-model` 与迁移 SQL）。
 *
 * 三条纪律，都是「不这么做就会静默错」的：
 *
 * 1. **只做映射，不建表**。两个方言的 DDL 归 Flyway（`system-database` 的迁移引擎）；
 *    `synchronize` 永远是 `false`（`platform-db` 已写死），sql.js 也不支持 `synchronize`
 *    会生成的那些 DDL。所以这里**不声明任何索引/外键约束** —— 声明了也不会生效，
 *    只会让人误以为「改实体就改了库」。
 * 2. **编号列用 `bigint`，文本列用 `varchar`，但读取一律走 `CAST` 投影**
 *    （见 `column.ts` 的实测表）。列类型只影响**写入的参数化绑定**与默认投影，
 *    本仓的读侧不用默认投影。
 * 3. **`boolean` 列用 `type: "boolean"`**：sql.js 上 TypeORM 会把它写成 `0`/`1`、
 *    读回 `true`/`false`，与 PostgreSQL 的原生 `boolean` 对齐。测试夹具里那张
 *    `leaf_flag INTEGER` 的表也能用（sql.js 不做类型校验）。
 *
 * 公共列不再用 `...AUDIT_COLUMNS` 展开，而是按 `traits` 组合（见 `traits.ts`）。
 * 列序会因此变一点点：`tenantId` 原先夹在业务列中间，现在落在 trait 块的末尾。
 * **这不影响行为** —— 读侧一律显式列清单 + `CAST`，从不依赖默认投影（见第一条纪律）。
 * 两者的差别不是写法：**能力变成可寻址的数据**，`traitsOf()` 能反推出这张表到底
 * 「有时间戳没时间戳」「有没有租户」，低代码编辑器才能据此决定能不能关掉某一列。
 *
 * 关系（`parent` / `children` / `menus` / `depts` / `roles` / `posts`）**只声明
 * 列与连接表的事实，不声明 TypeORM 的 `relations`**：本仓所有读侧都是手写
 * 投影（为了 `CAST` 与键序），`relations` 的 N+1 式加载一次都用不上；而声明了
 * 就必须维护 `inverseSide`，两处一错就是运行时 `EntityPropertyNotFoundError`。
 * 需要联表时显式 `leftJoin` 或第二条 `IN` 查询 —— 那正是现在读侧在做的事。
 *
 * 列名（`name`）默认不写：由属性名驼峰转蛇形推导（`defineEntity` 的 `columnNameOf`），
 * 全域 151 列里只有 `SystemConfig.key → config_key` 一个例外，它显式覆盖。
 */

/**
 * `system_dept` —— 部门。
 *
 * `leaf_flag` 在 Kotlin 是**持久列**（`SystemDept.kt` 的 `@Column`），不是公式。
 * 别照 `Area.leafFlag`（那个是 `@Formula`）抄过来：部门页的「展开箭头」由这一列
 * 决定，把它当公式不投影会让整棵树的所有节点都被当成叶子。
 */
export const SystemDept = defineEntity("SystemDept", "system_dept", [
  ...BASE_AUDIT,
  TENANT,
], {
  email: { type: "varchar", nullable: true },
  leafFlag: { type: "boolean" },
  name: { type: "varchar", nullable: true },
  phone: { type: "varchar", nullable: true },
  sort: { type: "integer", nullable: true },
  status: { type: "integer" },
  parentId: { type: "bigint", nullable: true },
  leaderUserId: { type: "bigint", nullable: true },
})

/**
 * `system_users` —— 用户。
 *
 * `sex` 是 `TEXT`（不是 int）：`V20260702_173000__system_user_sex_zero_to_null.sql`
 * 把 `0` 改成了 `NULL`，字典 `system_user_sex` 的 value 就是 `"1"` / `"2"`。
 * 声明成 integer 会让「女」读成 `null`。
 *
 * `current_area_id` 指向 `system_area`（它的 `id` 是 32 位 `integer`），所以这一列
 * 是 `integer` 而不是 `bigint` —— 混用会让超范围的值在 PostgreSQL 上 500。
 */
export const SystemUser = defineEntity("SystemUser", "system_users", [
  ...BASE_AUDIT,
  TENANT,
], {
  avatar: { type: "varchar", nullable: true },
  detailAddress: { type: "varchar", nullable: true },
  email: { type: "varchar", nullable: true },
  entryDate: { type: "varchar", nullable: true },
  idCard: { type: "varchar", nullable: true },
  loginDate: { type: "varchar", nullable: true },
  loginIp: { type: "varchar", nullable: true },
  mobile: { type: "varchar", nullable: true },
  nation: { type: "varchar", nullable: true },
  nativePlace: { type: "varchar", nullable: true },
  nickname: { type: "varchar", nullable: true },
  password: { type: "varchar", nullable: true },
  realname: { type: "varchar", nullable: true },
  remark: { type: "varchar", nullable: true },
  sex: { type: "varchar", nullable: true },
  status: { type: "integer" },
  userType: { type: "integer" },
  username: { type: "varchar" },
  workNo: { type: "varchar", nullable: true },
  currentAreaId: { type: "integer", nullable: true },
})

/** `system_menu` —— 菜单。`deptName` 那类 `@Formula` 不落库，不要声明成列。 */
export const SystemMenu = defineEntity("SystemMenu", "system_menu", BASE_AUDIT, {
  alwaysShow: { type: "boolean", nullable: true },
  component: { type: "varchar", nullable: true },
  componentName: { type: "varchar", nullable: true },
  icon: { type: "varchar", nullable: true },
  keepAlive: { type: "boolean", nullable: true },
  name: { type: "varchar" },
  path: { type: "varchar", nullable: true },
  permission: { type: "varchar", nullable: true },
  sort: { type: "integer" },
  type: { type: "integer" },
  visible: { type: "boolean", nullable: true },
  parentId: { type: "bigint", nullable: true },
})

/**
 * `system_role` —— 角色。
 *
 * `data_scope_dept_ids` 是 `@Serialized Set<Long>`：PostgreSQL 上是 `jsonb`，
 * sql.js 上是 `TEXT`。
 *
 * **刻意声明成 `varchar` 而不是 `simple-json`**（实测 `okm252`，`pg` 15.19 + `sql.js` 1.16）：
 *
 * 1. `simple-json` 的写入路径是 `JSON.stringify(value)`，所以传一段**已经拼好的 JSON
 *    文本**会被再套一层引号，只有传 JS 数组才对 —— 而数组元素必然是 `number`，
 *    `JSON.stringify([9223372036854775807])` 输出 `[9223372036854776000]`（double 只有
 *    53 位尾数），19 位部门编号在**进入 SQL 之前**就丢了。
 * 2. 声明成 `varchar` 之后写侧传的是**文本参数**：PostgreSQL 把 `unknown` 参数按目标
 *    列类型隐式转成 `jsonb`（实测 `INSERT ... (jsonb 列) VALUES ($1)` 传
 *    `'[9223372036854775807, 112, null]'` 后 `ids::text` 逐字节等于输入），精度完整；
 *    sql.js 的 TEXT 列原样保存。
 * 3. 读侧两种方言都**不受影响**：本仓所有读都走 `getRawMany()` 的 CAST 投影，
 *    不经过元数据类型 —— `jsonb` 列仍由 `pg` 交回 JS 数组、`sql.js` 交回字符串，
 *    两者都由 `longSetOf()` 归一。
 *
 * 拼字面量必须用 `longSetLiteralOf()`（`entity-model/backend`），不要自己
 * `JSON.stringify` —— 后者会把 19 位编号舍成 `...776000`。
 */
export const SystemRole = defineEntity("SystemRole", "system_role", [
  ...BASE_AUDIT,
  TENANT,
], {
  code: { type: "varchar" },
  dataScope: { type: "integer", nullable: true },
  name: { type: "varchar", nullable: true },
  remark: { type: "varchar", nullable: true },
  dataScopeDeptIds: { type: "varchar", nullable: true },
  sort: { type: "integer", nullable: true },
  status: { type: "integer" },
  type: { type: "integer", nullable: true },
})

/**
 * `system_area` —— 地区。
 *
 * **只有四列**：`V1000.151668242__model_jimmer_generated.sql` 建的是
 * `name / parent_id / id / type`，Kotlin 的 `AREA_TREE_FETCHER` 却要
 * `allScalarFields()`（含 `create_time` 等），实测 182 上 `GET /system/area/tree`
 * 直接 500。TS 侧不复制那条 SQL —— 所以这个实体**刻意不声明
 * `create_time` / `update_time` / `updater` / `creator`**：声明了就会有人在
 * `select()` 里带上它们，然后在真库上撞 `no such column`。
 *
 * 这正是「trait 组合」相对「继承 BaseEntity」的直接收益：它是 17 张表里唯一
 * 一张**一个审计 trait 都不要**的，旧代码只能靠肉眼确认它没展开 `AUDIT_COLUMNS`，
 * 现在 `traits: []` 就是那份声明本身。
 *
 * `id` 是 32 位 `integer`，不能套 {@link SNOWFLAKE_ID}（雪花编号超出 int32 会让
 * PostgreSQL 回 `value out of range for type integer`）。
 *
 * `leafFlag` 是 Kotlin 的 `@Formula`（`children.isEmpty()`），不是列。
 */
export const Area = defineEntity("Area", "system_area", [], {
  id: { type: "integer", primary: true },
  name: { type: "varchar", nullable: true },
  type: { type: "integer" },
  parentId: { type: "integer", nullable: true },
})

/** `system_post` —— 岗位。 */
export const Post = defineEntity("Post", "system_post", BASE_AUDIT, {
  code: { type: "varchar" },
  name: { type: "varchar", nullable: true },
  remark: { type: "varchar", nullable: true },
  sort: { type: "integer", nullable: true },
  status: { type: "integer" },
})

/**
 * `system_dict_data` —— 字典数据。
 *
 * `deleted` 带 `@LogicalDeleted("1")`，读侧必须自己过滤 —— 过滤谓词挂在
 * {@link LOGICAL_DELETED} 这个 trait 上（`readFilter`），不再只是一句注释。
 */
export const DictData = defineEntity("DictData", "system_dict_data", [
  ...BASE_AUDIT,
  LOGICAL_DELETED,
], {
  colorType: { type: "varchar", nullable: true },
  cssClass: { type: "varchar", nullable: true },
  dictType: { type: "varchar" },
  label: { type: "varchar" },
  remark: { type: "varchar", nullable: true },
  sort: { type: "integer", nullable: true },
  status: { type: "integer" },
  value: { type: "varchar" },
})

/** `system_dict_type` —— 字典类型。同样带逻辑删除。 */
export const DictType = defineEntity("DictType", "system_dict_type", [
  ...BASE_AUDIT,
  LOGICAL_DELETED,
], {
  enumOutputMode: { type: "varchar", nullable: true },
  enumOutputPackage: { type: "varchar", nullable: true },
  enumTargetModule: { type: "varchar", nullable: true },
  name: { type: "varchar" },
  ownerPackage: { type: "varchar", nullable: true },
  remark: { type: "varchar", nullable: true },
  status: { type: "integer" },
  type: { type: "varchar" },
})

/**
 * `infra_config` —— 系统参数。
 *
 * **没有 `deleted` 列**（这张表不参与逻辑删除），也没有 `tenant_id`。
 * 属性名叫 `key` 是因为协议里就是 `key`（列名 `config_key` —— 全域唯一的
 * 「蛇形推不出列名」的例外，所以这里必须显式写 `name`）。
 */
export const SystemConfig = defineEntity("SystemConfig", "infra_config", BASE_AUDIT, {
  category: { type: "varchar" },
  key: { type: "varchar", name: "config_key" },
  name: { type: "varchar" },
  remark: { type: "varchar", nullable: true },
  type: { type: "integer" },
  visible: { type: "boolean" },
  value: { type: "varchar" },
})

/**
 * `infra_file` —— 系统文件。
 *
 * 三件与其它实体不同的事，都是 Kotlin `StoredFile.kt` 逐行对出来的：
 *
 * 1. **没有 `deleted` 列**：文件不参与逻辑删除，删除是物理删（`deleteById`）+
 *    对象存储里的 `delete(path)`。套 `LOGICAL_DELETED` 会让读侧带上
 *    `deleted <> 1`，而那张表根本没有这一列 —— SQL 直接报 `no such column`。
 * 2. **`url` 不是列**：Kotlin 侧是 `@Formula(dependencies = ["id"])`，值恒为
 *    `/infra/file/content/$id`，`V20260825_130100__drop_stored_file_url.sql`
 *    已经把列删了。这里同样不声明 —— 需要它的时候由业务层按 id 拼。
 * 3. **`size` 是 `integer`**：Kotlin `val size: Int`，写入时由 `Long` 截断
 *    （`contentLength.toInt()`）。上限因此是 `Int.MAX_VALUE`，与上传侧那条
 *    `MAX_FILE_SIZE_BYTES = 2147483647` 是同一个数，不是巧合。
 *
 * 内容**不在这张表**：字节落在对象存储（PostgreSQL 的 `platform_object_storage`），
 * `path` 是那里的 `object_key`。所以这张表没有 `bytea` 列 —— 也就绕开了
 * 「`DescriptorColumnType` 没有二进制类型」这件事。
 */
export const StoredFile = defineEntity("StoredFile", "infra_file", BASE_AUDIT, {
  name: { type: "varchar", nullable: true },
  path: { type: "varchar" },
  size: { type: "integer" },
  type: { type: "varchar", nullable: true },
  publicAccess: { type: "boolean" },
  contentSha256: { type: "varchar", nullable: true },
})

/**
 * `system_menu_metadata` —— 菜单元数据覆盖（菜单目录同步用）。
 *
 * `id` 是 `VARCHAR(512)`，不是编号 —— 所以不套 {@link SNOWFLAKE_ID}；
 * 这张表也没有任何审计列。
 */
export const MenuMetadata = defineEntity("MenuMetadata", "system_menu_metadata", [], {
  id: { type: "varchar", primary: true },
  application: { type: "varchar" },
  menuId: { type: "bigint" },
  defaults: { type: "varchar" },
  overrides: { type: "varchar" },
  applied: { type: "varchar" },
  active: { type: "boolean" },
})

/**
 * `lowcode_runtime_contract` —— 低代码运行时契约。
 *
 * `route_config` 与 `contract_config` **恰好一个非空**（表上有 CHECK 约束），
 * 所以两者都可空、由写侧保证。`contract_key` 是主键（协议里叫 `contractKey`）。
 */
export const LowcodeRuntimeContract = defineEntity(
  "LowcodeRuntimeContract",
  "lowcode_runtime_contract",
  [],
  {
    contractKey: { type: "varchar", primary: true },
    targetModule: { type: "varchar" },
    routeConfig: { type: "varchar", nullable: true },
    contractConfig: { type: "varchar", nullable: true },
  },
)

/** `runtime_resource` —— 运行时资源登记（宿主侧）。`definition` 是整段 avue option，不是实体列。 */
export const RuntimeResource = defineEntity("RuntimeResource", "runtime_resource", [], {
  code: { type: "varchar", primary: true },
  definition: { type: "varchar" },
})

/**
 * 关联表（`role_menu_mapping` / `system_user_role` / `system_user_dept` / `system_user_post`）。
 *
 * 四个都是**复合主键**、没有自增列、没有审计列。声明它们是必要的：`system_menu` 与
 * `system_role` 之间的多对多在 Kotlin 侧没有中间实体，写侧却要直接对
 * `role_menu_mapping` 做增删 —— 没有实体就只能手写 SQL，而那正是本轮要消掉的东西。
 *
 * 用户的建模口径「套集合对象 = 多对多，单个对象 = 多对一」在这里的落法是：
 * `SystemRole.menus` 那种集合在 TS 侧**不声明成 `relations`**（读侧全手写投影，
 * 声明了只会多一份要维护的 `inverseSide`），而是由这四张表的实体承担
 * 「边」的事实。集合语义由 `IN (…)` 的第二条查询体现 —— 不靠 ORM 加载，
 * 靠这四张表本身可以被 `INSERT` / `DELETE`。
 */
export const RoleMenuMapping = defineEntity("RoleMenuMapping", "role_menu_mapping", [], {
  roleId: { type: "bigint", primary: true },
  menuId: { type: "bigint", primary: true },
})

export const SystemUserRole = defineEntity("SystemUserRole", "system_user_role", [], {
  userId: { type: "bigint", primary: true },
  roleId: { type: "bigint", primary: true },
})

export const SystemUserDept = defineEntity("SystemUserDept", "system_user_dept", [], {
  userId: { type: "bigint", primary: true },
  deptId: { type: "bigint", primary: true },
})

export const SystemUserPost = defineEntity("SystemUserPost", "system_user_post", [], {
  userId: { type: "bigint", primary: true },
  postId: { type: "bigint", primary: true },
})

/**
 * `system_user_preference` —— 登录用户按应用保存的设置中心偏好。
 *
 * 复合主键 `(user_id, application)`，**没有 `id`、没有审计列**：这张表由
 * `V20261121_100000__system_user_preference.sql` 独立创建，只带 `update_time`。
 * 因此它一个审计 trait 都不要 —— 声明了 `create_time` / `updater` 之后任何
 * `select()` 都会在真库上撞 `no such column`（与 `Area` 同一类坑）。
 *
 * `value` 是整段 JSON，但**不声明成 `simple-json`**：协议要求「服务端原样保存
 * 客户端字符串」，声明成 `simple-json` 会让 TypeORM 在写入前再 `JSON.stringify`
 * 一次（双重编码），读回时又只能靠 `typeof` 猜。保持 `varchar`，编码/解码留在
 * `UserPreferenceService`（那里要按 4 MB 上限判断，也要处理历史坏值）。
 */
export const SystemUserPreference = defineEntity("SystemUserPreference", "system_user_preference", [], {
  userId: { type: "bigint", primary: true },
  application: { type: "varchar", primary: true },
  value: { type: "varchar" },
  updateTime: { type: "varchar" },
})

/**
 * 全部实体，按登记顺序。
 *
 * `registerGrmModels()` 用这份清单一次建模型（宿主的 `backend-ts/src/app/grm-models.ts`）。
 * **顺序不重要**（ts-grm 按模型名登记，与列表顺序无关），保持「业务表 → 关联表」
 * 只是为了让报错时的模型清单好读。
 */
export const SYSTEM_ENTITIES = [
  SystemDept,
  SystemUser,
  SystemMenu,
  SystemRole,
  Area,
  Post,
  DictData,
  DictType,
  SystemConfig,
  MenuMetadata,
  LowcodeRuntimeContract,
  RuntimeResource,
  StoredFile,
  RoleMenuMapping,
  SystemUserRole,
  SystemUserDept,
  SystemUserPost,
  SystemUserPreference,
] as const

/**
 * 每张表用到的 trait —— 供低代码编辑器判断「这列是不是某个可开关的能力」。
 *
 * 由 {@link traitsOf} 从列定义反推，不另存一份登记：两份真相必然漂移，而这里
 * 漂移的后果是编辑器把「更新时间」显示成「业务字段」，用户关掉它就真的丢了一列。
 */
export const SYSTEM_ENTITY_TRAITS: Readonly<Record<string, readonly ColumnTrait[]>> =
  Object.fromEntries(SYSTEM_ENTITIES.map((entity) => [
    entity.name,
    traitsOf(entity.columns),
  ]))
