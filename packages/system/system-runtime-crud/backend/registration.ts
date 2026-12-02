/**
 * **零代码登记**：从库里的表结构生成一份可提交的 `runtime_resource.definition` 草案，
 * 并在真正落库前把「这份登记一定会坏」的几种情形说清楚。
 *
 * ## 为什么需要这一层
 *
 * 「不写一行代码就有一张表的页面」这句话链路上只剩最后一米：用户知道表名，
 * 但不知道 `definition` 里 30 个键该怎么填。填错的方式还都很安静 ——
 *
 * | 写错的地方 | 之前的表现 |
 * | --- | --- |
 * | 列名拼错（`ghost_col`） | 登记 200，第一次 `page` 才 500 |
 * | 表名拼错（`no_such_table`） | 登记 200，第一次 `page` 才 500 |
 * | 库生成的列登记成 `storage.generate: true` | 登记 200，第一次 `create` 才 500（PG 的 `428C9`） |
 * | 复合主键表 | 挑其中一列当主键 → 静默写错行 |
 * | 视图 | 登记成表 → 写侧必然失败 |
 *
 * 五条里有三条在 `wt_fresh_probe` 上实测过（见 `migration-ledger.md` 第三十四轮）。
 * 共同点是**错在登记、报在运行时、而且报成 500**：500 让浏览器无法行动（它把
 * 「你的登记不完整」说成「服务器坏了」）。
 *
 * 所以这里把判据搬到登记入口。它不是「更严的校验」——是**同一批判据**换个时机：
 * 内省（{@link tableSchemaOf}）本来是第一次查询才做的事，现在登记前就做一次。
 *
 * ## 三条职责，一条都不越界
 *
 * 1. {@link registrationDraftOf}：表结构 → definition 草案（用户可改，可只取一部分列）；
 * 2. {@link registrationProblemsOf}：definition + 表结构 → 一组说人话的问题；
 * 3. 都不落库、不读 `runtime_resource`、不判权限 —— 那些仍归 {@link RuntimeCrud}。
 *
 * ## `permissions` 给的是**占位**，不是空串（第三十九轮改）
 *
 * 四条缺省值都是 `<code>:<动作>`（见 {@link placeholderPermissionsOf}）。改前是四个
 * 空串，而那让「照草案登记」变成「登记一张谁也进不去的表」——空串在 `allowed()` 里
 * 恒假，连 `super_admin` 与 `*:*` 都不放行。占位是安全的那条理由有实测反例，
 * 见 `placeholderPermissionsOf()` 的文件注释。
 *
 * ## 草案**故意**不写的东西
 *
 * | 不写 | 理由 |
 * | --- | --- |
 * | `menu` | 挂在哪个父菜单、排第几，只有登记人知道 |
 * | `option.column[].search` | 搜哪些列是产品决定；`string` 列全开搜索会让列表页多出三十个输入框 |
 * | `rules`（大部分情况） | 必填与否已经由 `nullable` 进了 `storage`，`rules` 是渲染侧的**第二份**判据。**只有一种例外**：见下一条 |
 *
 * ## 唯一的例外：`required` 只写给「不提交就必然失败」的那几列
 *
 * 上表说「`rules` 是第二份判据」，那句话对「这一列可不可以是 NULL」成立 —— 而它盖不住
 * 「这一次新建不提交它会不会失败」。两者在 `create: false` 的列上**分叉**：
 *
 * | 列 | `nullable` | 库侧 | `create` | 不提交会怎样 | 要不要 `required` |
 * | --- | --- | --- | --- | --- | --- |
 * | `name`（`iot_notify_group`） | false | NOT NULL、无默认值 | true | 422/400：客户端自己没给 | **要** |
 * | `deleted` | false | NOT NULL、默认 0 | true | 成功（库补 0） | 不要 |
 * | `id`（identity） | false | 库发号 | false | 成功（库发号） | 不要 |
 *
 * 实测（`wt_fresh_probe`）：`iot_alert_config.receive_types` 是 `jsonb NOT NULL` 且
 * **没有**默认值 —— 不提交它，`POST /runtime-crud/<code>/create` 回 `409 数据约束冲突`。
 * 而草案生成的表单里那一列**看起来和 `description` 一模一样**（都没有 `rules`），
 * 用户在页面上没有任何线索知道「这一列必须填」。
 *
 * 所以 `required` 的判据**不是** `nullable === false`，而是
 * {@link mustSubmitOnCreate}：`NOT NULL` + 库不发号 + 没有库侧默认值 + 客户端能提交。
 * 这是「不提交就必然失败」在表单上的唯一可视化，而不是第二份业务判据 ——
 * 它与 `storage.create` 由同一批内省位算出。
 */
import { storageTypeOf as storageTypeOfColumn, type TableColumn, type TableSchema } from '@zjarlin/grm-db/backend'
import { avueTypeOf, type DbFieldType } from '@zjarlin/grm-db/shared'
import { normalizeMenuParentPath } from './menu-path.ts'

/**
 * 一份登记的**问题**（不是异常）。
 *
 * 为什么是「返回问题」而不是「抛第一个错」：登记表单要一次显示全部问题。
 * 逐条抛错的话用户修一个、再提交、再看下一个 —— 而这些问题都是**静态可判**的，
 * 没有理由让人多跑几趟。
 */
export interface RegistrationProblem {
  /**
   * 问题码：调用方据此分支（前端给不同图标 / 后端按严重度过滤），不要匹配文案。
   *
   * | 码 | 含义 | 谁的问题 |
   * | --- | --- | --- |
   * | `table-missing` | 库里没有这张表 | 登记人（表名拼错或迁移没跑） |
   * | `table-not-writable` | 表是视图 / 没有主键 | 登记人（这张表表达不了 CRUD） |
   * | `key-composite` | 复合主键 | 登记人（运行期 CRUD 表达不了） |
   * | `key-missing` | 主键列不在 `option.column` 里 | 登记人 |
   * | `key-type-unsupported` | 主键是 `decimal` / `json` / `boolean` / `datetime` | 登记人 |
   * | `column-missing` | 登记了库里没有的列 | 登记人（拼错） |
   * | `column-duplicate` | 两个字段指向同一列 | 登记人 |
   * | `column-unregistrable` | 列的类型不在登记词表里（`bytea` / 数组 / 枚举） | 登记人（该列必须排除） |
   * | `generate-on-identity` | 库生成列登记成 `generate: true` | 登记人（**必然 500**） |
   * | `generate-on-narrow-integer` | 32 / 16 位整数主键登记成 `generate: true` | 登记人（**必然 500**：雪花号装不下） |
   * | `generate-on-foreign-key` | 主键**同时是外键**（子类型表）登记成 `generate: true` | 登记人（**必然 409**：宿主补的号在父表里不存在） |
   * | `foreign-key-column` | 列是外键，值必须在父表里已存在 | 登记人（说明用：新建前得先有父行） |
   * | `create-on-generated` | 库生成列登记成 `create: true` | 登记人（不提交也会撞 NOT NULL 的情形） |
   * | `not-null-without-default` | NOT NULL 且无库侧默认值，却登记成 `create: false` | 登记人（客户端不提交就必然失败） |
   * | `column-without-value-source` | NOT NULL 且无库侧默认值的列，四处值来源**一处都不成立**（库不补 / 服务端不补 / 表单不要求 / 客户端交不了） | 登记人（**每一次新建都 409**） |
   * | `tenant-column-as-field` | 租户列被登记成用户字段 | 登记人 |
   * | `tenant-column-is-key` | 表的主键**就是**租户列（`iot_scada_state`） | **不是登记人的问题**：这张表表达不了运行期资源 |
   * | `key-absent-from-draft` | 草案里没有主键字段（复合主键 / 无主键 / 租户列是主键） | 说明用，与上面那条同时出现 |
   * | `menu-parent-path-invalid` | `menu.parentPath` 不是绝对路径（`/infra` 那种形状） | 登记人（写进去会落到顶层） |
   * | `menu-parent-name-retired` | 仍写 `menu.parent`（目录中文名） | 登记人（改写成 `menu.parentPath`） |
   */
  readonly code: string
  /** 严重度：`error` 会坏，`warning` 只是不合口味，`info` 是提示。 */
  readonly severity: 'error' | 'warning' | 'info'
  /** 一句人话（直接给用户看）。 */
  readonly message: string
  /** 涉及的列名（列级问题时给，便于前端高亮）。 */
  readonly column?: string
}

/** 草案 + 这份登记当前有什么问题。 */
export interface RegistrationDraft {
  /**
   * 资源编码（**等于** `definition.code`）。
   *
   * ## 这不是一份「可以直接 POST 的 body」
   *
   * 曾经这句是「可以直接 `POST /runtime-crud/runtime_resource/create` 的 body
   * （`code` + `definition`）」，而它漏了 `definition` 那一列是 **`text`**：
   * 登记表存的是 JSON **原文**，不是 JSON 值。实测 `wt_fresh_probe`：
   *
   * ```
   * POST /runtime-crud/runtime_resource/create {"code":…,"definition":{…}}
   *   → 400 definition 必须是字符串
   * POST /runtime-crud/runtime_resource/create {"code":…,"definition":"{…}"}
   *   → 200
   * ```
   *
   * 也就是说草案的两个字段**形状不同**（一个是字符串、一个是对象），调用方必须
   * 自己 `JSON.stringify(definition)`。前端 `HttpRuntimeRegistrationService.register()`
   * 一直就是这么做的（它有那句注释：「`definition` 列是 `text`」），错的只是这份
   * 类型注释——它让人以为可以原样丢过去。
   *
   * 没有改成「草案直接给 string」：`definition` 还要给前端向导渲染表单、给
   * `problems` 的计算当输入，一路都是对象。把编码这一步留在调用方，比让这个类型
   * 一会儿是对象一会儿是字符串清楚。
   */
  readonly code: string
  readonly definition: Record<string, unknown>
  /** 内省到的表结构（前端「表里有、草案里没有」的列清单也靠它）。 */
  readonly schema: TableSchema
  /** 草案生成时**排除**掉的列，以及排除原因。 */
  readonly excluded: readonly { readonly column: string; readonly reason: string }[]
  readonly problems: readonly RegistrationProblem[]
}

/**
 * 本仓的租户列列名（71 张表同一个名字，见 {@link registrationDraftOf} 的说明）。
 *
 * 不改用 `runime_resource.definition` 之外的配置：列名是**库的事实**，不是登记项。
 */
const TENANT_COLUMN_NAME = 'tenant_id'

/**
 * 芋道 `BaseDO` 的**审计列**，以及每一列在新建时的服务端取值。
 *
 * ## 为什么这几列不能交给用户填（实测，`wt_fresh_probe` 全库 151 张表）
 *
 * 它们不是业务字段，是框架的记账位：
 *
 * | 列 | 语义 | 用户填错会怎样 |
 * | --- | --- | --- |
 * | `creator` / `updater` | 谁建的 / 谁最后改的 | 新建的记录记到别人头上 |
 * | `deleted` | **软删标志**（`0` 正常、`1` 已删） | 填个 `1` 就把自己刚建的行藏起来 |
 * | `create_time` / `update_time` | 落库时刻 | 时间戳与真实操作时刻无关 |
 *
 * 最后一条是**静默故障**：`deleted=1` 的行在契约侧的 page 里查不到（那边有
 * `deleted <> 1` 过滤），于是 `create` 返回 200、列表里却永远看不见它。
 * 实测（`iot_protocol`，本轮）：
 *
 * ```
 * POST /runtime-crud/iot_protocol/create {'deleted': 1, …}
 *   → 200，库里 deleted=1
 * GET  /runtime-crud/iot_protocol/page      → 这一行**还在**（runtime 没有软删过滤）
 * GET  /iot/protocol/page                   → 这一行**不在**（契约有 `deleted <> 1`）
 * ```
 *
 * 也就是说同一行在两条读路径上可见性不同 —— 而这只需要用户在表单上把
 * 「deleted」那一格随手填个非 0 的数。
 *
 * ## 现状：草案把这几列当普通字段
 *
 * 全库 122 条登记里（本轮实测）：
 *
 * | 列 | `required` 条数 | 说明 |
 * | --- | --- | --- |
 * | `deleted` | **20** | 那 20 张表的 `deleted` 是 `NOT NULL` 且**没有**默认值 |
 * | `create_time` | **56** | 同上 |
 * | `creator` / `updater` | 0 | 可空，所以没被标必填 |
 *
 * 表单上出现「deleted 不能为空」，用户只能猜着填 —— 而这正是上面那条静默故障的入口。
 *
 * ## 改法：识别 → 不登记为用户字段，改由服务端按 {@link AUDIT_COLUMN_DEFAULTS} 补
 *
 * 与租户列（{@link TENANT_COLUMN_NAME}）**同一档处置**：它是库的事实，不是登记项。
 * 区别只有一个：租户列走 `definition.tenantColumn`（由 `appendTenant()` 加条件），
 * 审计列走 `storage.default` / `storage.defaultFrom`（由 `appendServerDefaults()` 补值）——
 * 那套机制本来就有（{@link serverDefaultOf}），只是草案从来没生成过这两种位。
 *
 * ## 为什么按**列名**认，而不是按「这一列长得像不像审计列」
 *
 * 与租户列那条判据同源：本仓 68 张表的这四列用的是**同一个列名**
 * （`creator` / `updater` / `deleted`，外加两个时间戳），没有第二种写法。
 * 不做模糊匹配（`*_by` / `is_deleted` 之类）：多认一列会让一张业务表上的真实字段
 * 被静默改成服务端取值，而少认一列只会多一条 warning（见
 * `registrationProblemsOf()` 的 `audit-column-as-field`）。
 */
const AUDIT_COLUMN_DEFAULTS: Readonly<Record<string, { readonly initial?: number, readonly from?: 'now' | 'userId' }>> = {
  // 逻辑删除的初值恒 `0`（正常）。不给默认值那 20 张表也必须是 0 —— 别的值等于已删。
  deleted: { initial: 0 },
  creator: { from: 'userId' },
  updater: { from: 'userId' },
  create_time: { from: 'now' },
  update_time: { from: 'now' },
}

/** 生成草案时的选项。 */
export interface RegistrationDraftOptions {
  /** 资源编码（缺省 = 表名），必须与 `definition.code` 一致。 */
  readonly code?: string
  /** 表名（缺省 = 资源编码）。 */
  readonly table?: string
  /** 只登记这些列（缺省 = 全部可登记的列）。顺序即列序。 */
  readonly columns?: readonly string[]
  /** 租户列（缺省不登记）。给了就会写进 `definition.tenantColumn` 并从字段里排除。 */
  readonly tenantColumn?: string
  /**
   * 权限点（缺省不写 —— 草案不猜业务决定）。
   *
   * 给 `'*:*'` 会得到一份「装上就能用」的草案，那是给**开发期试登记**用的；
   * 生产登记必须逐条给真实权限点。
   */
  readonly permissions?: Readonly<Record<'read' | 'create' | 'update' | 'delete', string>>
  /** 标题（缺省 = 资源编码）。 */
  readonly title?: string
}

/**
 * 草案的**缺省权限点**：`<code>:read` / `<code>:create` / `<code>:update` / `<code>:delete`。
 *
 * ## 为什么不给空串（这是第三十九轮改的，改前是四个空串）
 *
 * `allowed()` 的第一句是 `permission.length === 0 → false`，**在** `*:*` 与
 * `super_admin` 之前就返回。所以空串的语义不是「没说谁能访问」，而是
 * 「这个操作不存在」—— 连超级管理员都进不去。于是「照草案登记」的结果是：
 *
 * ```
 * POST /runtime-crud/runtime_resource/create           → 200
 * GET  /runtime-crud/resources                         → 里没有它
 * GET  /runtime-crud/<code>/metadata                   → 403 没有该操作权限
 * ```
 *
 * 实测（`wt_fresh_probe`，第三十九轮）：一张全新表 `zz_zero_probe_table`
 * 走完整闭环，第 4、5 步断在这里。而 `permissions-empty` 那条 warning 说的是
 * 「先登记、后配权限点是允许的」—— **那条路不存在**：后配权限点必须改
 * `definition` 再存一次，而 `not-null-without-default` 的误报会让一部分登记
 * 改不回去（同文件 `offersCreate()` 的文件注释里那 5 条实测）。
 *
 * ## 为什么占位是安全的（改前那条理由现在有实测反例）
 *
 * 改前的理由逐字是「猜一个 `code:read` 会让一张表在装上之后**默认对所有人开放**」。
 * 这句在本仓不成立：权限点**不是**在登记里出现就被授予，它要经过
 * 「菜单行 `system_menu.permission` → `role_menu_mapping` → 用户」才落到某个人身上。
 * 真库 `wt_fresh_probe` 上三个方向都验过：
 *
 * | 查询 | 结果 |
 * | --- | --- |
 * | `system_menu.permission` 里 `simulator:%` / `maintenance_plan:%` / `patrol_%` / `system:mail-%` 的行数 | **0** |
 * | `system_menu.permission` 里形如 `<code>:(read|create|update|delete)` 的行数 | **0** |
 * | 14 条登记里任何一个权限点等于 `*:*` | **0** |
 *
 * 也就是说本仓 14 条登记用的 `simulator:read` 那类名字**从来没有被授予过任何角色**，
 * 它们能跑通只是因为超管带着 `*:*`。所以「填一个占位」与「填一个真实权限点」
 * 在「会不会默认对所有人开放」上完全同构 —— 都不会。真正决定谁能访问的仍是
 * 角色配置，而不是这里填了什么。
 *
 * ## 「可撤销」是这个占位必须满足的性质
 *
 * 占位名与真实权限点同形，所以管理员只要在角色里建一条同名菜单权限就**接管**了它；
 * 也可以把它改成任意别的名字（登记页的权限点表单就是为此存在的）。
 * 它不会像 `*:*` 那样把「持有通配」与「持有这一条」混成同一件事 ——
 * 那才会让「只授予这一张表」这个意图无法表达。
 */
function placeholderPermissionsOf(code: string): Readonly<Record<'read' | 'create' | 'update' | 'delete', string>> {
  return {
    read: `${code}:read`,
    create: `${code}:create`,
    update: `${code}:update`,
    delete: `${code}:delete`,
  }
}

/**
 * 一个列能不能进登记草案。
 *
 * 判据只有一条：`storageTypeOf()` 认它。**不猜**：`bytea` 猜 `string` 的症状是
 * 「写进去了、读出来是一串 base64 或者 `[object Object]`」，而登记人没有任何线索
 * 知道该怪哪一层。
 */
function registrableOrNot(column: TableColumn): DbFieldType | undefined {
  return storageTypeOfColumn(column.dataType)
}

/**
 * 从表结构生成登记草案。
 *
 * 表不存在时**仍然**返回一份草案（列全空）+ 一条 `table-missing` 问题：调用方
 * （`/runtime-crud/registration/draft` 与前端向导）需要「同样的一个形状」来处理
 * 两种情况，而不是在两个分支里各写一遍「表不存在怎么办」。
 */
export function registrationDraftOf(
  schema: TableSchema,
  options: RegistrationDraftOptions = {},
): RegistrationDraft {
  const code = options.code?.trim() || schema.table
  const table = options.table?.trim() || schema.table
  /**
   * 租户列：**显式给的优先，没给就按列名自动识别**。
   *
   * ## 为什么必须自动识别，而不是「缺省不登记」
   *
   * 实测（`wt_fresh_probe`）：151 张表里有 **71 张**带 `tenant_id`。草案若把它当成
   * 普通字段，后果不是「少配了一个开关」，而是**拆掉租户隔离**：
   *
   * | 位置 | 后果 |
   * | --- | --- |
   * | `option.column` 里有它 | 表单上出现一个「租户」输入框，任何能编辑这一行的人都能把数据搬到别的租户 |
   * | 响应体里有它 | 列表页把每家租户的编号显示给所有人（`draft_e2e` 的 `page` 实测回 `tenantId: null`） |
   * | `definition.tenantColumn` 为空 | `appendTenant()` 不加条件，`page` 返回**全部租户**的行 |
   *
   * 三件事同时发生，而草案端点存在的意义正是「不写一行代码就有页面」——
   * 默认产出必须安全，不安全的那一档不能是默认。
   *
   * ## 判据只用列名，不猜别的语义
   *
   * `tenant_id` 是本仓 71 张表**同一个**列名（`system_*` / `iot_*` / `infra_*` 都这样），
   * 没有第二种写法。不做「`*_tenant`」「`tenantId`」这类模糊匹配：多认一列会让
   * 一张业务表上的真实字段被静默排除，而少认一列只会多一条 warning。
   *
   * 自动识别出来的是 `warning` 而不是静默：登记人要**知道**这一列被拿去做租户隔离了。
   */
  const tenantColumn = options.tenantColumn?.trim()
    || schema.columns.find((column) => column.name === TENANT_COLUMN_NAME)?.name
  const requested = options.columns === undefined
    ? schema.columns
    : orderedSelection(schema.columns, options.columns)

  const excluded: { column: string; reason: string }[] = []
  const fields: Record<string, unknown>[] = []
  const props = new Set<string>()
  for (const column of requested) {
    if (tenantColumn !== undefined && column.name === tenantColumn) {
      // 租户列不能登记成用户字段（`parseResource()` 会 400）。这里静默跳过而不报
      // `tenant-column-as-field`：调用方**刚**把它指定成租户列，那不是错。
      continue
    }
    /**
     * 审计列：**仍然进字段**（否则 `appendServerDefaults()` 找不到它、也读不出来），
     * 但把「客户端提交」与「服务端补值」两位改掉，见 {@link AUDIT_COLUMN_DEFAULTS}。
     *
     * 为什么不排除（像租户列那样）：租户列**不进响应也不进条件字段**，它由
     * `definition.tenantColumn` 走另一条路；而审计列要能被 `default` 补上、
     * 也要能在响应里读出来（`createTime` 是列表页要显示的），所以它必须是一个
     * 真实的 field。这里只改它那两位，`fieldOf()` 会看到 `audit` 并据此生成。
     */
    const storage = registrableOrNot(column)
    if (storage === undefined) {
      excluded.push({
        column: column.name,
        reason: `类型 ${column.dataType} 不在登记词表里（支持整数 / 小数 / 布尔 / 文本 / JSON / 时间）`,
      })
      continue
    }
    const prop = propOf(column.name)
    if (props.has(prop)) {
      // 列名归一化后撞名（`user_id` 与 `userid` 都得到 `userId`）：只可能发生在
      // 同一张表的两个列上，而两个字段指向同一个 prop 会让登记整体失效。
      // 保留先来的那一个，后来的进 `excluded` —— 静默丢一列比整张表不能用好。
      excluded.push({
        column: column.name,
        reason: `属性名 ${prop} 与另一列冲突（列名归一化后重名），请手工改 storage.column`,
      })
      continue
    }
    props.add(prop)
    fields.push(fieldOf(column, prop, storage))
  }

  /**
   * **这份草案能不能提供新建**：只要有一列「库不补、服务端不补、客户端交不了」，
   * 任何一条 `insert` 都必然 409 —— 那么草案就不该把 `create` 权限点摆出来。
   *
   * ## 为什么在草案侧就判，而不是留给 `registrationProblemsOf()` 报 error
   *
   * 报 error 会让「照草案登记」在**提交那一刻** 400，而更糟的是：这类登记一旦存进库
   * （历史草案生成的就是这种形状），新判据会让它**原样回写也 400** —— 于是管理员
   * 连「把权限点关掉」这个补救动作都做不成。这正是第五十轮的教训 16（一条判据同时
   * 挂在建和改两个入口上时，按最坏那条路选严格度）。草案直接不承诺 create，
   * 判据就自动降成 warning（`offersCreate()` 为假），存量登记仍然可改。
   *
   * ## 判据只看「交不了」的那一类列
   *
   * 只数**被排除**的列（`excluded`）：进了草案的列至少还是 `option.column` 里的一员，
   * 登记人能把 `storage.create` 改对；而被排除的列（`bytea` / 数组 / 枚举 / 属性名撞车）
   * 在这套模型里**根本没有位置**，改登记也变不出来。
   *
   * 审计列与租户列不算（服务端补 / 按访问租户注入），库生成与有默认值的不算（库补）。
   */
  const unsubmittable = schema.columns.filter((column) => {
    if (column.nullable || column.default !== null || column.generated) return false
    if (tenantColumn !== undefined && column.name === tenantColumn) return false
    if (AUDIT_COLUMN_DEFAULTS[column.name] !== undefined) return false
    return !fields.some((field) => field.storage !== undefined
      && (field.storage as Record<string, unknown>).column === column.name)
  })

  const definition: Record<string, unknown> = {
    code,
    table,
    /**
     * 主键字段名**必须是草案里真实存在的 prop**。
     *
     * 之前这里是「`schema.primaryKey` 的驼峰，没有主键就退回 `id`」—— 于是复合主键表
     * 与无主键表的草案里 `id: "id"`，而没有一列叫 `id`（实测 `role_menu_mapping` /
     * `iot_asset_link_import`）。那份草案自相矛盾：`parseResource()` 会报
     * `主键必须是 string 或 long 字段`，用户看不出该改哪里。
     *
     * 现在：有单列主键就用它；否则用**第一列**（终归要挑一个才能让 JSON 能解析），
     * 同时 `problems` 里那条 `key-composite` / `table-not-writable` 会把
     * 「这张表本来就不该登记」说清楚。挑第一列不是「猜对了」，是让**真正的**
     * 问题（复合主键）成为唯一需要读的那条。
     */
    id: idOfDraft(fields, schema),
    ...(tenantColumn === undefined ? {} : { tenantColumn }),
    /**
     * `permissions` **必须给对象**：`parseResource()` 的 `objectOf(value.permissions)`
     * 对 `undefined` 报 `资源权限必须是对象`（400）。
     *
     * 缺省值是 `<code>:<动作>` 四条**占位**（见 {@link placeholderPermissionsOf}），
     * 不是四个空串 —— 空串在 `allowed()` 里是「永远拒绝」，连 `*:*` 与 `super_admin`
     * 都不放行，于是「照草案登记」等于登记了一张谁也进不去的表。
     */
    permissions: options.permissions ?? {
      ...placeholderPermissionsOf(code),
      // 有一列交不了 ⇒ 新建这条路不存在。给**空串**而不是留占位：`allowed()` 对空串
      // 恒假，`metadata` 上 `permissions.create: false` 于是表单不渲染「新增」按钮 ——
      // 与那 6 条天生只读的登记（`iot_malfunction` / `mail_log` …）同一形状。
      ...(unsubmittable.length === 0 ? {} : { create: '' }),
    },
    option: {
      title: options.title?.trim() || code,
      rowKey: undefined,
      column: fields,
    },
  }
  // `rowKey` 与 `id` 是同一个值：先算 `id` 再回填，避免两处判据各算一次。
  ;(definition.option as Record<string, unknown>).rowKey = definition.id

  const problems: RegistrationProblem[] = [...registrationProblemsOf(definition, schema, { excluded: excluded.length })]
  if (options.tenantColumn === undefined && tenantColumn !== undefined) {
    problems.push({
      code: 'tenant-column-detected',
      severity: 'warning',
      column: tenantColumn,
      message: `列 ${tenantColumn} 被自动识别成租户列（不登记为用户字段、不进响应、查询按访问租户限定）`,
    })
  }
  return { code, definition, schema, excluded, problems }
}

/**
 * 登记定义 + 表结构 → 一组问题。
 *
 * 调用点有两处：草案生成（`/registration/draft`）与真正的写入口
 * （`RuntimeCrud` 的 `create` / `update`，只对 `runtime_resource` 自身生效）。
 * 两处共用同一份判据是这套设计的要点 —— 「草案说没问题、一存就 500」是最坏的形状。
 */
export function registrationProblemsOf(
  definition: Record<string, unknown>,
  schema: TableSchema,
  context: { readonly excluded?: number } = {},
): readonly RegistrationProblem[] {
  const problems: RegistrationProblem[] = []
  /**
   * 菜单上级：`parentPath` 只认绝对路径；旧键 `parent`（目录中文名）必须改写。
   *
   * 为什么两条都是 `error` 而不是 warning：`parentPath` 写错时页面会**静默**跑到顶层
   * （读侧按 `undefined` 处理，见 `menuParentPathOf()` 的说明），而管理员以为自己归好组了；
   * 旧键 `parent` 则已经在前后端两侧停止匹配 —— 留着它等于留一个「看起来配了、其实不生效」的字段。
   * 读侧宽松是为了让旧登记在一段时间里仍能被列出，写侧必须拦住新的坏数据。
   *
   * 为什么放在**最前面**、早于下面 `table-missing` 的 early return：上级路径是否合法
   * 与表结构无关，而「先登记、后建表」是真实次序（见 `validateResourceRegistration()`
   * 的函数头）。放到 return 之后的话，一条表还不存在的登记会带着拼错的 `parentPath`
   * 存进去，之后它静默落到顶层，而没人知道为什么。
   */
  const menu = definition.menu
  if (typeof menu === 'object' && menu !== null) {
    const menuValue = menu as Record<string, unknown>
    const parentPath = menuValue.parentPath
    if (parentPath !== undefined && parentPath !== null) {
      if (typeof parentPath !== 'string' || normalizeMenuParentPath(parentPath) === null) {
        problems.push({
          code: 'menu-parent-path-invalid',
          severity: 'error',
          message: `菜单上级 menu.parentPath=${JSON.stringify(parentPath)} 非法：必须是绝对路径，形如 /infra 或 /ops/monitor`
            + '（只允许字母、数字、- 和 _，不能有空格、? # \\ 或 //）',
        })
      }
    }
    if (parentPath === undefined && typeof menuValue.parent === 'string' && menuValue.parent.trim() !== '') {
      problems.push({
        code: 'menu-parent-name-retired',
        severity: 'error',
        message: `菜单上级已改为绝对路径：把 menu.parent=${JSON.stringify(menuValue.parent)} 改写成 menu.parentPath`
          + '（目录的绝对路径，形如 /infra）。按目录中文名匹配已退役 —— 改名会让所有资源掉到顶层',
      })
    }
  }
  if (schema.columns.length === 0) {
    problems.push({
      code: 'table-missing',
      severity: 'error',
      message: `库里没有表 ${schema.table}（表名拼错，或迁移还没跑）`,
    })
    return problems
  }
  if (schema.primaryKey === undefined) {
    problems.push(schema.columns.some((column) => column.primary)
      ? {
          code: 'key-composite',
          severity: 'error',
      message: `表 ${schema.table} 是复合主键（${schema.columns.filter((c) => c.primary).map((c) => c.name).join(' + ')}）；运行期 CRUD 只支持单列主键`,
        }
      : {
          code: 'table-not-writable',
          severity: 'error',
          message: `表 ${schema.table} 没有主键；运行期 CRUD 的编辑与删除都靠主键定位`,
        })
  }

  const columns = Array.isArray(definition.option)
    ? undefined
    : (definition.option as { column?: unknown } | undefined)?.column
  const declared = Array.isArray(columns) ? columns : []
  const byColumn = new Map<string, {
    prop: string
    storage: Record<string, unknown>
    /** 字段原文（`rules` / `value` 只在这里能读到：`storage` 里没有它们）。 */
    field: Record<string, unknown>
  }>()
  for (const entry of declared) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const prop = typeof record.prop === 'string' ? record.prop : ''
    const storage = typeof record.storage === 'object' && record.storage !== null
      ? record.storage as Record<string, unknown>
      : {}
    const column = typeof storage.column === 'string' ? storage.column : prop
    if (column.length === 0) continue
    if (byColumn.has(column)) {
      problems.push({
        code: 'column-duplicate',
        severity: 'error',
        column,
        message: `列 ${column} 被登记了两次（字段 ${byColumn.get(column)?.prop} 与 ${prop}）`,
      })
      continue
    }
    byColumn.set(column, { prop, storage, field: record })
  }

  const tenantColumn = typeof definition.tenantColumn === 'string' ? definition.tenantColumn : undefined
  const known = new Map(schema.columns.map((column) => [column.name, column]))
  for (const [column, { storage }] of byColumn) {
    const actual = known.get(column)
    if (actual === undefined) {
      problems.push({
        code: 'column-missing',
        severity: 'error',
        column,
        message: `表 ${schema.table} 没有列 ${column}（登记写错了列名）`,
      })
      continue
    }
    if (tenantColumn !== undefined && column === tenantColumn) {
      problems.push({
        code: 'tenant-column-as-field',
        severity: 'error',
        column,
        message: `列 ${column} 被指定成租户列，不能同时登记为字段`,
      })
    }
    if (storageTypeOfColumn(actual.dataType) === undefined) {
      problems.push({
        code: 'column-unregistrable',
        severity: 'error',
        column,
        message: `列 ${column} 的类型 ${actual.dataType} 不在登记词表里，必须从字段里排除`,
      })
    }
    const generate = storage.generate === true
    /**
     * `generate: true` 但主键**装不下**宿主发号器的值（32 位整数）。
     *
     * 这一条与 `generate-on-identity` 同一档（必然 500），但成因完全不同：那条是
     * 「库也要发号」，这条是「库不发号、但发出来的号装不下」。实测 `system_area`
     * （`integer` 主键，`0..3661` 的行政区划码）：
     *
     * ```
     * POST /runtime-crud/system_area/create {"type":1,"name":"x"}
     *   → ERROR 22003 value "915667121340416" is out of range for type integer
     *   → 500 服务器内部错误
     * ```
     *
     * 只在 `generate: true` 时报：手写登记若把 32 位主键写成 `create: true`
     * （客户端给值），那是**对的**形状，不该报。
     */
    if (generate && actual.integerWidth !== undefined && actual.integerWidth < 64) {
      problems.push({
        code: 'generate-on-narrow-integer',
        severity: 'error',
        column,
        message: `列 ${column} 是 ${actual.integerWidth} 位整数，装不下宿主发号器的 64 位编号；`
          + '登记成 storage.generate 会让每次新建都 500（22003 out of range）。'
          + '改成 storage.create: true 由客户端给值（这张表的主键是业务数据），或把它改成库侧 sequence',
      })
    }
    /**
     * `generate: true` 但这一列**同时是外键**（子类型表，或普通外键列）。
     *
     * 与上面位宽那条同一档（必然失败），成因是第三种：不是「装不下」，而是
     * 「宿主补的号在**另一张表**里不存在」。实测 `iot_connection`
     * （`id → iot_node.id`，table-per-type）：
     *
     * ```
     * POST /runtime-crud/iot_connection/create {"name":"zzconn","driverId":"d1",…}
     *   → ERROR 23503 violates foreign key constraint "iot_connection_id_fkey"
     *     DETAIL: Key (id)=(915690252926976) is not present in table "iot_node"
     *   → 409 数据约束冲突
     * ```
     *
     * 所以草案不能声称「主键我补」：这个号必须**先**在父表里存在。子类型表的
     * 「新建」本来就是两条 INSERT（先父后子），运行期 CRUD 只发一条 —— 那件事
     * 得由后端的业务端点做，不是登记能解决的。
     *
     * 只在 `generate: true` 时报：手写登记把主键写成 `create: true`（客户端给一个
     * 父表已有的 id）是**对的**形状，不该报。
     */
    if (generate && actual.referencedTable !== undefined) {
      problems.push({
        code: 'generate-on-foreign-key',
        severity: 'error',
        column,
        message: `列 ${column} 同时是外键（→ ${actual.referencedTable}），登记成 storage.generate 会让每次新建都 409（23503）：`
          + '宿主补的号在父表里不存在。改成 storage.create: true 由客户端给父表已有的值；'
          + '要建一条子类型记录（先父后子两条 INSERT）得走后端的业务端点，运行期 CRUD 表达不了',
      })
    }
    if (generate && actual.generatedAlways) {
      // **必然 500**：PG 的 `GENERATED ALWAYS AS IDENTITY` 连显式提交值都不许
      // （实测 `428C9 cannot insert a non-DEFAULT value into column`），而那是
      // `42` 类错误、`classifyDbWriteFailureOf()` 判 `rejected` → 500。
      problems.push({
        code: 'generate-on-identity',
        severity: 'error',
        column,
        message: `列 ${column} 是数据库自己发号的（GENERATED ALWAYS AS IDENTITY），`
          + '登记成 storage.generate 会让每次新建都失败；改成库侧生成（去掉 generate）',
      })
    } else if (generate && actual.generated) {
      problems.push({
        code: 'generate-on-generated',
        severity: 'warning',
        column,
        message: `列 ${column} 已经由数据库生成（identity / 序列 / rowid），`
          + '再登记 storage.generate 会让宿主发号器与库抢发号',
      })
    }
    if (actual.generated && storage.create === true) {
      // 严重度跟着 `generatedAlways` 走，两个方言的行为差别就在这一位：
      // - `GENERATED ALWAYS`（PostgreSQL）：客户端提交值**必然** 428C9 → error；
      // - `BY DEFAULT` / 序列 / SQLite 的 rowid 别名：提交值会被**接受**（号被跳过，
      //   或者干脆写进去），不坏但也不是登记人想要的 → warning。
      problems.push({
        code: 'create-on-generated',
        severity: actual.generatedAlways ? 'error' : 'warning',
        column,
        message: actual.generatedAlways
          ? `列 ${column} 是 GENERATED ALWAYS AS IDENTITY，登记成 storage.create 会让每次新建都失败（428C9）`
          : `列 ${column} 由数据库生成，登记成 storage.create 会让客户端提交的值覆盖库的生成`,
      })
    }
    if (
      !actual.nullable
      && actual.default === null
      && !actual.generated
      && storage.create === false
      && actual.name !== schema.primaryKey
    ) {
      // 主键单独放行：`create: false` 对「库自己发号的主键」正是对的。
      //
      // 严重度取决于**这份登记提供不提供新建**（见 {@link offersCreate}）：
      // 提供 ⇒ 那一次 insert 真的会 409；不提供 ⇒ 现在不会坏，但打开 create
      // 权限点之前必须先改这一列。同一条事实，能不能立刻伤人分两档。
      const supplied = serverSupplied(storage)
      // 声明了服务端补值 ⇒ **这条判据不成立**：不提交这一列不会失败，服务端会填。
      // 这是缺陷 14 的闭环：`version` / `deleted` / `create_time` 那批列要么打开
      // `create` 让用户填（错），要么声明初值（对）。
      if (storage.default !== undefined || storage.defaultFrom !== undefined) continue
      problems.push(offersCreate(definition)
        ? {
            code: 'not-null-without-default',
            severity: 'error',
            column,
            message: `列 ${column} 是 NOT NULL 且没有库侧默认值，这份登记又提供新建，`
              + '登记成 storage.create: false 会让每次新建都 409（客户端无值可提交，库也不会补）'
              + `；要么把 storage.create 改成 true，要么给这一列声明 storage.default / storage.defaultFrom（${supplied}）`,
          }
        : {
            code: 'not-null-without-default',
            severity: 'warning',
            column,
            message: `列 ${column} 是 NOT NULL 且没有库侧默认值，而这份登记只有只读权限 —— `
              + '现在不会坏；打开 create 权限点之前，必须先把这一列改成 storage.create: true（否则新建必然 409）',
          })
    }
  }

  /**
   * **值来源判据**：新建这一行时，每一个 `NOT NULL` 的列都必须说得出值从哪来。
   *
   * ## 为什么在 `not-null-without-default` 之外还要一条
   *
   * 上一条只管一种形状：**列在登记里、`create: false`、又没有服务端补值**。
   * 它按「`create: false` ⇒ 客户端不提交」推下去，结论正确但覆盖面窄 —— 实测
   * （`wt_rthealth`，122 条登记逐条比对 `information_schema`）剩三类列它一条都
   * 抓不到，而这三类各自的 409 都能复现：
   *
   * | 形状 | 表 | 提交 | 结果 |
   * | --- | --- | --- | --- |
   * | 列的类型在登记词表外（`bytea`），**根本没进登记** | `infra_file_content` / `platform_object_storage` | 按 `metadata` 上全部可提交字段填 | 409（漏 `content`） |
   * | 列进了登记、`create: true`，但表单**没有必填提示**也没有默认值 | `iot_simulator.id`（旧种子） | `{name}` | 409（漏 `id`） |
   * | 同上，且这一列是主键 | 同上 | 表单用户会跳过编号 | 409 |
   *
   * 三种形状的共同点是**同一句话**：这一列没有值来源。库不补（无默认值、不生成）、
   * 服务端不补（没有 `storage.default` / `defaultFrom`）、表单不强制（没有 `required`、
   * 也没有 avue 的 `value`）、客户端拿不到（不在 `option.column` 里，或 `create: false`）。
   *
   * ## 为什么它必须是 `error`，而不是「再一条 warning」
   *
   * 登记的整套承诺只有一句：「照这份定义就能增删改查」。`page` / `metadata` 都能过，
   * `create` **每一次**都 409 —— 一条只在写的时候才现形的错误。而 409 的文案是
   * 「数据约束冲突」（与 JVM 对齐，`platform-http` 的 `23502` 映射），它不会告诉
   * 登记人缺的是哪一列。所以判据只能在登记期给，且给错代价是「建不出来」。
   *
   * ## 与 `columns-excluded`（`info`）的分工
   *
   * 那条说的是「有 N 列没进草案」，对所有被排除的列一视同仁；这条只在被排除的列
   * **出现在新建路径上**时才响。一张纯读表排除几列 bytea 是正常的，这时本条不报。
   *
   * ## 主键的例外只放「库/宿主发号」那一档
   *
   * `create: false` 的主键在这一条里**不报**：它要么由库发号（identity / 序列 /
   * rowid），要么由宿主发号器补（`storage.generate: true`），两者都是值来源。
   * 而 `create: true` 的主键要报 —— 它的值只能来自用户，那就必须有 `required`
   * 或 `value`，否则表单上那个输入框是可选的，而库不接受空。
   */
  for (const actual of schema.columns) {
    if (actual.nullable || actual.default !== null || actual.generated) continue
    // 租户列由服务端按访问租户注入（`appendTenant()` / `values[TENANT_PROP]`），
    // 与审计列同一档：它是库的事实，不是登记项。
    if (tenantColumn !== undefined && actual.name === tenantColumn) continue
    if (AUDIT_COLUMN_DEFAULTS[actual.name] !== undefined) continue

    const entry = byColumn.get(actual.name)
    /**
     * 不在登记里：客户端**提交不了**这一列。
     *
     * 两种成因，文案必须分开 —— 处置完全不同：
     *
     * | 成因 | 该做什么 |
     * | --- | --- |
     * | 类型不在词表里（`bytea` / 数组 / 枚举） | 运行期 CRUD 写不了这张表，这份登记只能只读；写入要走业务端点 |
     * | 登记人手工排除了它 | 把它加回 `option.column`（`column-unregistrable` 说的是另一种情况） |
     */
    if (entry === undefined) {
      // 主键不在这里重复报：它不在登记里时 `key-missing` / `tenant-column-is-key` 已经说了。
      if (actual.name === schema.primaryKey) continue
      const unregistrable = storageTypeOfColumn(actual.dataType) === undefined
      const detail = unregistrable
        ? `它的类型 ${actual.dataType} 不在登记词表里，运行期 CRUD 写不了这一列，`
          + '这份登记只能提供读取（写入要走后端的业务端点），把 create 权限点留空'
        : '登记里没有这一列（被排除或漏写），客户端无法为它提交任何值'
      problems.push(offersCreate(definition)
        ? {
            code: 'column-without-value-source',
            severity: 'error',
            column: actual.name,
            message: `列 ${actual.name} 是 NOT NULL 且没有库侧默认值，${detail}`
              + '—— 这份登记又提供新建，所以每次新建都 409。',
          }
        : {
            code: 'column-without-value-source',
            severity: 'warning',
            column: actual.name,
            message: `列 ${actual.name} 是 NOT NULL 且没有库侧默认值，${detail}。`
              + '现在不会坏；打开 create 权限点之前必须先解决这一列，否则新建必然 409。',
          })
      continue
    }

    // `create: false` 的形状归 `not-null-without-default` 管（它还要区分「有/没有服务端补值」）。
    // 这里不重复报，否则同一列会拿到两条措辞不同的 error。
    if (entry.storage.create === false) continue
    // 服务端补值：`appendServerDefaults()` 会填，来源确定。
    if (entry.storage.default !== undefined || entry.storage.defaultFrom !== undefined) continue

    const rules = entry.field.rules
    const required = Array.isArray(rules) && rules.some((rule) => (
      typeof rule === 'object' && rule !== null && (rule as Record<string, unknown>).required === true
    ))
    if (required) continue
    /**
     * Avue 的 `value`：新建表单的**初值**（`mail_template.status` 的 `"0"`、`mail_account.port`
     * 的 `"465"` 就是这一类）。它与 `storage.default` 的区别是「谁填」：`value` 进表单、
     * 用户可以改，`storage.default` 在服务端补、用户看不见。两者都是值来源，所以都放过。
     */
    const formDefault = entry.field.value
    if (formDefault !== undefined && formDefault !== null) continue

    problems.push(offersCreate(definition)
      ? {
          code: 'column-without-value-source',
          severity: 'error',
          column: actual.name,
          message: `列 ${actual.name} 是 NOT NULL 且没有库侧默认值，登记成客户端可提交（storage.create: true），`
            + '但字段上既没有 rules.required、也没有 value 或 storage.default —— 表单不会提示必填，'
            + '用户跳过它就 409。给它加一条 required 规则，或声明 storage.default / storage.defaultFrom，'
            + '或者把 storage.create 收成 false（由库或宿主发号）',
        }
      : {
          code: 'column-without-value-source',
          severity: 'warning',
          column: actual.name,
          message: `列 ${actual.name} 是 NOT NULL 且没有库侧默认值，字段可提交却没有必填提示`
            + '（无 rules.required / value / storage.default）。现在只有读取权限所以不会坏；'
            + '打开 create 之前必须补上其中一项。',
        })
  }

  const id = typeof definition.id === 'string' ? definition.id : undefined
  if (schema.primaryKey !== undefined) {
    if (id === undefined) {
      problems.push({
        code: 'key-missing',
        severity: 'error',
        column: schema.primaryKey,
        message: `没有声明 id（主键字段），表的实际主键是 ${schema.primaryKey}`,
      })
    } else if (!byColumn.has(schema.primaryKey)) {
      /**
       * 主键不在字段里，有两种**完全不同**的成因，绝不能给同一句话。
       *
       * 实测（`wt_fresh_probe` 151 张表全量扫一遍）：`iot_scada_state` 的主键**就是**
       * `tenant_id`（`PRIMARY KEY (tenant_id)`，一个租户一行）。草案的租户列自动识别
       * 把它从字段里摘掉，于是这里报「主键必须登记成字段」—— 而登记人照着做不了：
       * `parseResource()` 对「租户列同时是字段」直接 400（`租户列不能登记为用户字段`）。
       *
       * 也就是说那张表**表达不了**运行期资源模型：模型里租户维度是「每行属于哪个租户」，
       * 而这张表的租户维度是「这条配置属于哪个租户」—— 一行就是一个租户，
       * 主键与租户列是同一列。运行期 CRUD 表达不了它，正确的话是「换个模型」，
       * 不是「补一个字段」。所以这里报 `tenant-column-is-key`（error）并说清原因，
       * 不再报那条无法执行的 `key-missing`。
       */
      if (schema.primaryKey === tenantColumn) {
        problems.push({
          code: 'tenant-column-is-key',
          severity: 'error',
          column: schema.primaryKey,
          message: `表 ${schema.table} 的主键就是租户列 ${schema.primaryKey}（一行一个租户）：`
            + '运行期 CRUD 把租户列当隐式隔离维度、不能当主键，这张表必须另写代码接入',
        })
      } else {
        problems.push({
          code: 'key-missing',
          severity: 'error',
          column: schema.primaryKey,
          message: `表的主键列 ${schema.primaryKey} 不在 option.column 里；主键必须登记成字段`,
        })
      }
    }
  }
  if (id !== undefined) {
    const field = [...byColumn.entries()].find(([, entry]) => entry.prop === id)
    const actual = field === undefined ? undefined : known.get(field[0])
    if (actual !== undefined && storageTypeOfColumn(actual.dataType) !== 'string' && storageTypeOfColumn(actual.dataType) !== 'long') {
      problems.push({
        code: 'key-type-unsupported',
        severity: 'error',
        column: actual.name,
        message: `主键列 ${actual.name} 的类型是 ${actual.dataType}；主键只能是整数或字符串`,
      })
    }
  }
  const permissions = definition.permissions
  if (
    typeof permissions === 'object' && permissions !== null
    && !Object.values(permissions).some((value) => typeof value === 'string' && value.length > 0)
  ) {
    // 不是 error：「四个都是空串」在语法上完全合法（`parseResource()` 只要求是对象）。
    // 但它**必须**说出来，因为它的语义不是「没说谁能访问」，而是「这个操作不存在」：
    // `allowed()` 第一句对空串直接返回 false，**在** `*:*` 与 `super_admin` 之前 ——
    // 连超级管理员都进不去。症状是「登记 200、`/resources` 里没有、`metadata` 403」。
    //
    // 草案自己不会再产出这种登记（缺省给 `<code>:<动作>` 占位，见
    // `placeholderPermissionsOf()`），所以这条只对**手写**登记生效 ——
    // 迁移里那几条只读登记正是这个形状（`iot_malfunction` 的 create/update/delete）。
    problems.push({
      code: 'permissions-empty',
      severity: 'warning',
      message: '四个权限点都是空的：`allowed()` 对空串恒假（连 `*:*` 与 super_admin 都不放行），'
        + '装上之后谁都访问不了这张资源。要开放某一操作，就把那一位填上权限点；'
        + '只想开放读取时，留空 create/update/delete 是对的',
    })
  }
  /**
   * 有外键列 ⇒ 说清「这些列的值不能凭空造」。
   *
   * ## 为什么是 warning 而不是 error
   *
   * 外键列完全能正常新建 —— 只要客户端给一个**父表里已存在**的值。登记本身没有错，
   * 错的是「不知道要先有父行」这件事没有被说出来。而「先有父行」这条：
   *
   * | 资源 | 父表 | 用户怎么知道该填什么 |
   * | --- | --- | --- |
   * | `iot_connection`（子类型表，主键即外键） | `iot_node` | **新建必须先建 iot_node**，运行期 CRUD 只发一条 INSERT |
   * | `iot_aggregate_collection_state.device_node_id` | `iot_node` | 表单上那个框要填一个已存在的节点 id |
   *
   * 前者的新建**永远**失败（一条 INSERT 补不出父行），后者只要给对值就成功。
   * 两种都不该拦住登记，但两种都该在登记时被点出来 —— 否则症状是
   * 「按草案填完表单，点保存，409 数据约束冲突」，而文案里连列名都没有。
   *
   * 实测（`wt_fresh_probe`，全库 19 个「单列外键且是主键」的列，17 张表）：
   * 不报这一条时，草案的 `problems` 是空数组，用户没有任何线索。
   *
   * 只报**进了草案的**列：被排除的列提交不了，报它等于报一件用户改不了的事。
   * 同一列只报一次（按列名去重，`byColumn` 已经保证列不重复，这里再防一次
   * 「同一列既是主键又被登记两次」的将来）。
   */
  const reportedForeignKeys = new Set<string>()
  for (const [column] of byColumn) {
    const actual = known.get(column)
    if (actual?.referencedTable === undefined) continue
    if (reportedForeignKeys.has(column)) continue
    reportedForeignKeys.add(column)
    const isKeyColumn = actual.name === schema.primaryKey
    problems.push({
      code: 'foreign-key-column',
      severity: 'warning',
      column,
      message: isKeyColumn
        ? `列 ${column} 既是主键又是外键（→ ${actual.referencedTable}）：这张表是子类型表，`
          + '新建一条记录要**先在父表插一行**再在子表用同一个 id 插一行，'
          + '而运行期 CRUD 只发一条 INSERT —— 所以 storage.create: true（客户端给一个父表已有的 id）'
          + '只对「父行已经存在」的场景成立；要新建完整的子类型记录得走后端的业务端点'
        : `列 ${column} 是外键（→ ${actual.referencedTable}）：表单上填的值必须在父表里已存在，`
          + '否则新建会 409 数据约束冲突。先有父行是调用方的前置条件，不是登记能解决的',
    })
  }
  if (context.excluded !== undefined && context.excluded > 0) {
    problems.push({
      code: 'columns-excluded',
      severity: 'info',
      message: `有 ${context.excluded} 列没有进草案（类型不在登记词表里，或属性名冲突），见 excluded`,
    })
  }
  return problems
}

/**
 * 列名 → 字段 `prop`（驼峰）。
 *
 * 与迁移前的登记逐字同形：`create_time` → `createTime`、`user_id` → `userId`。
 * 不做「读库里的注释当标签」那种猜测 —— 注释不是契约，而且本仓的表没有注释。
 *
 * 归一化后可能撞名（`user_id` 与 `userid`），撞名的处置在
 * {@link registrationDraftOf} 的 `props` 集合里，不在这里报错。
 */
function propOf(column: string): string {
  const parts = column.toLowerCase().split(/[^a-z0-9]+/).filter((part) => part.length > 0)
  if (parts.length === 0) return 'value'
  const [first, ...rest] = parts
  // 数字开头不是合法 JS 标识符，而 `prop` 会进对象字面量与模板：加前缀比报错省事，
  // 且这种情况只可能来自 `col_1` 这类列名，前缀不会与真列名冲突（真列名不带 `_` 前缀）。
  const head = /^[0-9]/.test(first!) ? `_${first}` : first!
  return head + rest.map((part) => part[0]!.toUpperCase() + part.slice(1)).join('')
}

/**
 * 这份登记**提供**新建吗？—— 判据只有一处：`permissions.create` 是不是非空串。
 *
 * ## 为什么 `not-null-without-default` 必须问这一句（缺陷 13，实测）
 *
 * 那条判据说的是「不提交这一列，`insert` 会 409」。而**没有 create 权限点时，
 * 那一次 `insert` 根本不会发生**：`requireResource(code, ctx, 'create')` 先回 403，
 * 是在构造任何 SQL 之前。实测（`wt_fresh_probe`，超管令牌）：
 *
 * ```
 * POST /runtime-crud/iot_maintenance_plan/create {}   → 200 {"code":403,"msg":"没有该操作权限"}
 * POST /runtime-crud/mail_log/create            {}   → 200 {"code":403,"msg":"没有该操作权限"}
 * ```
 *
 * 所以对一份只读登记，那句话描述的是一个**不可能发生的操作**。
 *
 * ## 误报的实际代价：只读登记**一条都改不了**
 *
 * 那条判据同时挂在写入口（`validateResourceRegistration` → 本函数）上，而
 * `runtime_resource` 的 `update` 会拿**整份** definition 重跑一遍校验。于是只要
 * 一份登记里存在「NOT NULL + 无库侧默认值 + `create: false`」的列，它的
 * `definition` 就再也写不回去了 —— 哪怕这次改的只是 `permissions`。实测
 * （`wt_fresh_probe`，14 条已登记资源**原样回写**，`/tmp/v8_all.py`）：
 *
 * | 登记 | 原样回写 |
 * | --- | --- |
 * | `iot_malfunction` / `iot_work_order` / `iot_patrol_point` / `iot_patrol_route` / `iot_patrol_task` | 200 |
 * | `iot_maintenance_plan` | **400**：`device_id` / `period_days` / `deleted` |
 * | `iot_maintenance_task` | **400**：`maintenance_plan_id` / `version` |
 * | `iot_patrol_plan` | **400**：`route_id` |
 * | `iot_repair_task` | **400**：`version` |
 * | `mail_log`（系统邮件日志，与那 9 张表毫无关系） | **400**：`create_time` |
 *
 * 5/14 —— 而且这 5 条**恰恰就是**上一轮给界面上加的「改权限点」按钮要服务的那批
 * 只读登记：按钮在，按下去 400，文案还说着一件不可能发生的事。
 *
 * ## 为什么草案永远碰不到这条判据
 *
 * `fieldOf()` 对**非主键**列给 `create: !column.generated`，于是非主键列要么
 * `create: true`，要么是库生成列 —— 而本判据要求 `!actual.generated`，两者互斥。
 * 主键列则被 `actual.name !== schema.primaryKey` 单独放行。也就是说：**草案侧
 * 一条都触发不到**，这条判据只在**手写登记**（迁移里那份 JSON）上生效，而手写的
 * 那 9 张 iot 表全是只读登记。于是它在自己唯一的用武之地 100% 误报。
 */
/**
 * 这一列**有没有服务端补值**（`storage.default` / `storage.defaultFrom`）。
 *
 * 用来把 400 的文案从「无路可走」改成「这两条路选一条」——上一条 `not-null-without-default`
 * 的报错里如果不说出口子，用户能做的只有把 `create` 打开然后瞎填一个值。
 *
 * 判据只看「登记写了吗」，不看值能不能解析：值解析失败在 `parseField()` 那一步就 400 了，
 * 走到这里的登记一定是可解析的。
 */
function serverSupplied(storage: Record<string, unknown>): string {
  if (storage.default !== undefined) return '已声明 storage.default'
  if (storage.defaultFrom !== undefined) return '已声明 storage.defaultFrom'
  return '两者都未声明'
}

function offersCreate(definition: Record<string, unknown>): boolean {
  const permissions = definition.permissions
  if (typeof permissions !== 'object' || permissions === null) return false
  return optionalTextOf((permissions as Record<string, unknown>).create) !== undefined
}

/** `undefined` / 非字符串 / 空白串都算「没有」。与 `parseResource()` 的 `optionalText` 同判据。 */
function optionalTextOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return value.trim().length > 0 ? value.trim() : undefined
}

/**
 * 这一列**在新建时不提交就必然失败**吗？—— 表单上的 `required` 只有这一个来源。
 *
 * 判据四件事同时成立：
 *
 * | 条件 | 为什么 |
 * | --- | --- |
 * | `!column.nullable` | 可空列不提交是合法的（落 NULL） |
 * | `column.default === null` | 有库侧默认值 ⇒ 不提交由库补（`deleted: 0` / `status: 1` / `scene_rule_ids: '[]'` 都是这一类） |
 * | `!column.generated` | 库发号的列（identity / 序列 / rowid）不提交正是它的正常用法 |
 * | 客户端**能**提交它 | 见下 |
 *
 * 最后一条不是废话：主键若由**宿主发号器**补（`storage.generate: true`，见
 * {@link generatedByHost}），客户端也不该填 —— 那种列的「不提交」是设计好的路径，
 * 给它挂 `required` 会把唯一正确的用法标成错误。
 *
 * ## 为什么不能直接用 `nullable`
 *
 * `nullable === false` 的列里有三类**不**需要客户端提交：库发号的、库补默认值的、
 * 宿主发号的。实测 `iot_alert_config` 六列 `nullable: false`，其中只有
 * `name` / `level` / `receive_types` 三列真的必须由客户端给。
 */
function mustSubmitOnCreate(column: TableColumn): boolean {
  /**
   * 审计列**永远不**必填：它们由服务端补值（{@link AUDIT_COLUMN_DEFAULTS}）。
   *
   * 这一句不写会怎样（实测，本轮）：`deleted` 在 20 张表上是
   * `NOT NULL` 且**没有**库侧默认值，于是下面那条「不提交就必然失败」判成真，
   * 表单上出现一个必填的 `deleted` 输入框。用户照填一个非 0 的数，
   * 那一行建出来就是「已删」—— 契约侧的列表永远查不到它。
   */
  if (AUDIT_COLUMN_DEFAULTS[column.name] !== undefined) return false
  if (column.nullable || column.generated || column.default !== null) return false
  // 与 `fieldOf()` 的 `storage.create` 是同一批判据（`isKey` / `hostGenerates`）：
  // 「客户端能不能提交」与「不提交会不会失败」必须互相一致，否则表单会给出
  // 一个填不了的值或漏掉一个必须填的值。
  const isKey = column.primary && column.generated === false
  if (isKey) {
    // 主键：客户端给值的那种（`TEXT PRIMARY KEY`）要填；宿主发号的那种不要。
    return !generatedByHost(column, storageTypeOfColumn(column.dataType) ?? 'string')
  }
  return true
}

/**
 * 主键列**不能由客户端提交**的两种来源，语义完全不同：
 *
 * | 情形 | 例子 | 登记 |
 * | --- | --- | --- |
 * | 库自己发号 | `iot_scada_asset.id`（identity / 序列 / rowid） | `create: false`，**不加** `generate` |
 * | 库不发号、也没有默认值 | `system_mail_account.id` / `iot_interaction_instance.id`（`bigint NOT NULL` 无 DEFAULT） | `create: false` **+** `generate: true`（宿主发号器补） |
 *
 * 两者的共同点是「客户端提交不了」，差别是「不提交时值从哪来」。
 *
 * ## 不判这一条会怎样（实测）
 *
 * 草案原先对主键一律给 `create: true`。对 `iot_interaction_instance`（第二类）：
 *
 * ```
 * POST /runtime-crud/zc_iot_interaction_instance/create {}      → 409 数据约束冲突
 * ```
 *
 * 409 本身是对的（库侧 NOT NULL），但**登记无法使用**：表单上那个「编号」输入框是
 * 唯一的活路，而登记人不知道该填什么。既有登记（`mail_account`）的形状是
 * `create: false` + `generate: true` —— 草案必须产出同一份形状，否则「用草案登记」
 * 与「手写登记」得到的资源行为不同。
 *
 * ## 为什么不给**所有**主键都加 `generate: true`
 *
 * 那会让宿主发号器与库抢发号：`iot_scada_asset.id` 是 identity，显式提交值在
 * PostgreSQL 上直接 428C9。所以判据必须是「库不给值」才补 —— 这正是
 * `generated` 的反面（见 {@link fieldOf} 的 `isKey`）。
 *
 * ## 为什么必须先排除字符串主键
 *
 * `storage.generate` 在 {@link generatedKeyOf} 里**只对 `long` 主键**有意义：
 * `string` 主键一律走 `crypto.randomUUID()`，与 `generate` 无关。而
 * `TEXT NOT NULL PRIMARY KEY`（`example_record.id`）在形态上是「库不发号、无默认值」
 * ——只判那三位的话它会被误标成 `generate: true`，于是草案与既有登记的形状又不一致
 * （既有 `example_record` 是 `create: false`、**没有** `generate`）。
 * 判据必须先问「这一列的类型需不需要发号器」，再问「库发不发号」。
 *
 * ## 第三道：**位宽必须是 64 位**（缺陷，实测 `wt_fresh_probe`）
 *
 * 宿主发号器给的是 19 位雪花号，而 `integer` 主键只能装 32 位：
 *
 * ```
 * system_area.id 是 integer（32 位）、主键、库不生成、无默认值
 * 草案按前两道判成 generate: true ⇒ 登记 200
 * POST /runtime-crud/system_area/create {"type":1,"name":"x"}
 *   → ERROR 22003 value "915667121340416" is out of range for type integer
 *   → 500 服务器内部错误
 * ```
 *
 * 也就是说前两道对这张表给出的是「能新建、主键服务端补」，而每一次新建都必然 500。
 * 这不是发号器的问题（它按契约给 64 位号），是**登记把一个装不下的值声明成了自己补**。
 *
 * 32 位主键的正确形状是「客户端自己给」——与 `text PRIMARY KEY` 同一档
 * （`create: true`、不带 `generate`）。草案因此不再声称自己能新建这张表：
 * 表单上出现一个编号输入框，填什么由登记人决定（`system_area` 是 `0..3661` 的
 * 行政区划码，那是业务数据，不是可以猜的东西）。
 *
 * 位宽从 `TableColumn.integerWidth` 读（`grm-db` 的内省给出）；`undefined`
 * （SQLite 的 `INTEGER` 是 64 位、非整数列）按「装得下」处理。
 *
 * ## 第四道：主键**不能同时是外键**（缺陷，实测 `wt_fresh_probe`）
 *
 * 子类型表（table-per-type）的主键就是父表的主键：
 *
 * ```
 * iot_connection.id → iot_node.id          iot_malfunction.id → iot_work_order.id
 * iot_component_catalog.id → iot_node.id   iot_patrol_task.id → iot_work_order.id
 * ```
 *
 * 全库 **19 张**（含 3 张复合主键表）。这种表的「新建」是两条 INSERT：先在父表插一行
 * 拿 id，再在子表用同一个 id 插一行。而运行期 CRUD 只发一条，于是：
 *
 * ```
 * iot_connection 草案：id 是 bigint 主键、库不生成、无默认值 ⇒ generate: true
 * POST /runtime-crud/iot_connection/create {"name":…,"driverId":…}   （按草案形状，不交主键）
 *   → ERROR 23503 violates foreign key constraint "iot_connection_id_fkey"
 *     DETAIL: Key (id)=(915690252926976) is not present in table "iot_node"
 *   → 409 数据约束冲突
 * ```
 *
 * 宿主补的号在父表里不存在，所以**每一次新建都必然 409**。草案说「能新建、主键我补」，
 * 而它永远建不出来 —— 与位宽那条同一种病（声明的能力和库的真实约束不一致），
 * 只是一条的症状是 500、这一条是 409。
 *
 * 修复形状：与 32 位主键同一档 —— `create: true`（客户端给值、表单出现输入框），
 * 由登记人决定这个 id 从哪来（多数场景这张表本来就不该被登记成可新建资源，
 * 真正要建一条子类型记录得走后端的业务端点）。
 */
function generatedByHost(column: TableColumn, storage: DbFieldType): boolean {
  if (storage !== 'long') return false
  if (column.integerWidth !== undefined && column.integerWidth < 64) return false
  // 主键同时是外键 ⇒ 客户端不给值就必然撞外键；见上面第四道。
  if (column.referencedTable !== undefined) return false
  return column.primary && !column.generated && column.default === null
}

/** 一列 → 一个 Avue 字段条目（`storage` 三件套 + 渲染类型全从内省算）。 */
function fieldOf(column: TableColumn, prop: string, storage: DbFieldType): Record<string, unknown> {
  const audit = AUDIT_COLUMN_DEFAULTS[column.name]
  const isKey = column.primary && column.generated === false
  /**
   * 主键的三种形态，落到两对位：
   *
   * | 形态 | `create` | `update` | `generate` |
   * | --- | --- | --- | --- |
   * | 库发号（identity / 序列 / rowid） | false | false | 不写 |
   * | 库不发号、无默认值 | false | false | **true**（见 {@link generatedByHost}） |
   * | 客户端给（`text PRIMARY KEY`） | true | false | 不写 |
   */
  const hostGenerates = generatedByHost(column, storage)
  return {
    prop,
    /**
     * `label` 用**列名原文**（`role_id`），不是驼峰 `prop`。
     *
     * 实测（`role_menu_mapping`）草案的 `label` 是 `roleId`：那是 JS 标识符，
     * 不是给人看的标题。列名原文至少是库里的事实（也是数据库客户端里显示的那一行），
     * 比驼峰更接近「本机业务词表」（本仓的表列名本来就是拼音/英文缩写）。
     * 真正的标题要靠登记人改 —— 草案只是起点，而起点不该比表的原文更难读。
     */
    label: column.name,
    // `avueTypeOf()` 是存储词表 → 渲染词表的**唯一**映射（`long` / `decimal` 都落
    // `input`：数字框会把 19 位编号与高精度小数交出 JS number，一来一回就失真）。
    type: avueTypeOf(storage),
    ...(mustSubmitOnCreate(column) ? {
      rules: [{ required: true, message: `${column.name} 不能为空` }],
    } : {}),
    storage: {
      column: column.name,
      type: storage,
      nullable: column.nullable,
      /**
       * 审计列：**客户端一律不能提交**，且由服务端补值。
       *
       * 两位的分工（见 `appendServerDefaults()` 的注释）：
       *
       * | 位 | 管什么 |
       * | --- | --- |
       * | `create: false` | 客户端提交不了（表单上没有那个输入框） |
       * | `default` / `defaultFrom` | 服务端替它填 |
       *
       * 审计列两位都要：不给 `create: false`，用户在表单上就能把 `deleted` 填成 `1`
       * 把自己的行藏起来；不给 `default`，那 20 张 `NOT NULL` 且无默认值的表
       * 一提交就 409（`mustSubmitOnCreate()` 又会把它标成必填，让用户去填）。
       */
      create: audit === undefined && (isKey ? !hostGenerates : !column.generated),
      // 主键与库生成列都不可改：改主键等于删了再建，而库生成列的值改了也会被库拒绝。
      // 审计列同样不可改：`create_time` 改了就与真实落库时刻无关（`deleted` 的修改
      // 是另一回事 —— 逻辑删除该走 delete，不该走 update）。
      update: audit === undefined && !isKey && !column.generated,
      // `generate` 只在「客户端不能提交，库也不生成」时才为真 —— 那正是宿主发号器
      // 存在的场景。库生成时**必须不写**：否则 `generate-on-generated` 那条 warning
      // 会被草案自己违反。
      ...(hostGenerates ? { generate: true } : {}),
      // 审计列的服务端取值：`deleted: 0` 是初值，其余三个按上下文取。
      ...(audit?.initial === undefined ? {} : { default: audit.initial }),
      ...(audit?.from === undefined ? {} : { defaultFrom: audit.from }),
    },
  }
}

/** 选定列序：只保留表里真有的那些（不存在的由 `column-missing` 报）。 */
function orderedSelection(
  columns: readonly TableColumn[],
  selected: readonly string[],
): readonly TableColumn[] {
  const index = new Map(selected.map((name, position) => [name, position]))
  return columns
    .filter((column) => index.has(column.name))
    .sort((left, right) => index.get(left.name)! - index.get(right.name)!)
}

/**
 * 草案的 `id`：**必须**是 `fields` 里真实存在的一个 `prop`。
 *
 * 三级回退，每一级都有确定的语义（没有「猜」）：
 *
 * 1. 表有单列主键，且那一列进了草案 → 用它的 `prop`（正常情形）；
 * 2. 表有单列主键，但调用方把它从 `columns` 里排除了 → 用**第一列**：
 *    「只登记部分列」本身就意味着调用方要自己指定主键（草案不是模板）；
 * 3. 表没有单列主键（复合 / 无主键）→ 用第一列，让 JSON 可解析；
 *    `problems` 里那条 `error` 才是要读的东西。
 *
 * 三级都空的唯一情形是「没有任何列能登记」，此时给 `'id'` 占位 ——
 * 那份草案本来就不可用，而 `table-missing` / `column-unregistrable` 已经说了原因。
 */
function idOfDraft(fields: readonly Record<string, unknown>[], schema: TableSchema): string {
  const expected = schema.primaryKey === undefined ? undefined : propOf(schema.primaryKey)
  if (expected !== undefined && fields.some((field) => field.prop === expected)) {
    return expected
  }
  const first = fields[0]?.prop
  return typeof first === 'string' ? first : 'id'
}
