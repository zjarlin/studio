/**
 * `/system/post` 读侧：六个 `SIMPLE_LIST` 别名、`page`、`get`、
 * `POST list-by-condition`。
 *
 * 对应 Kotlin 的**通用** CRUD 实现 `PersistentCrudOperations`（不是某个被生成器
 * 覆盖过的 service）：`PostController` 是纯 `CrudController<Post>` +
 * `ExcelController<Post>`，没有 `PostServiceImpl.findPage` 之类的覆盖，所以
 * **四个读端点走的是同一条 `queryFields` 路径** —— 这与角色、部门都不同：
 *
 * | 模块 | `page` 的条件 | `page` 的排序 |
 * | --- | --- | --- |
 * | 角色 | `RoleServiceImpl.findPage` 手写的 4 组（`code` 用 ilike） | `sort ASC, id ASC` |
 * | 部门 | 通用 `page` | `id DESC`（无 `defaultOrders` 的兜底） |
 * | **岗位** | **通用 `page`，与 `simple-list` 同一套 5 个 `queryFields`** | **`id DESC`** |
 *
 * 182 实测（`wt-jvm-post`，库 `wt_dept_cmp`，4 行种子）：
 * `?status=0` 在 `page` 与 `list` 上都是 4 行（角色那边 `page` 会忽略 `dataScope` 之类，
 * 岗位没有这种不对称）；`?sort=abc&status=abc` 报 `sort`、反过来也报 `sort`
 * —— 条件顺序由契约 `queryFields` 的顺序决定（`code, name, remark, sort, status`）。
 *
 * ## 三处实测口径
 *
 * 1. **`page` 的排序是 `id DESC`**，`simple-list` 一族**没有 ORDER BY**。
 *    实测 `page` 回 `7,5,4,2`，六个别名回 `2,4,5,7`（那是 `water_treatment` 的
 *    物理顺序，不是契约）。加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
 * 2. **`pageSize` 的三种「不限」**：`-1`（平台约定）、`0` 与 `2147483647`
 *    （Jimmer `fetchPage` 的 `limit <= 0` 判据）都回全量、`total` 是真实行数；
 *    `pageNo < 1` 时**先**命中这一支，回 `{list: [], total: "0"}`（实测
 *    `pageSize=-2&pageNo=0` 是 200 空页，而 `pageSize=-2` 单独是 400）。
 * 3. **`status_dictText`** 来自 `system_dict_data` 里 `dictType = 'common_status'`
 *    的真实行（`@get:Dict("common_status")`），不是写死的 `{0: 关闭, 1: 开启}`。
 */
import { platformError } from '@zjarlin/platform-http/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  andCondition,
  type ConditionClause,
  countRows,
  dateTimeText,
  type EntityConditionSpec,
  entityConditions,
  type Ordering,
  optional,
  optionalInt,
  optionalText,
  parameterConditions,
  type ParameterConditions,
  type ProjectionColumn,
  type QueryFieldSpec,
  readRows,
} from '@zjarlin/system-api/backend'

/**
 * 本模块只需要连接的这三项。
 *
 * 收窄到 `Pick` 而不是收整个 `DbConnection`：写侧用 `transaction`、读侧用 `manager`，
 * `query` / `setEntities` 出现在签名上就会有人「顺手」写一条裸 SQL —— 而那正是
 * 本轮要消灭的东西（`system/area` 的三处手写 SQL 已经全部迁走）。
 */
export type PostDbConnection = Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>

/** `common_status` 字典码；岗位状态与角色、菜单、部门共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/** 实体元数据名（`@zjarlin/entity-model` 的 `EntitySchema.name`），不是表名。 */
const POST_ENTITY = 'Post'
const POST_ALIAS = 'p'
const DICT_DATA_ENTITY = 'DictData'
const DICT_ALIAS = 'dd'

/**
 * `system_post` 的投影。
 *
 * 编号列 `CAST(... AS TEXT)`：`pg` 把 `bigint` 交成字符串（对），sql.js 交成 JS
 * `number`（超过 2^53 就丢精度）。只留 TS 侧的 `String(...)` 会在 PostgreSQL 上
 * 把 `"2080523674778288146"` 变成 `2080523674778288000`。
 *
 * 不选 `updater` / `creator`：契约 `MODEL:post` 没有 `fetchPaths`，Jimmer 的
 * `allScalarFields()` 不含关联，实测响应里这两个键**从不出现**（`get` 与 `page` 都一样）。
 */
const POST_COLUMNS: readonly ProjectionColumn[] = [
  { select: 'CAST(p.id AS TEXT)', as: 'id' },
  { select: 'p.createTime', as: 'create_time' },
  { select: 'p.updateTime', as: 'update_time' },
  { select: 'p.code', as: 'code' },
  { select: 'p.name', as: 'name' },
  { select: 'p.remark', as: 'remark' },
  { select: 'p.sort', as: 'sort' },
  { select: 'p.status', as: 'status' },
]

/**
 * `MODEL:post.queryFields`，顺序**逐字照抄契约**。
 *
 * 顺序是可见行为：两个参数都非法时先报靠前的那个。实测 `?sort=abc&status=abc` 与
 * `?status=abc&sort=abc` 都回 `请求参数 sort 格式错误`（契约里 `sort` 在 `status` 前）。
 */
const POST_QUERY_FIELDS: readonly QueryFieldSpec[] = [
  { parameter: 'code', column: 'p.code', kind: 'like', errorName: 'code' },
  { parameter: 'name', column: 'p.name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', column: 'p.remark', kind: 'text', errorName: 'remark' },
  { parameter: 'sort', column: 'p.sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', column: 'p.status', kind: 'int', errorName: 'status' },
]

/**
 * `POST list-by-condition` 的判据表（Jimmer `buildCondition`）。
 *
 * 与 `queryFields` **不是同一条路径**：这里字符串一律 `ilike '%v%'`（不 trim）、
 * 非字符串 `eq`，而且 `id` / `createTime` / `updateTime` **参与过滤**（不看 `queryFields`）。
 * 实测 `{"createTime":"2021-01-05 17:03:48"}` 回 2 行、`{"id":2}` 回 1 行。
 */
const POST_ENTITY_SPEC: EntityConditionSpec = {
  scalars: {
    id: { column: 'p.id', kind: 'long' },
    createTime: { column: 'p.createTime', kind: 'datetime' },
    updateTime: { column: 'p.updateTime', kind: 'datetime' },
    code: { column: 'p.code', kind: 'text' },
    name: { column: 'p.name', kind: 'text' },
    remark: { column: 'p.remark', kind: 'text' },
    sort: { column: 'p.sort', kind: 'int' },
    status: { column: 'p.status', kind: 'int' },
  },
  ignored: {
    // `updater` / `creator` 是关联：合法形状是对象或 `null`，但 `supportsEntityCondition()`
    // 跳过它们。形状错了仍然是 400（`{"updater":1}`），所以必须登记成 ignored。
    updater: 'association',
    creator: 'association',
  },
}

/**
 * 排序子句写**表限定的原始属性名**。
 *
 * 投影里 `id` 是 `CAST(p.id AS TEXT) AS id`，`ORDER BY id` 在两种方言里都优先解析成
 * 那个文本别名，数值序会变成字典序。同一个坑在部门、菜单、角色读侧都踩过。
 */
const POST_ORDER_BY_ID_DESC: readonly Ordering[] = [{ column: 'p.id', direction: 'DESC' }]

/** `Int.MAX_VALUE`：Jimmer 用它表示「不限」。 */
const NO_LIMIT = 2147483647

/**
 * `pageSize` 的三个「不限」取值。
 *
 * `-1` 是平台约定（部门、字典、参数、角色都用它）；`0` 与 `Int.MAX_VALUE` 是 Jimmer
 * `fetchPage(pageNo - 1, pageSize)` 自己的判据（`limit <= 0` 就不下发 `LIMIT`）。
 * 只抄显式的那一条会让 `pageSize=0` 掉进「offset 越界」分支 —— 而 JVM 回全量。
 */
const UNLIMITED_PAGE_SIZES: ReadonlySet<number> = new Set([-1, 0, NO_LIMIT])

interface PostRow {
  readonly id: unknown
  readonly create_time: unknown
  readonly update_time: unknown
  readonly code: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly sort: unknown
  readonly status: unknown
}

/** 六个 `SIMPLE_LIST` 别名共用的条件：全是字符串，解析在服务里做。 */
export type PostConditions = ParameterConditions

/**
 * 岗位行形状（`simple-list` 一族 / `page` / `get` / `POST list-by-condition`）。
 *
 * 键序即响应里的键顺序（`JSON.stringify` 保序，对拍按字节比）：
 * `id, createTime, updateTime, code, name, remark, sort, status, status_dictText`。
 *
 * `null` 值**整个键不出现**（Jimmer 的 `NON_NULL` 序列化）：实测 `id=7` 的
 * `remark` 在库里是 `NULL`，响应里没有这个键；而 `id=2` 是空串 `""`，键在、值空。
 * 把空串当 `null` 过滤掉会让前端 `remark === ''` 的分支永远走不到。
 */
export interface PostView {
  readonly id: string
  readonly createTime: string
  readonly updateTime?: string
  readonly code: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  readonly status: number
  readonly status_dictText: string
}

/** `/system/post/page` 的响应：`total` 是**字符串**（Kotlin `PageResult.total: Long`）。 */
export interface PostPage {
  readonly list: readonly PostView[]
  readonly total: string
}

/** 岗位读侧。四个端点共用 {@link rowsOf} 一份投影，`total` 与列表也就不会用两套 WHERE。 */
export class PostReadService {
  constructor(private readonly db: PostDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现。
   *
   * `SIMPLE_LIST_PATHS` 是 `simple-list` / `list` / `list-all` /
   * `list-by-condition`(GET) / `list-simple` / `list-all-simple`，全部落到
   * `operations.simpleList(conditions)`：同一份实现、同一份形状、**没有 ORDER BY**。
   * 实测六个别名逐字节相同。
   */
  async findSimpleList(conditions: PostConditions = {}): Promise<readonly PostView[]> {
    const built = parameterConditions(conditions, POST_QUERY_FIELDS, null, this.dialect, '')
    const rows = await this.rowsOf((qb) => andCondition(qb, built))
    return this.viewsOf(rows)
  }

  /**
   * `page` —— 通用 `PersistentCrudOperations.page`，条件与 `simple-list` 同一套。
   *
   * 分支顺序照抄 Jimmer 的 `fetchPage` 行为，换顺序就换结果：
   *
   * | 先判 | 输入 | JVM 结果 |
   * | --- | --- | --- |
   * | 1 | `pageSize ∈ {-1, 0, MAX}` | 全量、`id DESC`、`total` = 行数 |
   * | 2 | 其余且 `pageNo < 1` | `{list: [], total: "0"}` |
   * | 3 | 其余且 `pageSize < -1` | 400（JVM 文案是 `offset is too big`，见下） |
   * | 4 | 其余 | `COUNT` + `LIMIT/OFFSET` |
   *
   * 第 3 支的文案是**唯一的有意偏离**：JVM 回 Jimmer 内部的英文
   * `offset is too big`，这里回 `分页范围非法`，与角色、部门、字典、runtime CRUD
   * 的既有口径一致 —— 五个模块各回一种文案比偏离本身更难排查（台账已记账）。
   *
   * 第 4 支的 `offset >= total` 时**不回空页就算了**：`total` 仍要真实，
   * 前端拿它算总页数。实测 `?pageNo=99` 是 `{list: [], total: "4"}`。
   */
  async findPage(pageNo: number, pageSize: number, conditions: PostConditions = {}): Promise<PostPage> {
    const built = parameterConditions(conditions, POST_QUERY_FIELDS, null, this.dialect, '')
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.rowsOf((qb) => andCondition(qb, built), POST_ORDER_BY_ID_DESC)
      return { list: await this.viewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    const total = String(await this.countOf(built))
    if (!Number.isSafeInteger(offset) || offset >= Number(total)) {
      return { list: [], total }
    }
    const rows = await this.rowsOf(
      (qb) => andCondition(qb, built),
      POST_ORDER_BY_ID_DESC,
      { limit: pageSize, offset },
    )
    return { list: await this.viewsOf(rows), total }
  }

  /**
   * `POST /system/post/list-by-condition`。
   *
   * 空体 / 空白体 / `null` / `{}` 都是「无条件」→ 全量、`id DESC`
   * （实测四种输入逐字节相同）。
   */
  async findListByCondition(condition: Readonly<Record<string, unknown>>): Promise<readonly PostView[]> {
    const built = entityConditions(condition, POST_ENTITY_SPEC, this.dialect)
    const rows = await this.rowsOf(
      (qb) => andCondition(qb, built),
      POST_ORDER_BY_ID_DESC,
    )
    return this.viewsOf(rows)
  }

  /** `get?id=`：形状与列表行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string): Promise<PostView | null> {
    const rows = await this.rowsOf(
      (qb) => qb.where('CAST(p.id AS TEXT) = :postId', { postId: id }),
      [],
      { limit: 1 },
    )
    const [view] = await this.viewsOf(rows)
    return view ?? null
  }

  private get dialect(): string {
    return this.db.dialect
  }

  /**
   * 岗位行的唯一读入口。
   *
   * 所有岗位读都从这里出：投影、条件、排序、分页只有这一份实现，于是
   * 「`COUNT(*)` 与列表用了不同的 WHERE」「某个端点忘了 CAST id」在结构上不可能发生。
   */
  private rowsOf(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
    order: readonly Ordering[] = [],
    page?: { readonly limit: number; readonly offset?: number },
  ): Promise<PostRow[]> {
    return readRows<PostRow>({
      manager: this.db.manager(),
      entity: POST_ENTITY,
      alias: POST_ALIAS,
      columns: POST_COLUMNS,
      where,
      order,
      ...(page === undefined ? {} : { page }),
    })
  }

  /** 与 {@link rowsOf} **同一份 WHERE** 的计数（这是 `page` 的 `total` 口径）。 */
  private countOf(built: ConditionClause): Promise<number> {
    return countRows({
      manager: this.db.manager(),
      entity: POST_ENTITY,
      alias: POST_ALIAS,
      where: (qb) => andCondition(qb, built),
    })
  }

  /**
   * `common_status` 的 `value → label`。
   *
   * 查 `system_dict_data` 的真实行而不是写死 `{0: 关闭, 1: 开启}`：用户可以在字典
   * 管理页改这两条文案，写死会让「改了字典但岗位标签没变」。
   *
   * `deleted = 0`（**精确等于**，不是 `<> 1`）：照抄 Kotlin 侧既有条件，
   * 与角色、部门读侧同一写法。
   */
  private async statusLabels(): Promise<ReadonlyMap<string, string>> {
    const rows = await readRows<{ value: unknown; label: unknown }>({
      manager: this.db.manager(),
      entity: DICT_DATA_ENTITY,
      alias: DICT_ALIAS,
      columns: [
        { select: `${DICT_ALIAS}.value`, as: 'value' },
        { select: `${DICT_ALIAS}.label`, as: 'label' },
      ],
      where: (qb) => qb
        .where(`${DICT_ALIAS}.dictType = :statusDict`, { statusDict: COMMON_STATUS_DICT })
        .andWhere(`${DICT_ALIAS}.deleted = :notDeleted`, { notDeleted: 0 }),
    })
    return new Map(rows.map((row) => [String(row.value), String(row.label)]))
  }

  private async viewsOf(rows: readonly PostRow[]): Promise<readonly PostView[]> {
    if (rows.length === 0) {
      return []
    }
    const labels = await this.statusLabels()
    return rows.map((row) => postViewOf(row, labels))
  }
}

/**
 * 一行 `system_post` → 响应里的岗位对象。
 *
 * 键序见 {@link PostView}：`status_dictText` 最后（Jimmer 先写全部标量，最后补字典翻译）。
 *
 * 字典查不到时写**空串**而不是省略键：读侧走的是 `ResponseFetcher`，翻译过的属性
 * 已被声明成非空 `String`（与写侧 `modifiedEntity` 的行为不同，那里是键缺失）。
 * 182 上 4 行都命中字典，两条分支的差别由用例守着。
 */
function postViewOf(row: PostRow, labels: ReadonlyMap<string, string>): PostView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.create_time) ?? '',
    ...optional('updateTime', dateTimeText(row.update_time)),
    code: String(row.code),
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    status_dictText: labels.get(String(status)) ?? '',
  }
}
