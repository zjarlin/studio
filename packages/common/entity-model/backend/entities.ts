import { EntitySchema } from "typeorm"

/**
 * 系统域实体（16 张表，逐列对齐 Kotlin `audit-model` 与迁移 SQL）。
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
 * 关系（`parent` / `children` / `menus` / `depts` / `roles` / `posts`）**只声明
 * 列与连接表的事实，不声明 TypeORM 的 `relations`**：本仓所有读侧都是手写
 * 投影（为了 `CAST` 与键序），`relations` 的 N+1 式加载一次都用不上；而声明了
 * 就必须维护 `inverseSide`，两处一错就是运行时 `EntityPropertyNotFoundError`。
 * 需要联表时显式 `leftJoin` 或第二条 `IN` 查询 —— 那正是现在读侧在做的事。
 */

/** `BaseEntity` + `BaseAudit` 的公共列，所有系统表都有（`system_area` 除外，见该实体）。 */
const AUDIT_COLUMNS = {
  createTime: { type: "varchar" as const, name: "create_time" },
  updateTime: { type: "varchar" as const, name: "update_time", nullable: true },
  updater: { type: "bigint" as const, name: "updater", nullable: true },
  creator: { type: "bigint" as const, name: "creator", nullable: true },
}

/** 逻辑删除列（`@LogicalDeleted("1")`）：读侧必须自己补 `deleted <> 1`。 */
const DELETED_COLUMN = { type: "integer" as const, default: 0 }

/**
 * `system_dept` —— 部门。
 *
 * `leaf_flag` 在 Kotlin 是**持久列**（`SystemDept.kt` 的 `@Column`），不是公式。
 * 别照 `Area.leafFlag`（那个是 `@Formula`）抄过来：部门页的「展开箭头」由这一列
 * 决定，把它当公式不投影会让整棵树的所有节点都被当成叶子。
 */
export const SystemDept = new EntitySchema({
  name: "SystemDept",
  tableName: "system_dept",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    email: { type: "varchar", nullable: true },
    leafFlag: { type: "boolean", name: "leaf_flag" },
    name: { type: "varchar", nullable: true },
    phone: { type: "varchar", nullable: true },
    sort: { type: "integer", nullable: true },
    status: { type: "integer" },
    tenantId: { type: "bigint", name: "tenant_id", nullable: true },
    parentId: { type: "bigint", name: "parent_id", nullable: true },
    leaderUserId: { type: "bigint", name: "leader_user_id", nullable: true },
  },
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
export const SystemUser = new EntitySchema({
  name: "SystemUser",
  tableName: "system_users",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    avatar: { type: "varchar", nullable: true },
    detailAddress: { type: "varchar", name: "detail_address", nullable: true },
    email: { type: "varchar", nullable: true },
    entryDate: { type: "varchar", name: "entry_date", nullable: true },
    idCard: { type: "varchar", name: "id_card", nullable: true },
    loginDate: { type: "varchar", name: "login_date", nullable: true },
    loginIp: { type: "varchar", name: "login_ip", nullable: true },
    mobile: { type: "varchar", nullable: true },
    nation: { type: "varchar", nullable: true },
    nativePlace: { type: "varchar", name: "native_place", nullable: true },
    nickname: { type: "varchar", nullable: true },
    password: { type: "varchar", nullable: true },
    realname: { type: "varchar", nullable: true },
    remark: { type: "varchar", nullable: true },
    sex: { type: "varchar", nullable: true },
    status: { type: "integer" },
    tenantId: { type: "bigint", name: "tenant_id", nullable: true },
    userType: { type: "integer", name: "user_type" },
    username: { type: "varchar" },
    workNo: { type: "varchar", name: "work_no", nullable: true },
    currentAreaId: { type: "integer", name: "current_area_id", nullable: true },
  },
})

/** `system_menu` —— 菜单。`deptName` 那类 `@Formula` 不落库，不要声明成列。 */
export const SystemMenu = new EntitySchema({
  name: "SystemMenu",
  tableName: "system_menu",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    alwaysShow: { type: "boolean", name: "always_show", nullable: true },
    component: { type: "varchar", nullable: true },
    componentName: { type: "varchar", name: "component_name", nullable: true },
    icon: { type: "varchar", nullable: true },
    keepAlive: { type: "boolean", name: "keep_alive", nullable: true },
    name: { type: "varchar" },
    path: { type: "varchar", nullable: true },
    permission: { type: "varchar", nullable: true },
    sort: { type: "integer" },
    status: { type: "integer" },
    type: { type: "integer" },
    visible: { type: "boolean", nullable: true },
    parentId: { type: "bigint", name: "parent_id", nullable: true },
  },
})

/**
 * `system_role` —— 角色。
 *
 * `data_scope_dept_ids` 是 `@Serialized Set<Long>`：PostgreSQL 上是 `jsonb`
 * （驱动交回 JS 数组），sql.js 上是 `TEXT`（交回 `"[112,100]"` 字符串）。
 * 声明成 `simple-json` 能让**写入**两端一致（都走 `JSON.stringify`），
 * 读取仍要用 `longSetOf()` 归一 —— 因为读侧走的是 raw 投影，不过 TypeORM 的转换器。
 */
export const SystemRole = new EntitySchema({
  name: "SystemRole",
  tableName: "system_role",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    code: { type: "varchar" },
    dataScope: { type: "integer", name: "data_scope", nullable: true },
    name: { type: "varchar", nullable: true },
    remark: { type: "varchar", nullable: true },
    dataScopeDeptIds: { type: "simple-json", name: "data_scope_dept_ids", nullable: true },
    sort: { type: "integer", nullable: true },
    status: { type: "integer" },
    tenantId: { type: "bigint", name: "tenant_id", nullable: true },
    type: { type: "integer", nullable: true },
  },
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
 * `leafFlag` 是 Kotlin 的 `@Formula`（`children.isEmpty()`），不是列。
 */
export const Area = new EntitySchema({
  name: "Area",
  tableName: "system_area",
  columns: {
    id: { type: "integer", primary: true },
    name: { type: "varchar", nullable: true },
    type: { type: "integer" },
    parentId: { type: "integer", name: "parent_id", nullable: true },
  },
})

/** `system_post` —— 岗位。 */
export const Post = new EntitySchema({
  name: "Post",
  tableName: "system_post",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    code: { type: "varchar" },
    name: { type: "varchar", nullable: true },
    remark: { type: "varchar", nullable: true },
    sort: { type: "integer", nullable: true },
    status: { type: "integer" },
  },
})

/** `system_dict_data` —— 字典数据。`deleted` 带 `@LogicalDeleted("1")`，读侧必须自己过滤。 */
export const DictData = new EntitySchema({
  name: "DictData",
  tableName: "system_dict_data",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    deleted: DELETED_COLUMN,
    colorType: { type: "varchar", name: "color_type", nullable: true },
    cssClass: { type: "varchar", name: "css_class", nullable: true },
    dictType: { type: "varchar", name: "dict_type" },
    label: { type: "varchar" },
    remark: { type: "varchar", nullable: true },
    sort: { type: "integer", nullable: true },
    status: { type: "integer" },
    value: { type: "varchar" },
  },
})

/** `system_dict_type` —— 字典类型。 */
export const DictType = new EntitySchema({
  name: "DictType",
  tableName: "system_dict_type",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    deleted: DELETED_COLUMN,
    enumOutputMode: { type: "varchar", name: "enum_output_mode", nullable: true },
    enumOutputPackage: { type: "varchar", name: "enum_output_package", nullable: true },
    enumTargetModule: { type: "varchar", name: "enum_target_module", nullable: true },
    name: { type: "varchar" },
    ownerPackage: { type: "varchar", name: "owner_package", nullable: true },
    remark: { type: "varchar", nullable: true },
    status: { type: "integer" },
    type: { type: "varchar" },
  },
})

/**
 * `infra_config` —— 系统参数。
 *
 * **没有 `deleted` 列**（这张表不参与逻辑删除），也没有 `remark` 之外的可空文本。
 * 属性名叫 `key` 是因为协议里就是 `key`（列名 `config_key`）。
 */
export const SystemConfig = new EntitySchema({
  name: "SystemConfig",
  tableName: "infra_config",
  columns: {
    id: { type: "bigint", primary: true },
    ...AUDIT_COLUMNS,
    category: { type: "varchar" },
    key: { type: "varchar", name: "config_key" },
    name: { type: "varchar" },
    remark: { type: "varchar", nullable: true },
    type: { type: "integer" },
    visible: { type: "boolean" },
    value: { type: "varchar" },
  },
})

/** `system_menu_metadata` —— 菜单元数据覆盖（菜单目录同步用）。`id` 是 `VARCHAR(512)`，不是编号。 */
export const MenuMetadata = new EntitySchema({
  name: "MenuMetadata",
  tableName: "system_menu_metadata",
  columns: {
    id: { type: "varchar", primary: true },
    application: { type: "varchar" },
    menuId: { type: "bigint", name: "menu_id" },
    defaults: { type: "varchar" },
    overrides: { type: "varchar" },
    applied: { type: "varchar" },
    active: { type: "boolean" },
  },
})

/**
 * `lowcode_runtime_contract` —— 低代码运行时契约。
 *
 * `route_config` 与 `contract_config` **恰好一个非空**（表上有 CHECK 约束），
 * 所以两者都可空、由写侧保证。`contract_key` 是主键（协议里叫 `contractKey`）。
 */
export const LowcodeRuntimeContract = new EntitySchema({
  name: "LowcodeRuntimeContract",
  tableName: "lowcode_runtime_contract",
  columns: {
    contractKey: { type: "varchar", name: "contract_key", primary: true },
    targetModule: { type: "varchar", name: "target_module" },
    routeConfig: { type: "varchar", name: "route_config", nullable: true },
    contractConfig: { type: "varchar", name: "contract_config", nullable: true },
  },
})

/** `runtime_resource` —— 运行时资源登记（宿主侧）。`definition` 是整段 avue option，不是实体列。 */
export const RuntimeResource = new EntitySchema({
  name: "RuntimeResource",
  tableName: "runtime_resource",
  columns: {
    code: { type: "varchar", primary: true },
    definition: { type: "varchar" },
  },
})

/**
 * 关联表（`role_menu_mapping` / `system_user_role` / `system_user_dept` / `system_user_post`）。
 *
 * 四个都是**复合主键**、没有自增列。声明它们是必要的：`system_menu` 与
 * `system_role` 之间的多对多在 Kotlin 侧没有中间实体，写侧却要直接对
 * `role_menu_mapping` 做增删 —— 没有实体就只能手写 SQL，而那正是本轮要消掉的东西。
 */
export const RoleMenuMapping = new EntitySchema({
  name: "RoleMenuMapping",
  tableName: "role_menu_mapping",
  columns: {
    roleId: { type: "bigint", name: "role_id", primary: true },
    menuId: { type: "bigint", name: "menu_id", primary: true },
  },
})

export const SystemUserRole = new EntitySchema({
  name: "SystemUserRole",
  tableName: "system_user_role",
  columns: {
    userId: { type: "bigint", name: "user_id", primary: true },
    roleId: { type: "bigint", name: "role_id", primary: true },
  },
})

export const SystemUserDept = new EntitySchema({
  name: "SystemUserDept",
  tableName: "system_user_dept",
  columns: {
    userId: { type: "bigint", name: "user_id", primary: true },
    deptId: { type: "bigint", name: "dept_id", primary: true },
  },
})

export const SystemUserPost = new EntitySchema({
  name: "SystemUserPost",
  tableName: "system_user_post",
  columns: {
    userId: { type: "bigint", name: "user_id", primary: true },
    postId: { type: "bigint", name: "post_id", primary: true },
  },
})

/**
 * 全部实体，按登记顺序。
 *
 * `db.registerEntities('entity-model', SYSTEM_ENTITIES)` 一次注册。
 * **顺序不重要**（TypeORM 按元数据名建表，不按声明顺序），保持「业务表 → 关联表」
 * 只是为了让 `entityNames()` 的输出好读。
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
  RoleMenuMapping,
  SystemUserRole,
  SystemUserDept,
  SystemUserPost,
] as const
