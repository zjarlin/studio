/**
 * `runtime_resource` 登记表驱动的运行期 CRUD。
 *
 * ## 这一层的数据访问走 ts-grm 的**描述符端口**
 *
 * 资源定义里只有**字符串**表名、列名与类型（低代码编辑器里人可以直接改），没有静态
 * 实体声明。ts-grm 的正常入口（`queries()` / `writes()` / `reads()`）都要一个**模型**，
 * 而本层的表在运行期才知道长什么样 —— 两条硬约束让它建不出模型：
 *
 * 1. `@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，`model(name, …)` 重名时抛
 *    `Duplicate models with same name: "RuntimeTable:orders"`（实测 `dist/index.mjs:1151`），
 *    而编辑器改一列就要换一次列集合；
 * 2. `model()` 只收**一个**静态 `idKey`，登记允许的表形态里复合主键是可能的。
 *
 * 所以本层只登记**描述符**（`db.useDescriptors('runtime-crud', …)`），读走
 * `db.pagesIn()`（计数 + 投影 + 条件 + 排序 + 限量），写走 `db.insertsIn()` /
 * `db.updatesIn()` / `db.deletesIn()`。四条端口都只读描述符，一个模型都不建。
 *
 * | 关注点 | 谁负责 |
 * | --- | --- |
 * | 标识符引号 | `tgm-ext` 的 `DbStrategy.keywordStrategy`（来自连接，不复制判定表） |
 * | 占位符风格（`?` / `$n`） | `tgm-ext` 的 `PlaceholderStyle`（同上） |
 * | `bigint` 的 `cast(… as text)` | `tgm-ext` 的 `projectionOfDescriptor()`（按描述符的类型推） |
 * | 分页 / 计数 / 排序 | `tgm-ext` 的 `PagePort` |
 * | 写后读回 | `tgm-ext` 的 `InsertPort.returning()` / `UpdatePort.returning()` |
 *
 * ## 逐条实测（`okm252`，Bun 1.4.2，sql.js 1.17 / SQLite 3.54.1，PostgreSQL 15.19）
 *
 * 1. **`RETURNING` 两种方言都支持**：`insert … returning cast(id as text) as "id"`
 *    在 sql.js 与 PostgreSQL 上都回 `[{"id":"3"}]`（`tgm-ext/tests/returning.test.ts`
 *    两个 describe 各跑一遍）。迁移前「PostgreSQL 走 `.returning()`、sql.js 读
 *    `last_insert_rowid()`」的两条分支是 **TypeORM 按驱动类型拦掉 sql.js 的**
 *    （`InsertQueryBuilder.returning()` 抛 `OUTPUT or RETURNING clause only supported by …`），
 *    不是 SQLite 不支持 —— 现在一条语句覆盖两种方言，那两条分支已删除。
 * 2. **`bigint` 必须 `cast(… as text)`**：驱动把 `bigint` 列 parse 成 JS `number`
 *    （实测 `9223372036854775807` 读回 `9223372036854776000`），精度在驱动层就没了。
 *    cast 由 `projectionOfDescriptor()` 按描述符的列类型加，本文件不再判方言。
 * 3. **`numeric` 不要 cast**：sql.js 上 `cast(amount as text)` 交
 *    `'1.2345678901234567e+19'`（先失精度再科学计数），比裸列的 `1.23` 更糟。
 *    `projectionOfDescriptor()` 只对 `bigint` 加 cast，所以这条自动成立。
 * 4. **`datetime` 列在描述符里落成 `varchar`**：声明成 `timestamp` 时 sql.js 会把
 *    写入的 `'2026-11-22 11:00:00'` 读成 `'2026-11-22 03:00:00.000'`（折了一次时区）。
 *    PostgreSQL 侧驱动仍按列类型交回 `Date`，由 {@link dateTimeOf} / {@link dateOf} /
 *    {@link timeOf} 归一 —— 两个方言同一个出口。
 * 5. **`LIKE` 要显式 `ESCAPE '\'`**：SQLite 的 `LIKE` **没有**默认转义符，PostgreSQL
 *    的默认是反斜杠。`tgm-ext` 的 `renderTableFilters()` 补的就是这一句。
 * 6. **`LIKE` 不能直接作用在 `timestamp` 列上**：PostgreSQL 报
 *    `operator does not exist: timestamp without time zone ~~* text`（实测）。
 *    所以 `contains` 判据在 `tgm-ext` 里**一律** `cast(列 as text)` —— 一条规则覆盖
 *    两种列，就不存在「哪一列该 cast」这份第二处维护的清单。
 * 7. **比较参数不需要 CAST**：`t.serial = $1` 传字符串在两种方言上都命中
 *    （PostgreSQL 按列类型推断参数类型，SQLite 按列的亲和性转换）。
 * 8. **排序必须带表名限定**：不带时 `order by "revision"` 解析到投影别名
 *    （cast 后的文本），`99` 会排在 `105` 前面（`tgm-ext/tests/page.test.ts` 有断言）。
 *    `PagePort` 内部已经限定，本文件只管给出属性名。
 * 9. **事务内的唯一冲突会被翻译成 `DatabaseConflictError`**：`db.transaction()`
 *    在边界上做一次 `classifyDatabaseError()`，于是上层看到的是没有 `code` 的错误。
 *    `classifyDbWriteFailure()`（`platform-db` 那份）不认 `cause`，判成 `rejected`
 *    → 405/500。这里改用 `tgm-ext` 的 `classifyDbWriteFailureOf()`，它先看领域类型
 *    再看 `cause`（实测三种情形见 `tgm-ext/.probe/err-classify.ts`）。
 *
 * ## 权限 / 租户 / 白名单口径一条没动
 *
 * 这一层只换了「怎么发 SQL」：租户只认 `visitTenantId`、租户列不能登记成用户字段、
 * 未登记字段拒绝、只读字段随整表单提交时忽略、写成功但无读权限时只回主键 ——
 * 逐条仍在 {@link RuntimeCrud} 的方法体里。
 */
import { inject, optionalInject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import {
  dateText,
  dateTimeText,
  timeText,
} from '@zjarlin/date-kit/shared'
import { hasJsonDirectives, isJsonObject, parseJsonText, stripJsonDirectives } from '@zjarlin/json-kit/shared'
import { trimmedOrNull } from '@zjarlin/scalar-kit/shared'
import {
  classifyDbWriteFailureOf,
  isDbRejectionOf,
  tableSchemaOf,
  tableSchemasOf,
  type Db,
  type DbConnection,
  type OrmSession,
  type ModelDescriptor,
  type PageOrder,
  type TableFilter,
} from '@zjarlin/tgm-ext/backend'
import {
  avueRenderTypeOf,
  dbFieldTypeOf,
  isDbFieldType,
  isDbIdentifier,
  type DbFieldType,
} from '@zjarlin/tgm-ext/shared'
import { isPlatformError, platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { parseJsonPreservingNumbers } from '@zjarlin/platform-wire/backend'
import { stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { registrationDraftOf, registrationProblemsOf } from './registration.ts'
import { normalizeMenuParentPath } from './menu-path.ts'
import { firstRuleFailureOf, type ColumnRule, type FieldRuleTarget } from './field-rules.ts'
import type { RegistrationDraft } from './registration.ts'
import { canonicalDecimal } from './decimal.ts'
import { canonicalLong } from './long.ts'

const SUPER_ADMIN_ROLE = 'super_admin'
const WILDCARD_PERMISSION = '*:*'
const QUERY_DIRECTIVES = new Set(['pageNo', 'pageSize', 'orderBy', 'orderDirection'])

/**
 * 本包对运行期描述符的**所有者名**。
 *
 * 交给 `db.useDescriptors(owner, descriptors)`：同 owner 再登记是替换（编辑器改一列就
 * 重新登记一次），卸载整组摘除（登记行被删）。用业务名而不是 `Symbol()`：
 * 描述符表是进程级的诊断面，`inspect()` 里要能读出「这是谁登记的」。
 */
const DESCRIPTOR_OWNER = 'system-runtime-crud'

/**
 * 登记表自身的模型名。与宿主的 `RuntimeResource`（`@zjarlin/entity-model`）**同名**。
 *
 * 迁移前这里另起了一个 `RuntimeResourceRow` 实体名（同一张表、两个元数据），
 * 因为 TypeORM 的 `addEntities()` 会按名字合并、改名能避开「撞上宿主的定义」。
 * ts-grm 这边不需要：宿主的 `RuntimeResource` 由装配层 `registerGrmModels()` 注册，
 * 本包直接**用**它（读登记表走 `db.queries()`，那条要有模型）。
 *
 * 改动原因不是「统一命名好看」：登记表是**静态**表（列固定为 `code` / `definition`），
 * 建得出模型，于是它不走动态表那套描述符端口 —— 两条路径的差别在类型上就看得见。
 */
const REGISTRY_MODEL = 'RuntimeResource'

/**
 * 登记表**自身**的资源编码（`runtime_resource.definition.code` 里那个）。
 *
 * 与 {@link REGISTRY_MODEL} 是两个不同的键，不能互相替代：模型名是 ts-grm 的
 * 查找键（`db.queries('RuntimeResource', …)`），资源编码是登记表的**一行**
 * （`runtime_resource` 自己也被登记成一条资源，见
 * `V20261112_170000__runtime_resource.sql`）。
 *
 * 混用过的症状：`requireResource('RuntimeResource', …)` 回 `404 资源不存在` ——
 * 因为登记清单里没有叫 `RuntimeResource` 的资源。草案端点第一次跑就是这么坏的。
 */
const REGISTRY_CODE = 'runtime_resource'

/**
 * 租户列的**内部属性名**。
 *
 * 不能拿列名当属性名：登记对「字段 prop」与「租户列」各自做了唯一性校验，但**交叉**
 * 没校验，允许「某个字段的 prop 恰好等于租户列名」这种组合 —— 那样一个属性名会同时
 * 指向两个列。这里用固定前缀，并在 {@link parseResource} 里拒绝该前缀，冲突就变成
 * 一条 400 而不是一条随机命中的错误条件。
 */
const TENANT_PROP = '__tenant'

/**
 * 运行时 CRUD 消费的 ts-grm 能力。
 *
 * 收窄成 `Pick` 而不是整个 `Db`：`query()` 出现在签名上，下一个人就会「顺手」写一条
 * 裸 SQL —— 那正是本轮要消掉的东西。留在这里的每一条都是**按描述符**的端口
 * （读 `pages` / `queries`，写 `inserts` / `updates` / `deletes`，事务 `transaction`，
 * 运行期表的登记 `useDescriptors`）。
 *
 * `queries()` 只服务登记表（它有静态模型）；反向不成立：动态表**不能**用
 * `queries()`（没有模型）。
 */
export type RuntimeCrudDbConnection = Pick<
  Db,
  | 'dialect'
  | 'connection'
  | 'transaction'
  | 'pages'
  | 'pagesIn'
  | 'selects'
  | 'queries'
  | 'queriesIn'
  | 'inserts'
  | 'insertsIn'
  | 'updates'
  | 'updatesIn'
  | 'deletes'
  | 'deletesIn'
  | 'useDescriptors'
>

/**
 * 宿主注入的主键发号器。
 *
 * 只为「long 主键、库侧没有默认值」的表存在：`system_mail_account.id` 这类列是
 * `BIGINT NOT NULL` 且**没有** DEFAULT 或 sequence（Kotlin 侧靠 `BaseSnowflakeId`
 * 的应用层发号）。`RuntimeCrud` 自己不能造这个值 —— 位布局是平台契约（要落在
 * 安全整数内、要单调），这份知识在宿主（`legacy-ids.ts`）。
 *
 * 返回**十进制字符串**：19 位主键过一遍 `number` 就丢精度（见 `legacy-ids.ts` 的注释）。
 *
 * 不注入时，声明 `storage.generate: true` 的 long 主键会落回「库侧生成」分支 ——
 * 在 PostgreSQL 上那是一条 NOT NULL 报错（宿主配置缺失就该响亮失败，而不是静默改成
 * 客户端必填）。`iot_simulator` 那条既有登记是客户端显式提交，与发号器无关。
 */
export interface RuntimeCrudIdGenerator {
  next(): string
}

/**
 * 本包对主键生成的**唯一**用法：登记声明「这一列的值由服务端补」而客户端又没给值时补一个。
 *
 * - `string` 主键：`crypto.randomUUID()`。与迁移前逐字一致，故意不看 `create`：
 *   字符串主键在本仓的既有登记只有两种形态 —— 客户端显式给（`runtime_resource.code`
 *   是资源编码，`create: true`，根本走不到这里）与服务端补 UUID（`example_record.id`，
 *   `create: false`）；没有任何一例是「由库 DEFAULT 生成」。给字符串主键加声明开关
 *   只会让已有登记静默少一个主键来源（漏写就撞 NOT NULL），收益为零。
 * - `long` 主键：宿主发号器（`system_mail_account` 这类雪花号表），**必须**显式声明
 *   `storage.generate: true`。
 *
 * ## long 为什么必须显式声明，不能从 `create: false` 推
 *
 * `create: false` 只说「客户端提交不了这个值」，它对「值由谁补」**没有**结论：
 * - 库侧补：`orders.id` 是 `INTEGER PRIMARY KEY AUTOINCREMENT`，`create: false` 是因为
 *   它本来就该自增，提交 99 会被忽略；
 * - 应用补：`system_mail_account.id` 是 `BIGINT NOT NULL` 且无 DEFAULT/sequence，
 *   不补就是撞 NOT NULL。
 *
 * 两种表在登记里长得一模一样，只有登记人知道是哪种。早先按 `create: false` 推断，
 * 宿主一注入发号器，前者就被静默改成应用发号（实测 `orders` 的新行主键从 `'1'`
 * 变成 `'912203418959872'`）—— 库自增那条路（不交主键、让 `insert … returning` 由库生成）永远走不到。
 * 所以判据收敛成一句可核对的声明：`generate: true` 才补，缺省 `false` 一律交回库。
 *
 * 主键**可写**时同样不补：那是客户端显式指定的值（`iot_simulator.id` 由应用赋值），
 * 覆盖它会静默改掉调用方的意图。没有发号器时也不补（`generate: true` 但宿主没接
 * 发号器 = 宿主配置缺失，走「库生成」分支，在 PG 上会以 NOT NULL 报错）。
 */
/**
 * **新建时把技术列补齐** —— 客户端不提交、库也不发号的那批列，由登记声明初值。
 *
 * ## 它补的是哪一类洞（实测，缺陷 14）
 *
 * 那 9 张 `iot_*` 运维表有一批列是 `NOT NULL` 且**没有库侧默认值**，JVM 时代靠
 * service 在 `insert` 前填进去（`version=0` / `deleted=0` / `status=1` /
 * `create_time=now` / `creator=<登录用户>`）。runtime CRUD 原来只有「库补」
 * （`column.default`）与「宿主发号」（`storage.generate`）两条路，第三条**没有**。
 *
 * 于是这批表陷入一个死角（真库实测）：
 *
 * ```
 * 不开 create          → POST /create 403（对，但整张表只读）
 * 开  create          → 400「列 version 是 NOT NULL 且没有库侧默认值，client 无值可提交」
 * 把 create 挪成 true  → 客户端得自己知道 version 填 0，填错就是脏数据
 * ```
 *
 * 三条路都走不通，而真正的缺口是「登记不能声明初值」。
 *
 * ## 为什么是「声明」而不是「猜」
 *
 * 初值是**业务决定**（`status` 到底是 1 还是 0，`version` 是不是 0），与
 * `permissions` 同一档：猜一个会让一张表在装上之后带着错的初值跑。所以这里只在
 * 登记**显式写了** `storage.default` / `storage.defaultFrom` 时才补 —— 缺省一个都不补，
 * 既有 14 条登记的行为逐字不变。
 *
 * ## 客户端提交了就**不用**补
 *
 * 顺序是「客户端优先」：`selected` 里已经有这一列就不覆盖。否则「改了 `status` 保存，
 * 服务端又按登记初值盖回去」会让表单上那个输入框变成摆设。
 *
 * ## 补的值仍然要过 `parseWriteValue`
 *
 * 不然 `storage.default: "0"`（字符串）会以字符串进库、而 `long` 列期望整数。
 * 走同一个入口顺带把 `json` 列的序列化口径也统一了。
 */
function appendServerDefaults(
  resource: RuntimeResourceDefinition,
  context: HttpContext,
  selected: { field: RuntimeField; value: unknown }[],
): void {
  const submitted = new Set(selected.map(({ field }) => field.prop))
  for (const field of resource.fields) {
    if (submitted.has(field.prop)) continue
    /**
     * **不按 `create` 过滤** —— 这是这一位与 `create` 的分工：
     *
     * | 位 | 管什么 |
     * | --- | --- |
     * | `create: false` | **客户端**提交不了（表单上没有那个输入框） |
     * | `storage.default` / `defaultFrom` | **服务端**替它填 |
     *
     * 那 9 张 iot 表的 `version` / `deleted` / `create_time` 全是 `create: false`
     * （它们本来就不该由用户填），而正需要服务端补 —— 按 `create` 过滤会把要补的
     * 那批列整批排除掉，功能等于没做。
     *
     * 两位互不冲突：`create: false` + `defaultFrom: 'now'` 的准确含义是
     * 「这列由服务端写，用户不许碰」，也就是 JVM 时代那批审计列。
     */
    const value = serverDefaultOf(field, context)
    if (value === undefined) continue
    selected.push({ field, value: parseWriteValue(field, value) })
  }
}

/** 一列在这一次新建里该补什么。`undefined` = 不补（**不是**补 `null`）。 */
function serverDefaultOf(field: RuntimeField, context: HttpContext): unknown {
  if (field.defaultFrom !== undefined) {
    switch (field.defaultFrom) {
      case 'now':
        return nowFor(field)
      case 'userId': {
        // 未登录不补：让库按 NOT NULL 判，而不是写一个假的 0。
        // （能走到这里的调用一定有 principal —— 但补值的**判据**不该依赖上一个函数的判断。）
        const userId = userIdOf(context)
        return userId === null ? undefined : String(userId)
      }
      case 'visitTenantId': {
        const tenant = visitTenantOf(context)
        return tenant === null ? undefined : String(tenant)
      }
    }
  }
  return field.initial
}

/**
 * `defaultFrom: 'now'` 的取值，形状跟着列的**渲染类型**走。
 *
 * `date` 列拿到 `2026-12-01`、`time` 列拿到 `16:02:24`、其余拿到
 * `2026-12-01 16:02:24` —— 与读侧 `normalizeRowValue()` 同一套分档。写一个
 * 完整时间戳进 `DATE` 列，PG 会接受但读回来只剩日期，于是「写进去的 ≠ 读回来的」。
 */
function nowFor(field: RuntimeField): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
  if (field.render === 'date') return date
  if (field.render === 'time') return time
  return `${date} ${time}`
}

function generatedKeyOf(
  resource: RuntimeResourceDefinition,
  ids: RuntimeCrudIdGenerator | undefined,
): string | undefined {
  const field = resource.idField
  if (field.type === 'string') {
    return crypto.randomUUID()
  }
  if (!field.generate || field.create || ids === undefined) {
    return undefined
  }
  return ids.next()
}

interface RuntimeField {
  readonly prop: string
  readonly column: string
  readonly type: DbFieldType
  /**
   * 登记里的**渲染类型**（`option.column[].type`：`datetime` / `date` / `time` / `input` …）。
   *
   * 只为一件事存在：`storage.type` 把 `date` / `time` 列也归成 `datetime`，而它们读回来
   * 的文本**形状不同**。没有这一位就只能一律按 datetime 格式化，于是 `start_date`
   * 在 PostgreSQL 上变成 `2026-01-02 00:00:00`、在 sql.js 上还是 `2026-01-02`。
   */
  readonly render: string | undefined
  readonly nullable: boolean
  readonly create: boolean
  readonly update: boolean
  /**
   * 读侧是否出现在响应里。缺省 true。
   *
   * 与 `create` / `update` 是**两条轴**：那两个管「能不能写进去」，这一位管
   * 「能不能读出来」。口令、密钥这类列必须能写（新建账号时要提交）但**永不回显** ——
   * 只有写白名单时无解：不回显就只能连写入一起关掉。
   *
   * `false` 的列从投影里摘掉，于是 `page` / `readRow` / 写接口的响应里都没有这个键；
   * `metadata` 里列本身保留（表单要能填），但打上 Avue 的 `showColumn: false`，
   * 表格不会给它留一列。
   */
  readonly read: boolean
  /**
   * 主键列是否**由服务端补值**（缺省 `false`）。只对 `long` 主键有意义，见
   * {@link generatedKeyOf}。
   *
   * 与 `create` 是两条轴：`create: false` 只表示「客户端提交不了」，值仍可能由库
   * 自增（`orders.id`）；`generate: true` 才是「库侧不生成，请宿主发号器补」
   * （`system_mail_account.id`）。这一位必须显式写，不能反推。
   */
  readonly generate: boolean
  /**
   * **新建时服务端补的常量**（登记项：`storage.default`）。缺省不补。
   *
   * ## 为什么需要它（实测，缺陷 14）
   *
   * 这 9 张运维表里有一批列是 `NOT NULL` 且**没有库侧默认值**，而它们在 JVM 时代
   * 由 service 在 `insert` 前填进去：
   *
   * | 列 | JVM 时代的来源 |
   * | --- | --- |
   * | `version` | 乐观锁初值 `0` |
   * | `deleted` | 逻辑删除初值 `0`（`iot_maintenance_plan` 的 DDL 里 `DEFAULT` 被 `DROP DEFAULT` 过） |
   * | `status` | 业务初值 |
   *
   * runtime CRUD 原来只有「库补」（`column.default`）与「宿主发号」（`storage.generate`）
   * 两条路，**没有「服务端补常量」这一条**。于是这些表即使把 `create` 权限点打开，
   * 登记校验也会先拦住：
   *
   * ```
   * PUT /runtime-crud/runtime_resource/update {code: iot_repair_task}
   *   → 400 列 version 是 NOT NULL 且没有库侧默认值，这份登记又提供新建…
   * ```
   *
   * 而把 `create: true` 打开也不行：客户端不知道该填 `0`，填错就是脏数据。
   * 缺的这一位正是「这条登记自己说清楚初值是什么」。
   */
  readonly initial: unknown
  /**
   * **新建时服务端补的「谁」**（登记项：`storage.defaultFrom`）。缺省不补。
   *
   * 同一个键承担审计列的两半，值域只有三个词：
   *
   * | 值 | 填什么 | 用于 |
   * | --- | --- | --- |
   * | `'now'` | 当前墙钟（按该列的 `render` 决定精确到日 / 时 / 秒） | `create_time` / `update_time` |
   * | `'userId'` | 本次调用的登录用户 id；未登录 ⇒ 不补（让库判 NOT NULL） | `creator` / `updater` |
   * | `'visitTenantId'` | 本次调用的访问租户 | `tenant_id`（表上没有 `definition.tenantColumn` 时） |
   *
   * ## 为什么不是一个任意表达式
   *
   * 登记是**数据**，不是代码：让 `definition` 里出现可求值表达式等于给登记表开一个
   * 任意执行口。三个词是本仓真实需要的全部，多一个都是在扩大攻击面。
   */
  readonly defaultFrom: 'now' | 'userId' | 'visitTenantId' | undefined
}

interface RuntimeResourceDefinition {
  readonly code: string
  readonly table: string
  readonly id: string
  readonly idField: RuntimeField
  readonly tenantColumn?: string
  readonly permissions: Readonly<Record<'read' | 'create' | 'update' | 'delete', string>>
  readonly menu: RuntimeResourceMenu
  readonly fields: readonly RuntimeField[]
  readonly option: Record<string, unknown>
}

/**
 * 登记里的**关系过滤**（`option.relationFilters`）。
 *
 * 典型来源是「左树 + 右表」：用户列表按部门树筛选，而部门不在 `system_users`
 * 上，而在多对多边表 `system_user_dept` 里。把这条关系写在元数据里，`page()`
 * 就能把 `?deptId=101` 翻成一条 `exists` 条件 —— 页面不再为某张表写死一个
 * 查询端点，运行期 CRUD 也不需要认识「用户」或「部门」。
 *
 * 三个名字都是**物理表名 / 列名**，不是模型属性：元数据是登记人填的 JSON，
 * 而模型属性名只有描述符知道。本类会按它们建一份临时描述符，再交给
 * `tgm-ext` 的 `related` 条件渲染 —— 引号、方言差异都不在这里重写。
 */
interface RuntimeRelationFilter {
  /** 边表两列与树节点 id 的类型；缺省跟本资源主键一致。 */
  readonly type?: DbFieldType
  /** 关系边表（例如 `system_user_dept`）。 */
  readonly table: string
  /** 边表上**被筛选**的列（例如 `dept_id`）。 */
  readonly column: string
  /** 边表上指向本资源主键的列（例如 `user_id`）。 */
  readonly target: string
  /**
   * 可选：筛选值是树节点，需要先展开整棵子树。
   *
   * 用户页点「研发部」时，JVM 会把子孙部门一起带上；没有这一位，
   * 只筛当前部门会让「父部门下明明有人却查不到」变成静默的行为退化。
   */
  readonly tree?: {
    readonly table: string
    readonly id: string
    readonly parent: string
  }
}

export interface RuntimeResourceMenu {
  readonly name: string
  readonly path: string
  readonly parent?: string
  readonly icon?: string
  readonly sort: number
  readonly visible: boolean
}

/** 运行时 CRUD 的宿主无关能力契约。 */
export interface RuntimeCrudApi {
  registrableTables(context: HttpContext): Promise<unknown>
  registrationDraft(
    context: HttpContext,
    input: {
      readonly table: string
      readonly code?: string
      readonly columns?: readonly string[]
      readonly tenantColumn?: string
      readonly title?: string
    },
  ): Promise<unknown>
  resources(context: HttpContext): Promise<unknown>
  metadata(code: string, context: HttpContext): Promise<unknown>
  page(code: string, context: HttpContext, query: Readonly<Record<string, string>>): Promise<unknown>
  create(code: string, context: HttpContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  update(code: string, context: HttpContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  delete(code: string, context: HttpContext, id: string): Promise<unknown>
}

/**
 * 宿主的主键发号器 token（可选）。
 *
 * 为什么是可选端口：本包**不依赖** `system-api`，而发号器的实现
 * （`legacyIdGenerator`，19 位雪花号位布局）正好在那里 —— 那是平台契约，
 * 不该搬进运行期 CRUD。宿主把 `legacyIdGenerator` 绑进来即可；
 * 不绑时 `long` 主键且客户端没给值的资源会在写入期报可诊断的错误
 * （见 {@link generatedKeyOf}），其余资源完全正常。
 */
export const RUNTIME_CRUD_ID_GENERATOR: unique symbol =
  Symbol.for('zjarlin.runtime-crud.id-generator') as never

/**
 * 登记表的**外部变更**探测周期。
 *
 * ## 它挡的是什么（实测，2026-12-04 双实例）
 *
 * 本类的三份缓存（`resourceCache` / `resourceListCache` / `descriptors`）都是**进程内**的，
 * 只会被本进程自己的写路径刷新。多实例共用同一个 PostgreSQL 时，实例 A 登记的编码
 * 在实例 B 里**永远**看不到 —— 不是慢一拍，是直到 B 重启：
 *
 * ```
 * A: PUT /runtime-crud/runtime_resource/update {code: rt_cache_probe, definition: …加一列 flag}
 * A: GET /runtime-crud/rt_cache_probe/metadata   → column = [id, note, flag]
 * B: GET /runtime-crud/rt_cache_probe/metadata   → column = [id, note]        ← 旧定义
 * B: GET /runtime-crud/resources                 → 24 条，没有 A 刚登记的编码
 * B: GET /runtime-crud/tables                    → 那张表仍标 registered: false
 * ```
 *
 * 症状是最难查的那一类：B 按旧列集合作答，用户在新实例上加的列「有时在、有时不在」；
 * 而 `/tables` 说「没登记」会让管理员再登记一遍，撞唯一约束。
 *
 * ## 为什么是「指纹 + TTL」而不是「每次请求都重读」
 *
 * 重读整份登记表（100 行 × 3 KB 的 definition）每秒每实例要几百 KB，而登记表是
 * 人手工维护的、一天也改不了几次。取一秒的间隔换「外部改动 ≤ 1 秒可见」，
 * 这买卖是对的 —— 而且这条读与 `/resources` 走的是同一份 `db.queries()` 端口，
 * 不引入第二种读法（本包后端仍然没有一处裸 SQL）。
 *
 * 判据只认**变化**，不认时间：TTL 只决定「什么时候去看一眼」，看的结果与上一份相同
 * 就什么都不做。所以「没改动」的那一秒不会把任何缓存抖掉。
 *
 * 快照存的是 `code` + `definition` 的**原文**，不是哈希也不是 `count(*)`：等长改写在
 * 哈希里看得见，在计数里完全看不见，而 `type: "input"` → `type: "textarea"` 正是
 * 最常见的编辑（长度一模一样）。
 *
 * ## 为什么只在 PostgreSQL 上开
 *
 * sqlite 是单机打包形态（`DB_DIALECT=sqlite`，一个进程 + 一个文件），不存在第二个
 * 写者 —— 给它加一条**每请求都要跑**的语句只是把「不可能发生的事」验一遍。
 * 同理也没有为 sqlite 编一份弱指纹（`sum(length(...))` 这类会漏掉等长改写）。
 */
const REGISTRY_STAMP_TTL_MS = 1_000

/** 从 runtime_resource 登记表执行受权限与租户约束的 CRUD。 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const RUNTIME_CRUD_SERVICE: ServiceToken<RuntimeCrud> =
  Symbol.for('zjarlin.system-runtime-crud.service') as ServiceToken<RuntimeCrud>

@Single(RUNTIME_CRUD_SERVICE)
export class RuntimeCrud implements RuntimeCrudApi {
  private readonly resourceCache = new Map<string, RuntimeResourceDefinition>()
  private resourceListCache: readonly RuntimeResourceDefinition[] | undefined
  /**
   * 上一次看到的登记表指纹与它的有效期（见 {@link REGISTRY_STAMP_TTL_MS}）。
   *
   * `undefined` 表示「还没看过」——首次读取时只记录、不清缓存：那一刻缓存本来就是空的，
   * 清一次只会白跑 `republishDescriptors()`。
   */
  private registrySnapshot:
    | { readonly entries: readonly string[]; readonly expiresAt: number }
    | undefined
  /**
   * 正在飞的那一次快照读取。
   *
   * 没有它，TTL 到期那一秒里同时进来的 20 个请求会各发一条全表读（`pg` 池 `max = 5`
   * 时其中 15 个在排队）—— 缓存失效本身制造了一次小尖峰。有它，同一时刻只有一条。
   */
  private registrySnapshotPending: Promise<void> | undefined
  /**
   * 已登记的运行期描述符：资源编码 → 描述符。
   *
   * ## 为什么是「一份 Map + 一个句柄」，不是「每个编码一个句柄」
   *
   * `db.useDescriptors(owner, descriptors)` 的语义是**按 owner 整组替换**
   * （与 `registerModels()` 同一套）。所以不能「这个编码调用一次、那个编码再调用一次」——
   * 第二次会把第一次登记的那一组整体换掉，症状是「先打开的资源好好的、后打开的资源
   * 一存就把前一个弄没了」。每次变动都重新提交**全量**，这是唯一与那条语义相容的做法。
   *
   * 描述符本身也是「这次要不要重新登记」的判据：它含表名、主键位、租户列与每列的类型 /
   * 列名 / 可空位，{@link sameDescriptor} 按结构逐键比即可 —— 不再维护第二份 JSON 指纹
   * （迁移前那份 `fingerprintOf()`），两份判据迟早分叉。
   */
  private readonly descriptors = new Map<string, ModelDescriptor>()
  /** 当前这一组登记的卸载句柄（`useDescriptors()` 的返回值，幂等）。 */
  private descriptorsDisposed: (() => void) | undefined

  /**
   * @param db ts-grm 的服务（收窄成 {@link RuntimeCrudDbConnection}）。
   * @param ids 宿主的主键发号器；只在「long 主键 + 登记 `storage.generate: true` +
   *   客户端未提交」时被调用，见 {@link RuntimeCrudIdGenerator} 与 {@link generatedKeyOf}。
   *
   * ## 两位都从容器来
   *
   * 迁移前宿主写 `new RuntimeCrud(grmDb, legacyIdGenerator)`，并且**在另一处**
   * （`SystemService`）又 `new` 了一个 —— 于是「业务插件读到的运行期 CRUD」与
   * 「`/runtime-crud/**` 那条 REST 走的那一个」是两个不同实例，各自缓存着
   * 自己的 `runtime_resource` 定义与描述符登记。改一次元数据，一边刷新了、
   * 另一边还是旧的，症状是「后台改完资源、页面上有时生效有时不生效」。
   *
   * `@Single()` 之后两处取的是同一个对象（`studio/AGENTS.md` 的
   * 「进程内端口与 REST 路由必须取同一个容器实例」）。
   *
   * `ids` 用 `@optionalInject`：本包不依赖 `system-api`，发号器由宿主绑定；
   * 缺绑定时只有「long 主键 + `storage.generate`」那一路会报错，
   * 不该让整个 `/runtime-crud` 端点因为没绑它而消失。
   */
  constructor(
    @inject(GRM_DB) private readonly db: RuntimeCrudDbConnection,
    @optionalInject(RUNTIME_CRUD_ID_GENERATOR) private readonly ids?: RuntimeCrudIdGenerator,
  ) {
    /**
     * 方言校验在**构造期**做，判据是 `db.dialect()`（连接资源的方言位）。
     *
     * 为什么不在 `apply` 里等着第一次查询：装配错误（把 MySQL 驱动装进来）应当在
     * 装配期就响亮失败，而不是等到某个页面的第一次列表请求。`connection()` 只构造
     * 连接资源、不发语句，所以这一步不会在装配阶段连库。
     */
    if (db.dialect() !== 'postgres' && db.dialect() !== 'sqlite') {
      throw platformError('validation', '不支持的数据库方言')
    }
  }

  /**
   * 清理运行期资源元数据缓存。
   *
   * 正常修改会经过本类的 runtime_resource CRUD，并在事务提交后主动回写缓存；
   * 宿主若直接执行 SQL 修改登记表，必须在提交后调用这个方法，不能等进程重启。
   *
   * ## 为什么它仍然是**同步**的
   *
   * 迁移前这里要 `removeEntities()`（异步），所以 `clearCache()` 只能清缓存、把
   * 元数据的摘除留给 `forgetResource()`。现在描述符的摘除是同步的 ——
   * `useDescriptors()` 返回的 disposer 就是一个同步函数（它只动一张 Map）——
   * 于是「清缓存」与「摘描述符」可以在同一处、同一瞬间完成，不再有一个
   * 「登记已没了、描述符还在」的窗口。
   *
   * `dispose` 幂等：重复调用不抛错、不动别人的项（`useModelDescriptors()` 的承诺）。
   */
  clearCache(code?: string): void {
    if (code === undefined) {
      this.resourceCache.clear()
      this.descriptors.clear()
    } else {
      this.resourceCache.delete(code)
      this.descriptors.delete(code)
    }
    this.resourceListCache = undefined
    this.republishDescriptors()
  }

  /**
   * 把当前这一组描述符整组重新登记（并摘掉上一组的句柄）。
   *
   * 三处调用点：{@link ensureTableDescriptor}（新编码 / 改了列）、
   * {@link clearCache}（宿主改了登记表）、{@link forgetResource}（编码被删）。
   *
   * **先登记新的、再摘旧的**：反过来的话中间有一个「这个 owner 一个描述符都没有」
   * 的窗口，而那个窗口里的并发读会得到「没有对应的描述符」—— 症状是保存完刷新列表报 500。
   */
  private republishDescriptors(): void {
    const previous = this.descriptorsDisposed
    this.descriptorsDisposed = this.descriptors.size === 0
      ? undefined
      : this.db.useDescriptors(DESCRIPTOR_OWNER, [...this.descriptors.values()])
    previous?.()
  }

  /**
   * **可登记的表清单**：库里有哪些表、哪些已经被登记过、每张表能不能表达成运行期资源。
   *
   * ## 为什么这条属于「零代码」而不只是「方便」
   *
   * 登记一张表的前提是「知道表名叫什么、它有哪些列」。没有这条端点，用户要么去
   * 数据库客户端里翻，要么凭记忆写 30 个 `storage` 字段 —— 而写错的代价是
   * 「登记 200、第一次查询 500」（实测三条，见 `registration.ts` 文件头那张表）。
   *
   * ## 判据
   *
   * 一次 `tableSchemasOf()`（PG 上是**一条** `information_schema.columns` 查询，
   * 按表名分组；SQLite 上没有网络往返，逐表 `pragma`）。
   *
   * 早先是逐表 `tableSchemaOf()`，本机 151 张表约 60ms，看着可以接受 —— 但那是
   * **本机**往返：验收库在另一台机器上时每条 ~26ms，158 张表实测 **4.1–4.3s**，
   * 而这是用户点「登记资源」的第一个页面。改成一条查询后同一台机器 183ms。
   *
   * 只回答「能不能」，不回答「该不该」：`registrable: false` 的表（视图 / 无主键 /
   * 复合主键）在清单里仍然列出并给出 `reason`，因为「这张表为什么不能登记」
   * 本身就是用户要看的信息。
   */
  async registrableTables(context: HttpContext): Promise<unknown> {
    // 权限判据：能登记资源 = 能写 `runtime_resource`。用**登记表自己的** update
    // 权限，而不是新开一个权限点 —— 新点要在每个租户的角色表里补一行，
    // 而这件事本来就不该由「只是想登记一张表」来要求。
    await this.requireResource(REGISTRY_CODE, context, 'update')
    const connection = this.db.connection()
    const registered = new Map(
      (await this.resourceDefinitions()).map((resource) => [resource.table, resource.code]),
    )
    const tables = []
    for (const schema of await tableSchemasOf(connection)) {
      const name = schema.table
      /**
       * 判据**只有一处**：{@link registrationProblemsOf} 的 `error`。
       *
       * 之前这里是独立的一句 `schema.primaryKey !== undefined` —— 于是「能不能登记」
       * 有了第二份判据，而它与草案端点的那份立刻分叉了。实测（`wt_fresh_probe`
       * 151 张表全量扫）：`iot_scada_state` 被这条判成 `registrable: true`
       * （它有单列主键 `tenant_id`），而它的草案带一条 `error`（主键就是租户列），
       * 提交必然 400。用户按清单点进去，拿到的是一份**建得出来、提交必然失败**的草案。
       *
       * 清单回答的是「能不能」，那就必须用「提交得过不过」那同一份判据。合成一份空草案
       * 只是为了让判据跑起来：`registrationProblemsOf()` 里与「草案长什么样」有关的只有
       * `column-missing` / `column-duplicate` / `column-unregistrable` 一类，而这里给的
       * 是**全部列**，所以不会凭空造出那几条。
       */
      const probeDraft = registrationDraftOf(schema)
      const blocker = probeDraft.problems.find((problem) => problem.severity === 'error')
      const writable = blocker === undefined
      tables.push({
        table: name,
        // 已登记的表不重复推荐；但**还**列出来（用户要能看到「这张表已经有资源了」）。
        code: registered.get(name),
        registered: registered.has(name),
        registrable: writable,
        ...(writable ? {} : { reason: blocker?.message ?? '无法表达成运行期资源' }),
        columnCount: schema.columns.length,
        keyColumn: schema.primaryKey,
      })
    }
    return { tables }
  }

  /**
   * **登记草案**：一张表的 `definition` 草案 + 这份登记当前有什么问题。
   *
   * 形状见 {@link RegistrationDraft}。草案**故意**不写 `permissions` 与 `menu`
   * （理由在同名文件头）：那两样是业务决定，猜一个会让「装上但谁都进不去」变成
   * 一个很难查的现象。
   *
   * 返回 `problems` 而不是抛第一个错：登记表单要一次显示全部问题。真写坏了
   * （登记了两个不存在的列、把 identity 列登记成发号列）这里都是 `error`；
   * 可疑但能跑的是 `warning`；提示是 `info`。
   */
  async registrationDraft(
    context: HttpContext,
    input: {
      readonly table: string
      readonly code?: string
      readonly columns?: readonly string[]
      readonly tenantColumn?: string
      readonly title?: string
    },
  ): Promise<unknown> {
    await this.requireResource(REGISTRY_CODE, context, 'update')
    const table = input.table.trim()
    if (table.length === 0) {
      throw platformError('validation', '缺少表名')
    }
    requiredIdentifier(table, '表名')
    const schema = await tableSchemaOf(this.db.connection(), table)
    return registrationDraftOf(schema, {
      table,
      ...(input.code === undefined ? {} : { code: input.code }),
      ...(input.columns === undefined ? {} : { columns: input.columns }),
      ...(input.tenantColumn === undefined ? {} : { tenantColumn: input.tenantColumn }),
      ...(input.title === undefined ? {} : { title: input.title }),
    })
  }

  async resources(context: HttpContext): Promise<unknown> {
    requirePrincipal(context)
    const resources = await this.resourceDefinitions()
    const metadataResource = resources.find((resource) => resource.code === 'runtime_resource')
    const metadataEditable = metadataResource !== undefined
      && allowed(metadataResource, context, 'read')
      && allowed(metadataResource, context, 'update')
    return resources.flatMap((resource) => {
      if (!allowed(resource, context, 'read')) {
        return []
      }
      const title = typeof resource.option.title === 'string' && resource.option.title.length > 0
        ? resource.option.title
        : resource.code
      return [{
        code: resource.code,
        label: title,
        menu: resource.menu,
        metadataEditable,
      }]
    })
  }

  async metadata(code: string, context: HttpContext): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'read')
    const metadataResource = await this.findResource('runtime_resource')
    const option = structuredClone(resource.option)
    option.rowKey = resource.id
    stripStorage(option)
    const columns = Array.isArray(option.column) ? option.column : []
    // 登记里的 `type` 是**渲染词表**，`storage.type` 是**存储词表**，两者只共享 `datetime`。
    // 历史登记把存储词表直接写进了渲染位（`"type":"string","storage":{"type":"string"}`），
    // 于是 Avue 逐列告警「未知字段类型」并退回默认组件。storage 已经被解析成 `field.type`，
    // 渲染类型在出口现算，登记人写错词表也不会漏到浏览器。子表列（`children`）同样处理：
    // 它们不在 `fields` 里，但写错的词表会以同样的方式告警。
    normalizeColumnTypes(columns, resource.fields)
    // `option.group[].column` 与顶层列是两批互不包含的列，Avue 一样会逐列校验。
    for (const group of Array.isArray(option.group) ? option.group : []) {
      if (!isJsonObject(group) || !Array.isArray(group.column)) continue
      normalizeColumnTypes(group.column, resource.fields)
    }
    // Avue 在 `dicData` 里用 `===` 找 label，而 long 列经 `normalizeRowValue()` 回的是
    // 字符串。登记里把字典 value / 默认值写成数字时，列表与编辑弹窗都会退回裸数字。
    // `storage` 已在上面剥掉，浏览器无从知道哪列是 long，只能在出口按字段类型归一化。
    const longProps = new Set(resource.fields
      .filter((field) => field.type === 'long')
      .map((field) => field.prop))
    normalizeLongDictionaryValues(columns, longProps)
    for (const group of Array.isArray(option.group) ? option.group : []) {
      if (!isJsonObject(group) || !Array.isArray(group.column)) continue
      normalizeLongDictionaryValues(group.column, longProps)
    }
    for (const field of resource.fields) {
      const column = columns.find((item) => isJsonObject(item) && item.prop === field.prop)
      if (!isJsonObject(column)) {
        continue
      }
      if (!field.create) {
        column.addDisabled = true
      }
      if (!field.update) {
        column.editDisabled = true
      }
      if (!field.read) {
        // 列本身要留在 `option.column` 里（表单得能填、能提交），但表格不该给它留一列。
        // `showColumn: false` 是 Avue 的表格列开关；`disabled` 不行，那会连表单一起禁掉。
        column.showColumn = false
      }
    }
    return {
      code: resource.code,
      menu: resource.menu,
      option,
      metadataEditable: metadataResource !== undefined
        && allowed(metadataResource, context, 'read')
        && allowed(metadataResource, context, 'update'),
      permissions: {
        read: allowed(resource, context, 'read'),
        create: allowed(resource, context, 'create'),
        update: allowed(resource, context, 'update'),
        delete: allowed(resource, context, 'delete'),
      },
    }
  }

  async page(
    code: string,
    context: HttpContext,
    query: Readonly<Record<string, string>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'read')
    const pageNo = parsePageNumber(query, 'pageNo', 1)
    const pageSize = parsePageNumber(query, 'pageSize', 10)
    if (pageNo < 1 || pageSize < 1 || pageSize > 200) {
      throw platformError('validation', '分页范围非法')
    }
    const filters = Object.entries(query).filter(([key]) =>
      !QUERY_DIRECTIVES.has(key) && !key.startsWith('$'))
    const conditions: TableFilter[] = []
    appendTenant(resource, context, conditions)
    const relations = relationFiltersOf(resource)
    for (const [key, raw] of filters) {
      const relation = relations.get(key)
      if (relation !== undefined) {
        conditions.push(await this.relationConditionOf(resource, relation, key, raw))
        continue
      }
      appendFilter(resource, conditions, key, raw)
    }
    /**
     * 默认排序来自资源定义的 `option.defaultSort`（{prop, order}），显式
     * `orderBy` / `orderDirection` 查询参数始终优先。此前前端 Avue 只把这个键
     * 透传成表头箭头，不动首屏数据（Element Plus 初始化默认排序不发 sort-change），
     * 后端也就一直按主键升序 —— 记录类页面因此总是 oldest-first。
     *
     * `prop` 是列 prop（驼峰，如 createTime），不是物理列名；fieldOf() 按 prop 找。
     */
    const fallback = isJsonObject(resource.option.defaultSort)
      ? resource.option.defaultSort
      : undefined
    const fallbackProp = typeof fallback?.prop === 'string' ? fallback.prop : undefined
    const fallbackDirection = fallback?.order === 'desc' ? 'desc' : 'asc'
    // 别名条件不会把 `query.orderBy` 收窄成 `string`（它是一个索引访问的结果，
    // `noUncheckedIndexedAccess` 下仍带 `undefined`），所以这里把判据与取值合成一次。
    const explicitOrder = typeof query.orderBy === 'string' && query.orderBy.length > 0
      ? query.orderBy
      : undefined
    const order = fieldOf(
      resource,
      explicitOrder ?? fallbackProp ?? resource.id,
      '排序字段非法',
    )
    /**
     * 排序也不许落在不可读的列上：`?orderBy=password` 会把行按口令排出全序，
     * 配合翻页就能逐页读数（OUTER JOIN 到自己的表、再按位置取字符的老办法同样适用）。
     * 只靠「不回显」拦不住这件事 —— 顺序本身就是信息。
     */
    if (!order.read) {
      throw platformError('validation', `${order.prop} 不可读，不能用作排序字段`)
    }
    const direction = (query.orderDirection ?? (explicitOrder ? 'asc' : fallbackDirection)).toLowerCase()
    if (direction !== 'asc' && direction !== 'desc') {
      throw platformError('validation', '排序方向非法')
    }
    const offset = (pageNo - 1) * pageSize
    if (!Number.isSafeInteger(offset)) {
      // 两个页码各自限在 int32，乘积却能到 2^62：JS number 到这里已经四舍五入过，
      // 下发一个错位的 offset 会静默返回「别人的第二页」。
      throw platformError('validation', '分页范围非法')
    }
    try {
      const model = await this.ensureTableDescriptor(resource)
      return await this.db.transaction(async (session) => {
        /**
         * 计数与列表在**同一个事务**里各发一条 —— 与迁移前的 TypeORM 实现逐字对齐。
         *
         * 不合并成一条语句的理由见 `tgm-ext/backend/page.ts` 文件头：`READ COMMITTED` 下
         * 同一事务的两条语句仍各取一次快照，所以「一个事务」给的是「同一个库 + 同一条
         * 连接」，不是「同一瞬间」。调用方要的正是前者。
         *
         * `total` 是十进制**字符串**：`cast(count(*) as text)` 在两种方言上都给精确原文
         * （PG 的 `count(*)` 本来是 bigint、pg 驱动交字符串；sql.js 是 JS number）。
         */
        const result = await this.db.pagesIn<Record<string, unknown>>(session, model).page({
          properties: projectedPropsOf(resource),
          filters: conditions,
          orders: [{ property: order.prop, direction }],
          limit: pageSize,
          offset,
        })
        return {
          list: result.rows.map((row) => normalizeRow(resource, row)),
          total: result.total,
        }
      })
    } catch (error) {
      throw databaseError(error)
    }
  }

  async create(
    code: string,
    context: HttpContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'create')
    const selected = writableFields(resource, input, true).map((field) => ({
      field,
      value: parseWriteValue(field, input[field.prop]),
    }))
    assertFieldRules(resource, selected, Object.fromEntries(selected.map(({ field, value }) => [field.prop, value])))
    // 客户端没提交主键时才谈「补值」，判据全在 {@link generatedKeyOf}：
    //
    // 1. `string`：UUID（既有行为）；
    // 2. `long` + 登记显式 `storage.generate: true` + 宿主注入了发号器：
    //    `system_mail_account.id` 这类列是 `BIGINT NOT NULL` 且没有 DEFAULT/sequence。
    //
    // 其余情况一律不补，交回「库侧序列 / rowid」那条路（`insert … returning`）：
    // `orders.id` 这种 `create: false` 的库自增列就靠这条走得通。
    if (!selected.some(({ field }) => field.prop === resource.id)) {
      const generated = generatedKeyOf(resource, this.ids)
      if (generated !== undefined) {
        selected.push({ field: resource.idField, value: generated })
      }
    }
    appendServerDefaults(resource, context, selected)
    await validateResourceRegistration(this.db.connection(), resource, selected)
    const values: Record<string, unknown> = Object.fromEntries(
      selected.map(({ field, value }) => [field.prop, value]),
    )
    if (resource.tenantColumn !== undefined) {
      values[TENANT_PROP] = visitTenantOf(context)
    }
    try {
      const model = await this.ensureTableDescriptor(resource)
      const created = await this.db.transaction(async (session) => {
        /**
         * **一条语句写完就带回结果**（`insert … returning <投影>`）。
         *
         * 迁移前是「先写、再按主键回读」两段式，中间那一刻别的会话可以改掉这一行 ——
         * 于是响应体是「别人改完的样子」。而且 sql.js 那条「读 `last_insert_rowid()`」
         * 分支在并发下更是猜（它是会话级的，但读的方式绕了一个常量派生表）。
         *
         * 投影与读端口共用 `projectionOfDescriptor()`，所以「列表里 `serial` 精确、
         * 刚写完的详情里被舍入」不可能发生 —— 两处是同一份 cast 判据。
         */
        const port = this.db.insertsIn(session, model)
        const projection = projectedPropsOf(resource)
        /**
         * **一列都没有时不提前拒绝，交给库判约束。**
         *
         * 空 `values` 的两种来源含义完全不同：
         *
         * | 来源 | 期望 |
         * | --- | --- |
         * | 客户端提交 `{}`（或所有列都 `create: false`） | 一次「全默认值插入」，由库判 NOT NULL |
         * | 代码算出了空 patch | 调用方的 bug，应当响亮失败 |
         *
         * 这里只可能是第一种（`selected` 直接来自请求体的可写字段），所以走
         * `returningDefaults()`。实测同一请求的两种处置（`wt_user_probe`）：
         *
         * | | `POST /runtime-crud/simulator/create {}` |
         * | --- | --- |
         * | 端口 `throw`（改前） | `500 服务器内部错误` |
         * | `insert … default values`（改后） | `409 数据约束冲突`（库的 `23502`） |
         * | JVM | `409 数据约束冲突` |
         *
         * 500 让浏览器无法行动（它把「你的数据不完整」说成「服务器坏了」），
         * 而 409 与 JVM 逐字一致。
         */
        const row = Object.keys(values).length === 0
          ? await port.returningDefaults(projection)
          : await port.returning(values, projection)
        if (row === undefined) {
          // `returning` 命中 0 行只可能发生在「驱动没回行」这种异常路径上：
          // INSERT 只要不抛错就一定有一行。说出来比静默回 `{}` 好。
          throw new Error('新增后未返回记录')
        }
        return normalizeRow(resource, row)
      })
      this.pushResourceCache(resource, created)
      return writtenResult(resource, context, created)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async update(
    code: string,
    context: HttpContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'update')
    if (input[resource.id] === undefined || input[resource.id] === null) {
      throw platformError('validation', '缺少主键')
    }
    const fields = writableFields(resource, input, false).filter((field) => field.prop !== resource.id)
    if (fields.length === 0) {
      throw platformError('validation', '没有可更新字段')
    }
    const patch = Object.fromEntries(
      fields.map((field) => [field.prop, parseWriteValue(field, input[field.prop])]),
    )
    assertFieldRules(resource, fields.map((field) => ({
      field,
      value: patch[field.prop],
    })), patch)
    const key = parseWriteValue(resource.idField, input[resource.id])
    await validateResourceRegistration(this.db.connection(), resource, [
      { field: resource.idField, value: key },
      ...fields.map((field) => ({ field, value: patch[field.prop] })),
    ])
    try {
      const model = await this.ensureTableDescriptor(resource)
      const updated = await this.db.transaction(async (session) => {
        /**
         * 主键 + 访问租户共同限定，且**只 set 提交过的列**（不用整行覆盖语义 ——
         * 没提交的列会被写成 NULL，那正是「改了名字把备注清空」那类缺陷）。
         *
         * `returning` 回的是「这次写进去的那一行」，不是「这行现在的样子」；
         * 命中 0 行回空数组 → 404（乐观锁的语义：别人先改了）。
         */
        const rows = await this.db
          .updatesIn(session, model)
          .where(criteriaOf(resource, context, key))
          .returning(patch, projectedPropsOf(resource))
        const row = rows[0]
        if (row === undefined) {
          throw platformError('notFound')
        }
        return normalizeRow(resource, row)
      })
      this.pushResourceCache(resource, updated)
      return writtenResult(resource, context, updated)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async delete(code: string, context: HttpContext, id: string): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'delete')
    const key = parseWriteValue(resource.idField, id)
    try {
      const model = await this.ensureTableDescriptor(resource)
      const deleted = await this.db.transaction(async (session) => {
        const affected = await this.db
          .deletesIn(session, model)
          .where(criteriaOf(resource, context, key))
        if (affected === 0) {
          throw platformError('notFound')
        }
        return true
      })
      if (resource.table === 'runtime_resource') {
        this.forgetResource(String(key))
      }
      return deleted
    } catch (error) {
      throw databaseError(error)
    }
  }

  private async requireResource(
    code: string,
    context: HttpContext,
    operation: keyof RuntimeResourceDefinition['permissions'],
  ): Promise<RuntimeResourceDefinition> {
    requirePrincipal(context)
    const resource = await this.findResource(code)
    if (resource === undefined) {
      throw platformError('notFound', '资源不存在')
    }
    if (!allowed(resource, context, operation)) {
      throw platformError('authorization')
    }
    if (resource.tenantColumn !== undefined && visitTenantOf(context) === null) {
      throw platformError('authorization', '缺少租户上下文')
    }
    return resource
  }

  /**
   * 别处（另一个实例 / 直接写库的运维）改了登记表吗？改了就丢掉本进程的三份缓存。
   *
   * 判据与理由见 {@link REGISTRY_STAMP_TTL_MS}。四条实现约束：
   *
   * 1. **失败不抛**。这是缓存新鲜度的旁路，不是业务请求的一部分 —— 数据库一时抖动
   *    不该让「本来能读的列表」变成 500。读不到就把有效期推后跳过这一轮，
   *    避免在库不可用时把每条请求都拖成一次失败查询。
   * 2. **只清缓存，不重建**。`clearCache()` 是「下次读时重新拉」的语义；如果在这里
   *    顺手把登记表重建一遍，就变成「每秒必读一次整表 + 每秒重登记一次描述符」，
   *    而那正是 TTL 想避免的开销。
   * 3. **清缓存走 `clearCache()`**，不手写：它同时摘 `resourceListCache` 与描述符，
   *    并且会 `republishDescriptors()`（删掉的那条编码的描述符必须跟着消失，
   *    否则「登记没了、描述符还在」会让写入路径继续认一张已被撤销的表）。
   * 4. **并发去重**。TTL 到期那一秒同时进来的 N 个请求只让一条去读
   *    （{@link registrySnapshotPending}），其余等它。
   */
  private async refreshIfRegistryChanged(): Promise<void> {
    // sqlite 单机形态不存在第二个写者（见 {@link REGISTRY_STAMP_TTL_MS}）。
    if (this.db.dialect() !== 'postgres') return
    if (this.registrySnapshot !== undefined && this.registrySnapshot.expiresAt > Date.now()) return
    // 同一时刻只让一条请求去读（见 {@link registrySnapshotPending}）。
    this.registrySnapshotPending ??= this.readRegistrySnapshot().finally(() => {
      this.registrySnapshotPending = undefined
    })
    await this.registrySnapshotPending
  }

  /**
   * 读一次登记表快照并与上一份比对；变了就丢掉三份缓存。
   *
   * 走 `db.queries()`（登记表有**静态**模型），不走裸 SQL —— 本包后端不出现直接
   * `query()` 调用，这条约束由 README 与本文件的方言表共同守着。
   */
  private async readRegistrySnapshot(): Promise<void> {
    try {
      const rows = await this.db
        .queries<{ readonly code?: unknown; readonly definition?: unknown }>(
          REGISTRY_MODEL,
          ['code', 'definition'],
        )
        .list({ orders: [{ property: 'code', direction: 'asc' }] })
      const entries = rows.map((row) => `${typeof row.code === 'string' ? row.code : ''}\u0001${typeof row.definition === 'string' ? row.definition : ''}`)
      const previous = this.registrySnapshot
      this.registrySnapshot = { entries, expiresAt: Date.now() + REGISTRY_STAMP_TTL_MS }
      // 首次取到快照时不清缓存：那一刻缓存可能是刚被本进程写路径刷过的正确状态。
      if (previous !== undefined && !sameEntries(previous.entries, entries)) {
        this.clearCache()
      }
    } catch {
      // 见约束 1：跳过这一轮，但把有效期推后 —— 库不可用时不该让每条请求各撞一次。
      if (this.registrySnapshot !== undefined) {
        this.registrySnapshot = {
          entries: this.registrySnapshot.entries,
          expiresAt: Date.now() + REGISTRY_STAMP_TTL_MS,
        }
      }
    }
  }

  private async findResource(code: string): Promise<RuntimeResourceDefinition | undefined> {
    await this.refreshIfRegistryChanged()
    const cached = this.resourceCache.get(code)
    if (cached !== undefined) {
      return cached
    }
    /**
     * 登记表读走 `db.queries()`：它是**静态**表（`RuntimeResource` 由装配层注册），
     * 有模型，所以这条路径与动态表那套描述符端口不同 —— 差别在类型上就看得见
     * （`queries()` 要模型名 + 属性名，`pages()` 只要描述符名）。
     *
     * 只投影 `definition`：`code` 已经在条件里，多取一列不带来信息。
     */
    const rows = await this.db
      .queries<{ readonly definition?: unknown }>(REGISTRY_MODEL, ['definition'])
      .list({
        filters: [{ kind: 'equals', property: 'code', value: code }],
        orders: [{ property: 'code', direction: 'asc' }],
      })
    const definition = rows[0]?.definition
    if (typeof definition !== 'string') {
      return undefined
    }
    const resource = parseResource(parseJsonText(definition))
    this.resourceCache.set(resource.code, resource)
    return resource
  }

  private async resourceDefinitions(): Promise<readonly RuntimeResourceDefinition[]> {
    await this.refreshIfRegistryChanged()
    if (this.resourceListCache !== undefined) {
      return this.resourceListCache
    }
    // 排序在 SQL 侧给出（`order by code`）：登记表现有 12 行、将来也不会多到需要分页，
    // 但「列表顺序」是协议的一部分（前端按这个顺序建菜单），所以不能靠数据库返回顺序。
    const rows = await this.db
      .queries<{ readonly code?: unknown; readonly definition?: unknown }>(REGISTRY_MODEL, ['code', 'definition'])
      .list({ orders: [{ property: 'code', direction: 'asc' }] })
    const resources: RuntimeResourceDefinition[] = []
    for (const row of rows) {
      if (typeof row.definition !== 'string') continue
      try {
        const resource = parseResource(parseJsonText(row.definition))
        this.resourceCache.set(resource.code, resource)
        resources.push(resource)
      } catch {
        // 单个损坏登记不能遮住其它可用资源；单资源接口仍会返回校验错误。
      }
    }
    this.resourceListCache = resources
    return resources
  }

  /**
   * 把资源对应的动态表**登记成描述符**，返回描述符名（= 资源编码）。
   *
   * ## 为什么不再是「加一个实体」
   *
   * 迁移前这里是 `db.addEntities([EntitySchema])`：TypeORM 的元数据在运行期可以累积，
   * 同名再注册覆盖旧的。ts-grm 没有这条 —— `model()` 往模块级 `ALL_MODEL_MAP` 里写，
   * 重名直接抛 `Duplicate models with same name`。所以动态表只登记**描述符**
   * （`db.useDescriptors`），读走 `pages()`、写走 `inserts()` / `updates()` /
   * `deletes()` —— 四条端口都不需要模型。
   *
   * ## 幂等
   *
   * 同一份描述符反复调用只登记一次（否则每次列表请求都要抖一次描述符表，
   * 而每次抖动都会让正在进行的读看到「没有对应的描述符」）。判据是**引用相等**：
   * 同一份登记对象上反复算出的描述符是同一个对象吗？不是 —— {@link descriptorOf}
   * 每次都新建。所以这里用**结构相等**：把上一份与新那份逐键比。
   * 结构比较的代价是每列比一次，比「每请求换一次描述符」便宜得多。
   */
  /**
   * 把一条 `option.relationFilters` 翻成 `exists` 条件。
   *
   * 边表与树表都**没有**自己的资源登记（它们是复合主键边表 / 辅助树），所以这里
   * 按物理列建一份临时描述符，并复用 `tgm-ext` 的 `related` 渲染。好处是
   * 「本表列怎么引号」「边表列怎么引号」「主键参数怎么绑定」都只有一份。
   */
  private async relationConditionOf(
    resource: RuntimeResourceDefinition,
    relation: RuntimeRelationFilter,
    key: string,
    raw: string,
  ): Promise<TableFilter> {
    const type = relation.type ?? resource.idField.type
    const values = relationValuesOf(raw, key, type)
    const expanded = relation.tree === undefined
      ? values
      : await this.expandRelationTree(type, relation.tree, values)
    const edgeName = relationDescriptorName(relation.table, 'edge')
    this.ensureRelationDescriptor(edgeName, relationDescriptorOf(
      edgeName,
      relation.table,
      type,
      [['target', relation.target], ['source', relation.column]],
    ))
    return {
      kind: 'related',
      relation: {
        model: edgeName,
        conditions: [{ kind: 'oneOf', property: 'source', values: [...expanded] }],
        targetProperty: 'target',
      },
      property: resource.id,
    }
  }

  /** 树节点 → 自身 + 全部子孙。逐层 `parent in (frontier)`，与 JVM 的递归口径一致。 */
  private async expandRelationTree(
    type: DbFieldType,
    tree: NonNullable<RuntimeRelationFilter['tree']>,
    roots: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const name = relationDescriptorName(tree.table, 'tree')
    this.ensureRelationDescriptor(name, relationDescriptorOf(
      name,
      tree.table,
      type,
      [['id', tree.id], ['parent', tree.parent]],
    ))
    const result = new Set(roots)
    let frontier = [...roots]
    // `result` 同时承担去重与「脏数据成环」保护：JVM 那边用的也是 Set。
    while (frontier.length > 0) {
      const rows = await this.db.selects<Record<string, unknown>>(name, ['id'])
        .whereIn('parent', frontier)
      const next: string[] = []
      for (const row of rows) {
        const id = String(row.id)
        if (result.has(id)) continue
        result.add(id)
        next.push(id)
      }
      frontier = next
    }
    return result
  }

  /** 关系表描述符与业务资源同住一个 owner：主资源查询前先确保它在登记表里。 */
  private ensureRelationDescriptor(name: string, descriptor: ModelDescriptor): void {
    const previous = this.descriptors.get(name)
    if (previous !== undefined && sameDescriptor(previous, descriptor)) return
    this.descriptors.set(name, descriptor)
    this.republishDescriptors()
  }

  private async ensureTableDescriptor(resource: RuntimeResourceDefinition): Promise<string> {
    const name = descriptorNameOf(resource)
    const descriptor = descriptorOf(resource)
    const previous = this.descriptors.get(resource.code)
    if (previous !== undefined && sameDescriptor(previous, descriptor)) {
      return name
    }
    this.descriptors.set(resource.code, descriptor)
    this.republishDescriptors()
    return name
  }

  /**
   * 登记行被删除后把它留下的描述符摘掉。
   *
   * **同步**（迁移前这里是 `await removeEntities()`）：描述符的摘除只动一张 Map，
   * 所以「登记没了、描述符还在」的窗口不存在。
   */
  /**
   * 登记行被删除后，摘掉它留下的三份缓存：描述符、单条定义、**列表**。
   *
   * ## 为什么必须同时摘列表（实测缺陷）
   *
   * 这里原来只摘前两份，注释写的是「不先 `clearCache()`：它会顺手清掉
   * `resourceListCache`，而 `pushResourceCache()` 的调用方还要按已缓存路径增量更新
   * 那一份」。那句话对 `pushResourceCache()`（**写入**路径）是成立的 —— 但它不是
   * 删除路径的调用方，于是 `resourceListCache` 从来没有被更新过。
   *
   * 实测（`wt_fresh_probe`）：107 张表逐张登记 + 逐张撤销，每一步都回 **200**，库里
   * `runtime_resource` 也确实只剩 15 行；而 `GET /runtime-crud/tables` 仍然报 122 条
   * 「已登记」。症状是最难查的那一类 —— 删成功了、页面还列着它：
   *
   *   - `/resources` 继续把已删的编码发给前端，导航里留着一个点进去 404 的菜单；
   *   - `/tables` 继续把那张表标成 `registered: true` 且 `code` 是已删的编码，
   *     于是用户以为「这张表登记过了」，再也不会去登记它。
   *
   * 之前没被发现，是因为删登记这条路径的用例只断言了描述符（`descriptorOfModelNamed`
   * 变 `undefined`），没断言 `/tables` —— 「删了之后清单还说不存在」这件事只有把整条
   * 闭环跑完才看得见。
   *
   * 增量删（而不是 `clearCache()` 全清）：全清也对，但下一次 `/tables` 要重新拉全表；
   * 而这里**明确知道**删的是哪一个编码，`filter` 一下就是精确的。
   */
  private forgetResource(code: string): void {
    this.descriptors.delete(code)
    this.resourceCache.delete(code)
    if (this.resourceListCache !== undefined) {
      this.resourceListCache = this.resourceListCache.filter((item) => item.code !== code)
    }
    this.republishDescriptors()
  }

  /** runtime_resource 写入提交后立即推送新定义，避免下一次请求再读旧字段。 */
  private pushResourceCache(
    resource: RuntimeResourceDefinition,
    row: Record<string, unknown>,
  ): void {
    if (resource.table !== 'runtime_resource') {
      return
    }
    const definition = row.definition
    if (typeof definition !== 'string') {
      this.clearCache()
      return
    }
    try {
      const next = parseResource(parseJsonText(definition))
      this.resourceCache.set(next.code, next)
      if (this.resourceListCache !== undefined) {
        const replaced = this.resourceListCache.some((item) => item.code === next.code)
        this.resourceListCache = (replaced
          ? this.resourceListCache.map((item) => item.code === next.code ? next : item)
          : [...this.resourceListCache, next]
        ).sort((left, right) => left.code.localeCompare(right.code))
      }
    } catch {
      // 数据已经提交时不能把写请求伪装成失败；清空后让下一次请求重新从库校验。
      this.clearCache()
    }
  }
}

/** 两个快照是否逐条相同（长度不同即不同；顺序由 `order by code` 钉住）。 */
function sameEntries(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

/**
 * 资源编码 → **描述符名**。
 *
 * 直接用资源编码，不加前缀：迁移前有 `RuntimeTable:` 前缀，理由是「与系统域实体
 * 名字刻意分开、避免撞名覆盖」—— 那是 TypeORM 的元数据是**一张平表**、
 * `addEntities()` 按名字合并带来的顾虑。描述符这边分两张表登记
 * （静态 `BUILT_DESCRIPTORS` / 运行期按 owner 的 `OWNED_DESCRIPTORS`），
 * 撞名的处置由 `descriptorOfModelNamed()` 的查找顺序表达（先运行期、后静态），
 * 所以前缀不再承担任何语义，去掉它反而让错误文案里的名字与资源编码对得上。
 */
function descriptorNameOf(resource: RuntimeResourceDefinition): string {
  return resource.code
}

/**
 * 登记 → **描述符**。
 *
 * 三处必须显式给：属性名 → 列名（登记里的 `storage.column` 是人填的，`create_time`
 * 不是从 `createTime` 推的）、表名、主键位。
 *
 * `storage.type` → 描述符类型的对应见 {@link DESCRIPTOR_TYPE_OF}：
 * - `string` → `varchar`
 * - `long` → `bigint`（**写侧比较不 cast、读侧投影 cast**，两件事分别由
 *   `TableFilter` 与 `projectionOfDescriptor()` 承担）
 * - `decimal` → `numeric`（描述符层认、模型层拒 —— 动态表不建模型，所以这条路成立）
 * - `boolean` → `boolean`
 * - `json` → `varchar`（本仓的 JSON 列都是**文本列**，写侧自己 `JSON.stringify`；
 *   声明成 `simple-json` 也走 `prop.str`，两者在 SQL 侧无差别）
 * - `datetime` → `varchar`（理由见文件头第 4 条）
 */
const DESCRIPTOR_TYPE_OF: Readonly<Record<DbFieldType, ModelDescriptor['columns'][string]['type']>> = {
  string: 'varchar',
  long: 'bigint',
  decimal: 'numeric',
  boolean: 'boolean',
  json: 'varchar',
  datetime: 'varchar',
}

/**
 * 两份描述符是不是**同一份语义**（表名 + 每列的类型 / 列名 / 可空位/ 主键位）。
 *
 * 为什么不用引用相等：`descriptorOf()` 每次调用都新建对象，而它的输入（解析后的
 * 登记）在缓存命中时也是重新 `parseResource()` 出来的。所以「编辑器到底改没改列」
 * 只能按结构判。比较的键集合固定（三列加一个 `columns` 表），不是深比较 ——
 * 描述符的形状在类型上就窄到这些。
 *
 * 列序也参与比较（`Object.keys` 的顺序）：INSERT 的列序来自它，而列序不同的两条
 * 语句在迁移对拍里是不同的字节序。
 */
function sameDescriptor(left: ModelDescriptor, right: ModelDescriptor): boolean {
  if (left.name !== right.name || left.tableName !== right.tableName) return false
  const leftProps = Object.keys(left.columns)
  const rightProps = Object.keys(right.columns)
  if (leftProps.length !== rightProps.length) return false
  for (const [index, property] of leftProps.entries()) {
    if (rightProps[index] !== property) return false
    const a = left.columns[property]!
    const b = right.columns[property]!
    if (a.type !== b.type || a.name !== b.name) return false
    // `readAs` 决定投影拼不拼 `cast(… as text)`，也就决定这一列交回文本还是 `Date`。
    // 漏比这一位，编辑器把某列在 `datetime` 与 `string` 之间来回改时不会重新登记描述符 ——
    // 症状是「改回 datetime 之后那列的小数秒又丢了」，而两边的登记看起来一模一样。
    if ((a.readAs ?? undefined) !== (b.readAs ?? undefined)) return false
    if ((a.nullable ?? false) !== (b.nullable ?? false)) return false
    if ((a.primary ?? false) !== (b.primary ?? false)) return false
  }
  return true
}

/** 登记 → 描述符（表名、主键位、租户列、列名全在 {@link RuntimeResourceDefinition} 里）。 */
function descriptorOf(resource: RuntimeResourceDefinition): ModelDescriptor {
  const columns: Record<string, ModelDescriptor['columns'][string]> = {}
  for (const field of resource.fields) {
    const primary = field.prop === resource.id
    columns[field.prop] = {
      type: DESCRIPTOR_TYPE_OF[field.type],
      name: field.column,
      ...(primary ? {} : { nullable: field.nullable }),
      // 时间列一律按**文本**读（`cast(列 as text)`）。登记上说 `storage.type: "datetime"`，
      // 库里可能是 `timestamp` / `date` / `time`，而 `pg` 遇到 `timestamp` 会先解析成
      // 只有毫秒精度的 `Date` —— 库里 `.683802` 到 JS 手里就成了 `.683`。JVM 那条
      // 运行期 CRUD 给的是原文（实测），所以要绕开驱动的解析。完整实测见
      // `tgm-ext` 的 `DescriptorColumn.readAs` 与下面的 {@link dateTimeOf}。
      //
      // **JSON 列同理，但丢的不是精度而是「它是不是字符串」**：`jsonb` 由驱动先
      // `JSON.parse` 一遍，于是库里的 JSON 字符串标量 `"hello"` 到 JS 手里就变成
      // 裸 `hello`，读侧再 `parseJsonText('hello')` 直接抛 `JSON 数据格式非法`
      // → 整页 500（实测 `iot_scada_asset.content = '"hello"'`）。而对象 / 数字 /
      // null 三种标量恰好都能活下来 —— 缺陷只在「字符串标量」这一格现形。
      // 走 `cast(列 as text)` 拿到的是库自己渲染的 JSON 文本，四种形状都由
      // {@link normalizeRowValue} 的 `json` 分支用同一句 `parseJsonText()` 解回来。
      // JVM 同一格给的是 `"hello"`（实测 `wt_imp_jvm`），两边因此一致。
      ...(field.type === 'datetime' || field.type === 'json' ? { readAs: 'text' as const } : {}),
    }
  }
  if (resource.tenantColumn !== undefined) {
    columns[TENANT_PROP] = { type: 'bigint', name: resource.tenantColumn, nullable: true }
  }
  return { name: descriptorNameOf(resource), tableName: resource.table, columns }
}

/** 登记里的关系过滤；没声明就是空 Map（既有资源逐字不变）。 */
function relationFiltersOf(resource: RuntimeResourceDefinition): ReadonlyMap<string, RuntimeRelationFilter> {
  const raw = resource.option.relationFilters
  if (!isJsonObject(raw)) return new Map()
  const result = new Map<string, RuntimeRelationFilter>()
  for (const [key, value] of Object.entries(raw)) {
    if (!isJsonObject(value)) {
      throw platformError('validation', `关系过滤 ${key} 必须是对象`)
    }
    const table = requiredIdentifier(value.table, `关系过滤 ${key} 的表名`)
    const column = requiredIdentifier(value.column, `关系过滤 ${key} 的列名`)
    const target = requiredIdentifier(value.target, `关系过滤 ${key} 的目标列名`)
    const type = value.type === undefined
      ? undefined
      : (isDbFieldType(value.type) ? value.type : undefined)
    if (value.type !== undefined && type === undefined) {
      throw platformError('validation', `关系过滤 ${key} 的类型非法`)
    }
    let tree: RuntimeRelationFilter['tree']
    if (value.tree !== undefined) {
      if (!isJsonObject(value.tree)) {
        throw platformError('validation', `关系过滤 ${key} 的树配置必须是对象`)
      }
      tree = {
        table: requiredIdentifier(value.tree.table, `关系过滤 ${key} 的树表名`),
        id: requiredIdentifier(value.tree.id, `关系过滤 ${key} 的树主键列`),
        parent: requiredIdentifier(value.tree.parent, `关系过滤 ${key} 的树父列`),
      }
    }
    result.set(key, {
      ...(type === undefined ? {} : { type }),
      table,
      column,
      target,
      ...(tree === undefined ? {} : { tree }),
    })
  }
  return result
}

/** 关系表 / 树表的临时描述符名：与业务资源编码同一张表，但不能撞码。 */
function relationDescriptorName(table: string, kind: 'edge' | 'tree'): string {
  return `__relation__${kind}__${table}`
}

/** 按物理列建一份只读描述符；`idProp` 只是描述符的查找键，不会参与写入。 */
function relationDescriptorOf(
  name: string,
  table: string,
  idType: DbFieldType,
  columns: readonly (readonly [prop: string, column: string])[],
): ModelDescriptor {
  const mapped: Record<string, ModelDescriptor['columns'][string]> = {}
  for (const [prop, column] of columns) {
    mapped[prop] = { type: DESCRIPTOR_TYPE_OF[idType], name: column, nullable: true }
  }
  return { name, tableName: table, columns: mapped }
}

/**
 * 关系过滤的查询值：逗号分隔（与 `?ids=a,b` 同形）。
 *
 * 长整型只收十进制字面量：`deptId=abc` 若被当成字符串绑进 `bigint` 比较，
 * PostgreSQL 会回 500（类型转换失败），SQLite 会静默回 0 行 —— 同一请求两种
 * 结果，而用户看到的只是「没有数据」。这里提前 400，文案点名参数。
 */
function relationValuesOf(raw: string, key: string, type: DbFieldType): readonly string[] {
  const values = raw.split(',').map((value) => value.trim()).filter((value) => value.length > 0)
  if (values.length === 0) {
    throw platformError('validation', `关系过滤 ${key} 至少需要一个值`)
  }
  if (type === 'long' && values.some((value) => !/^\d+$/.test(value))) {
    throw platformError('validation', `关系过滤 ${key} 的值必须是整数`)
  }
  return values
}

/**
 * 进投影的属性（`storage.read: false` 的列**不进**）。
 *
 * 迁移前这里还要按方言判 `bigint` 要不要 `CAST`，现在不用了：cast 由
 * `tgm-ext` 的 `projectionOfDescriptor()` 按**描述符的列类型**加，一处判据。
 * 这一位只回答「哪些列进 SELECT」—— 而那是登记的事，不是方言的事。
 *
 * 口令、密钥列必须是这个形状：脱敏（`****`）仍把长度与是否为空泄漏出去，
 * 而「根本不取」是唯一不泄漏的答案。
 */
function projectedPropsOf(resource: RuntimeResourceDefinition): readonly string[] {
  const props = resource.fields.filter((field) => field.read).map((field) => field.prop)
  // 租户列不进响应（协议里从来没有这个键，前端也不该看到别的租户编号）。
  // 但它在描述符里，所以「投影里不列它」就够了 —— 不需要额外过滤条件。
  return props
}

/** 主键 +（有租户列时）访问租户。**写与读回读都用它**，避免两条路径各漏一次租户限定。 */
function criteriaOf(
  resource: RuntimeResourceDefinition,
  context: HttpContext,
  key: unknown,
): Record<string, unknown> {
  return resource.tenantColumn === undefined
    ? { [resource.id]: key }
    : { [resource.id]: key, [TENANT_PROP]: visitTenantOf(context) }
}

/**
 * `menu.parentPath` 的读取与校验。
 *
 * 只认绝对路径（`/infra`、`/ops/monitor`），与前端 `resource-menus.mjs` 的
 * `normalizeParentPath()` 是同一判据。分两档：
 *
 * | 情形 | 读侧（`parseResource`） | 写侧（`validateResourceRegistration`） |
 * | --- | --- | --- |
 * | 合法 `parentPath` | 归一后返回 | 通过 |
 * | 非法 `parentPath` | 返回 `undefined`（按顶层）并继续解析 | **400** |
 * | 只有旧键 `parent`（中文名） | 返回 `undefined`（按顶层） | **400**，提示改写成 `parentPath` |
 *
 * 为什么读侧要宽松：`resourceDefinitions()` 是 `try/catch` 跳过坏登记的 ——
 * 读侧抛错会让一条旧登记**整行消失**（不是掉到顶层，是侧栏里彻底没有），
 * 而迁移还没跑完的那个窗口正是最容易出事的时刻。写侧则必须响亮失败：
 * 一份拼错路径的登记会让页面静默跑到顶层，而管理员以为它归好了组。
 */
function menuParentPathOf(menuValue: Record<string, unknown>): string | undefined {
  const raw = optionalText(menuValue.parentPath)
  if (raw === undefined) return undefined
  return normalizeMenuParentPath(raw) ?? undefined
}

function parseResource(value: unknown): RuntimeResourceDefinition {
  if (!isJsonObject(value)) {
    throw platformError('validation', '资源定义必须是对象')
  }
  const code = requiredIdentifier(value.code, '资源编码')
  const table = requiredIdentifier(value.table, '资源表名')
  const id = value.id === undefined ? 'id' : requiredIdentifier(value.id, '主键字段')
  const tenantColumn = value.tenantColumn === undefined || value.tenantColumn === null
    ? undefined
    : requiredIdentifier(value.tenantColumn, '租户列')
  const permissions = objectOf(value.permissions, '资源权限')
  const option = objectOf(value.option, '资源选项')
  const title = typeof option.title === 'string' && option.title.trim().length > 0
    ? option.title.trim()
    : code
  const menuValue = value.menu === undefined || value.menu === null ? {} : objectOf(value.menu, '资源菜单')
  const menuName = optionalText(menuValue.name)?.trim() || title
  const menuPath = optionalText(menuValue.path)?.trim() || code
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(menuPath)) {
    throw platformError('validation', '资源菜单路径非法')
  }
  const parentPath = menuParentPathOf(menuValue)
  const parent = optionalText(menuValue.parent)?.trim()
  const icon = optionalText(menuValue.icon)?.trim()
  const sortValue = menuValue.sort
  const sort = typeof sortValue === 'number' && Number.isFinite(sortValue) ? sortValue : 0
  const visible = menuValue.visible === undefined ? true : booleanValue(menuValue.visible, true)
  const columns = Array.isArray(option.column) ? option.column : []
  if (columns.length === 0) {
    throw platformError('validation', 'option.column 不能为空')
  }
  const fields = columns.map((column) => parseField(column, id))
  assertUnique(fields.map((field) => field.prop), '字段 prop')
  assertUnique(fields.map((field) => field.column), '字段 column')
  if (fields.some((field) => field.prop === TENANT_PROP)) {
    // 这个属性名是租户列的保留位（见 TENANT_PROP）：撞上之后条件会指向错的列。
    throw platformError('validation', '字段 prop 使用了保留名')
  }
  const idField = fields.find((field) => field.prop === id)
  if (idField === undefined || (idField.type !== 'string' && idField.type !== 'long')) {
    throw platformError('validation', '主键必须是 string 或 long 字段')
  }
  if (tenantColumn !== undefined && fields.some((field) => field.column === tenantColumn)) {
    throw platformError('validation', '租户列不能登记为用户字段')
  }
  return {
    code,
    table,
    id,
    idField,
    ...(tenantColumn === undefined ? {} : { tenantColumn }),
    permissions: {
      read: optionalText(permissions.read) ?? '',
      create: optionalText(permissions.create) ?? '',
      update: optionalText(permissions.update) ?? '',
      delete: optionalText(permissions.delete) ?? '',
    },
    menu: {
      name: menuName,
      path: menuPath,
      ...(parentPath === undefined ? {} : { parentPath }),
      ...(icon ? { icon } : {}),
      sort,
      visible,
    },
    fields,
    option: structuredClone(option),
  }
}

/**
 * 登记表由 RuntimeCrud 自己写时，先校验 definition，避免产生「列表可见但编码找不到」的孤儿行。
 *
 * ## 为什么它还问库（表结构内省）
 *
 * 只校验「`definition` 能被解析」是不够的 —— 那份登记的列名、主键、库生成位都可以
 * 与真实表对不上，而症状要到**第一次查询 / 第一次新建**才以 500 回来。实测三条
 * （`wt_fresh_probe`，见 `registration.ts` 文件头）：
 *
 * | 写错 | 之前 | 现在 |
 * | --- | --- | --- |
 * | 列名拼错 | 登记 200 → `page` 500 | 登记 **400** 并说出哪一列 |
 * | 表名拼错 | 登记 200 → `page` 500 | 表不存在时**放过**（见下） |
 * | identity 列登记 `generate: true` | 登记 200 → `create` 500 | 登记 **400** 并说出改法 |
 *
 * ## 表不存在时为什么**放过**
 *
 * 「先登记、后建表」是本仓真实存在的次序：低代码向导让人先描述一张表、再跑迁移
 * （或反过来，登记随迁移一起进，而迁移的执行次序将来可能变）。把「表不存在」
 * 当错误会把那条路堵死，而它没有数据风险 —— 那条资源在被访问时仍然会以
 * 「表不存在」失败，且**草案端点**会明确报 `table-missing`。
 *
 * ## 只把 `error` 挡下来
 *
 * `warning`（库生成列登记成 `generate`、NOT NULL 有默认值却 `create: false` …）
 * 一律放过：它们能在某些数据下正常工作，登记人可能是有意的。`info` 只作提示。
 *
 * 判据本身在 {@link registrationProblemsOf} —— 与 `/registration/draft` 是**同一份**。
 * 这条很关键：草案说没问题、一存就 500 是最坏的形状。
 */
async function validateResourceRegistration(
  connection: Pick<DbConnection, 'dialect' | 'query' | 'strategy'>,
  resource: RuntimeResourceDefinition,
  selected: readonly { field: RuntimeField; value: unknown }[],
): Promise<void> {
  if (resource.table !== 'runtime_resource') return
  const code = selected.find(({ field }) => field.prop === resource.id)?.value
  const definition = selected.find(({ field }) => field.prop === 'definition')?.value
  if (typeof code !== 'string' || typeof definition !== 'string') {
    throw platformError('validation', '资源登记必须包含编码和定义')
  }
  let parsed: RuntimeResourceDefinition
  let raw: Record<string, unknown>
  try {
    raw = parseJsonText(definition) as Record<string, unknown>
    parsed = parseResource(raw)
    if (parsed.code !== code) {
      throw platformError('validation', '资源定义编码必须与资源编码一致')
    }
  } catch (error) {
    if (isPlatformError(error)) throw error
    throw platformError('validation', '资源定义无效')
  }
  const schema = await tableSchemaOf(connection, parsed.table)
  // 表不存在 ⇒ **只**放过 `table-missing` 那一条（理由见函数头：「先登记、后建表」）。
  // 不能整段 `return`：`registrationProblemsOf()` 里还有一批与表结构无关的判据
  // （`menu.parentPath` 的合法性就是其中之一），整段 return 会让那份拼错的登记
  // 安静地存进去 —— 之后它落到顶层，而没人知道为什么。
  const errors = registrationProblemsOf(raw, schema).filter((problem) =>
    problem.severity === 'error'
    && !(schema.columns.length === 0 && problem.code === 'table-missing'),
  )
  if (errors.length > 0) {
    // 一次报全部：登记表单要能同时高亮所有错处，而不是修一个再提交一次。
    throw platformError('validation', errors.map((problem) => problem.message).join('；'))
  }
}

/**
 * 元数据规则的校验（`option.column[].rules` → zod）。
 *
 * 只验证**提交了的**列（`selected` 里出现过的）：`update` 是 patch 语义，不提交一列
 * 不是「违反必填」。值已经是 `parseWriteValue` 归一后的存储形状（long 是十进制串）。
 *
 * 失败文来自规则自己的 `message`（元数据里配的中文，如「手机号不能为空」）；
 * 没配时 `field-rules.ts` 有中文回退。
 */
function assertFieldRules(
  resource: RuntimeResourceDefinition,
  selected: readonly { field: RuntimeField; value: unknown }[],
  input: Readonly<Record<string, unknown>>,
): void {
  const columns = Array.isArray(resource.option.column) ? resource.option.column : []
  const labels = new Map<string, string>()
  for (const column of columns) {
    if (!isJsonObject(column)) continue
    if (typeof column.prop !== 'string') continue
    if (typeof column.label === 'string' && column.label.length > 0) {
      labels.set(column.prop, column.label)
    }
  }
  const targets: FieldRuleTarget[] = []
  for (const { field } of selected) {
    const column = columns.find((item) => isJsonObject(item) && item.prop === field.prop)
    const rules = isJsonObject(column) && Array.isArray(column.rules)
      ? (column.rules as readonly ColumnRule[]).filter((rule) => isJsonObject(rule) || typeof rule === 'string')
      : []
    if (rules.length === 0) continue
    targets.push({
      prop: field.prop,
      ...(labels.has(field.prop) ? { label: labels.get(field.prop)! } : { label: field.prop }),
      rules,
    })
  }
  if (targets.length === 0) return
  const failure = firstRuleFailureOf(targets, input)
  if (failure !== undefined) {
    throw platformError('validation', failure.message)
  }
}

function parseField(value: unknown, idProp: string): RuntimeField {
  if (!isJsonObject(value)) {
    throw platformError('validation', '资源字段必须是对象')
  }
  const prop = requiredIdentifier(value.prop, '字段 prop')
  // 主键永远可读：它是 `rowKey`，也是删除/编辑的入参。摘掉它前端认不出行，
  // 而「登记人把主键设成不读」没有任何正当场景，所以这里直接钉住而不是报错 ——
  // 报错会让整条资源（含列表）一起失效，代价远大于收益。
  const isId = prop === idProp
  const storage = isJsonObject(value.storage) ? value.storage : {}
  const column = storage.column === undefined
    ? prop
    : requiredIdentifier(storage.column, '字段列名')
  const type = storage.type === undefined
    ? dbFieldTypeOf(typeof value.type === 'string' ? value.type : undefined)
    : storageFieldType(storage.type)
  return {
    prop,
    column,
    type,
    render: typeof value.type === 'string' && value.type.length > 0 ? value.type : undefined,
    nullable: booleanValue(storage.nullable, true),
    create: booleanValue(storage.create, true),
    update: booleanValue(storage.update, true),
    // 主键永远可读（理由见上面的 `isId`）：登记写成 `read: false` 也不算数。
    read: isId || booleanValue(storage.read, true),
    // 缺省 false：既有登记里没有一例声明过它，必须逐字保持「库侧生成」的旧行为。
    // 主键可写时这一位无意义（客户端给值），但不去改写登记值 —— `generatedKeyOf`
    // 会在写入前再看一眼 `create`。
    generate: booleanValue(storage.generate, false),
    // 两位都缺省「不补」：既有 14 条登记一条都没写过它们，行为必须逐字不变。
    initial: storage.default,
    defaultFrom: defaultFromOf(storage.defaultFrom, prop),
  }
}

/**
 * `storage.defaultFrom` 的词表校验。**不认识就 400**，不静默忽略。
 *
 * 静默忽略会让「我明明写了 `defaultFrom: 'now'`，`create_time` 还是 409」变成一个
 * 只能读源码才能解决的问题 —— 而这正是上一轮 `permissions` 留空那次教训的形状。
 */
function defaultFromOf(value: unknown, prop: string): RuntimeField['defaultFrom'] {
  if (value === undefined || value === null) return undefined
  if (value === 'now' || value === 'userId' || value === 'visitTenantId') return value
  throw platformError('validation', `字段 ${prop} 的 storage.defaultFrom 只能是 now / userId / visitTenantId`)
}

function storageFieldType(value: unknown): DbFieldType {
  if (value === 'string' || value === 'long' || value === 'decimal'
    || value === 'boolean' || value === 'json' || value === 'datetime') {
    return value
  }
  throw platformError('validation', '不支持的字段类型')
}

function allowed(
  resource: RuntimeResourceDefinition,
  context: HttpContext,
  operation: keyof RuntimeResourceDefinition['permissions'],
): boolean {
  const principal = requirePrincipal(context)
  const permission = resource.permissions[operation]
  if (permission.length === 0) {
    return false
  }
  return principal.permissions.includes(WILDCARD_PERMISSION)
    || principal.roles.includes(SUPER_ADMIN_ROLE)
    || principal.permissions.includes(permission)
}

function requirePrincipal(context: HttpContext) {
  if (context.principal === undefined || context.principal === null) {
    throw platformError('authentication')
  }
  return context.principal
}

function visitTenantOf(context: HttpContext): string | null {
  return context.visitTenantId ?? null
}

function appendTenant(
  resource: RuntimeResourceDefinition,
  context: HttpContext,
  conditions: TableFilter[],
): void {
  if (resource.tenantColumn === undefined) {
    return
  }
  conditions.push({ kind: 'equals', property: TENANT_PROP, value: visitTenantOf(context) })
}

/**
 * 查询操作符：`prop` 等值，`prop__like` / `prop__gte` / `prop__lte` / `prop__in` 带后缀。
 *
 * 不带后缀时先按完整 key 找字段，所以 `storage.column` 或 `prop` 里自带 `__` 的登记
 * 仍然走等值 —— 后缀只在该 key 不是已登记字段时才解释，不需要给字段名加约束。
 */
const QUERY_OPERATORS = ['like', 'gte', 'lte', 'in'] as const
type QueryOperator = (typeof QUERY_OPERATORS)[number]

/** 解析 `prop` / `prop__op`；未知后缀按「整串就是字段名」处理，由 fieldOf 决定是否合法。 */
function splitFilterKey(resource: RuntimeResourceDefinition, key: string): {
  readonly prop: string
  readonly operator?: QueryOperator
} {
  if (resource.fields.some((field) => field.prop === key)) {
    return { prop: key }
  }
  const index = key.lastIndexOf('__')
  if (index > 0) {
    const suffix = key.slice(index + 2) as QueryOperator
    if ((QUERY_OPERATORS as readonly string[]).includes(suffix)) {
      return { prop: key.slice(0, index), operator: suffix }
    }
  }
  return { prop: key }
}

/**
 * 把一个查询参数折成一条 {@link TableFilter}。
 *
 * ## 与迁移前的差别：不再是「拼一段 SQL」，而是「说出一条判据」
 *
 * 迁移前这里把条件拼成 `t.col ILIKE :p0 ESCAPE '\'` 这样的片段，再由 TypeORM 的
 * `where()` 拼进语句。现在产出的是结构化的判据（属性名 + 值与判据种类），
 * 由 `tgm-ext` 的 `renderTableFilters()` 渲染 —— 于是「`cast(列 as text)` 要不要加」
 * 「`ILIKE` 还是 `LIKE`」「转义符写在哪」三件事都只有一处判据。
 *
 * ## 逐条口径一条没动
 *
 * - `like` 只对文本与时间列开放：给长整型做模糊匹配要先把列转成文本，既走不了索引，
 *   也会让 `10` 命中 `100`；
 * - `gte` / `lte` 对 `json` / `boolean` **显式拒绝**（Avue 的日期区间与数值区间）；
 * - `in` 的空集合由调用方在解析后拒绝（`parts.length === 0`），不是「命中 0 行」——
 *   两者在协议上不同：前者是**请求写错了**；
 * - 用户输入里的 `%` / `_` 由 `renderTableFilters()` 转义（`escapeLikeValue()`），
 *   否则搜 `50%` 会命中全表。
 */
function appendFilter(
  resource: RuntimeResourceDefinition,
  conditions: TableFilter[],
  key: string,
  raw: string,
): void {
  const { prop, operator } = splitFilterKey(resource, key)
  const field = fieldOf(resource, prop, '未登记查询字段')
  if (operator === undefined) {
    conditions.push({ kind: 'equals', property: field.prop, value: parseQueryValue(field, raw) })
    return
  }
  /**
   * **不可读的列只能等值匹配。**
   *
   * `storage.read: false` 的语义是「能写不能读」（口令、SMTP 密钥）。值不回显还不足以
   * 守住它：`__like` / `__gte` / `__lte` 是**可逐字符二分**的探针 ——
   * `?password__like=hu` 命中就是「前缀是 hu」，`__gte` 按字典序再切一刀，
   * 一列口令几十次请求就能猜出来，而 `read: false` 在回包里连键都不出现，运维看不出
   * 有人在试。`__in` 是批量等值（它不泄漏「别人那行的值」，只确认「这个值在不在」），
   * 与单值等值同一档，放行。
   *
   * 迁移前的 JVM 对四个后缀一律 `400 未登记查询字段`，所以这里的口径**不窄于**它：
   * 等值在两侧都成立，后缀是 TS 的扩展，扩展不该顺手把不可读列打开。
   */
  if (!field.read && operator !== 'in') {
    throw platformError('validation', `${prop} 不可读，只支持等值过滤`)
  }
  if (operator === 'like') {
    if (field.type !== 'string' && field.type !== 'datetime') {
      throw platformError('validation', `${prop} 不支持模糊查询`)
    }
    // 两个方言的 `LIKE` 大小写行为不同：PostgreSQL 区分、SQLite 对 ASCII 不区分。
    // 同一份资源登记要给出同样的结果，所以 PostgreSQL 用 `ILIKE` —— 这个分支
    // 在 `tgm-ext` 的 `renderTableFilters()` 里按连接的方言选，本文件一个字面量方言名不出现。
    // `datetime` 列要先 cast（文件头第 6 条）：PostgreSQL 上 `timestamp ~~* text` 直接报错。
    conditions.push({ kind: 'contains', property: field.prop, value: raw })
    return
  }
  if (operator === 'in') {
    const parts = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (parts.length === 0) {
      throw platformError('validation', `${prop} 的 in 查询至少需要一个值`)
    }
    conditions.push({
      kind: 'oneOf',
      property: field.prop,
      values: parts.map((part) => parseQueryValue(field, part)),
    })
    return
  }
  if (field.type === 'json' || field.type === 'boolean') {
    throw platformError('validation', `${prop} 不支持范围查询`)
  }
  conditions.push({
    kind: operator === 'gte' ? 'gte' : 'lte',
    property: field.prop,
    value: parseQueryValue(field, raw),
  })
}

function writableFields(
  resource: RuntimeResourceDefinition,
  input: Readonly<Record<string, unknown>>,
  create: boolean,
): RuntimeField[] {
  return Object.keys(input).filter((prop) => !prop.startsWith('$')).map((prop) => {
    const field = fieldOf(resource, prop, '未登记写入字段')
    if ((create && field.create) || (!create && (field.update || prop === resource.id))) {
      return field
    }
    return undefined
  }).filter((field): field is RuntimeField => field !== undefined)
}

function fieldOf(
  resource: RuntimeResourceDefinition,
  prop: string,
  missingMessage: string,
): RuntimeField {
  const field = resource.fields.find((candidate) => candidate.prop === prop)
  if (field === undefined) {
    throw platformError('validation', missingMessage)
  }
  return field
}

function parseWriteValue(field: RuntimeField, value: unknown): unknown {
  if (value === undefined || value === null) {
    if (!field.nullable) {
      throw platformError('validation', `${field.prop} 不可为空`)
    }
    return null
  }
  switch (field.type) {
    case 'long': {
      const long = canonicalLong(value)
      if (long === null) {
        throw platformError('validation', `${field.prop} 必须是整数`)
      }
      return long
    }
    case 'decimal': {
      const decimal = canonicalDecimal(value)
      if (decimal === null) {
        throw platformError('validation', `${field.prop} 必须是数字`)
      }
      return decimal
    }
    case 'boolean': {
      /**
       * **两种形态都收**：原生 `true` / `false`，以及 JSON 字符串 `"true"` / `"false"`。
       *
       * ## 为什么不是「照抄 JVM 只收字符串」
       *
       * JVM 的 `JdbcRuntimeCrud.value()` 对**所有**列值调 `stringValue()`，所以
       * `flag: true` 在它那边直接 500：
       *
       * ```
       * 'BooleanNode' method `stringValue()` cannot convert value true to `java.lang.String`
       * ```
       *
       * 那是它把「绑定参数」这件事写成了「所有值都是字符串」的实现缺陷，不是契约。
       * 而浏览器永远不会发字符串形态：`avue-crud` 的 `switch` 组件交的是原生布尔值
       * （`el-switch` 的 `v-model` 就是 boolean）——照抄的话，**任何登记成 `switch` 的列
       * 在页面上都写不进去**，两端各错一半。
       *
       * ## 为什么不是「只收原生」
       *
       * 反过来也不行：脚本与外部集成方会按「表单值都是字符串」这个直觉发 `"true"`
       * （Avue 的 `input` 列确实全是字符串），而这条路径在 JVM 上是通的。只收原生
       * 会让「从 JVM 迁过来的调用方」全断。
       *
       * 所以两条路都收，且**只认这四个字面量**：`"1"` / `"yes"` / `"TRUE"` 一律 400 ——
       * 那三个在 JVM 上也是 400（`Boolean.parseBoolean` 对它们回 false 而不是报错，
       * 但 JVM 走的是 JSON 反序列化器，它对非 `true`/`false` 直接抛）。
       */
      if (typeof value === 'boolean') {
        return value
      }
      if (value === 'true') {
        return true
      }
      if (value === 'false') {
        return false
      }
      throw platformError('validation', `${field.prop} 必须是布尔值`)
    }
    case 'json':
      // **有指令键才剥离**：`stripJsonDirectives` 会重建容器，而 `jsonb` 列的 19 位
      // 整数原文记在 `WeakMap<父容器, 槽位>`（`stringifyJsonPreservingIntegers`）里 ——
      // 重建后的容器不在表里，无 `$index` 的普通提交就会把 `…009` 写成 `…000`。
      // 请求体是 `receiveObjectBody` → `parseJsonPreservingIntegers` 解出来的，
      // 所以这一支的树**本来**带旁表；只要别把它换掉就够。
      return stringifyJsonPreservingIntegers(
        hasJsonDirectives(value) ? stripJsonDirectives(value) : value,
      )
    case 'string':
    case 'datetime':
      if (typeof value !== 'string') {
        throw platformError('validation', `${field.prop} 必须是字符串`)
      }
      return value
  }
}

function parseQueryValue(field: RuntimeField, value: string): unknown {
  switch (field.type) {
    case 'long': {
      const long = canonicalLong(value)
      if (long === null) {
        throw platformError('validation', `${field.prop} 必须是整数`)
      }
      return long
    }
    case 'decimal':
      if (canonicalDecimal(value) === null) {
        throw platformError('validation', `${field.prop} 必须是数字`)
      }
      return canonicalDecimal(value)
    case 'boolean':
      if (value !== 'true' && value !== 'false') {
        throw platformError('validation', `${field.prop} 必须是布尔值`)
      }
      return value === 'true'
    case 'json':
      try {
        return JSON.stringify(parseJsonText(value))
      } catch {
        throw platformError('validation', `${field.prop} 必须是合法 JSON`)
      }
    case 'string':
    case 'datetime':
      return value
  }
}

/**
 * 原始行（键是属性名）→ 协议行。
 *
 * 每种列类型在两种方言上的形状都不同，出口在这里统一（见文件头「逐条实测」）：
 *
 * | 列类型 | sql.js | PostgreSQL | 出口 |
 * | --- | --- | --- | --- |
 * | `long` | `cast` 后的文本 | 文本 | 十进制原文 |
 * | `decimal` | JS number | 文本 | 十进制原文 |
 * | `boolean` | `0` / `1` | `true` / `false` | 布尔 |
 * | `json` | 文本 | 文本 | 解析后的值 |
 * | `datetime` | 原文文本 | `Date` | `yyyy-MM-dd HH:mm:ss` / `yyyy-MM-dd` / `HH:mm:ss` |
 */
function normalizeRow(
  resource: RuntimeResourceDefinition,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const field of resource.fields) {
    // 不可读列连**键**都不出现：写成 `{ password: null }` 仍然是「这个字段存在」的信号，
    // 前端 `'password' in row` 会为真。投影已经摘掉它，这里再摘一次键，
    // 两条出口（`projectedPropsOf` / `normalizeRow`）任一条被改坏都还剩下另一条。
    if (!field.read) continue
    result[field.prop] = normalizeRowValue(field, row[field.prop])
  }
  return result
}

/**
 * JSON 列的**读侧**解析：保真（19 位整数原文）+ 与 `parseJsonText()` 同一条失败口径。
 *
 * 为什么不直接换来 `parseJsonText` 的实现：`json-kit` 声明「零运行时依赖」，而
 * 保真解析的旁表在 `@zjarlin/platform-wire/backend`（线协议层）。把依赖倒过来会
 * 让浏览器那一半也拖上整个平台层。所以这里只复刻**错误文案**这一处（一行），
 * 解析本身用保真版本。
 */
function jsonOfColumn(text: string): unknown {
  try {
    return parseJsonPreservingNumbers(text)
  } catch (error) {
    throw new Error('JSON 数据格式非法', { cause: error })
  }
}

function normalizeRowValue(field: RuntimeField, value: unknown): unknown {
  if (value === null || value === undefined) {
    return null
  }
  switch (field.type) {
    case 'long':
      return longText(value)
    case 'boolean':
      return typeof value === 'boolean' ? value : Number(value) !== 0
    case 'json':
      // 描述符给 JSON 列挂了 `readAs: 'text'`（见 `descriptorOf`），投影拼
      // `cast(列 as text)` —— 交回来的是**库渲染的原文**。用保真解析：19 位整数
      // 在 `JSON.parse` 那一刻会被舍成附近另一个数，而 JVM 的 `Object` 通道给原文。
      //
      // 坏 JSON 的错误形状与 `parseJsonText()` **逐字相同**（`JSON 数据格式非法`，
      // 带 `cause`）：那一层不能换成保真解析（`json-kit` 是零依赖包，而旁表在
      // `platform-http` 里），所以在这里复刻它的失败口径，而不是让它变成 500 的
      // `SyntaxError`。两种方言、两条读路径因此仍然给同一句话。
      return typeof value === 'string' ? jsonOfColumn(value) : value
    case 'decimal':
      return decimalText(value)
    case 'datetime':
      // `render` 决定文本长度：`date` 只到日、`time` 只到时，其余到秒。
      // 一律按 datetime 格式化会让 DATE 列在 PostgreSQL 上多出 ` 00:00:00`。
      return field.render === 'date'
        ? dateOf(value)
        : field.render === 'time'
          ? timeOf(value)
          : dateTimeOf(value)
    case 'string':
      return value
  }
}

/**
 * bigint 在 PostgreSQL 是字符串、sql.js 里经 `cast(... as text)` 也是字符串。
 * 读回值必须和写入值同口径规范化：不归一的话，`'0000000000000000001'`
 * 这类驱动原文会原样回给前端，而同一个字段写进去时是 `'1'` —— 前端拿到两种写法。
 */
function longText(value: unknown): string {
  const long = canonicalLong(value)
  if (long !== null) {
    return long
  }
  if (typeof value === 'number') {
    throw platformError('validation', '数据库返回了已失真的整数')
  }
  if (typeof value !== 'string') {
    throw platformError('validation', '数据库返回的整数类型非法')
  }
  throw platformError('validation', '数据库返回了非法整数')
}

/** numeric 在 PostgreSQL 是字符串、sql.js 是 number；统一成十进制原文，避免同资源随方言漂移。 */
function decimalText(value: unknown): string {
  const decimal = canonicalDecimal(value)
  if (decimal !== null) {
    return decimal
  }
  if (typeof value === 'number') {
    throw platformError('validation', '数据库返回了非有限小数')
  }
  if (typeof value !== 'string') {
    throw platformError('validation', '数据库返回的小数类型非法')
  }
  throw platformError('validation', '数据库返回了非法小数')
}

/**
 * `timestamp` → `yyyy-MM-dd HH:mm:ss[.fraction]` —— **小数秒原样保留**。
 *
 * 这一条与静态 CRUD 的 `date-kit` 口径**不同**，是 182 上逐值实测的：
 *
 * | 库内值 | 运行期 CRUD（JVM） |
 * | --- | --- |
 * | `2026-01-02 03:04:05` | `"2026-01-02 03:04:05.0"` |
 * | `2026-01-02 03:04:05.1` | `"2026-01-02 03:04:05.1"` |
 * | `2026-01-02 03:04:05.123` | `"2026-01-02 03:04:05.123"` |
 * | `2026-01-02 03:04:05.123456` | `"2026-01-02 03:04:05.123456"` |
 * | `2026-01-02 03:04:05.123456789` | `"2026-01-02 03:04:05.123457"`（PG 自己先舍到 6 位） |
 *
 * 也就是 Java `LocalDateTime.toString()` 的形状：**没有小数秒补 `.0`，有就照出**。
 * 登记里 `createTime` 的 `format: "YYYY-MM-DD HH:mm:ss"` **不参与** —— JVM 那条
 * 运行期 CRUD 读侧是 `select *` 后逐列按存储类型映射，不走 Avue 的格式化器。
 *
 * 为什么不能复用 `dateTimeTextOf()`：它按 `system-api` 的静态 CRUD 契约截到秒，
 * 而运行期表是低代码表，列值由用户自己建、自己写，截秒会把 JVM 已经给出的
 * 精度信息丢掉 —— 「两套表两套精度」不是这里要统一的东西。
 *
 * 仍用**本地** getter 而不是 `toISOString()`：后者在东八区会把 `2026-01-02 00:00`
 * 退成前一天（`+08:00` 的零点 = 前一日 `16:00Z`）。
 *
 * ## 那三位小数是怎么保住的（实测链路）
 *
 * `pg` 把 `timestamp` 解析成 JS `Date`，而 `Date` 只有**毫秒**精度：库里的
 * `2026-11-30 11:44:29.683802` 到 JS 手里是 `2026-11-30T03:44:29.683Z`，第 4~6 位
 * 已经变 0，任何后置格式化都补不回来。所以这一列**不让驱动解析**：描述符上挂
 * `readAs: 'text'`，投影拼 `cast(<列> as text)`，`pg` 于是交回
 * `2026-11-30 11:44:29.683802` 原文（实测同一行的两条语句对照见 `tgm-ext` 的
 * `DescriptorColumn.readAs`）。`Date` 分支只剩兜底作用。
 */
function dateTimeOf(value: unknown): string {
  if (value === null || value === undefined) return ''
  /**
   * 主路径是**文本**（`DescriptorColumn.readAs: 'text'` 让投影拼
   * `cast(<列> as text)`），这里是「库方言自己交文本」的那一支：
   *
   * | 输入 | 出口 | 依据 |
   * | --- | --- | --- |
   * | `2026-01-02 03:04:05` | `2026-01-02 03:04:05.0` | JVM 补 `.0`（实测） |
   * | `2026-01-02 03:04:05.1` | 原样 | 小数秒照出 |
   * | `2026-01-02 03:04:05.100000` | `2026-01-02 03:04:05.1` | **尾随零剥掉**（同 Java `Timestamp.toString()`） |
   * | `2026-01-02 03:04:05.000` | `2026-01-02 03:04:05.0` | 全零的小数秒等价于「没有小数秒」 |
   * | `2026-01-02T03:04:05` | `2026-01-02 03:04:05.0` | ISO 的 `T` 归一成空格 |
   * | 认不出的形状 | 原样（只换 `T`） | 不静默改写（同 `date-kit` 的理由） |
   */
  const text = (value instanceof Date ? wallClockOf(value) : String(value)).replace('T', ' ')
  /**
   * `timestamp with time zone` 的文本**带偏移**，且那个偏移是 **PostgreSQL 会话时区**，
   * 不是这一列的值 —— 同一行数据换一个会话（`set time zone 'UTC'`）就换一个字符串。
   *
   * JVM 上这一格走的是 `Instant` → `Timestamp.toString()` 的形状：先归到**同一个瞬间**
   * 再按 JVM 进程时区渲染，而进程时区是 `UTC`（容器 `date` 给 `UTC`）。实测同一行
   * （`wt_imp_jvm` 的 `iot_rule_version.published_at`，库里 `…04:55:50.347862+08`）：
   *
   * | 侧 | 出口 |
   * | --- | --- |
   * | JVM | `2026-12-01 20:55:50.347862`（UTC，**无偏移**） |
   * | TS（修前） | `2026-12-02 04:55:50.347862+08`（PG 会话时区，带偏移） |
   *
   * 于是这里只做一件事：**带偏移就归到 UTC 并去掉偏移**。判据不是「照抄 JVM 的时区」，
   * 而是「文本形状不能取决于服务端配置」—— 换台 PG（`TimeZone=UTC`）时 TS 的修前行为
   * 会自己变成对的，那说明它本来就没有判据。
   *
   * 无偏移的形状（`timestamp` / `date` / `time`）走下面原来的分支，一字不动：
   * 它们的文本就是值本身，没有「会话时区」这一层。
   */
  const zoned = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d+)?([+-])(\d{2}):?(\d{2})?$/.exec(text)
  if (zoned !== null) {
    return utcTextOf(zoned[1]!, zoned[2]!, zoned[3] ?? '', zoned[4]!, zoned[5]!, zoned[6] ?? '00')
  }
  const matched = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d+)?$/.exec(text)
  if (matched === null) return text
  /**
   * 尾随零必须**在这一层**剥，不能指望驱动。
   *
   * 两种方言对「小数秒的尾随零」各有各的处置：PostgreSQL 的 `::text` 自己就剥
   * （存 `.100000` 交 `.1`），而 sql.js 把它当普通文本**原样**交回 `.100000`。
   * 不归一的话，同一个值在嵌入式部署与 PG 部署上会给出两个 JSON —— 而它们本该
   * 是同一份数据。归到**Java `Timestamp.toString()` 的形状**（剥尾零），因为这个
   * 端点的对拍基准就是 JVM（实测 `.100000` → `.1`）。
   *
   * `matched[3]` 缺席 = 库里这一格没有小数秒（`timestamp` 的 `typmod` 允许）→ 补 `.0`；
   * 剥完只剩 `'.'` 的（`.000`）同理 —— 两种写法都是「没有小数秒」。
   */
  const fraction = (matched[3] ?? '').replace(/0+$/, '')
  return `${matched[1]} ${matched[2]}${fraction.length > 1 ? fraction : '.0'}`
}

/**
 * 带偏移的时间文本 → **UTC 的无偏移文本**（`timestamp with time zone` 那一支）。
 *
 * 手写而不是 `new Date(<文本>)`：`Date` 只有毫秒精度，`…50.347862+08` 过一趟就变成
 * `…50.347Z`，第 4~6 位直接没了 —— 与这一列当初绕开驱动解析的理由是同一件事
 * （见 {@link dateTimeOf} 的文件头）。所以这里**只用整数运算**搬移分钟数。
 *
 * | 输入 | 输出 |
 * | --- | --- |
 * | `2026-12-02 04:55:50.347862+08` | `2026-12-01 20:55:50.347862` |
 * | `2026-12-01 20:55:50.347862+00` | 原样（`+00` 就是 UTC） |
 * | `2026-12-02 04:55:50+0530` | `2026-12-01 23:25:50.0` |
 *
 * 小数秒沿用 {@link dateTimeOf} 的口径（剥尾零、没有就补 `.0`）。
 */
function utcTextOf(
  dateText: string,
  timeText: string,
  fraction: string,
  sign: string,
  offsetHoursText: string,
  offsetMinutesText: string,
): string {
  // 符号与小时**必须分开捕获**：把 `[+-]\\d{2}` 整段当符号会静默丢掉小时数
  // （实测症状：`+0530` 只搬了 30 分钟、`+08` 一分钟都没搬 —— 而两条都「看起来跑了」）。
  const magnitude = Number(offsetHoursText) * 60 + Number(offsetMinutesText)
  const offset = magnitude * (sign === '-' ? -1 : 1)
  const [year, month, day] = dateText.split('-').map(Number)
  const [hour, minute, second] = timeText.split(':').map(Number)
  // `Date.UTC` 只用来做日历运算（月末/年末回卷），值本身仍是整数毫秒 ——
  // 精度损失发生在「小数秒」那一段，而它自始至终是字符串，没进过这一步。
  const shifted = new Date(
    Date.UTC(year!, month! - 1, day!, hour!, minute! - offset, second!),
  )
  const trimmed = fraction.replace(/0+$/, '')
  const kept = trimmed.length > 1 ? trimmed : '.0'
  return `${shifted.getUTCFullYear()}-${padded(shifted.getUTCMonth() + 1)}-${padded(shifted.getUTCDate())}`
    + ` ${padded(shifted.getUTCHours())}:${padded(shifted.getUTCMinutes())}:${padded(shifted.getUTCSeconds())}${kept}`
}

/**
 * `Date` → 本地墙钟 `yyyy-MM-dd HH:mm:ss`（**不带**小数秒）。
 *
 * 只有兜底路径会走到（正常路径的 timestamp 列已被投影成文本，见
 * {@link dateTimeOf}）。仍按本地 getter 取：`toISOString()` 在东八区会把
 * `2026-01-02 00:00` 退成前一天。
 */
function wallClockOf(value: Date): string {
  if (Number.isNaN(value.getTime())) return ''
  return `${value.getFullYear()}-${padded(value.getMonth() + 1)}-${padded(value.getDate())}`
    + ` ${padded(value.getHours())}:${padded(value.getMinutes())}:${padded(value.getSeconds())}`
    + (value.getMilliseconds() === 0 ? '' : `.${padded(value.getMilliseconds(), 3)}`)
}

/** 两位（或指定位数）左补零。`date-kit` 的那个同名函数是模块私有的，没导出。 */
function padded(part: number, width = 2): string {
  return String(part).padStart(width, '0')
}

/** `date` → `yyyy-MM-dd`；理由同 {@link dateTimeOf}（不能用 `toISOString()`）。 */
function dateOf(value: unknown): string {
  return dateText(value) ?? ''
}

/** `time` → `HH:mm:ss`。PostgreSQL 把它解析成 `1970-01-01` 那天的 `Date`。 */
function timeOf(value: unknown): string {
  return timeText(value) ?? ''
}

function requiredIdentifier(value: unknown, label: string): string {
  if (!isDbIdentifier(value)) {
    throw platformError('validation', `${label}非法`)
  }
  return value
}

function parsePageNumber(
  query: Readonly<Record<string, string>>,
  name: string,
  fallback: number,
): number {
  const raw = query[name]
  if (raw === undefined) {
    return fallback
  }
  if (!/^[+-]?\d+$/.test(raw)) {
    throw platformError('validation', `${name} 非法`)
  }
  const number = Number(raw)
  if (!Number.isSafeInteger(number) || number < -2_147_483_648 || number > 2_147_483_647) {
    throw platformError('validation', `${name} 非法`)
  }
  return number
}

function assertUnique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) {
    throw platformError('validation', `${label} 重复`)
  }
}

// 以下三个是资源定义校验，不是通用 JSON 能力：报错文案带资源字段名、默认值按登记语义取，
// 因此留在本文件。通用 JSON 能力（解析、判形、剥离 $ 指令键）一律用 @zjarlin/json-kit。
function objectOf(value: unknown, label: string): Record<string, unknown> {
  if (!isJsonObject(value)) {
    throw platformError('validation', `${label}必须是对象`)
  }
  return value
}

/**
 * 可空文本，trim 后判空：`null` / 非字符串 / 空串 / 纯空白 → `undefined`（键缺失）。
 *
 * 判据在 `@zjarlin/scalar-kit` 的 `trimmedOrNull`（Kotlin `optionalTrim()?.let`），
 * 这里只补一层「不是字符串也当没给」—— 低代码请求体的类型是 `unknown`。
 */
function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' ? (trimmedOrNull(value) ?? undefined) : undefined
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** 递归剥离登记侧 storage，避免子表列把内部写入策略带回浏览器。 */
function stripStorage(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      stripStorage(item)
    }
    return
  }
  if (!isJsonObject(value)) {
    return
  }
  delete value.storage
  for (const item of Object.values(value)) {
    stripStorage(item)
  }
}

/**
 * 把列（含子表列、分组列）的 `type` 从存储词表收敛成 Avue 说的渲染词表。
 *
 * 顶层列能从已解析的 `fields` 拿到 `storage.type`；子表列与 `group[].column` 没有解析结果，
 * 此时登记值只要本身就是存储词表里的词，就按它自己反推（`"type":"string"` 的列本来也只想
 * 表达字符串）。
 *
 * 三处都要走：Avue 的 `validateOption()` 除 `option.column` 之外还会遍历
 * `option.group[].column` 与列的 `children.column`，漏掉哪一处，哪一处就照样逐列告警。
 */
function normalizeColumnTypes(
  columns: readonly unknown[],
  fields: readonly RuntimeField[],
): void {
  for (const item of columns) {
    if (!isJsonObject(item)) continue
    const field = fields.find((candidate) => candidate.prop === item.prop)
    const inferred = field === undefined
      ? isDbFieldType(item.type) ? item.type : undefined
      : field.type
    if (inferred !== undefined) {
      item.type = avueRenderTypeOf(item.type ?? inferred, inferred)
    }
    const children = isJsonObject(item.children) ? item.children.column : undefined
    if (Array.isArray(children)) normalizeColumnTypes(children, fields)
  }
}

/**
 * 把 long 列的字典值 / 默认值收敛成字符串，位置在 `metadata()` 出口。
 *
 * 为什么不放在前端：出口的 `stripStorage()` 会把 `storage` 整棵删掉，浏览器拿不到
 * `storage.type`，无从判断哪列是 long；登记原文里 `dicData[].value: 1` 数字与页面
 * 读回的 `'1'` 字符串，`findNode()` 的 `===` 判据必然落空。
 *
 * 只动 `dicData` 与 `value` 两个渲染字段；`storage` / `rules` / `format` 原样保留。
 * 子表列（`children.column`）和 `group[].column` 里同名属性也走同一份 long 属性集。
 */
function normalizeLongDictionaryValues(
  columns: readonly unknown[],
  longProps: ReadonlySet<string>,
): void {
  for (const item of columns) {
    if (!isJsonObject(item)) continue
    if (longProps.has(String(item.prop))) {
      if (typeof item.value === 'number' && Number.isFinite(item.value)) {
        item.value = String(item.value)
      }
      if (Array.isArray(item.dicData)) {
        item.dicData = item.dicData.map((entry) =>
          isJsonObject(entry) && typeof entry.value === 'number' && Number.isFinite(entry.value)
            ? { ...entry, value: String(entry.value) }
            : entry)
      }
    }
    // Avue 的 `children` 两种写法都在用：直接数组（`EXAMPLE_RESOURCE`）与 `{column:[]}`。
    const children = isJsonObject(item.children)
      ? item.children.column
      : Array.isArray(item.children) ? item.children : undefined
    if (Array.isArray(children)) normalizeLongDictionaryValues(children, longProps)
  }
}

/** 有读权限时返回完整写入结果，否则只回传主键，避免写权限扩大读取边界。 */
function writtenResult(
  resource: RuntimeResourceDefinition,
  context: HttpContext,
  row: Record<string, unknown>,
): unknown {
  if (allowed(resource, context, 'read')) {
    return row
  }
  return { [resource.id]: row[resource.id] }
}

function databaseError(error: unknown): unknown {
  if (isPlatformError(error)) {
    return error
  }
  /**
   * 判据来自 `tgm-ext` 的 `classifyDbWriteFailureOf()`，**不是** `platform-db` 那份。
   *
   * 理由（实测，`tgm-ext/.probe/err-classify.ts`）：一次事务内的唯一冲突在 PostgreSQL 上
   * 会被 `db.transaction()` 翻译成 `DatabaseConflictError`（`code` 是 `undefined`、
   * `cause.code` 是 `'23505'`），而 `platform-db` 的 `classifyDbWriteFailure()` 不读
   * `cause` → 判成 `rejected` → 500。运行期 CRUD 的 `create` / `update` **全在事务里**，
   * 所以换成那份判据之后「重复主键」会从 409 变成 500。
   *
   * `reference`（违反外键）单独判：它也是「调用方的输入问题」，与唯一冲突同一档。
   */
  const failure = classifyDbWriteFailureOf(error)
  if (failure === 'conflict' || failure === 'reference') {
    return platformError('conflict', '数据约束冲突')
  }
  /**
   * 第三档：库**拒绝了这次输入**（不是冲突，也不是服务端坏了）。
   *
   * JVM 的分档只有两句（反编译 `JdbcRuntimeCrud.transaction`）：`SQLState` 以 `23`
   * 开头 → 409「数据约束冲突」，**其余 `SQLException`** → 400「数据库拒绝该操作」，
   * 非 SQL 异常 → 500。TS 迁移时只收了 `23` 那一支，于是文本超长（`22001`）、
   * 时间格式不对（`22007`）、登记指向不存在的表（`42P01`）全落成 500 ——
   * 实测两端各打一次，见 `tgm-ext` 的 `isDbRejectionOf()` 里那张表。
   *
   * 文案逐字沿用 JVM 的「数据库拒绝该操作」：它会出现在提示条里，运维与用户
   * 拿它当「是哪一类错」的判据，跨实现对得上才有用。
   */
  if (isDbRejectionOf(error)) {
    return platformError('validation', '数据库拒绝该操作')
  }
  return error instanceof Error ? error : new Error('数据库操作失败', { cause: error })
}
