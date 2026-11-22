/**
 * `runtime_resource` 登记表驱动的运行期 CRUD。
 *
 * ## 这一层为什么用「运行期实体」而不是手写 SQL
 *
 * 资源定义里只有**字符串**表名、列名与类型（低代码编辑器里人可以直接改），没有静态实体。
 * 上一版因此退回手写 SQL，代价是三件事各自要维护两份：标识符引号、占位符风格
 * （`?` / `$n`）、`CAST` 策略。现在按定义在运行期构造 `EntitySchema`，把这三件事交回 ORM：
 *
 * | 关注点 | 上一版（手写 SQL） | 现在 |
 * | --- | --- | --- |
 * | 标识符引号 | 自己 `"${value}"` 拼 | `EntitySchema.columns[].name`，ORM 负责引号 |
 * | 占位符 | `sqlForDialect()` 把 `?` 转 `$n` | 具名参数 `:p0`，两个方言同一份写法 |
 * | 分页 / 计数 / 排序 | 手拼 `LIMIT ? OFFSET ?` 与 `COUNT(*)` | `.limit()` / `.offset()` / `addOrderBy()` |
 * | 参数错位 | 靠 `values` 数组顺序 | 具名参数，漏传会报「缺少参数」而不是错位 |
 *
 * ## 逐条实测（2026-11-22，`okm252`；Bun 1.4.2 + typeorm 0.3.31 + sql.js 1.16 + pg 15.19）
 *
 * 1. **`RETURNING` 在 sql.js 上不能用**：`InsertQueryBuilder.returning()` 抛
 *    `OUTPUT or RETURNING clause only supported by PostgreSQL, MariaDB, Microsoft SqlServer or Google Spanner`。
 *    底层 SQLite 支持 `RETURNING`（直连 `INSERT … RETURNING id` 能过），是 ORM 按驱动类型拦掉的。
 *    所以写入统一改成「先写、再按主键回读」：多一次 `SELECT`，但两个方言**同一条路径**。
 *    唯一例外的「主键由数据库生成」那条路见 {@link insertRow}。
 * 2. **每列必须显式写 `name`**：不写时 ORM 用 `namingStrategy.columnName(prop)`，
 *    而登记里的列名是人填的（`create_time`），不是从属性名推的。漏写 `name` 的症状是
 *    `table x has no column named tenantId` —— 元数据构建期不校验列是否存在，只在真库上炸。
 * 3. **主键不能声明 `generated: true`**：实测 `insert({ id: 77 })` 在 sql.js 上保留 77，
 *    在 PostgreSQL 上**把 77 整列丢掉**、改用序列值（回填 `identifiers` 是 2）。
 *    资源登记允许显式主键（`iot_simulator.id` 由应用赋值），所以主键按普通列声明。
 * 4. **`bigint` 在 sql.js 上必须 `CAST(… AS TEXT)`**：驱动把 `bigint` 列 parse 成 JS
 *    `number`（实测 `9223372036854775807` 读回 `9223372036854776000`），精度在驱动层
 *    就没了，事后 `String()` 补救不回来。PostgreSQL 侧本来就交文本。
 * 5. **`numeric` 不要 CAST**：sql.js 上 `CAST(amount AS TEXT)` 交
 *    `'1.2345678901234567e+19'`（先失精度再科学计数），比裸列的 `1.23`（JS number）更糟。
 *    这一列在 sql.js 上本来只有 double 精度，两种取法等价，取更短的那条。
 * 6. **`datetime` 列声明成 `varchar`**：声明成 `timestamp` / `datetime` 时 sql.js 会把
 *    写入的 `'2026-11-22 11:00:00'` 读成 `'2026-11-22 03:00:00.000'`（折了一次时区，
 *    写入值是按本地时间解释的）。声明 `varchar` 则原样存取；PostgreSQL 侧驱动仍按
 *    列类型交回 `Date`，由 {@link dateTimeOf} / {@link dateOf} / {@link timeOf} 归一 ——
 *    两个方言同一个出口，顺带修掉了「PG 上时间字段回 ISO 串」这条既有偏差。
 * 7. **同一张表可以有多个 `EntitySchema`**：`RuntimeTable:a` 与 `RuntimeTable:b` 指向
 *    同一张表时两个方言都能共存、各查各的。登记允许「同一张表登记两次（不同列子集）」
 *    这条是它能成立的前提。
 * 8. **列类型只能取两个驱动 `supportedDataTypes` 的交集**：`timestamp` 在 sql.js 上
 *    元数据构建期就抛 `Data type "timestamp" … is not supported`。本文件只用
 *    `varchar` / `bigint` / `numeric` / `boolean` / `text` 五个（实测都在两个驱动里）。
 * 9. **`LIKE` 要显式 `ESCAPE '\'`**：SQLite 的 `LIKE` **没有**默认转义符，PostgreSQL
 *    的默认是反斜杠。不写 `ESCAPE` 时同一个模式 `%a\%b%` 在两边命中不同行。
 * 10. **`LIKE` 不能直接作用在 `timestamp` 列上**：PostgreSQL 报
 *    `operator does not exist: timestamp without time zone ~~ text`。所以模糊匹配
 *    datetime 时先 `CAST(列 AS TEXT)`（实测两边都通；sql.js 上该列本来就是 TEXT）。
 * 11. **比较参数不需要 `CAST`**：`t.serial = :p` 传字符串在两种方言上都命中
 *    （PostgreSQL 按列类型推断参数类型，SQLite 按列的 NUMERIC/INTEGER 亲和性转换），
 *    与迁移前「位置参数绑字符串」同口径。显式 `CAST(:p AS BIGINT)` 也通，但字符串主键
 *    （`runtime_resource.code`）不能这么写，于是干脆统一不 CAST。
 *
 * ## 权限 / 租户 / 白名单口径一条没动
 *
 * 这一层只换了「怎么发 SQL」：租户只认 `visitTenantId`、租户列不能登记成用户字段、
 * 未登记字段拒绝、只读字段随整表单提交时忽略、写成功但无读权限时只回主键 ——
 * 逐条仍在 {@link RuntimeCrud} 的方法体里。
 */
import { isJsonObject, parseJsonText, stripJsonDirectives } from '@zjarlin/json-kit/shared'
import type { DbConnection, DbSession } from '@zjarlin/platform-db/backend'
import {
  avueRenderTypeOf,
  classifyDbWriteFailure,
  dbFieldTypeOf,
  isDbDialect,
  isDbFieldType,
  isDbIdentifier,
  type DbFieldType,
} from '@zjarlin/platform-db/shared'
import {
  isPlatformError,
  platformError,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import {
  EntitySchema,
  type EntitySchemaColumnOptions,
  type InsertResult,
  type ObjectLiteral,
  type Repository,
  type SelectQueryBuilder,
} from 'typeorm'
import { canonicalDecimal } from './decimal.ts'
import { canonicalLong } from './long.ts'

const SUPER_ADMIN_ROLE = 'super_admin'
const WILDCARD_PERMISSION = '*:*'
const QUERY_DIRECTIVES = new Set(['pageNo', 'pageSize', 'orderBy', 'orderDirection'])

/** 本文件内部的三个别名；都不出现在任何输出键里。 */
const TABLE_ALIAS = 't'
const REGISTRY_ALIAS = 'r'
/** 常量派生表的别名，只用于「读 `last_insert_rowid()`」那一条（见 {@link insertRow}）。 */
const ROWID_ALIAS = 'rowid_probe'

/** 登记表自身的实体名。与宿主的 `RuntimeResource`（`@zjarlin/entity-model`）同一张表、两个元数据。 */
const REGISTRY_ENTITY = 'RuntimeResourceRow'

/** 动态实体名前缀。与系统域实体（`SystemDept` 之类）刻意分开，避免撞名覆盖。 */
const DYNAMIC_ENTITY_PREFIX = 'RuntimeTable:'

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
 * 运行时 CRUD 消费的连接能力。
 *
 * 收窄成 `Pick` 而不是整个 `DbConnection`：`query()` / `setEntities()` 出现在签名上，
 * 下一个人就会「顺手」写一条裸 SQL 或整体替换实体 —— 前者是本轮要消掉的东西，
 * 后者会把这之前宿主注册的系统域实体一起冲掉。
 * `addEntities()` / `removeEntities()` 是运行期表的**唯一**入口：它们是增量语义。
 */
export type RuntimeCrudDbConnection = Pick<
  DbConnection,
  'dialect' | 'manager' | 'transaction' | 'addEntities' | 'removeEntities'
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
 * 变成 `'912203418959872'`）—— 库自增那条路（{@link insertRow}）永远走不到。
 * 所以判据收敛成一句可核对的声明：`generate: true` 才补，缺省 `false` 一律交回库。
 *
 * 主键**可写**时同样不补：那是客户端显式指定的值（`iot_simulator.id` 由应用赋值），
 * 覆盖它会静默改掉调用方的意图。没有发号器时也不补（`generate: true` 但宿主没接
 * 发号器 = 宿主配置缺失，`insertRow` 走「库生成」分支，在 PG 上会以 NOT NULL 报错）。
 */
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
  resources(context: CallContext): Promise<unknown>
  metadata(code: string, context: CallContext): Promise<unknown>
  page(code: string, context: CallContext, query: Readonly<Record<string, string>>): Promise<unknown>
  create(code: string, context: CallContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  update(code: string, context: CallContext, input: Readonly<Record<string, unknown>>): Promise<unknown>
  delete(code: string, context: CallContext, id: string): Promise<unknown>
}

/**
 * `storage.type` → TypeORM 列类型。五个词都在两个驱动的 `supportedDataTypes` 里（见文件头第 8 条）。
 *
 * `datetime` 落成 `varchar` 而不是 `timestamp` 的理由见文件头第 6 条。
 */
const COLUMN_TYPE_OF: Readonly<Record<DbFieldType, EntitySchemaColumnType>> = {
  string: 'varchar',
  long: 'bigint',
  decimal: 'numeric',
  boolean: 'boolean',
  json: 'text',
  datetime: 'varchar',
}

/** `EntitySchemaColumnOptions['type']` 的别名：列类型只能是 ORM 认的词，不是任意字符串。 */
type EntitySchemaColumnType = NonNullable<EntitySchemaColumnOptions['type']>

/** 登记表实体：`code` 是主键，整段定义放在 `definition`。 */
const REGISTRY_SCHEMA = new EntitySchema({
  name: REGISTRY_ENTITY,
  tableName: 'runtime_resource',
  columns: {
    code: { type: 'varchar', name: 'code', primary: true },
    definition: { type: 'text', name: 'definition' },
  },
})

/** 从 runtime_resource 登记表执行受权限与租户约束的 CRUD。 */
export class RuntimeCrud implements RuntimeCrudApi {
  private readonly resourceCache = new Map<string, RuntimeResourceDefinition>()
  private resourceListCache: readonly RuntimeResourceDefinition[] | undefined
  /** 已注册的动态实体：实体名 → 列指纹。指纹变了就重新注册（登记被改过）。 */
  private readonly registered = new Map<string, string>()
  private registryReady: Promise<void> | undefined

  /**
   * @param db 已打开的连接（`addEntities` / `removeEntities` 是运行期表的唯一入口）。
   * @param ids 宿主的主键发号器；只在「long 主键 + 登记 `storage.generate: true` +
   *   客户端未提交」时被调用，见 {@link RuntimeCrudIdGenerator} 与 {@link generatedKeyOf}。
   */
  constructor(
    private readonly db: RuntimeCrudDbConnection,
    private readonly ids?: RuntimeCrudIdGenerator,
  ) {
    if (!isDbDialect(db.dialect)) {
      throw platformError('validation', '不支持的数据库方言')
    }
  }

  /**
   * 清理运行期资源元数据缓存。
   *
   * 正常修改会经过本类的 runtime_resource CRUD，并在事务提交后主动回写缓存；
   * 宿主若直接执行 SQL 修改登记表，必须在提交后调用这个方法，不能等进程重启。
   *
   * 只清**内存缓存**：动态实体留在连接的元数据里（同名再注册会覆盖，见
   * {@link ensureTableEntity}），所以这里可以是同步的 —— 宿主可能在任意位置调用它。
   */
  clearCache(code?: string): void {
    if (code === undefined) {
      this.resourceCache.clear()
      this.registered.clear()
    } else {
      this.resourceCache.delete(code)
      this.registered.delete(dynamicEntityNameOf(code))
    }
    this.resourceListCache = undefined
  }

  async resources(context: CallContext): Promise<unknown> {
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

  async metadata(code: string, context: CallContext): Promise<unknown> {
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
    context: CallContext,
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
    const conditions = new Conditions()
    appendTenant(resource, context, conditions)
    for (const [key, raw] of filters) {
      appendFilter(this.db.dialect, resource, conditions, key, raw)
    }
    const order = fieldOf(resource, query.orderBy ?? resource.id, '排序字段非法')
    const direction = (query.orderDirection ?? 'asc').toUpperCase()
    if (direction !== 'ASC' && direction !== 'DESC') {
      throw platformError('validation', '排序方向非法')
    }
    const offset = (pageNo - 1) * pageSize
    if (!Number.isSafeInteger(offset)) {
      // 两个页码各自限在 int32，乘积却能到 2^62：JS number 到这里已经四舍五入过，
      // 下发一个错位的 offset 会静默返回「别人的第二页」。
      throw platformError('validation', '分页范围非法')
    }
    try {
      const entity = await this.ensureTableEntity(resource)
      return await this.db.transaction(async (session) => {
        const repository = session.manager().getRepository<ObjectLiteral>(entity)
        // `COUNT(*)` 而不是 `getCount()`：后者把结果转成 JS number，大表计数越过 2^53
        // 就不再精确，而 `total` 是协议里的十进制字符串。
        const total = await conditions
          .apply(repository.createQueryBuilder(TABLE_ALIAS))
          .select('COUNT(*)', 'total')
          .getRawOne<{ total: unknown }>()
        const rows = await conditions
          .apply(projectRows(this.db.dialect, repository, resource))
          .addOrderBy(`${TABLE_ALIAS}.${order.prop}`, direction)
          .limit(pageSize)
          .offset(offset)
          .getRawMany<Record<string, unknown>>()
        return {
          list: rows.map((row) => normalizeRow(resource, row)),
          total: countText(total?.total),
        }
      })
    } catch (error) {
      throw databaseError(error)
    }
  }

  async create(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'create')
    const selected = writableFields(resource, input, true).map((field) => ({
      field,
      value: parseWriteValue(field, input[field.prop]),
    }))
    // 客户端没提交主键时才谈「补值」，判据全在 {@link generatedKeyOf}：
    //
    // 1. `string`：UUID（既有行为）；
    // 2. `long` + 登记显式 `storage.generate: true` + 宿主注入了发号器：
    //    `system_mail_account.id` 这类列是 `BIGINT NOT NULL` 且没有 DEFAULT/sequence。
    //
    // 其余情况一律不补，交回「库侧序列 / rowid」那条路（{@link insertRow}）：
    // `orders.id` 这种 `create: false` 的库自增列就靠这条走得通。
    if (!selected.some(({ field }) => field.prop === resource.id)) {
      const generated = generatedKeyOf(resource, this.ids)
      if (generated !== undefined) {
        selected.push({ field: resource.idField, value: generated })
      }
    }
    validateResourceRegistration(resource, selected)
    const values: Record<string, unknown> = Object.fromEntries(
      selected.map(({ field, value }) => [field.prop, value]),
    )
    if (resource.tenantColumn !== undefined) {
      values[TENANT_PROP] = visitTenantOf(context)
    }
    try {
      const entity = await this.ensureTableEntity(resource)
      const created = await this.db.transaction(async (session) => {
        const repository = session.manager().getRepository<ObjectLiteral>(entity)
        const key = await insertRow(this.db.dialect, session, repository, resource, values)
        const row = await readRow(this.db.dialect, repository, resource, context, key)
        if (row === undefined) {
          throw new Error('新增后未返回记录')
        }
        return row
      })
      this.pushResourceCache(resource, created)
      return writtenResult(resource, context, created)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async update(
    code: string,
    context: CallContext,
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
    const key = parseWriteValue(resource.idField, input[resource.id])
    validateResourceRegistration(resource, [
      { field: resource.idField, value: key },
      ...fields.map((field) => ({ field, value: patch[field.prop] })),
    ])
    try {
      const entity = await this.ensureTableEntity(resource)
      const updated = await this.db.transaction(async (session) => {
        const repository = session.manager().getRepository<ObjectLiteral>(entity)
        // 主键 + 访问租户共同限定：`update(criteria, patch)` 生成
        // `UPDATE … SET <只有提交的列> WHERE id = … AND tenant_id = …`。
        // 不用 `save()`：那是整行覆盖语义（没提交的列会被写成 NULL）。
        const result = await repository.update(criteriaOf(resource, context, key), patch)
        if (affectedOf(result) === 0) {
          throw platformError('notFound')
        }
        const row = await readRow(this.db.dialect, repository, resource, context, key)
        if (row === undefined) {
          throw platformError('notFound')
        }
        return row
      })
      this.pushResourceCache(resource, updated)
      return writtenResult(resource, context, updated)
    } catch (error) {
      throw databaseError(error)
    }
  }

  async delete(code: string, context: CallContext, id: string): Promise<unknown> {
    const resource = await this.requireResource(code, context, 'delete')
    const key = parseWriteValue(resource.idField, id)
    try {
      const entity = await this.ensureTableEntity(resource)
      const deleted = await this.db.transaction(async (session) => {
        const repository = session.manager().getRepository<ObjectLiteral>(entity)
        const result = await repository.delete(criteriaOf(resource, context, key))
        if (affectedOf(result) === 0) {
          throw platformError('notFound')
        }
        return true
      })
      if (resource.table === 'runtime_resource') {
        await this.forgetResource(String(key))
      }
      return deleted
    } catch (error) {
      throw databaseError(error)
    }
  }

  private async requireResource(
    code: string,
    context: CallContext,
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

  private async findResource(code: string): Promise<RuntimeResourceDefinition | undefined> {
    const cached = this.resourceCache.get(code)
    if (cached !== undefined) {
      return cached
    }
    const repository = await this.registry()
    const row = await repository
      .createQueryBuilder(REGISTRY_ALIAS)
      .select([])
      .addSelect(`${REGISTRY_ALIAS}.definition`, 'definition')
      .where(`${REGISTRY_ALIAS}.code = :code`, { code })
      .limit(1)
      .getRawOne<{ definition: unknown }>()
    if (typeof row?.definition !== 'string') {
      return undefined
    }
    const resource = parseResource(parseJsonText(row.definition))
    this.resourceCache.set(resource.code, resource)
    return resource
  }

  private async resourceDefinitions(): Promise<readonly RuntimeResourceDefinition[]> {
    if (this.resourceListCache !== undefined) {
      return this.resourceListCache
    }
    const repository = await this.registry()
    const rows = await repository
      .createQueryBuilder(REGISTRY_ALIAS)
      .select([])
      .addSelect(`${REGISTRY_ALIAS}.definition`, 'definition')
      .orderBy(`${REGISTRY_ALIAS}.code`, 'ASC')
      .getRawMany<{ definition: unknown }>()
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
   * 登记表仓库。
   *
   * 用池上的 `manager()`（不在任何事务里）：登记表读一次就进缓存，不需要跨语句原子性。
   * 塞进业务事务反而会让「读登记」和「写业务表」共享一个会话，事务回滚时缓存已经填好。
   */
  private async registry(): Promise<Repository<ObjectLiteral>> {
    this.registryReady ??= this.db.addEntities([REGISTRY_SCHEMA])
    await this.registryReady
    return this.db.manager().getRepository<ObjectLiteral>(REGISTRY_ENTITY)
  }

  /**
   * 把资源对应的动态表注册成实体，返回**实体名**（不是表名）。
   *
   * 按指纹判重：登记改了列（低代码编辑器能改）就重新注册同名实体 —— `addEntities()`
   * 是按名字合并的，后一份定义直接覆盖前一份，不需要先 `removeEntities()`
   * （那会多一次元数据重建，中间还有一个「实体不存在」的窗口）。
   */
  private async ensureTableEntity(resource: RuntimeResourceDefinition): Promise<string> {
    const name = dynamicEntityNameOf(resource.code)
    const fingerprint = fingerprintOf(resource)
    if (this.registered.get(name) === fingerprint) {
      return name
    }
    await this.db.addEntities([tableSchemaOf(resource, name)])
    this.registered.set(name, fingerprint)
    return name
  }

  /** 登记行被删除后把它留下的动态实体摘掉，避免元数据里堆着已不存在的表。 */
  private async forgetResource(code: string): Promise<void> {
    const name = dynamicEntityNameOf(code)
    // 先取「登记过没有」再清缓存：`clearCache()` 自己也会删 `registered` 里的同名项，
    // 顺序反过来就永远读到 false，实体留在元数据里而登记已经没了 —— 下一次同编码
    // 登记会被静默当成「已注册」而复用旧列集合。
    const registered = this.registered.delete(name)
    this.clearCache(code)
    if (!registered) {
      return
    }
    await this.db.removeEntities([name])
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

function dynamicEntityNameOf(code: string): string {
  return `${DYNAMIC_ENTITY_PREFIX}${code}`
}

/** 登记里决定「实体长什么样」的那几位；任何一位变了都要重建元数据。 */
function fingerprintOf(resource: RuntimeResourceDefinition): string {
  return JSON.stringify([
    resource.table,
    resource.id,
    resource.tenantColumn ?? null,
    resource.fields.map((field) => [
      field.prop,
      field.column,
      field.type,
      field.render,
      field.nullable,
    ]),
  ])
}

/**
 * 按登记构造动态实体。
 *
 * 三处必须显式写：`name`（属性名 → 列名，见文件头第 2 条）、`tableName`、主键 `primary`。
 * 主键**不写 `generated`**，理由见文件头第 3 条。
 */
function tableSchemaOf(resource: RuntimeResourceDefinition, name: string): EntitySchema {
  const columns: Record<string, EntitySchemaColumnOptions> = {}
  for (const field of resource.fields) {
    const primary = field.prop === resource.id
    columns[field.prop] = {
      type: COLUMN_TYPE_OF[field.type],
      name: field.column,
      ...(primary ? { primary: true } : {}),
      // 主键永远非空；其余列按登记的 `nullable`（缺省 true，与既有登记语义一致）。
      ...(primary ? {} : { nullable: field.nullable }),
    }
  }
  if (resource.tenantColumn !== undefined) {
    columns[TENANT_PROP] = { type: 'bigint', name: resource.tenantColumn, nullable: true }
  }
  return new EntitySchema({ name, tableName: resource.table, columns })
}

/**
 * 命名的条件片段拼装器。
 *
 * 与 `@zjarlin/entity-model` 的 `ConditionBuilder` 同构，但那段代码按位置参数（`?`）
 * 设计，而这里走 TypeORM 的具名参数：漏传一个参数会得到「缺少参数」的明确错误，
 * 位置参数只会让后面所有值错位一格（PostgreSQL 不报错，它拿错的值去比另一列）。
 */
class Conditions {
  private readonly clauses: string[] = []
  private readonly parameters: Record<string, unknown> = {}
  private next = 0

  /** 追加一条条件；片段里的 `@@` 会被替换成本次的参数名。 */
  push(clause: string, value: unknown): void {
    const name = this.fresh()
    this.clauses.push(clause.replaceAll('@@', `:${name}`))
    this.parameters[name] = value
  }

  /** 追加一条 `IN (:...pN)`；调用方保证集合非空（空集合在两种方言上行为不同）。 */
  pushIn(column: string, values: readonly unknown[]): void {
    const name = this.fresh()
    this.clauses.push(`${column} IN (:...${name})`)
    this.parameters[name] = [...values]
  }

  get isEmpty(): boolean {
    return this.clauses.length === 0
  }

  apply<Entity extends ObjectLiteral>(qb: SelectQueryBuilder<Entity>): SelectQueryBuilder<Entity> {
    if (this.clauses.length === 0) {
      return qb
    }
    return qb.where(this.clauses.join(' AND '), { ...this.parameters })
  }

  private fresh(): string {
    const name = `p${this.next}`
    this.next += 1
    return name
  }
}

/**
 * 列投影。
 *
 * **`select([])` 起手**：不丢弃默认投影的话，`addSelect` 出来的键会变成 `t_id` 这种
 * 前缀形状，而所有归一函数都按属性名取值。`bigint` 在 sql.js 上要 CAST（文件头第 4 条），
 * `numeric` 不 CAST（第 5 条）。
 */
function projectRows(
  dialect: string,
  repository: Repository<ObjectLiteral>,
  resource: RuntimeResourceDefinition,
): SelectQueryBuilder<ObjectLiteral> {
  const qb = repository.createQueryBuilder(TABLE_ALIAS).select([])
  for (const field of resource.fields) {
    // `storage.read: false` 的列**不进投影**：它在 SQL 层就不被选中，所以 `page`、
    // `readRow` 与写接口的响应里都不存在这个键 —— 不是取回来再删，是根本没取。
    // 口令、密钥列必须是这个形状：脱敏（`****`）仍把长度与是否为空泄漏出去，
    // 而「不返回」是唯一不泄漏的答案。
    if (!field.read) continue
    qb.addSelect(
      dialect === 'sqljs' && field.type === 'long'
        ? `CAST(${TABLE_ALIAS}.${field.prop} AS TEXT)`
        : `${TABLE_ALIAS}.${field.prop}`,
      field.prop,
    )
  }
  return qb
}

/** 主键 +（有租户列时）访问租户。**写与读回读都用它**，避免两条路径各漏一次租户限定。 */
function criteriaOf(
  resource: RuntimeResourceDefinition,
  context: CallContext,
  key: unknown,
): Record<string, unknown> {
  return resource.tenantColumn === undefined
    ? { [resource.id]: key }
    : { [resource.id]: key, [TENANT_PROP]: visitTenantOf(context) }
}

/**
 * 写一行，返回它的主键。
 *
 * 主键在 `values` 里（字符串 UUID、或客户端提交的 long）时直接用。否则它由数据库生成，
 * 而**取回生成值两个方言没有共同手法**（见文件头第 1 条与第 3 条）：
 *
 * - PostgreSQL：主键不能声明 `generated: true`（否则提交值被整列丢掉），所以显式加
 *   `.returning('CAST(id AS TEXT) AS id')` —— 实测 `identifiers[0].id` 拿得到，
 *   且 CAST 保证超出 2^53 的编号仍是精确文本；
 * - sql.js：`InsertQueryBuilder.returning()` 直接抛（底层 SQLite 支持，是 ORM 拦的），
 *   只能读 `last_insert_rowid()`。它同样 CAST 成文本，避免大 rowid 过一遍 double。
 *
 * sql.js 那条也走 `createQueryBuilder()` 而不是 `manager().query()`：`last_insert_rowid()`
 * 没有对应的 ORM API，但它可以作为一个普通 `select()` 表达式挂在**常量派生表**上 ——
 * 实测 `from('(SELECT 1)', 'x')` 在 sql.js 上生成 `FROM (SELECT 1) "x"`、稳定回 1 行
 * （`from('g', 't')` 在空表上回 `undefined`，那是「按 rowid 取主键」唯一会错的地方）；
 * 同一条语句在事务内拿到的是本会话的 rowid（实测插入两行依次得 `'1'`、`'2'`）。
 * 写成裸 `query()` 会让这一层重新出现一条手写 SQL，而它正是本轮要消掉的东西。
 *
 * 这条分支在「主键由数据库生成」时走到，三种登记都会命中：
 *
 * - 库侧自增：`orders.id`（`INTEGER PRIMARY KEY AUTOINCREMENT`，登记 `create: false`）；
 * - 客户端必填：`iot_simulator.id`（long 主键、客户端提交，`values` 里已有值，直接返回）；
 * - 服务端发号：`runtime_resource.code` / `example_record.id`（补值后 `values` 里也有）。
 *
 * 前两类是本方法存在的理由：只有它们真的把主键交给库。
 */
async function insertRow(
  dialect: string,
  session: DbSession,
  repository: Repository<ObjectLiteral>,
  resource: RuntimeResourceDefinition,
  values: Record<string, unknown>,
): Promise<unknown> {
  const supplied = values[resource.id]
  const builder = repository.createQueryBuilder().insert().into(repository.target)
  const inserted: InsertResult = await (
    supplied === undefined && dialect === 'postgres'
      ? builder
        .values(values)
        .returning(`CAST("${resource.idField.column}" AS TEXT) AS "${resource.idField.column}"`)
      : builder.values(values)
  ).execute()
  if (supplied !== undefined) {
    return supplied
  }
  if (dialect === 'postgres') {
    const generated = inserted.identifiers[0]?.[resource.idField.column]
      ?? inserted.identifiers[0]?.[resource.id]
    if (generated === undefined) {
      throw new Error('新增后未返回主键')
    }
    return generated
  }
  const rowid = await session
    .manager()
    .createQueryBuilder()
    .select('CAST(last_insert_rowid() AS TEXT)', 'id')
    .from('(SELECT 1)', ROWID_ALIAS)
    .getRawOne<{ id?: unknown }>()
  const generated = rowid?.id
  if (generated === undefined) {
    throw new Error('新增后未返回主键')
  }
  return generated
}

/** 按主键读回整行（写接口的响应就是它）。命中不到回 `undefined`。 */
async function readRow(
  dialect: string,
  repository: Repository<ObjectLiteral>,
  resource: RuntimeResourceDefinition,
  context: CallContext,
  key: unknown,
): Promise<Record<string, unknown> | undefined> {
  const conditions = new Conditions()
  conditions.push(`${TABLE_ALIAS}.${resource.id} = @@`, key)
  appendTenant(resource, context, conditions)
  const raw = await conditions
    .apply(projectRows(dialect, repository, resource))
    .limit(1)
    .getRawOne<Record<string, unknown>>()
  return raw === undefined ? undefined : normalizeRow(resource, raw)
}

/** TypeORM 的 `affected` 可能是 `null`（驱动没回 rowCount 时），归一成 0。 */
function affectedOf(result: { readonly affected?: number | null }): number {
  return typeof result.affected === 'number' ? result.affected : 0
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
      ...(parent ? { parent } : {}),
      ...(icon ? { icon } : {}),
      sort,
      visible,
    },
    fields,
    option: structuredClone(option),
  }
}

/** 登记表由 RuntimeCrud 自己写时，先校验 definition，避免产生「列表可见但编码找不到」的孤儿行。 */
function validateResourceRegistration(
  resource: RuntimeResourceDefinition,
  selected: readonly { field: RuntimeField; value: unknown }[],
): void {
  if (resource.table !== 'runtime_resource') return
  const code = selected.find(({ field }) => field.prop === resource.id)?.value
  const definition = selected.find(({ field }) => field.prop === 'definition')?.value
  if (typeof code !== 'string' || typeof definition !== 'string') {
    throw platformError('validation', '资源登记必须包含编码和定义')
  }
  try {
    const parsed = parseResource(parseJsonText(definition))
    if (parsed.code !== code) {
      throw platformError('validation', '资源定义编码必须与资源编码一致')
    }
  } catch (error) {
    if (isPlatformError(error)) throw error
    throw platformError('validation', '资源定义无效')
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
  }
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
  context: CallContext,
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

function requirePrincipal(context: CallContext) {
  if (context.principal === undefined || context.principal === null) {
    throw platformError('authentication')
  }
  return context.principal
}

function visitTenantOf(context: CallContext): number | null {
  return context.visitTenantId ?? null
}

function appendTenant(
  resource: RuntimeResourceDefinition,
  context: CallContext,
  conditions: Conditions,
): void {
  if (resource.tenantColumn === undefined) {
    return
  }
  conditions.push(`${TABLE_ALIAS}.${TENANT_PROP} = @@`, visitTenantOf(context))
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
 * 把一个查询参数折成条件。
 *
 * `like` 只对文本与时间列开放：给长整型做模糊匹配要先把列转成文本，既走不了索引，
 * 也会让 `10` 命中 `100`。`gte` / `lte` 对应 Avue 的日期区间与数值区间。
 * 用户输入里的 `%` / `_` 一律转义并显式声明 `ESCAPE`，否则搜 `50%` 会命中全表。
 */
function appendFilter(
  dialect: string,
  resource: RuntimeResourceDefinition,
  conditions: Conditions,
  key: string,
  raw: string,
): void {
  const { prop, operator } = splitFilterKey(resource, key)
  const field = fieldOf(resource, prop, '未登记查询字段')
  const column = `${TABLE_ALIAS}.${field.prop}`
  if (operator === undefined) {
    conditions.push(`${column} = @@`, parseQueryValue(field, raw))
    return
  }
  if (operator === 'like') {
    if (field.type !== 'string' && field.type !== 'datetime') {
      throw platformError('validation', `${prop} 不支持模糊查询`)
    }
    // 两个方言的 `LIKE` 大小写行为不同：PostgreSQL 区分，SQLite 对 ASCII 不区分。
    // 同一份资源登记要给出同样的结果，所以 PostgreSQL 用 `ILIKE`，与 SQLite 对齐。
    // datetime 列要先 CAST（文件头第 10 条）：PostgreSQL 上 `timestamp ~~ text` 直接报错。
    const target = field.type === 'datetime' ? `CAST(${column} AS TEXT)` : column
    const like = dialect === 'postgres' ? 'ILIKE' : 'LIKE'
    conditions.push(`${target} ${like} @@ ESCAPE '\\'`, `%${escapeLike(raw)}%`)
    return
  }
  if (operator === 'in') {
    const parts = raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
    if (parts.length === 0) {
      throw platformError('validation', `${prop} 的 in 查询至少需要一个值`)
    }
    conditions.pushIn(column, parts.map((part) => parseQueryValue(field, part)))
    return
  }
  if (field.type === 'json' || field.type === 'boolean') {
    throw platformError('validation', `${prop} 不支持范围查询`)
  }
  conditions.push(`${column} ${operator === 'gte' ? '>=' : '<='} @@`, parseQueryValue(field, raw))
}

/** LIKE 的通配符转义：`\\` 先转，否则会把后面补的转义符再转一次。 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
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
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw platformError('validation', `${field.prop} 必须是布尔值`)
      }
      return value
    case 'json':
      return JSON.stringify(stripJsonDirectives(value))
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
 * | `long` | `CAST` 后的文本 | 文本 | 十进制原文 |
 * | `decimal` | JS number | 文本 | 十进制原文 |
 * | `boolean` | `0` / `1` | `true` / `false` | 布尔 |
 * | `json` | TEXT | TEXT | 解析后的值 |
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
    // 两条出口（`projectRows` / `normalizeRow`）任一条被改坏都还剩下另一条。
    if (!field.read) continue
    result[field.prop] = normalizeRowValue(field, row[field.prop])
  }
  return result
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
      return typeof value === 'string' ? parseJsonText(value) : value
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

/** COUNT(*) 在 PostgreSQL 是字符串、sql.js 是 number；保留十进制原文，避免大表计数越过安全整数后失真。 */
function countText(value: unknown): string {
  const count = canonicalLong(value)
  if (count === null || count.startsWith('-')) {
    throw platformError('validation', '数据库返回了非法计数')
  }
  return count
}

/**
 * bigint 在 PostgreSQL 是字符串、sql.js 里经 `CAST(... AS TEXT)` 也是字符串。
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
 * `timestamp` → `yyyy-MM-dd HH:mm:ss`。
 *
 * PostgreSQL 的交回 `Date`（`pg` 按字面量当**本地**时间解释），sql.js 交回文本。
 * 用本地 getter 而不是 `toISOString()`：后者在东八区会把 `2026-01-02 00:00` 退成
 * 前一天（`+08:00` 的零点 = 前一日 `16:00Z`）。sql.js 的原文可能带毫秒，截到秒即可
 * —— JVM 的格式化器不带小数秒。
 */
function dateTimeOf(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return ''
    }
    return `${pad(value.getFullYear())}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : `${match[1]} ${match[2]}`
}

/** `date` → `yyyy-MM-dd`；理由同 {@link dateTimeOf}（不能用 `toISOString()`）。 */
function dateOf(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return ''
    }
    return `${pad(value.getFullYear())}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value))
  return match === null ? String(value) : (match[1] ?? String(value))
}

/** `time` → `HH:mm:ss`。PostgreSQL 把它解析成 `1970-01-01` 那天的 `Date`。 */
function timeOf(value: unknown): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return ''
    }
    return `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  const text = String(value)
  const match = /(\d{2}:\d{2}:\d{2})/.exec(text)
  return match === null ? text : match[1] ?? text
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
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

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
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

/** 有读权限时返回完整写入结果，否则只回传主键，避免写权限扩大读取边界。 */
function writtenResult(
  resource: RuntimeResourceDefinition,
  context: CallContext,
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
  if (classifyDbWriteFailure(error) === 'conflict') {
    return platformError('conflict', '数据约束冲突')
  }
  return error instanceof Error ? error : new Error('数据库操作失败', { cause: error })
}
