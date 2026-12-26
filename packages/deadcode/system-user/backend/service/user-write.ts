/**
 * `/system/user` 的**写侧**：`create` / `upsert` / `update` / `delete` /
 * `delete-list` / `update-password` / `update-status`。
 *
 * 对应 Kotlin 的 `UserServiceImpl` 写半边（`create` / `upsert` / `update` /
 * `updatePassword` / `updateStatus`）与平台通用实现 `PersistentCrudOperations`
 * 的 `delete` / `deleteList` 两支。用户模块与部门 / 角色 / 岗位的**结构差异**
 * 有四处，全部是不可「顺手统一」的：
 *
 * | 差异 | 用户 | 部门 / 角色 / 岗位 |
 * | --- | --- | --- |
 * | 响应 | `findResponseRequired(id)` **回读整行**（32 键全量投影） | `modifiedEntity`（草稿 ∪ 拦截器补的属性） |
 * | `update` 返回值 | **受影响行数**（`1 + 删边 + 加边 + Σ关联目标行`） | 部门也是行数但算法不同（含 children）；角色是行数 |
 * | `validateForSave` | **手写一整套**（账号正则 / 三处唯一性 / 昵称 / 真实姓名 / 邮箱 / 身份证 / 状态） | 走低代码契约 `validateModelValues` |
 * | 必填 | 「账号 + 密码 + status + userType」四件套**都不由契约管** | 契约 `required && createWritable` |
 *
 * ## 一、`create` / `upsert` 的响应是**回读**，不是 `modifiedEntity`
 *
 * `UserServiceImpl.create` 的最后一句是 `findResponseRequired(saved.modifiedEntity.id)`，
 * `upsert` 收尾同样。所以响应键集与 `get` **逐字节相同**（含可选的 `currentArea`
 * 与两份字典翻译），且**没有** `updater` / `creator` / `updaterId` / `creatorId`
 * —— 那四个键是部门写响应的形状，用户没有。实测（`okm252`，JVM `:48095` / 库
 * `wt_user_probe`，2026-11-24，探针 `pw1.py` / `pw16.py`）：
 *
 * ```
 * create keys: ['id','createTime','updateTime','nickname','status','tenantId','userType',
 *   'username','deptName','depts','roles','posts','deptIds','currentAreaId','roleIds',
 *   'postIds','status_dictText']                                   # 提交少的那些列缺键
 * get keys  : 提交过的列都在，返回整行（32 键，含 currentArea 时 33）
 * ```
 *
 * 也就是说 create 的响应**没有** `updater`，但**有** `createTime` —— 回读抓的是
 * 库里那一行，草稿里有什么无关。
 *
 * ## 二、`validateForSave` 的次序是契约（14 步，逐条实测）
 *
 * ```
 * ① username.trim() ?? 用户账号不能为空              → create {} 是它
 * ② ^[a-zA-Z0-9]{4,30}$                            → 空串也走这条（trim 后非 null）
 * ③ validateUsernameUnique  1002003000 用户账号已经存在   ← 注意：**不带租户**
 * ④ validateEmailUnique(null)  1002003002 邮箱已经存在    ← 也不带租户
 * ⑤ validateMobileUnique(null) 1002003001 手机号已经存在
 * ⑥ nickname ≤ 30 用户昵称长度不能超过30个字符      ← 无空格（与 profile 的文案不同）
 * ⑦ realname ≤ 30 真实姓名长度不能超过30个字符
 * ⑧ email ≤ 50 → 邮箱长度不能超过 50 个字符
 * ⑨ email 格式 ^[^\s@]+@[^\s@]+\.[^\s@]+$ → 邮箱格式不正确
 * ⑩ idCard 18 位 → 身份证号长度必须为 18 位
 * ⑪ idCard ^\d{17}[\dXx]$ → 身份证号前 17 位必须为数字，末位必须为数字或 X（不区分大小写）
 * ⑫ status ∈ {0,1} → 状态只能是 0 或 1（**只在提交了 status 时判**）
 * ⑬ withPreparedPassword：缺 password 且必填 → 密码不能为空
 * ⑭ 密码 4-16 位 → 密码长度为 4-16 位
 * ```
 *
 * 182 实测（`pw1.py` / `pw2.py`）：
 *
 * | 请求 | 报的 |
 * | --- | --- |
 * | `create {}` | `用户账号不能为空`（①在最前，**不是**「密码不能为空」） |
 * | `create {"username":"zz01"}` | `密码不能为空`（⑬在最末） |
 * | `create {"username":"abc",…}` | `用户账号由 4-30 位数字、字母组成` |
 * | `create {"username":"admin",…}` | `1002003000 用户账号已经存在`（③先于所有长度判） |
 * | `create {"username":"x…","email":"a@b.com"}` | `1002003002 邮箱已经存在`（④先于 ⑧⑨） |
 * | `create {"username":"x…","email":"nope"}` | `邮箱格式不正确`（⑨，格式在唯一性**之后**） |
 * | `create {"username":"x…","status":9}` | `状态只能是 0 或 1`（⑫先于 ⑬） |
 * | `create {"username":"x…","password":"abc"}` | `密码长度为 4-16 位` |
 *
 * 三处**唯一性都不带租户**（Kotlin 那边第三参传的是 `null`）—— 跨租户重名也是
 * `用户账号已经存在`。这一条与「所有读都带租户」相反，是本模块最容易写反的地方。
 *
 * ## 三、`create` **不跑** `validateModelValues`
 *
 * 用户模块没有 `MODEL:systemUser` 的契约校验：`validateForSave` 是手写的，
 * 而 `status` / `userType` 缺省时**不会**被必填判据挡住 —— 实测
 * `create {"username":"…","password":"…","status":1}`（缺 `userType`）与
 * `create {…,"userType":1}`（缺 `status`）都是 **500**（PostgreSQL 的
 * `null value in column "user_type" violates not-null constraint`），
 * 而那两条都是 JVM 的既成行为。用户模块在这一点上比部门 / 岗位**更差**，
 * 但迁移的判据是「同一请求两端同结果」，所以这里照抄成 500。
 *
 * 唯一有默认值的是 `status`：实测 `create {username,password,userType}` 是 500 ——
 * 也就是说**没有**默认值。落库时两者都必须在请求体里。
 *
 * ## 四、`update` 必须带 `username`
 *
 * `validateForSave(user, id)` 对 `update` 也生效（`UserServiceImpl.update` 里就那一句
 * `validateForSave(user, id)`），而它的第一步是「`username` 必须提交」。实测：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `{"id":u}` | `400 用户账号不能为空` |
 * | `{"id":u,"status":0}` | `400 用户账号不能为空`（**列不变**） |
 * | `{"id":u,"nickname":"N2"}` | `400 用户账号不能为空` |
 * | `{"id":u,"username":"…"}` | `200`，`data = 1` |
 * | `{"id":999999,"username":"…"}` | `1002003003 用户不存在`（先查行，再校验） |
 * | `{}` | `400 用户编号不能为空`（`id` 缺失先于一切） |
 *
 * 次序：`id 必填` → `findStoredRequired`（1002003003）→ `validateForSave`。
 * 也就是「行不存在」**先于**「账号不能为空」，与部门的「403 先于契约校验」同构。
 *
 * ## 五、`update` 的 `data` = `1 + 删边 + 加边 + Σ关联目标行`（实测表）
 *
 * 三组关联（`depts` / `roles` / `posts`）是 `VIOLENTLY_REPLACE`：先按差集删挂不上的、
 * 再按差集插新的。空集合等于「删光」，与「不提交」是两件事。
 *
 * | 提交 | `data` | 边表 |
 * | --- | --- | --- |
 * | `{"id":u,"username":"…"}` | `1` | 不动 |
 * | `+depts:[{101}]`（原空） | `2` | 101 |
 * | `+depts:[{101}]`（原 101） | `1` | 101（无 DML） |
 * | `+depts:[{101},{103}]`（原 101） | `2` | 101,103（+1） |
 * | `+depts:[{103},{101}]`（原 101,103） | `1` | 不变（**集合比**，顺序无关） |
 * | `+depts:[]`（原 101,103） | `3` | 空（删 2） |
 * | `+depts:[{101},{103}]`（原 101）+ `roles:[{1}]`（原空）+ `posts:[{2}]`（原空） | `3` | 各 1 |
 * | `+depts:[{101,"name":"zzz"}]` | `2` | 101，且 `system_dept.name` 被改成 `zzz` |
 * | `+depts:[{999999,"name":"zzz"}]` | **500** | 目标行不存在 → `ExecutionException` |
 *
 * 最后一行与部门的「关联目标行不存在是 500」同一条；与「只给 id 不碰目标行」也一致。
 *
 * ## 六、`depts` / `deptIds` 两组键**后出现的赢**（与部门 `parent` / `parentId` 同构）
 *
 * 实测（`pw24.py`，`zy7001`）：
 *
 * | 提交 | 边表 |
 * | --- | --- |
 * | `{"depts":[{101}],"deptIds":[103]}` | `103` |
 * | `{"deptIds":[103],"depts":[{101}]}` | `101` |
 * | `{"roles":[{1}],"roleIds":[2]}` | `2` |
 * | `{"roleIds":[2],"roles":[{1}]}` | `1` |
 * | `{"posts":[{2}],"postIds":[]}` | 空 |
 * | `{"currentArea":{"id":1},"currentAreaId":null}` | `NULL` |
 * | `{"currentAreaId":null,"currentArea":{"id":1}}` | `1` |
 *
 * 所以解析必须按 **JSON 原文键序**（`Object.keys`）走一遍，不能「先读平铺再读对象」。
 * 被覆盖掉的那一组**完全不执行** —— 连目标行的标量都不写。
 *
 * 两组键的类型规则也不同：
 *
 * - `deptIds` / `roleIds` / `postIds`：`List<Long>?` 的宽松语义（`["101"]` 收、
 *   `[""]` → `null` 元素、`[null]` → 400）。实测 `{"deptIds":null}` 是
 *   **400 请求体缺失**（`@Serialized List` 不接受字面量 `null`，Jackson 的
 *   `NullNode` 在数组反序列化器上直接炸）。
 * - `depts` / `roles` / `posts`：元素必须是对象（`[105]` → 400），
 *   `[null]` 是 **500**（Jimmer 的 `NullPointerException`），`[{}]` 是 **500**
 *   （`NeitherIdNorKey`）。
 *
 * ## 七、`delete` 的判据链（顺序决定文案）
 *
 * ```
 * deleteVisible: 租户内可见？(不可见 → false，不是 403)
 *              → 反向引用检查（见下）→ 三张边表 → 主行
 * ```
 *
 * **反向引用检查**（`assertUsersDeletable` 的等价物）：被删用户若还被别的行的
 * `creator` / `updater` 指着，Jimmer 的 `@ManyToOne` 没有 `@OnDissociate` → **500**
 * （`CannotDissociateTarget`）。实测（`pw9.py` / `pw11.py` / `pw20.py`）：
 *
 * | 指向它的列 | 结果 |
 * | --- | --- |
 * | `system_users.creator` / `.updater` | **500**，行不删 |
 * | `system_dept.creator` / `.updater` | **500** |
 * | `system_role.creator` / `.updater` | **500** |
 * | `system_post.creator` / `.updater` | **500** |
 * | `system_menu.creator` | **500** |
 * | `system_dict_data.creator` / `system_dict_type.creator` | **500** |
 * | `infra_config.creator` / `infra_file.creator` / `iot_device.creator` | **500** |
 * | `system_area.creator` | **放行**（那张表缺审计关联 —— JVM 侧 `Area` 没有 `BaseAudit`） |
 * | `system_dept.leader_user_id` | **放行**，且该列被置 NULL（`@OnDissociate(SET_NULL)`） |
 *
 * 逐张表的清单 TS 侧无法从「Jimmer 的关联声明」推导（本仓实体是纯数据，没有关联），
 * 所以这里改成**逐表显式查询**：{@link REFERENCING_COLUMNS} 是那张清单的唯一真相。
 * 漏一张的症状是「本该 500 的删除变成 200」——那种缺陷不会报错，只在数据变孤儿时
 * 才被发现，所以清单必须被用例钉住（`tests/user-write.test.ts`）。
 *
 * ## 八、`delete-list` 不要求全存在，但**整批原子**
 *
 * 实测：`?ids=<被引用>,<正常>` → 500 且**两条都不删**（`pw10.py`）；
 * `?ids=<正常>,999999` → `true` 且删掉正常那条（`pw7.py`）。
 * 与部门的 delete-list 同一口径。
 *
 * `?ids=1,2` 是 **400**（`List<Long>` 的每个取值各转一个 `Long`，逗号不是分隔符）——
 * 这条在前端 `deleteUserList()` 里是 `ids.join(',')`，补一层逗号切分等于悄悄修掉
 * 一个前端 bug，而迁移的判据是「同一请求两端同结果」。
 *
 * ## 九、`update-password` / `update-status` 是 `PUT`，且先查行
 *
 * ```
 * update-password: id 缺省 → 1002003003 用户不存在（不是 400）
 *                → findStoredRequired(id) → 1002003003
 *                → requiredPassword（密码不能为空 / 密码长度为 4-16 位）
 *                → UPDATE password
 *                → true
 * update-status  : id 缺省 → 1002003003
 *                → findStoredRequired → 1002003003
 *                → status 缺省 → 400 状态不能为空
 *                → status ∉ {0,1} → 400 状态只能是 0 或 1
 *                → UPDATE status → true
 * ```
 *
 * 注意 `id` **缺省**也是 `1002003003`（Kotlin 的 `command.id ?: throw
 * BusinessException(USER_NOT_EXISTS, …)`），而不是「请求参数 id 格式错误」。
 * `{"id":"abc"}` 才是 400（在 Jackson 解析请求体那一步）。
 *
 * ## 十、密码落库走 `AUTH_PASSWORD_PORT`
 *
 * `PasswordHasher.hash()` 由宿主注入（生产是 `Bun.password`，测试是桩实现）。
 * 本包**不**直接调 `Bun` —— 那会让「换运行时」变成改业务代码，
 * 而契约测试跑在 Bun 之外的上下文里。
 *
 * `upsert` 已有行时若请求体没给 `password`，**保留原摘要**（Kotlin 的
 * `withPreparedPassword(original, passwordRequired = original == null)`）。
 * 给了但与库里相同（明文比对）也保留原摘要 —— 这一支是 Kotlin 的
 * `if (original != null && rawPassword == original.password) return this`，
 * 而 `original.password` 是**摘要**，所以「明文恰好等于摘要」时才命中；
 * 实测提交同一个明文两次两次的 sha 不同（`pw23.py`），说明这条几乎不会命中，
 * 但仍照抄（少一条分支就少一种与 JVM 不同的可能）。
 */
import { trimmedOrNull as trimmedOrNullOf } from '@zjarlin/scalar-kit/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { platformError, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type OrmSession } from '@zjarlin/tgm-ext/backend'
import { saveModelOnSession, type RootSaveMode } from '@zjarlin/tgm-ext/backend'
import { javaHashSetOrder } from '@zjarlin/entity-model/backend'
import {
  businessError,
  currentTimestamp,
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyBool,
  legacyBodyDateTime,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLocalDate,
  legacyBodyLong,
  legacyBodyLongStrict,
  legacyBodyRef,
  legacyBodyText,
  legacyIdGenerator,
  optionalText,
} from '@zjarlin/system-api/backend'
import { AUTH_PASSWORD_PORT, type PasswordHasher } from '@zjarlin/system-auth/backend'

import {
  MAX_NICKNAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  USER_BUSINESS_CODE,
} from '../model/user-model.ts'
import { UserReadService } from './user-read.ts'
import type { UserReadDbConnection } from './user-read.ts'

/** 读侧同一组模型名（`db.modelNamed()` 的口径，不是表名）。 */
const USER_MODEL = 'SystemUser'
const DEPT_MODEL = 'SystemDept'
const ROLE_MODEL = 'SystemRole'
const POST_MODEL = 'Post'
const AREA_MODEL = 'Area'

/** 三张边表：复合主键、无模型，只能走 `selects()` / `inserts()` / `deletes()`。 */
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const USER_POST_MODEL = 'SystemUserPost'

/** 边表各只取两列。 */
const USER_DEPT_PROPERTIES: readonly string[] = ['userId', 'deptId']
const USER_ROLE_PROPERTIES: readonly string[] = ['userId', 'roleId']
const USER_POST_PROPERTIES: readonly string[] = ['userId', 'postId']

/**
 * 写侧需要的连接面。
 *
 * 比读侧多五项：`transaction`（五条写端点都要原子）、三组 `*In`（事务内的读写）、
 * `inserts` / `updates` / `deletes`（边表与主行的 DML）、`modelNamed`（描述符口径）。
 * **没有** `writes()` —— 每个写都要说清「哪个端点的哪一步」，裸写入端口不该出现在这里。
 */
export type UserWriteDbConnection =
  & UserReadDbConnection
  & Pick<
    Db,
    | 'transaction'
    | 'modelNamed'
    | 'queriesIn'
    | 'selectsIn'
    | 'insertsIn'
    | 'updatesIn'
    | 'deletesIn'
  >

/**
 * 反向引用检查的**唯一真相**：这张表有审计列（`creator` / `updater`）指向 `system_users`。
 *
 * 逐张列出来而不是从「哪些实体带 `BASE_AUDIT`」推导：本仓实体是纯数据（没有关联），
 * `BASE_AUDIT` 只说明「有这两列」，不说明「JVM 侧声明了 `@ManyToOne`」。
 * 实测 `system_area` 就是反例：它**有** `creator` 列，但 JVM 侧的 `Area` 实体
 * 不带 `BaseAudit`，于是那个值指向已删用户时**不**拦（`pw12.py` 实测 200 + 行真删）。
 *
 * 清单依据是 182 真库（`wt_user_probe`）里 `information_schema` 的
 * `creator`/`updater` 列 + 逐表实测（`pw9` / `pw11` / `pw20` / `pw23`）。
 * 表名写**模型名**（`db.queriesIn()` 的口径）。
 *
 * 只收本仓 `SYSTEM_ENTITIES` / `SYSTEM_TENANT_ENTITIES` / `SCADA_ASSET_ENTITIES`
 * 里有的表 —— 那之外的 `iot_*` 那 40 多张在 TS 侧没有实体，也就查不了
 * （`tgm-ext` 按描述符读，没有描述符就没有属性名）。这条限制的后果是：
 * 「被 `iot_device.creator` 引用」在 TS 侧放行而 JVM 侧 500。**台账已按未复刻记账**，
 * 不用例覆盖这一格。
 */
const REFERENCING_COLUMNS: readonly (readonly [string, readonly string[]])[] = [
  ['SystemUser', ['creator', 'updater']],
  ['SystemDept', ['creator', 'updater']],
  ['SystemRole', ['creator', 'updater']],
  ['Post', ['creator', 'updater']],
  ['SystemMenu', ['creator', 'updater']],
  ['DictData', ['creator', 'updater']],
  ['DictType', ['creator', 'updater']],
  ['SystemConfig', ['creator', 'updater']],
]

/**
 * 一个标量列按 Jackson 的哪套强制转换规则读。
 *
 * 这一层只声明「怎么读」，**不含**任何业务判据 —— 业务判据全在
 * {@link UserWriteService.validateForSave} 里，两者不要混。
 */
type ScalarKind = 'text' | 'int' | 'long' | 'bool' | 'date' | 'dateTime' | 'longset'

/**
 * 主行可写的 19 个业务标量（`password` / 审计列 / 时间戳 / 关联各自单列，不在这张表）。
 *
 * 键序即 `allScalarFields()` 的字母序（响应的键序也是它）：
 * `avatar, detailAddress, email, entryDate, idCard, loginDate, loginIp, mobile,
 * nation, nativePlace, nickname, realname, remark, sex, status, tenantId, userType,
 * username, workNo`。
 */
const USER_SCALAR_KINDS: Readonly<Record<string, ScalarKind>> = {
  avatar: 'text',
  detailAddress: 'text',
  email: 'text',
  entryDate: 'date',
  idCard: 'text',
  loginDate: 'dateTime',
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
 * 关联目标行可被连带改写的列（`updater` / `creator` → `system_users`）。
 *
 * 19 个业务标量全在这里，`password` 是唯一例外（Jimmer 对密码列另有可写性拦截，
 * 实测 `j8` 提交 `personInCharge:{id:1,password:"X"}` 既没落库也不进响应 ——
 * 部门那份 `USER_WRITABLE` 出于同一条实测排除它，这里照抄）。
 */
const USER_REF_WRITABLE: Readonly<Record<string, ScalarKind>> = USER_SCALAR_KINDS

/** `depts` 的元素可被连带改写的列（`system_dept` 的 7 个业务标量）。 */
const DEPT_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  email: 'text',
  leafFlag: 'bool',
  name: 'text',
  phone: 'text',
  sort: 'int',
  status: 'int',
  tenantId: 'long',
}

/**
 * `roles` 的元素可被连带改写的列（`system_role` 的 9 个业务标量）。
 *
 * `dataScopeDeptIds` 是 `@Serialized Set<Long>`（`jsonb`），走 `longset` 那一套：
 * 元素写数字字面量、顺序按 `HashSet` 的遍历序。
 */
const ROLE_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  code: 'text',
  dataScope: 'int',
  dataScopeDeptIds: 'longset',
  name: 'text',
  remark: 'text',
  sort: 'int',
  status: 'int',
  tenantId: 'long',
  type: 'int',
}

/** `posts` 的元素可被连带改写的列（`system_post` 没有租户列）。 */
const POST_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  code: 'text',
  name: 'text',
  remark: 'text',
  sort: 'int',
  status: 'int',
}

/** `currentArea` 的元素可被连带改写的列（`system_area` 只有四列）。 */
const AREA_WRITABLE: Readonly<Record<string, ScalarKind>> = {
  name: 'text',
  parentId: 'int',
  type: 'int',
}

/**
 * 各目标模型的**非空**业务列：显式 `null` 在写侧折成「未加载」。
 *
 * 依据是 Jimmer 的草稿反序列化：非空属性收到 JSON `null` 时**不标记为已加载**，
 * 于是既不报必填、也不写列。实测（`p31c.py`，迭代 3 轮）：`depts:[{101,status:null}]`
 * 与 `depts:[{101,leafFlag:null}]` 都**不**产生目标行的 UPDATE（`system_dept.update_time`
 * 不变、`data` 只算主行与边），而 `depts:[{101,name:null}]` 会写（`name` 可空）
 * 并让 `data` +1。
 *
 * 这四张表与部门 / 角色 / 岗位三个写侧的 `*_NOT_NULL` 是同一批结论，只是这里
 * 按**目标模型**分表存 —— 用户写侧一张表要连带改四种目标行。
 */
const TARGET_NOT_NULL: Readonly<Record<string, ReadonlySet<string>>> = {
  [DEPT_MODEL]: new Set(['leafFlag', 'status']),
  [ROLE_MODEL]: new Set(['code', 'status']),
  [POST_MODEL]: new Set(['code', 'status']),
  [AREA_MODEL]: new Set(['type']),
  [USER_MODEL]: new Set(['status', 'userType', 'username']),
}

/** 主行的非空业务列：`UPDATE` 阶段收到显式 `null` 时折成「未加载」。 */
const USER_NOT_NULL: ReadonlySet<string> = new Set(['status', 'userType', 'username'])

/** 空标量集（`currentAreaId` / `updaterId` 这种平铺 id 形态没有内联标量）。 */
const NO_SCALARS: ReadonlyMap<string, unknown> = new Map()

/** 空的目标行标量集（`deptIds` 这种平铺形态只挂边）。 */
const NO_TARGET_SCALARS: ReadonlyMap<string, ReadonlyMap<string, unknown>> = new Map()

/** 邮箱长度上限（`validateEmail()` 里的硬编码值，不是常量表里的）。 */
const MAX_EMAIL_LENGTH = 50

/** 身份证长度（固定 18）。 */
const ID_CARD_LENGTH = 18

const USERNAME_PATTERN = /^[a-zA-Z0-9]{4,30}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ID_CARD_PATTERN = /^\d{17}[\dXx]$/

/**
 * 一次「已提交的关联」（单值）。
 *
 * 三态由 `undefined` 与 `id` 组合表达：
 * - `undefined`：没提交，这一列/关联**完全不动**；
 * - `id === null`：显式清空（写 SQL NULL）；
 * - `id !== null`：指向目标行；`scalars` 非空时连带改写目标行并计入 `data`。
 */
interface AssociationWrite {
  /** 提交时用的**原始键名**（`currentArea` / `currentAreaId` / `updater`…），只用于诊断。 */
  readonly key: string
  readonly id: string | null
  readonly scalars: ReadonlyMap<string, unknown>
}

/**
 * 一组「集合型」关联（`depts` / `roles` / `posts` 及其 `*Ids` 平铺形态）。
 *
 * `ids` 是**去重后的目标行主键**；`scalars` 是「元素带标量」的那些（只可能来自
 * 对象形态），键是目标 id，值是那批要连带写进目标表的列。
 *
 * 没有「显式 null」这一态：`{"depts": null}` 实测是**忽略**（`p34c.py`：原挂 101
 * 时 `data=1`、边不动），而 `{"deptIds": null}` 是 **400**（`@IdView` 的
 * `List<Long>` 不收字面量 null）。`[]` 才是「删光」。
 */
interface AssociationSetWrite {
  /** 提交时用的原始键名（`depts` / `deptIds`…）。 */
  readonly key: string
  readonly ids: readonly string[]
  /** 元素带标量时才有；空 Map 表示「只挂关联、不碰目标行」。 */
  readonly scalars: ReadonlyMap<string, ReadonlyMap<string, unknown>>
}

/** {@link parseUserBody} 的产物：请求体按 Jackson 规则读完之后的形状。 */
interface ParsedUserBody {
  readonly requestedId: string | null
  /** 业务标量（只含请求体里出现过的键）。 */
  readonly scalars: ReadonlyMap<string, string | number | null>
  /** `password` 单独一格：它不参与 `validateForSave`，只在 `preparedPassword` 里用。 */
  readonly password: string | null | undefined
  readonly depts: AssociationSetWrite | undefined
  readonly roles: AssociationSetWrite | undefined
  readonly posts: AssociationSetWrite | undefined
  readonly currentArea: AssociationWrite | undefined
  readonly updater: AssociationWrite | undefined
  readonly creator: AssociationWrite | undefined
}

/**
 * `/system/user` 的写侧（Kotlin `UserServiceImpl` 写半边 + `PersistentCrudOperations`
 * 的 `delete` / `deleteList`）。
 *
 * 与读侧同理用**类自身**做 token：页面契约 `UserService` 已被前端 HTTP 适配器占用。
 *
 * 两位依赖都必需：`GRM_DB` 给 ts-grm 的 `Db`，`AUTH_PASSWORD_PORT` 给口令摘要能力
 * （宿主绑定 `Bun.password` / 浏览器 wasm）。**密码能力不写成可选** —— 缺了它
 * `create` 必然崩，而「装配漏了」应当响亮失败（`@inject` 在容器构造期就报
 * `BINDING_NOT_FOUND`），不该表现成「某个端点静默 500」。
 *
 * ## 用户模块**不**用 `withWriteContext`（审计列不从上下文补）
 *
 * 部门 / 角色 / 岗位的 `create` 走 `PersistentCrudOperations`，那里有
 * `entity.withWriteContext(includeCreator = true)`，于是 `tenant_id` / `updater` /
 * `creator` 被上下文**覆盖**。`UserServiceImpl` 把 `create` / `upsert` / `update`
 * 整个覆盖掉了，只调了 `withTenantScope()`（只有租户）与 `withPreparedPassword()` ——
 * **没有** `withWriteContext`。所以：
 *
 * | 列 | 提交 | 落库（`p26c.py` 实测） |
 * | --- | --- | --- |
 * | `tenant_id` | 9999 / 不写 | 恒 2002（上下文租户，`withTenantScope`） |
 * | `updater` | 不写 | **NULL**（不是 1） |
 * | `updater` | `updaterId: 777` | 777 |
 * | `creator` | 不写 | **NULL** |
 * | `creator` | `creatorId: 888` | 888 |
 *
 * 也就是说上下文用户 `1` 一次都没被写进这两列 —— 照抄部门那套「上下文覆盖」
 * 会让每一次 `create` 都多出两个本不该有值的列，而它在响应里看不出来
 * （写响应是回读整行、`updater` / `creator` 根本不投影）。
 */
@Single()
export class UserWriteService {
  constructor(
    @inject(GRM_DB) private readonly db: UserWriteDbConnection,
    @inject(AUTH_PASSWORD_PORT) private readonly password: PasswordHasher,
    @inject(UserReadService) private readonly read: UserReadService,
  ) {}

  /**
   * `POST /system/user/create`。
   *
   * 次序照抄 `UserServiceImpl.create`：`validateForSave`（14 步）→ `withTenantScope`
   * → `withPreparedPassword(passwordRequired = true)` → INSERT → 三组关联 →
   * `findResponseRequired(id)` 回读。
   */
  async create(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const parsed = parseUserBody(body)
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      await this.validateForSave(session, parsed, null)
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      const password = await this.preparedPassword(parsed, null, true)
      await this.saveRow(session, USER_MODEL, this.insertRowOf(parsed, id, now, tenantId, password), 'INSERT')
      await this.writeAssociations(session, id, parsed, now)
      return await this.read.findResponseRequired(id, tenantId, session)
    })
  }

  /**
   * `POST /system/user/upsert`。
   *
   * 有 `id` 且行存在 → 「更新已给出的列」；否则插入。**两条分支都用同一套
   * `validateForSave`**（Kotlin 那边就是一句调用），而它要求 `username` 必须提交
   * —— 实测 `upsert {"id":u,"status":0}` 是 `400 用户账号不能为空`，不是 200。
   *
   * 有 `id` 但行不存在 → `1002003003 用户不存在`：`val original = id?.let(::findStoredRequired)`
   * 在 `validateForSave` **之前**（实测 `upsert {"id":999999,…}` 就是这个码）。
   */
  async upsert(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const parsed = parseUserBody(body)
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      const original = parsed.requestedId === null
        ? null
        : await this.findStored(session, parsed.requestedId, tenantId)
      if (parsed.requestedId !== null && original === null) {
        throw userNotExists()
      }
      await this.validateForSave(session, parsed, parsed.requestedId)
      const now = currentTimestamp()
      const id = parsed.requestedId ?? legacyIdGenerator.next()
      const password = await this.preparedPassword(parsed, original?.password ?? null, original === null)
      const patch = patchOf(parsed, now, tenantId)
      if (parsed.password !== undefined) {
        patch.password = password
      }
      const updated = parsed.requestedId === null
        ? 0
        : await this.saveRow(session, USER_MODEL, { ...patch, id }, 'UPDATE')
      if (updated === 0) {
        await this.saveRow(session, USER_MODEL, this.insertRowOf(parsed, id, now, tenantId, password), 'INSERT')
      }
      await this.writeAssociations(session, id, parsed, now)
      return await this.read.findResponseRequired(id, tenantId, session)
    })
  }

  /**
   * `PUT /system/user/update`：返回**受影响行数**。
   *
   * 次序：`id` 必填 → `findStoredRequired`（1002003003）→ `validateForSave`
   * → 主行 UPDATE → 三组关联 → `currentArea` / 审计关联的连带改写。
   *
   * `data` 的公式是 `1 + 删边 + 加边 + Σ连带改写的目标行`，逐格实测表见文件头第五节。
   * 每一项都是**真实 DML 的行数**（PostgreSQL 的 `UPDATE` 即使新值与旧值相同也回 1），
   * 所以 `depts:[{101,name:"研发部门"}]`（名字没变）也是 +1。
   */
  async update(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const parsed = parseUserBody(body)
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      const id = parsed.requestedId
      if (id === null) {
        // Kotlin `user.loadedId() ?: throw ValidationException("用户编号不能为空")`。
        throw platformError('validation', '用户编号不能为空')
      }
      const original = await this.findStored(session, id, tenantId)
      if (original === null) {
        throw userNotExists()
      }
      await this.validateForSave(session, parsed, id)
      const now = currentTimestamp()
      const patch = patchOf(parsed, now, tenantId)
      if (parsed.password !== undefined) {
        // 没提交 `password` 时**不写这一列**（Kotlin 的 `withPreparedPassword` 在
        // 这一支返回 `this`，草稿里没有 password 属性）。判据是 `parsed.password`
        // 而不是 `password === original.password` —— 后者会把「明文恰好等于摘要」
        // 那条几乎不可达的分支当成常规路径。
        patch.password = await this.preparedPassword(parsed, original.password, false)
      }
      const mainAffected = await this.saveRow(session, USER_MODEL, { ...patch, id }, 'UPDATE')
      const associationAffected = await this.writeAssociations(session, id, parsed, now)
      return mainAffected + associationAffected
    })
  }

  /**
   * `PUT /system/user/update-password`。
   *
   * `id` 缺省与行不存在都是 `1002003003`（Kotlin `command.id ?: throw
   * BusinessException(USER_NOT_EXISTS, …)` + `findStoredRequired`），
   * 密码判据在其后（`requiredPassword()`：`optionalTrim()` 后非空 + 4-16 位）。
   */
  async updatePassword(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const command = parsePasswordCommand(body)
    return await this.db.transaction(async (session) => {
      if (command.id === null) {
        throw userNotExists()
      }
      if (await this.findStored(session, command.id, tenantId) === null) {
        throw userNotExists()
      }
      const raw = requiredPassword(command.password, '密码不能为空')
      await this.saveRow(
        session,
        USER_MODEL,
        { id: command.id, password: await this.password.hash(raw), updateTime: currentTimestamp() },
        'UPDATE',
      )
      return true
    })
  }

  /** `PUT /system/user/update-status`：同上，多两条状态判据。 */
  async updateStatus(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const command = parseStatusCommand(body)
    return await this.db.transaction(async (session) => {
      if (command.id === null) {
        throw userNotExists()
      }
      if (await this.findStored(session, command.id, tenantId) === null) {
        throw userNotExists()
      }
      const status = command.status
      if (status === null) {
        throw platformError('validation', '状态不能为空')
      }
      if (status !== 0 && status !== 1) {
        throw platformError('validation', '状态只能是 0 或 1')
      }
      await this.saveRow(session, USER_MODEL, { id: command.id, status, updateTime: currentTimestamp() }, 'UPDATE')
      return true
    })
  }

  /** `DELETE /system/user/delete?id=`：不可见即 `false`（不是 403、不是 404）。 */
  async delete(context: HttpContext, id: string): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => this.deleteVisible(session, [id], tenantId))
  }

  /**
   * `DELETE /system/user/delete-list?ids=`：整批原子，**不要求全存在**
   * （文件头第八节）。
   */
  async deleteList(context: HttpContext, ids: readonly string[]): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达。
      return true
    }
    return await this.db.transaction(async (session) => this.deleteVisible(session, distinct, tenantId))
  }

  /**
   * 两条删除端点的共用实现。
   *
   * 次序：可见性（租户过滤）→ 空则 `false` → `leaderUserId` 置 NULL → 反向引用检查
   * → 三张边表 → 主行。`admin` 豁免那一层是 `SystemDeptCrudMutationImpl` 的做做法
   * （`PROTECTED_ADMIN_USERNAME`），用户模块自己的 `delete` 上**没有**这一层
   * —— 实测 `delete?id=1`（admin）在真库上是 500（被别的表引用），而在干净库上
   * 是 200 且真删。所以这里不加豁免，只做反向引用检查。
   */
  private async deleteVisible(
    session: OrmSession,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<boolean> {
    const visible = await this.visibleIdsOf(session, ids, tenantId)
    if (visible.length === 0) {
      return false
    }
    // ① `system_dept.leader_user_id` 有 `@OnDissociate(SET_NULL)`：先置 NULL 再删。
    //    实测 `delete` 之后那一列确实是 NULL（`pw11.py`）。
    await this.db
      .updatesIn(session, DEPT_MODEL)
      .whereIn('leaderUserId', [...visible])
      .set({ leaderUserId: null })
    // ② 反向引用检查：其余八张表的十六个列都不带 `@OnDissociate`，命中即整批 500。
    await this.assertUsersDeletable(session, visible)
    // ③ 三张边表（复合主键、无模型）显式清：sql.js 没有外键级联，
    //    PostgreSQL 侧 Flyway 也没建 `ON DELETE CASCADE`。
    for (const model of [USER_DEPT_MODEL, USER_ROLE_MODEL, USER_POST_MODEL]) {
      await this.db.deletesIn(session, model).whereIn('userId', [...visible])
    }
    const removed = await this.db.deletesIn(session, USER_MODEL).whereIn('id', [...visible])
    return removed > 0
  }

  /**
   * 「这批用户还被谁当审计人指着？」——命中就 500（Jimmer 的 `CannotDissociateTarget`）。
   *
   * 文案只进日志：旧协议 500 一律归一成 `服务器内部错误`，用户可见提示不带表名
   * 与列名（JVM 那边回的是带异常栈的英文，这里归一成一句中文，台账已记账）。
   */
  private async assertUsersDeletable(
    session: OrmSession,
    userIds: readonly string[],
  ): Promise<void> {
    for (const [model, properties] of REFERENCING_COLUMNS) {
      for (const property of properties) {
        // 端口只认属性名，所以每列各一条语句（原文拼的是 ``${alias}.${column}``）。
        const hits = await this.db
          .queriesIn<{ readonly id: unknown }>(session, model, ['id'])
          .range({ filters: [{ kind: 'oneOf', property, value: [...userIds] }], limit: 1 })
        if (hits.length > 0) {
          throw new Error(`用户仍被其他数据引用（${model}.${property}），无法删除`)
        }
      }
    }
  }

  /**
   * 导入通道的 `validateForSave`：**同一套 14 步判据**，只是入参形状不同。
   *
   * `importRows` 的校验与 `create` / `update` 是同一句
   * （`UserServiceImpl.importRows` 里 `validateForSave(identified, original?.id)`），
   * 所以这里不能另写一份 —— 两份判据分叉的后果是「表单能填、导入报错」
   * 或反过来，而那种分叉只在真库里才看得见。
   *
   * `scalars` 是「属性名 → 值」的扁平映射（Excel 那一侧只有标量、没有关联对象），
   * 与 {@link ParsedUserBody.scalars} 同一个口径，于是 `validateForSave` 里
   * `textOf()` / `intOf()` 那一套读法原样可用。
   *
   * ## 与 `create` / `update` 的**一处**差别：`password` 不在这里
   *
   * Kotlin 的 `validateForSave` 本来就不含密码两项（那是 `withPreparedPassword`），
   * 而导入的密码来源是**系统参数**（`system.user.init-password`）不是请求体 ——
   * 所以这条通道上 ⑬⑭ 由 `UserExcelService` 自己判（`requiredPasswordOf`）。
   */
  async validateImportRow(
    session: OrmSession,
    scalars: ReadonlyMap<string, string | number | null>,
    id: string | null,
  ): Promise<void> {
    await this.validateForSave(session, importedBodyOf(scalars), id)
  }

  /**
   * `validateForSave`（14 步，次序即错误优先级，见文件头第二节）。
   *
   * 十一项判据全在这里；**密码的两项不在**（第 ⑬⑭ 步属于 `withPreparedPassword`，
   * 在 Kotlin 里是 `validateForSave` 之后的单独一句）。实测次序（`p33c.py`）：
   *
   * ```
   * create {username, email:"nope"}      → 邮箱格式不正确   （不是 密码不能为空）
   * create {username, idCard:"1"*17}     → 身份证号长度必须为 18 位
   * create {username, status:9}          → 状态只能是 0 或 1
   * create {username:"admin"}            → 1002003000 用户账号已经存在
   * update {id, username:"admin", password:"ab"} → 1002003000（唯一性先于密码长度）
   * update {id, username, password:"ab"}  → 密码长度为 4-16 位
   * ```
   *
   * 三处唯一性**不带租户**（Kotlin 第三参传 `null`）；`nickname` 的文案**没有空格**
   * （`用户昵称长度不能超过30个字符`，与 `updateProfile` 的「不能超过 30 个字符」不同）。
   */
  private async validateForSave(
    session: OrmSession,
    parsed: ParsedUserBody,
    id: string | null,
  ): Promise<void> {
    // ① `username.trim()`；缺键 / `null` / 全空白都落到「不能为空」。
    const username = trimmedOrNull(textOf(parsed.scalars, 'username'))
    if (username === null) {
      throw platformError('validation', '用户账号不能为空')
    }
    // ② 正则（空串已在 ① 拦掉；`"   "` trim 后是空串，也在这里）。
    if (!USERNAME_PATTERN.test(username)) {
      throw platformError('validation', '用户账号由 4-30 位数字、字母组成')
    }
    // ③ 账号唯一性（**不带租户**）。
    await this.assertUnique(session, 'username', username, id,
      USER_BUSINESS_CODE.USERNAME_EXISTS, '用户账号已经存在')
    // ④ 邮箱唯一性（同样不带租户）、⑤ 手机号唯一性。
    const email = trimmedOrNull(textOf(parsed.scalars, 'email'))
    if (email !== null) {
      await this.assertUnique(session, 'email', email, id,
        USER_BUSINESS_CODE.EMAIL_EXISTS, '邮箱已经存在')
    }
    const mobile = trimmedOrNull(textOf(parsed.scalars, 'mobile'))
    if (mobile !== null) {
      await this.assertUnique(session, 'mobile', mobile, id,
        USER_BUSINESS_CODE.MOBILE_EXISTS, '手机号已经存在')
    }
    // ⑥ / ⑦ 昵称与真实姓名，30 上限（`optionalTrim()` 之后判长度 —— 全空白不算超长）。
    assertMaxLength(textOf(parsed.scalars, 'nickname'), MAX_NICKNAME_LENGTH,
      '用户昵称长度不能超过30个字符')
    assertMaxLength(textOf(parsed.scalars, 'realname'), MAX_NICKNAME_LENGTH,
      '真实姓名长度不能超过30个字符')
    // ⑧ / ⑨ 邮箱长度与格式。
    if (email !== null) {
      if (email.length > MAX_EMAIL_LENGTH) {
        throw platformError('validation', '邮箱长度不能超过 50 个字符')
      }
      if (!EMAIL_PATTERN.test(email)) {
        throw platformError('validation', '邮箱格式不正确')
      }
    }
    // ⑩ / ⑪ 身份证长度与格式。
    const idCard = trimmedOrNull(textOf(parsed.scalars, 'idCard'))
    if (idCard !== null) {
      if (idCard.length !== ID_CARD_LENGTH) {
        throw platformError('validation', '身份证号长度必须为 18 位')
      }
      if (!ID_CARD_PATTERN.test(idCard)) {
        throw platformError('validation', '身份证号前 17 位必须为数字，末位必须为数字或 X（不区分大小写）')
      }
    }
    // ⑫ 状态只认 0 / 1（**只在提交了 status 时判**；没提交是 500，不是 400，见文件头第三节）。
    const status = intOf(parsed.scalars, 'status')
    if (status !== undefined && status !== null && status !== 0 && status !== 1) {
      throw platformError('validation', '状态只能是 0 或 1')
    }
  }

  /** 一个属性的唯一性：`属性 = ? and id <> ?`（`id` 为 `null` 时不加第二段、**不加租户**）。 */
  private async assertUnique(
    session: OrmSession,
    property: string,
    value: string,
    id: string | null,
    code: number,
    message: string,
  ): Promise<void> {
    const filters = [{ kind: 'equals' as const, property, value }]
    const hits = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MODEL, ['id'])
      .range({
        filters: id === null
          ? filters
          : [...filters, { kind: 'notEquals' as const, property: 'id', value: id }],
        limit: 1,
      })
    if (hits.length > 0) {
      throw businessError(code, message)
    }
  }

  /**
   * `withPreparedPassword`：算出这次要落库的密码摘要。
   *
   * 三态：
   * - 请求体**没给** `password` → 必填时 `密码不能为空`；否则保留库里那一份；
   * - 给了 → 4-16 位，然后 `hash()`；
   * - 给了且**明文等于库里那份摘要**（Kotlin 的 `rawPassword == original.password`）
   *   → 保留原摘要。这条几乎不会命中（`hash()` 每次带新盐），但仍照抄。
   */
  private async preparedPassword(
    parsed: ParsedUserBody,
    storedPassword: string | null,
    passwordRequired: boolean,
  ): Promise<string | null> {
    if (parsed.password === undefined || parsed.password === null) {
      if (parsed.password === null) {
        // `{"password": null}`：Jackson 读成 `null`，`isLoaded` 为真、值不是字符串
        // → `requiredPassword()` 抛 `密码不能为空`（实测 `update {password:null}` 是 400）。
        throw platformError('validation', '密码不能为空')
      }
      if (passwordRequired) {
        throw platformError('validation', '密码不能为空')
      }
      return storedPassword
    }
    const raw = requiredPassword(parsed.password, '密码不能为空')
    if (storedPassword !== null && raw === storedPassword) {
      return storedPassword
    }
    return await this.password.hash(raw)
  }

  /**
   * 主行的插入列：**只放请求体给过的**标量 + 四个必填列 + 审计列 + 关联外键。
   *
   * 与部门的 `deptColumnsOf` 有一条实质差别：审计列**不**从上下文取（文件头最后一节）。
   */
  private insertRowOf(
    parsed: ParsedUserBody,
    id: string,
    now: string,
    tenantId: string | null,
    password: string | null,
  ): Record<string, unknown> {
    const row: Record<string, unknown> = {
      id,
      createTime: now,
      updateTime: now,
      // 请求体没给就是 NULL（`p26c.py`：`create` 落库是 `N/N`，上下文用户 1 不参与）。
      updater: associationIdOf(parsed.updater),
      creator: associationIdOf(parsed.creator),
      // `withTenantScope`：上下文租户覆盖请求体（实测提交 2001 落 2002）。
      tenantId: tenantId === null ? parsed.scalars.get('tenantId') ?? null : String(tenantId),
      // 四件套里的两个非空列：缺省落 NULL，让数据库报 500（文件头第三节）。
      status: parsed.scalars.get('status') ?? null,
      userType: parsed.scalars.get('userType') ?? null,
      username: parsed.scalars.get('username') ?? null,
      password,
    }
    for (const [name, value] of parsed.scalars) {
      if (name === 'tenantId') {
        continue
      }
      row[name] = value
    }
    if (parsed.currentArea !== undefined) {
      // `current_area_id` 是 `@IdView` 属性，`create` 也会写（实测 `create + currentAreaId:1`
      // 落库 1，响应里 `currentAreaId` 也在）。
      row.currentAreaId = parsed.currentArea.id
    }
    return row
  }

  /**
   * 三组集合关联 + 四个单值关联的写入，返回**所有 DML 的行数之和**。
   *
   * 单值关联有两种：`currentArea`（写外键列 `current_area_id`）与两条审计关联
   * （写 `updater` / `creator`）。三者的外键列已经在 {@link patchOf} /
   * {@link insertRowOf} 里写过一次，这里只补「元素带标量时连带改写目标行」那一步。
   */
  private async writeAssociations(
    session: OrmSession,
    userId: string,
    parsed: ParsedUserBody,
    now: string,
  ): Promise<number> {
    let affected = 0
    affected += await this.replaceEdges(
      session, USER_DEPT_MODEL, USER_DEPT_PROPERTIES, 'deptId', userId, parsed.depts,
    )
    affected += await this.replaceEdges(
      session, USER_ROLE_MODEL, USER_ROLE_PROPERTIES, 'roleId', userId, parsed.roles,
    )
    affected += await this.replaceEdges(
      session, USER_POST_MODEL, USER_POST_PROPERTIES, 'postId', userId, parsed.posts,
    )
    for (const [association, model] of [
      [parsed.depts, DEPT_MODEL],
      [parsed.roles, ROLE_MODEL],
      [parsed.posts, POST_MODEL],
    ] as readonly (readonly [AssociationSetWrite | undefined, string])[]) {
      if (association === undefined) {
        continue
      }
      for (const [targetId, scalars] of association.scalars) {
        affected += await this.writeTargetScalars(session, model, targetId, scalars, now)
      }
    }
    for (const [association, model] of [
      [parsed.currentArea, AREA_MODEL],
      [parsed.updater, USER_MODEL],
      [parsed.creator, USER_MODEL],
    ] as readonly (readonly [AssociationWrite | undefined, string])[]) {
      if (association === undefined || association.id === null || association.scalars.size === 0) {
        continue
      }
      affected += await this.writeTargetScalars(session, model, association.id, association.scalars, now)
    }
    return affected
  }

  /** 一组边的差集替换：返回 `删 + 插` 的行数。 */
  private async replaceEdges(
    session: OrmSession,
    model: string,
    properties: readonly string[],
    property: 'deptId' | 'roleId' | 'postId',
    userId: string,
    association: AssociationSetWrite | undefined,
  ): Promise<number> {
    if (association === undefined) {
      return 0
    }
    const existing = await this.db
      .selectsIn<Record<string, unknown>>(session, model, properties)
      .where({ userId })
    const current = new Set(existing.map((row) => String(row[property])))
    const wanted = new Set(association.ids)
    const toRemove = [...current].filter((id) => !wanted.has(id))
    const toAdd = [...wanted].filter((id) => !current.has(id))
    let affected = 0
    if (toRemove.length > 0) {
      affected += await this.db
        .deletesIn(session, model)
        .whereIn(property, toRemove, { userId })
    }
    for (const targetId of toAdd) {
      affected += await this.db.insertsIn(session, model).values({ userId, [property]: targetId })
    }
    return affected
  }

  /**
   * 关联目标行的 UPDATE（`depts:[{id:101,name:"x"}]` 这一支）。
   *
   * 非空列收到显式 `null` 时折成「未加载」（与主行同一条规则，{@link TARGET_NOT_NULL}）；
   * 折完之后没有可写的列就**一条语句都不发**（实测：`depts:[{101,status:null}]` 之后
   * `system_dept.update_time` 不变、`data` 不加 1）。
   *
   * 命中 0 行说明目标行不存在 —— JVM 那边会**改成 INSERT**（Jimmer 的
   * `savePostAssociation`），实测 `depts:[{999999,name:"X"}]` 撞
   * `null value in column "status" of relation "system_dept" violates not-null constraint`
   * → 500（`p29c.py`）。TS 侧不发那条必然失败的 INSERT，直接抛 → 同样 500。
   */
  private async writeTargetScalars(
    session: OrmSession,
    model: string,
    id: string,
    scalars: ReadonlyMap<string, unknown>,
    now: string,
  ): Promise<number> {
    const notNull = TARGET_NOT_NULL[model] ?? new Set<string>()
    const patch: Record<string, unknown> = {}
    for (const [name, value] of scalars) {
      if (value === null && notNull.has(name)) {
        continue
      }
      patch[name] = value
    }
    if (Object.keys(patch).length === 0) {
      return 0
    }
    // `system_area` 是唯一一张**实体不带 `updateTime`** 的目标表（`Area` 只声明
    // `id / name / type / parentId` 四列，见 `entity-model` 的注释）。真库里它确实
    // 有 `update_time`、JVM 也会写，但 TS 侧没有那个属性名 —— 写它会直接抛
    // 「模型 Area 没有属性 updateTime」。台账按「有意偏离」记账。
    if (model !== AREA_MODEL) {
      patch.updateTime = now
    }
    const affected = await this.saveRow(session, model, { ...patch, id }, 'UPDATE')
    if (affected === 0) {
      throw new Error(`关联目标行不存在，无法写入: ${model}#${id}`)
    }
    return affected
  }

  /**
   * 事务内的一条写：`saveModelOnSession` + `modelNamed`。
   *
   * 为什么不再用 `db.insertsIn()` / `db.updatesIn()` 手拼 DML：`@ts-grm/sql@0.0.13`
   * 的 `save()` 目前是 `throw new Error("UnsupportedOperation")`，而
   * `@zjarlin/tgm-ext` 提供**签名逐字相同**、语义按上游 `SaveOptions` 分派的过渡实现。
   * 写全走它之后，上游落地时**只有那个包要改**，五个写服务一行不动 ——
   * 这正是「临时 save api」存在的理由：现在多一层间接，将来少一轮逐处替换。
   *
   * 两处仍用裸端口，且**不是**遗漏：
   * - 三张边表是**复合主键**、`modelOfDescriptor()` 建不出模型（只收一个 `idKey`），
   *   `save` 按主键定位，对它无从下手；
   * - `deleteVisible` 里 `whereIn('leaderUserId', …)` 是按**非主键条件**批量改，
   *   同样不是 `save` 的形状。
   */
  private async saveRow(
    session: OrmSession,
    model: string,
    row: Record<string, unknown>,
    root: RootSaveMode,
  ): Promise<number> {
    const result = await saveModelOnSession(this.db, session)(
      this.db.modelNamed(model),
      row,
      { root },
    )
    return result.affected.$total
  }

  /** 「行存在吗」：只要 `id` 与 `password`（后者给 `preparedPassword` 用）。 */
  private async findStored(
    session: OrmSession,
    id: string,
    tenantId: string | null,
  ): Promise<{ readonly id: string; readonly password: string | null } | null> {
    const filters = tenantId === null
      ? [{ kind: 'equals' as const, property: 'id', value: id }]
      : [
          { kind: 'equals' as const, property: 'id', value: id },
          { kind: 'equals' as const, property: 'tenantId', value: tenantId },
        ]
    const rows = await this.db
      .queriesIn<{ readonly id: unknown; readonly password: unknown }>(
        session, USER_MODEL, ['id', 'password'],
      )
      .list({ filters })
    const [row] = rows
    if (row === undefined) {
      return null
    }
    return { id: String(row.id), password: optionalText(row.password) ?? null }
  }

  /** `findVisibleIds`：只回租户内可见的那些 id。 */
  private async visibleIdsOf(
    session: OrmSession,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<readonly string[]> {
    const filters = tenantId === null
      ? [{ kind: 'oneOf' as const, property: 'id', value: [...ids] }]
      : [
          { kind: 'oneOf' as const, property: 'id', value: [...ids] },
          { kind: 'equals' as const, property: 'tenantId', value: tenantId },
        ]
    const rows = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MODEL, ['id'])
      .list({ filters })
    return rows.map((row) => String(row.id))
  }
}

/**
 * 请求体 → {@link ParsedUserBody}。
 *
 * **按 JSON 原文键序**遍历是最关键的一条（文件头第六节）：`depts` 与 `deptIds`
 * 共存时「后出现的赢」，被覆盖的那一组**完全不执行**（连目标行的标量都不写）。
 * `JSON.parse` 保序，`Object.keys` 就是原文顺序。
 */
export function parseUserBody(body: Readonly<Record<string, unknown>>): ParsedUserBody {
  const scalars = new Map<string, string | number | null>()
  let requestedId: string | null = null
  let password: string | null | undefined
  let depts: AssociationSetWrite | undefined
  let roles: AssociationSetWrite | undefined
  let posts: AssociationSetWrite | undefined
  let currentArea: AssociationWrite | undefined
  let updater: AssociationWrite | undefined
  let creator: AssociationWrite | undefined

  for (const key of Object.keys(body)) {
    switch (key) {
      case 'id': {
        // `id` 是 `@Id`，不是 `Long?`：数字必须是安全整数、字符串按整数字面量，
        // 其余（`"abc"` / 对象 / 布尔）是 400 `请求参数 id 格式错误`。
        requestedId = legacyBodyId(body.id)
        break
      }
      case 'password': {
        password = legacyBodyText(body, key)
        break
      }
      case 'currentArea': {
        currentArea = associationOf(body, key, AREA_WRITABLE)
        break
      }
      case 'currentAreaId': {
        // 平铺外键列：`Long`（非可空）通道 —— `"null"` / `""` 是 400（实测 `p27c.py`）。
        const id = legacyBodyLongStrict(body, key)
        currentArea = id === undefined ? undefined : { key, id, scalars: NO_SCALARS }
        break
      }
      case 'updater':
      case 'creator': {
        const parsed = associationOf(body, key, USER_REF_WRITABLE)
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
          : { key, id, scalars: NO_SCALARS }
        if (key === 'updaterId') {
          updater = parsed
        } else {
          creator = parsed
        }
        break
      }
      case 'depts': {
        depts = associationSetOf(body, key, DEPT_WRITABLE)
        break
      }
      case 'roles': {
        roles = associationSetOf(body, key, ROLE_WRITABLE)
        break
      }
      case 'posts': {
        posts = associationSetOf(body, key, POST_WRITABLE)
        break
      }
      case 'deptIds': {
        depts = idsOf(body, key)
        break
      }
      case 'roleIds': {
        roles = idsOf(body, key)
        break
      }
      case 'postIds': {
        posts = idsOf(body, key)
        break
      }
      default: {
        const kind = USER_SCALAR_KINDS[key]
        if (kind === undefined) {
          // 契约外的键：Jimmer 的草稿反序列化对未知属性是**忽略**（不是 400）。
          break
        }
        const value = scalarOf(kind, body, key)
        if (value !== undefined) {
          scalars.set(key, value as string | number | null)
        }
        break
      }
    }
  }
  return { requestedId, scalars, password, depts, roles, posts, currentArea, updater, creator }
}

/** `PUT /system/user/update-password` 的请求体（Kotlin `UserPasswordCommand`）。 */
export function parsePasswordCommand(
  body: Readonly<Record<string, unknown>>,
): { readonly id: string | null; readonly password: string | null } {
  let id: string | null = null
  let password: string | null = null
  for (const key of Object.keys(body)) {
    if (key === 'id') {
      // `Long?` 的宽松语义：`"null"` / `""` → `null` → 后面走 1002003003。
      id = legacyBodyLong(body, key) ?? null
    } else if (key === 'password') {
      password = legacyBodyText(body, key) ?? null
    }
  }
  return { id, password }
}

/** `PUT /system/user/update-status` 的请求体（Kotlin `UserStatusCommand`）。 */
export function parseStatusCommand(
  body: Readonly<Record<string, unknown>>,
): { readonly id: string | null; readonly status: number | null } {
  let id: string | null = null
  let status: number | null = null
  for (const key of Object.keys(body)) {
    if (key === 'id') {
      id = legacyBodyLong(body, key) ?? null
    } else if (key === 'status') {
      // `Int?`：`"0"` 收、`1.9` 截断成 1、`"null"` → `null` → 后面 400 状态不能为空。
      status = legacyBodyInt(body, key) ?? null
    }
  }
  return { id, status }
}

/**
 * `update` / `upsert`(已有行) 的 SET 列。
 *
 * 四件事必须同时成立：① 没提交的列**不进 SET**（PATCH 语义，不是整行覆盖）；
 * ② 非空列收到显式 `null` 时折成「未加载」（{@link USER_NOT_NULL}）；
 * ③ `tenant_id` 被上下文覆盖（`withTenantScope`）；
 * ④ 四个关联的外键列只在提交过时写。
 *
 * 没有 `updater` 的上下文覆盖这一条（用户模块不走 `withWriteContext`，
 * 见类文档最后一张表）。
 */
function patchOf(
  parsed: ParsedUserBody,
  now: string,
  tenantId: string | null,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { updateTime: now }
  for (const [name, value] of parsed.scalars) {
    if (name === 'tenantId') {
      continue
    }
    if (value === null && USER_NOT_NULL.has(name)) {
      continue
    }
    patch[name] = value
  }
  if (tenantId !== null) {
    patch.tenantId = String(tenantId)
  } else if (parsed.scalars.has('tenantId')) {
    // 没有租户上下文时 `withTenantScope` 根本不覆盖 —— 请求体给什么写什么
    // （含显式 `null`），只有这种情况下这一列才走 PATCH 语义。
    patch.tenantId = parsed.scalars.get('tenantId')
  }
  if (parsed.updater !== undefined) {
    patch.updater = parsed.updater.id
  }
  if (parsed.creator !== undefined) {
    patch.creator = parsed.creator.id
  }
  if (parsed.currentArea !== undefined) {
    patch.currentAreaId = parsed.currentArea.id
  }
  return patch
}

/** 一个关联对象（`{"currentArea": {"id": 1, "name": "x"}}`）→ {@link AssociationWrite}。 */
export function associationOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  writable: Readonly<Record<string, ScalarKind>>,
): AssociationWrite {
  // `legacyBodyRef` 复刻 Jackson 的三种结果：缺键 → `undefined`（这里不可能）、
  // `null` → 清空、对象 → 主键字符串；`{"id": ""}` / `{"id": null}` 是 500
  // （Jimmer 构造不出目标草稿，`NeitherIdNorKey`），裸标量是 400（实测 `p27c.py`：
  // `currentArea: 5` 是 `请求体缺失、格式错误或 Content-Type 不受支持`）。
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
 * 一组集合关联的对象形态（`depts` / `roles` / `posts`）→ {@link AssociationSetWrite}。
 *
 * 显式 `null` 与缺键都回 `undefined`（「不动关联」，`p34c.py` 实测 `depts:null`
 * 是 200 且边不动）。元素必须是对象：`[105]` → 400、`[null]` → 500、
 * `[{}]` → 500（三条都是 182 实测）。
 */
function associationSetOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
  writable: Readonly<Record<string, ScalarKind>>,
): AssociationSetWrite | undefined {
  const value = body[key]
  if (value === null || value === undefined) {
    return undefined
  }
  if (!Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const ids: string[] = []
  const scalars = new Map<string, ReadonlyMap<string, unknown>>()
  for (const element of value) {
    if (element === null) {
      throw new Error(`请求体 ${key} 的元素是 null，无法构造关联实体`)
    }
    if (typeof element !== 'object' || Array.isArray(element)) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const record = element as Readonly<Record<string, unknown>>
    const id = legacyBodyLong(record, 'id')
    if (id === null || id === undefined) {
      throw new Error(`请求体 ${key} 的元素缺少 id，无法构造关联实体`)
    }
    if (!ids.includes(id)) {
      ids.push(id)
    }
    const values = new Map<string, unknown>()
    for (const [name, kind] of Object.entries(writable)) {
      const scalar = scalarOf(kind, record, name)
      if (scalar !== undefined) {
        values.set(name, scalar)
      }
    }
    if (values.size > 0) {
      scalars.set(id, values)
    }
  }
  return { key, ids, scalars }
}

/**
 * 一组集合关联的平铺形态（`deptIds` / `roleIds` / `postIds`）。
 *
 * 与对象形态的三条差别（`p27c.py` / `p34c.py` 实测）：
 * - 字面量 `null` 是 **400**（不是「不动」）；
 * - `["101"]` 收、`[101.5]` 截断成 101、`[" 101 "]` trim 后收；
 * - `[null]` / `[""]` / `[true]` / 字符串 `"101"` 全是 400 —— 元素走 `Long?` 的
 *   数值通道，但**不接受**「null 字面量」这一支（与 `menuIds` 那类 `@Serialized`
 *   数组相反），所以这里自己判而不是复用 `legacyBodyLongArray`。
 */
export function idsOf(
  body: Readonly<Record<string, unknown>>,
  key: string,
): AssociationSetWrite | undefined {
  const value = body[key]
  if (value === undefined) {
    return undefined
  }
  if (value === null || !Array.isArray(value)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const ids: string[] = []
  for (const element of value) {
    const id = legacyBodyLong({ value: element }, 'value')
    if (id === null || id === undefined) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    if (!ids.includes(id)) {
      ids.push(id)
    }
  }
  return { key, ids, scalars: NO_TARGET_SCALARS }
}

/** 按列的类型取一个标量值（Jackson 的几套强制转换规则）。 */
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
    case 'date':
      return legacyBodyLocalDate(record, key)
    case 'dateTime':
      return legacyBodyDateTime(record, key)
    case 'longset':
      return longSetTextOf(record, key)
  }
}

/**
 * `@Serialized Set<Long>`（`roles[].dataScopeDeptIds`）→ `jsonb` 文本。
 *
 * 元素写成**数字字面量**、顺序按 `HashSet` 的遍历序（{@link javaHashSetOrder}），
 * 与 `role-write.ts` 的 `deptIdsJson(javaHashSetOrder(...))` 同一口径 —— 那一列是
 * 两侧共读的，存成字符串数组会让 JVM 侧按 `jsonb_typeof(...) = 'number'` 的查询漏行。
 */
function longSetTextOf(
  record: Readonly<Record<string, unknown>>,
  key: string,
): string | null | undefined {
  if (!(key in record)) {
    return undefined
  }
  const raw = record[key]
  if (raw === null) {
    return null
  }
  if (!Array.isArray(raw)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const values: (string | null)[] = raw.map((element) => {
    if (element === null) {
      return null
    }
    const parsed = legacyBodyLong({ value: element }, 'value')
    return parsed ?? null
  })
  return `[${javaHashSetOrder(values).map((value) => value ?? 'null').join(',')}]`
}

/** 一个关联的外键列值（`undefined` 与显式 `null` 都写 SQL NULL）。 */
function associationIdOf(association: AssociationWrite | undefined): string | null {
  return association === undefined ? null : association.id
}

/** 标量映射 → 文本（`undefined` 是「没提交」，`null` 是「显式清空」）。 */
function textOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): string | null | undefined {
  const value = scalars.get(name)
  if (value === undefined || value === null) {
    return value as null | undefined
  }
  return String(value)
}

/** 标量映射 → 整数（解析层已经把 `1.9` 截断成 1）。 */
function intOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): number | null | undefined {
  const value = scalars.get(name)
  if (value === undefined || value === null) {
    return value as null | undefined
  }
  return typeof value === 'number' ? value : Number(value)
}

/**
 * `optionalTrim()?.let` 语义：`null` / 空串 / 全空白都是「没给」。
 *
 * 实现在 `@zjarlin/scalar-kit` 的 `trimmedOrNull` —— 这个函数在本包有三份逐字
 * 相同的副本（`role-write` / `role-read` / 这里），三处都改成同一个 import 了。
 */
const trimmedOrNull = trimmedOrNullOf

/** `String?.validateMaxLength(max, message)`：`optionalTrim()` 之后才判长度。 */
function assertMaxLength(
  value: string | null | undefined,
  maxLength: number,
  message: string,
): void {
  const trimmed = trimmedOrNull(value)
  if (trimmed !== null && trimmed.length > maxLength) {
    throw platformError('validation', message)
  }
}

/** `String?.requiredPassword(message)`：trim 后非空 + 4-16 位。 */
function requiredPassword(
  value: string | null | undefined,
  message: string,
): string {
  const trimmed = trimmedOrNull(value)
  if (trimmed === null) {
    throw platformError('validation', message)
  }
  if (trimmed.length < MIN_PASSWORD_LENGTH || trimmed.length > MAX_PASSWORD_LENGTH) {
    throw platformError('validation', '密码长度为 4-16 位')
  }
  return trimmed
}

/**
 * 扁平标量映射 → {@link ParsedUserBody}（只填 `scalars` 一格）。
 *
 * 导入通道没有关联对象、没有 `password`、也没有 `id`：三格各取「没提交」的缺省
 * （`undefined` / `null`），于是 `validateForSave` 里凡是读那三格的分支都走不到。
 */
function importedBodyOf(
  scalars: ReadonlyMap<string, string | number | null>,
): ParsedUserBody {
  return {
    requestedId: null,
    scalars,
    password: undefined,
    depts: undefined,
    roles: undefined,
    posts: undefined,
    currentArea: undefined,
    updater: undefined,
    creator: undefined,
  }
}

/** `BusinessException(USER_NOT_EXISTS, "用户不存在")`：HTTP 200 + `code`。 */
function userNotExists(): Error {
  return businessError(USER_BUSINESS_CODE.NOT_EXISTS, '用户不存在')
}
