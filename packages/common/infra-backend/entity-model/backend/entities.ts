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
 * 系统域实体（{@link SYSTEM_ENTITIES} 里 22 张表，逐列对齐 Kotlin `audit-model` 与迁移 SQL）。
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

/**
 * `system_menu` —— 菜单。`deptName` 那类 `@Formula` 不落库，不要声明成列。
 *
 * ## 两个已删的列不要再声明回来
 *
 * | 列 | 删它的迁移 | 症状（声明还在时） |
 * | --- | --- | --- |
 * | `status` | `V20261124_120000__drop_menu_status.sql` | `3764` 轮已删 |
 * | `alwaysShow`（`always_show`） | `V20261217_100000__drop_menu_always_show.sql` | 声明留在本文件里，**任何按整表读的模型路径**都会拼出一条引用不存在列的 SQL |
 *
 * `always_show` 留在本文件直到 2026-12-04：迁移删了列、读侧列清单删了、
 * 前端表单也删了，只有这一处实体声明没跟。它不是「类型宽松一点」的问题 ——
 * `entity-model-bridge` 的结构对拍（真迁移链建库 → 逐列比）两种方言同时红：
 * `SystemMenu.system_menu: 缺列 always_show`。判据是「声明出来的每一列必须真的在表里」，
 * 反方向（表里多一列没声明）不查，因为那正是退役列的形态。
 *
 * 别把它当成「留个兼容字段无妨」：`grm-db` 的 `queries()` 按声明拼投影，
 * 声明一个不存在的列 = 每条读这张表的路由都可能带上它。
 */
export const SystemMenu = defineEntity("SystemMenu", "system_menu", BASE_AUDIT, {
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
  deletable: { type: "boolean" },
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
 * `system_sms_channel` —— 短信渠道。
 *
 * 三张 SMS 业务表（channel / template / log）**都没有 `tenant_id`**，所以一个
 * `TENANT` trait 都不挂：挂上去任何 `select()` 都会在真库上撞 `no such column`。
 * 只有验证码表 `system_sms_code` 带租户列。
 *
 * `api_key` / `api_secret` 是 `TEXT`（PG 侧由
 * `V1000.1839662834.20260728215718__model_jimmer_generated.sql` 从
 * `VARCHAR(255)` 改成 `TEXT`），声明成 `varchar` 只是为了走 `prop.str(255)` ——
 * 长度不进 DDL。
 *
 * 这两列在**读**响应里不出现（契约 `excludePaths: ["apiKey","apiSecret"]`），但在
 * **写**响应里出现（`modifiedEntity` 是草稿 ∪ 拦截器补的属性，`excludePaths` 只作用于
 * 读侧的 `responseFetcher`）。`s14.py` 实测：`create` 回 15 个键（含这两个），
 * `get` / `page` / `simple-list` 回 9 个键（不含这两个、也不含 `callbackUrl` 之外的空列）。
 */
export const SmsChannel = defineEntity("SmsChannel", "system_sms_channel", [...BASE_AUDIT], {
  apiKey: { type: "varchar", nullable: true },
  apiSecret: { type: "varchar", nullable: true },
  callbackUrl: { type: "varchar", nullable: true },
  code: { type: "varchar" },
  remark: { type: "varchar", nullable: true },
  signature: { type: "varchar" },
  status: { type: "integer" },
})

/**
 * `system_sms_template` —— 短信模板。
 *
 * `params` 是 `List<String>`（PG `jsonb`、SQLite `TEXT`）。与
 * {@link SystemRole} 的 `dataScopeDeptIds` **同样声明成 `varchar`**：本仓的读侧
 * 要把原文交给 service 自己解析（`s9b.py` 实测「`[]` 只命中库里真为 `[]` 的行」
 * 这种有序等值判定依赖原文），写侧也要自己拼字面量 —— `simple-json` 会在写入前
 * 再 `JSON.stringify` 一次，得到双重编码。
 *
 * `channelId` 是 `@JoinColumn(name = "channel_id", foreignKeyType = FAKE)` 的 id 视图：
 * 库里**没有外键约束**，指向不存在的渠道时读侧把 `channel` 整块省掉、`channelId`
 * 一律回 `null`（`s16.py` 实测 `channel_id=999999` → `"channelId":null`）。
 */
export const SmsTemplate = defineEntity("SmsTemplate", "system_sms_template", [...BASE_AUDIT], {
  apiTemplateId: { type: "varchar", nullable: true },
  code: { type: "varchar" },
  content: { type: "varchar" },
  name: { type: "varchar" },
  remark: { type: "varchar", nullable: true },
  status: { type: "integer" },
  type: { type: "integer" },
  params: { type: "varchar", nullable: true },
  channelId: { type: "bigint", nullable: true },
})

/**
 * `system_sms_log` —— 短信发送日志。
 *
 * **21 个业务列全部可空**（`s8.py` 同批实测口径）：`create {}` 就能建成一行，
 * 契约里连一个 `required && createWritable` 的标量都没有。
 *
 * `templateParams` 是 `Map<String,String>`（`jsonb`）：`s11.py` 实测
 * `list-by-condition` 传 `{"templateParams":{"code":"1"}}` 是**真按 jsonb 值等值**
 * 过滤的 —— 这是本仓唯一一处「对象形状进 WHERE」的地方，判据在
 * `system-api` 的 `jsonArray` 之外另有一条 `equals`。
 */
export const SmsLog = defineEntity("SmsLog", "system_sms_log", [...BASE_AUDIT], {
  apiReceiveCode: { type: "varchar", nullable: true },
  apiReceiveMsg: { type: "varchar", nullable: true },
  apiRequestId: { type: "varchar", nullable: true },
  apiSendCode: { type: "varchar", nullable: true },
  apiSendMsg: { type: "varchar", nullable: true },
  apiSerialNo: { type: "varchar", nullable: true },
  apiTemplateId: { type: "varchar", nullable: true },
  channelCode: { type: "varchar", nullable: true },
  mobile: { type: "varchar", nullable: true },
  receiveStatus: { type: "integer", nullable: true },
  receiveTime: { type: "varchar", nullable: true },
  sendStatus: { type: "integer", nullable: true },
  sendTime: { type: "varchar", nullable: true },
  templateCode: { type: "varchar", nullable: true },
  templateContent: { type: "varchar", nullable: true },
  templateType: { type: "integer", nullable: true },
  userId: { type: "bigint", nullable: true },
  userType: { type: "integer", nullable: true },
  templateParams: { type: "varchar", nullable: true },
  channelId: { type: "bigint", nullable: true },
  templateId: { type: "bigint", nullable: true },
})

/**
 * `system_sms_code` —— 短信验证码（内部存储，**没有 Controller**）。
 *
 * 契约 `MODEL:authSmsCode` 的 `generateController: true` 但 `enabledOperations: []`，
 * 于是 `/system/auth-sms-code/**` 在 JVM 上 16 条路径全 404（`s4.py` 实测）。
 * 这张表只有 {@link SmsCodeStore} 这类内部服务在读写，TS 侧也不注册任何端点。
 *
 * `used` 是**布尔**：PG 原生 `boolean`，SQLite `INTEGER`（0/1）。声明成
 * `type: "boolean"` 而不是 integer 是必须的 —— `grm-db` 的 `booleanPropOf()`
 * 为可空布尔列绕开了 `prop.bool()` 的 `toBoolean(null) === true` 缺陷，
 * 而这里虽然 NOT NULL，同一份 prop 也保证了 sql.js 的 `0`/`1` 读回真假。
 *
 * 唯一的带 `TENANT` 的 SMS 表（PG DDL 里就有 `tenant_id BIGINT`）。
 */
export const AuthSmsCode = defineEntity("AuthSmsCode", "system_sms_code", [
  ...BASE_AUDIT,
  TENANT,
], {
  mobile: { type: "varchar" },
  code: { type: "varchar" },
  createIp: { type: "varchar" },
  scene: { type: "integer" },
  todayIndex: { type: "integer" },
  used: { type: "boolean" },
  usedTime: { type: "varchar", nullable: true },
  usedIp: { type: "varchar", nullable: true },
})

/**
 * `system_oauth2_access_token` —— OAuth2 访问令牌。
 *
 * ## 为什么它在实体清单里，而这张表的端点却是手写的
 *
 * 两件事：**读它**（`/system/oauth2-token/page`）需要描述符与一份列声明 ——
 * `grm-db` 的 `pages()` 按描述符拼投影，而描述符只能从实体声明投影出来
 * （`modelOfDescriptor` 见 `grm-db/backend/model.ts` 文件头）；
 * **它的端点**由 `system-oauth2` 的 `TokenController` 手写，因为它那三条端点的
 * 判据与通用 CRUD 相反（分页参数必填、查询条件全忽略、删除恒回 `true`），
 * 见 `system-oauth2/backend/service/token-read.ts` 文件头的实测表。
 *
 * ## 列按 `information_schema` 逐列对齐
 *
 * 十四个列，`client_id` / `access_token` / `refresh_token` / `expires_time` /
 * `user_id` / `user_type` / `create_time` 都是 `NOT NULL`；`tenant_id` /
 * `update_time` / `updater` / `creator` / `user_info` / `scopes` 可空。
 *
 * 三个**故意**的选择：
 *
 * | 列 | 声明成 | 为什么 |
 * | --- | --- | --- |
 * | `scopes` / `user_info` | `simple-json` | 库里的 `jsonb`，响应里是 JSON 值。声明成 `varchar` 也能读（`grm-db` 投影成 `cast(… as text)`），但 `simple-json` 让「这是一段 JSON」成为声明本身 |
 * | `expires_time` | `varchar` | 与全仓其余时间列同一口径（`CREATE_TIME` 也是 `varchar`）：写侧传 `yyyy-MM-dd HH:mm:ss` 文本，读侧按文本取，不经过 `Date`（那会丢微秒） |
 * | `user_type` | `integer` | 库里是 `integer`，不是 `bigint` |
 *
 * 不套 `SNOWFLAKE_ID` 的原因：它的 `id` 是 `BIGINT` 但**没有** `nextval` /
 * identity（建表 SQL 里是裸 `INTEGER NOT NULL PRIMARY KEY`，与 `AuthSmsCode` 同形），
 * 发号由应用侧做。套上那个 trait 会让「新建」路径以为库会补值。
 */
export const OAuth2AccessToken = defineEntity(
  "OAuth2AccessToken",
  "system_oauth2_access_token",
  [...BASE_AUDIT, TENANT],
  {
    accessToken: { type: "varchar" },
    refreshToken: { type: "varchar" },
    clientId: { type: "varchar" },
    scopes: { type: "simple-json", nullable: true },
    userInfo: { type: "simple-json", nullable: true },
    userId: { type: "bigint" },
    userType: { type: "integer" },
    expiresTime: { type: "varchar" },
  },
)

/**
 * `system_oauth2_client`：OAuth2 客户端登记。
 *
 * 补这一条的起因是 **OAuth2 协议端点**（`/system/oauth2/token` 等五条）
 * 要按 `client_id` 查这一行 —— 而 `db.selects()` / `db.inserts()` 只认
 * **已登记的描述符**（见 `grm-db/backend/model.ts` 的文件头）。没有这份声明，
 * 那五条端点第一次调用就会抛「没有这个模型」，症状看起来像「路由没挂上」。
 *
 * ## 四个 `jsonb` 列都声明成 `simple-json` 且 `nullable`
 *
 * 实测（`wt_asset_cmp_ts` / `wt_imp_jvm` 两侧一致）：五行里有三行的
 * `authorized_grant_types` 与 `scopes` 都是 `NULL`，另两行是 `["g"]` / `["s"]`
 * 这种一元素数组。声明成 `nullable: false` 会让读那些行时抛「列是 null」，
 * 而 JVM 上它是正常可读的（`null` 参与 `grantSupported()` 判定为
 * 「不支持任何 grant」）。
 *
 * ## `secret` 是 `nullable`，且**不能**在读取侧补默认值
 *
 * 实测：`cid1` 的 `secret` 是 `NULL`，而用它的 `client_id` 打
 * `check-token` 回 `1002020006 无效 client_secret: ******` —— 也就是说
 * `NULL` 参与比较且永不相等。补一个 `''` 默认值会让「没设密钥的客户端」
 * 变成「空密钥即可通过」，那是一条越权。
 */
export const OAuth2Client = defineEntity(
  "OAuth2Client",
  "system_oauth2_client",
  [...BASE_AUDIT],
  {
    clientId: { type: "varchar" },
    name: { type: "varchar" },
    logo: { type: "varchar" },
    description: { type: "varchar", nullable: true },
    status: { type: "integer" },
    secret: { type: "varchar", nullable: true },
    accessTokenValiditySeconds: { type: "integer" },
    refreshTokenValiditySeconds: { type: "integer" },
    redirectUris: { type: "simple-json", nullable: true },
    authorizedGrantTypes: { type: "simple-json", nullable: true },
    scopes: { type: "simple-json", nullable: true },
    autoApproveScopes: { type: "simple-json", nullable: true },
    authorities: { type: "simple-json", nullable: true },
    resourceIds: { type: "simple-json", nullable: true },
    additionalInformation: { type: "varchar", nullable: true },
  },
)

/**
 * `system_oauth2_refresh_token`：刷新令牌。
 *
 * 与 `OAuth2AccessToken` 分开登记而不是复用同一份：两张表的列不同
 * （这张没有 `user_info` / `access_token`，有 `refresh_token` 做主键位），
 * 而 `refresh_token` 这条 grant 要按它查行 —— 复用会让「查刷新令牌」
 * 变成「查访问令牌表里的 refresh_token 列」，而那两处的内容不一定同步
 * （实测 `client_credentials` 签出的两行都写了，但历史行未必）。
 *
 * `tenant_id` 可空：`client_credentials` 签出的行实测 `tenant_id` 是 `NULL`。
 */
export const OAuth2RefreshToken = defineEntity(
  "OAuth2RefreshToken",
  "system_oauth2_refresh_token",
  [...BASE_AUDIT, TENANT],
  {
    refreshToken: { type: "varchar" },
    clientId: { type: "varchar" },
    scopes: { type: "simple-json", nullable: true },
    userId: { type: "bigint" },
    userType: { type: "integer" },
    expiresTime: { type: "varchar" },
  },
)

/**
 * 全部实体，按登记顺序。
 *
 * `registerGrmModels()` 用这份清单一次建模型（宿主的 `backend-ts/src/app/grm-models.ts`）。
 * **顺序不重要**（ts-grm 按模型名登记，与列表顺序无关），保持「业务表 → 关联表」
 * 只是为了让报错时的模型清单好读。
 */
/**
 * `system_operate_log` —— 操作日志（`system/logger` 的四张表之一）。
 *
 * 四张日志表共用同一组 trait：雪花主键、创建/更新时间、审计两列、租户隔离、
 * 逻辑删除。逐列与 `V20260811_*__system_logger*.sql` 对齐（本机真库
 * `\d system_operate_log` 复核过：`type` / `sub_type` / `action` 是 `text NOT NULL`，
 * `biz_id bigint NOT NULL`，`extra` / `request_*` / `user_*` / `trace_id` 可空）。
 *
 * ## 为什么这些 `text` 列声明成 `varchar`
 *
 * `ColumnType` 里没有 `text`，而本仓的 `varchar` 只用于**建元数据**、从不生成 DDL
 * （见文件头第 1 条）。读侧没有长度约束，写侧 `grm-db` 也不校验长度，
 * 所以 `text` 与 `varchar(255)` 在本仓是同一个东西 —— 为一个没人读的长度位
 * 新增一种列类型，只会让低代码编辑器的类型表多一格它演进不动的枚举。
 */
export const OperateLog = defineEntity("OperateLog", "system_operate_log", [
  ...BASE_AUDIT,
  TENANT,
  LOGICAL_DELETED,
], {
  action: { type: "varchar" },
  bizId: { type: "bigint" },
  extra: { type: "varchar", nullable: true },
  requestMethod: { type: "varchar", nullable: true },
  requestUrl: { type: "varchar", nullable: true },
  subType: { type: "varchar" },
  traceId: { type: "varchar", nullable: true },
  type: { type: "varchar" },
  userAgent: { type: "varchar", nullable: true },
  userId: { type: "bigint", nullable: true },
  userIp: { type: "varchar", nullable: true },
})

/**
 * `system_login_log` —— 登录日志。
 *
 * `result` 是**整数**（0 = 成功，见字典 `system_login_result`），不是布尔：
 * 契约 `MODEL:loginLog` 的 `status` 参数用 `STATE_SWITCH` 把它映射成
 * 「true → `= 0`、false → `> 0`」（`/root/wt-probe/logger/p3.py` 实测：
 * `status=true` 回 989 行、`false` 回 118 行，两者之和 = 该租户总行数）。
 */
export const LoginLog = defineEntity("LoginLog", "system_login_log", [
  ...BASE_AUDIT,
  TENANT,
  LOGICAL_DELETED,
], {
  logType: { type: "integer" },
  requestMethod: { type: "varchar", nullable: true },
  requestUrl: { type: "varchar", nullable: true },
  result: { type: "integer" },
  traceId: { type: "varchar", nullable: true },
  userAgent: { type: "varchar", nullable: true },
  userIp: { type: "varchar", nullable: true },
  username: { type: "varchar", nullable: true },
  userId: { type: "bigint", nullable: true },
})

/** `infra_api_access_log` —— API 访问日志（`begin_time` / `end_time` / `duration` 都是必填）。 */
export const ApiAccessLog = defineEntity("ApiAccessLog", "infra_api_access_log", [
  ...BASE_AUDIT,
  TENANT,
  LOGICAL_DELETED,
], {
  applicationName: { type: "varchar" },
  beginTime: { type: "varchar" },
  duration: { type: "integer" },
  endTime: { type: "varchar" },
  operateModule: { type: "varchar", nullable: true },
  operateName: { type: "varchar", nullable: true },
  operateType: { type: "integer", nullable: true },
  requestMethod: { type: "varchar", nullable: true },
  requestParams: { type: "varchar", nullable: true },
  requestUrl: { type: "varchar", nullable: true },
  responseBody: { type: "varchar", nullable: true },
  resultCode: { type: "integer" },
  resultMsg: { type: "varchar", nullable: true },
  traceId: { type: "varchar", nullable: true },
  userAgent: { type: "varchar", nullable: true },
  userIp: { type: "varchar", nullable: true },
  userId: { type: "bigint", nullable: true },
})

/**
 * `infra_api_error_log` —— API 错误日志。
 *
 * `processStatus` 是「处理状态」：`0` 未处理、非 0 已处理（`PUT /update-status` 写它，
 * 第二次调用回 `1001002001 API 错误日志已处理`）。`processTime` / `processUserId`
 * 可空 —— 未处理的行两列都是 `NULL`。
 */
export const ApiErrorLog = defineEntity("ApiErrorLog", "infra_api_error_log", [
  ...BASE_AUDIT,
  TENANT,
  LOGICAL_DELETED,
], {
  applicationName: { type: "varchar" },
  exceptionClassName: { type: "varchar" },
  exceptionFileName: { type: "varchar" },
  exceptionLineNumber: { type: "integer" },
  exceptionMessage: { type: "varchar" },
  exceptionMethodName: { type: "varchar" },
  exceptionName: { type: "varchar" },
  exceptionRootCauseMessage: { type: "varchar" },
  exceptionStackTrace: { type: "varchar" },
  exceptionTime: { type: "varchar" },
  processStatus: { type: "integer" },
  processTime: { type: "varchar", nullable: true },
  processUserId: { type: "bigint", nullable: true },
  requestMethod: { type: "varchar", nullable: true },
  requestParams: { type: "varchar" },
  requestUrl: { type: "varchar", nullable: true },
  traceId: { type: "varchar", nullable: true },
  userAgent: { type: "varchar", nullable: true },
  userIp: { type: "varchar", nullable: true },
  userId: { type: "bigint", nullable: true },
})

/**
 * `system_user_message` —— 站内信（`system/message` 的主表）。
 *
 * ## 为什么 `readStatus` 与 `readTime` 两个都得声明
 *
 * Kotlin 实体上**两个都在**（`readStatus: Boolean` + `readTime: LocalDateTime?`），
 * 而迁移链把 `read_status` 删掉之后没加回来（`V1000.313890272.20260711135422` /
 * `…152744` 两条 `DROP COLUMN IF EXISTS`），于是 JVM 基线在干净库上
 * `GET /system/user-message/list` 直接 500（`column tb_1_.read_status does not exist`）。
 * 那处漂移已由 `V20261206_100000__restore_message_read_and_publish_status.sql`
 * 补回，所以这里照实体声明两列 —— 不要因为「查询判据用的是 `readTime`」就把
 * `readStatus` 省掉：省掉之后 `/list` 与 `/get` 的响应会少一个键与一个 `*_dictText`。
 *
 * ## `params` 为什么是 `varchar`
 *
 * `Map<String, String>` + `@Serialized`（PG `jsonb`）。与 `SystemRole.dataScopeDeptIds` /
 * `SmsTemplate.params` 同一处置：读侧要把原文交给 service 自己解析，写侧要自己拼
 * 字面量；声明成 `simple-json` 会在写入前再 `JSON.stringify` 一次，得到双重编码。
 *
 * ## `userId` 是可空列，不是必填关联
 *
 * 迁移建的是 `user_id BIGINT`（**没有** NOT NULL），Kotlin 上的 `inputNotNull = true`
 * 只是 Jimmer 的草稿语义，不落 DDL。声明成 `nullable: true` 才不会在
 * 「按 `source_id` 反查一条没有接收人的历史行」时读成 `undefined` 崩在 `idTextOf()`。
 */
export const UserMessage = defineEntity("UserMessage", "system_user_message", [
  ...BASE_AUDIT,
  TENANT,
], {
  content: { type: "varchar", nullable: true },
  readStatus: { type: "boolean" },
  readTime: { type: "varchar", nullable: true },
  sourceId: { type: "bigint", nullable: true },
  title: { type: "varchar", nullable: true },
  type: { type: "varchar" },
  urgentStatus: { type: "varchar", nullable: true },
  params: { type: "varchar", nullable: true },
  userId: { type: "bigint", nullable: true },
})

/**
 * `system_notify_template` —— 通知模板（`sendNotify` 与公告发布的渲染源）。
 *
 * ## 真库里有两列「契约里没有、但 NOT NULL」
 *
 * `\d system_notify_template` 实测：`name TEXT NOT NULL`、`type INTEGER NOT NULL`
 * （`type` 是历史遗留列，`V1000.313890272.20260715120212` 里被 `DROP COLUMN` 过
 * ——**但那条迁移在交付库上没跑到那一版**，因为 `V20260715_191500` 的
 * `INSERT … ON CONFLICT` 用的是旧列集合）。
 *
 * 后果是用户可见的：`POST /system/notify-template/create {"code":"t","content":"c","status":0}`
 * 在 JVM 上**先过契约校验**（校验里 `name` 是 `required: false`，因为
 * `V…130148` 把 `name` 的 NOT NULL 摘掉了），然后落库撞
 * `null value in column "type" violates not-null constraint` → `500 Jimmer ExecutionException`。
 * TS 侧不复刻这个 500（我们照契约校验，`type`/`nickname` 不在契约里所以不写这一列），
 * 但必须声明它们才能让 `insert` 端口拼出完整列集合 —— 不声明就永远插不进去。
 * 台账「有意偏离」已记账。
 *
 * `params` 是 `List<String>`（不是 `UserMessage.params` 那个 `Map`），同一处置：
 * `varchar` 存原文。
 */
export const NotifyTemplate = defineEntity("NotifyTemplate", "system_notify_template", [
  ...BASE_AUDIT,
], {
  code: { type: "varchar" },
  content: { type: "varchar" },
  name: { type: "varchar", nullable: true },
  remark: { type: "varchar", nullable: true },
  status: { type: "integer" },
  params: { type: "varchar", nullable: true },
  /** 历史遗留列（契约里没有），NOT NULL —— 不声明就插不进任何一行。 */
  type: { type: "integer" },
  nickname: { type: "varchar", nullable: true },
})

/**
 * `system_notice` —— 通知公告。
 *
 * ## `publishStatus` 与 `publishedTime` 是**两列**
 *
 * Kotlin 上 `publishStatus: String`（字典 `system_notice_publish_status`，`"0"`/`"1"`）
 * 与 `publishedTime: LocalDateTime?` 并存。契约里 `publishStatus` 的参数名绑的是
 * **`publishedTime`**（`operator: STATE_SWITCH`，`0 → IS_NULL`、`1 → IS_NOT_NULL`）
 * —— 那是筛选口径，不是列。所以两者都要声明。
 *
 * `publish_status` 这一列同样被迁移链漏建（PG 侧从未 `CREATE`），已由
 * `V20261206_100000__restore_message_read_and_publish_status.sql` 补回。
 *
 * ## `system_notice_scope` 不进本清单
 *
 * 接收范围三张关联（`users` / `depts` / `roles`）在 Kotlin 上是 `@ManyToMany` +
 * `@JoinTable(system_notice_scope)`，边表的 `scope_type ∈ {notice_user, notice_dept,
 * notice_role}`。本仓不声明 TypeORM `relations`，边表也不建模型（`id` 是
 * `nextval` 序列主键，但语义上是「三列联合唯一」，走 `insertsIn` / `deletesIn`
 * 描述符端口即可）。
 */
export const Notice = defineEntity("Notice", "system_notice", [
  ...BASE_AUDIT,
  TENANT,
], {
  content: { type: "varchar", nullable: true },
  endTime: { type: "varchar", nullable: true },
  level: { type: "varchar", nullable: true },
  messageType: { type: "varchar" },
  publishStatus: { type: "varchar" },
  publishedTime: { type: "varchar", nullable: true },
  publisherDept: { type: "varchar", nullable: true },
  startTime: { type: "varchar", nullable: true },
  title: { type: "varchar" },
})

/**
 * `system_notice_scope` —— 公告的接收范围边表。
 *
 * 三列联合唯一（`uk_notice_scope`），但**主键是 `id` 的序列**，所以它能建出
 * ts-grm 模型（单 `idKey`）。仍然不建：`id` 是 `nextval(...)` 生成的、不在
 * 属性集合里，而 `saveModel` 的 INSERT 要求主键有值。读写都走
 * `insertsIn` / `deletesIn` 的描述符端口。
 *
 * `scope_type` 只有三个取值：`notice_user` / `notice_dept` / `notice_role`。
 * ↑ 写成常量而不是枚举：值要能进 `runtime_resource.definition` 的 JSON
 * （枚举在那边是 `undefined`）。
 */
export const NoticeScope = defineEntity("NoticeScope", "system_notice_scope", [
  SNOWFLAKE_ID,
  // `create_time` / `deleted` 的列定义与这两个 trait 逐字相同，所以**必须**用 trait
  // 声明，不能写成自有列：`descriptorOf()` 会按定义把它们反推回 trait（那是
  // 「编辑器能不能关掉某个能力」的可逆性前提），而 `grmModelOfDescriptor()` 展开时
  // 把 trait 列排在自有列之前 —— 同一列在两条路径上的位置不同，症状就是
  // `grm.test.ts` 的「列序与声明的键序一致」变红，而列序决定 INSERT 的列序。
  CREATE_TIME,
  LOGICAL_DELETED,
], {
  noticeId: { type: "bigint" },
  scopeType: { type: "varchar" },
  scopeId: { type: "bigint" },
  // `creator` / `updater` 在这张表上是 **`varchar(64)`**（`\d system_notice_scope`
  // 实测），不是 `bigint` —— 所以它们**不能**套 `AUDIT_STAFF`，套了就会把这张表
  // 变成「审计列的类型是 bigint」，而 `insertsIn` 绑一个用户编号字符串进去在 PG 上
  // 会以 `column "creator" is of type character varying but expression is of type bigint`
  // 失败（不是静默，但报错点在那条 INSERT 的生成处，看不出根因是 trait 选错了）。
  creator: { type: "varchar", nullable: true },
  updater: { type: "varchar", nullable: true },
  // `update_time` **NOT NULL 且有 `CURRENT_TIMESTAMP` 默认**，与 `UPDATE_TIME`
  // trait 的「updateTime 可空」不同 —— 显式声明，让「这张表没有可空的审计列」成为
  // 声明本身，而不是靠 trait 名去猜。
  updateTime: { type: "varchar" },
  tenantId: { type: "bigint" },
  deletedTime: { type: "varchar" },
})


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
  SmsChannel,
  SmsTemplate,
  SmsLog,
  AuthSmsCode,
  OperateLog,
  LoginLog,
  ApiAccessLog,
  ApiErrorLog,
  UserMessage,
  NotifyTemplate,
  OAuth2AccessToken,
  OAuth2Client,
  OAuth2RefreshToken,
  Notice,
  NoticeScope,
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
