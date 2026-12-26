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
 *    实测 `page` 回 `7,5,4,2`，六个别名回 `2,4,5,7`（那是当时真库的
 *    物理顺序，不是契约）。加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
 * 2. **`pageSize` 的三种「不限」**：`-1`（平台约定）、`0` 与 `2147483647`
 *    （Jimmer `fetchPage` 的 `limit <= 0` 判据）都回全量、`total` 是真实行数；
 *    `pageNo < 1` 时**先**命中这一支，回 `{list: [], total: "0"}`（实测
 *    `pageSize=-2&pageNo=0` 是 200 空页，而 `pageSize=-2` 单独是 400）。
 * 3. **`status_dictText`** 来自 `system_dict_data` 里 `dictType = 'common_status'`
 *    的真实行（`@get:Dict("common_status")`），不是写死的 `{0: 关闭, 1: 开启}`。
 *
 * ## 为什么读侧不碰 TypeORM 了
 *
 * 三条读路径全部走 `tgm-ext` 的谓词端口（`db.queries()`）：
 *
 * ```
 * 请求 →（system-api 的强转判据）→ FieldFilter[] → db.queries().list/page → 行
 * ```
 *
 * 与迁移前逐条对齐的地方是**判据**（`parameterFilters` / `entityFilters` 用的还是
 * 原来那份 `parameterValues` / `convertToInt32` / `coerceDateTime`），换掉的只是
 * 最后一步「判据怎么变 SQL」。投影里 `id` 的 `CAST(… AS TEXT)` 也不再手写：
 * 描述符把 `id` 声明成 `bigint`，端口就自动投影成精确文本（见 `tgm-ext` 的 `text.ts`）。
 */
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { GRM_DB, type Db, type FieldFilter, type QueryPort } from '@zjarlin/tgm-ext/backend'
import {
  dateTimeText,
  entityFilters,
  type EntityFilterSpec,
  optional,
  optionalInt,
  optionalText,
  parameterConditions,
  parameterFilters,
  type ParameterConditions,
  type QueryFilterSpec,
} from '@zjarlin/system-api/backend'

// 行形状与分页形状是**模型**（与 Kotlin `generated/entity` 同职责）：读写两侧共用，
// 所以住在 `model/`，服务只负责「怎么查出这些行」。
import type { PostPage, PostView } from '../model/post-model.ts'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'

/**
 * 岗位**读写两侧**共用的连接表面。
 *
 * 收窄到 `Pick` 而不是收整个 `Db`：`writes()` / `registerModels()` / `useDriver()`
 * 出现在签名上就会有人「顺手」在业务里再建一个模型或换一次驱动 —— 岗位不该有那几把刀。
 * 名单是**枚举**的，所以将来 `Db` 上多一个入口时，这里不会自动获得它。
 *
 * | 成员 | 谁用 | 用来做什么 |
 * | --- | --- | --- |
 * | `queries` | 读侧 | 谓词读端口（`page` / `simple-list` / `get`） |
 * | `queriesIn` | 写侧 | 事务内读：`upsert` 预取 `createTime`、字典翻译 |
 * | `modelNamed` | 写侧 | `saveModelOnSession()` 要模型对象，不要模型名 |
 * | `connection` | 写侧 | `saveModelOnSession()` 从连接取命名策略与占位符风格 |
 * | `transaction` | 写侧 | 五条写端点的原子边界 |
 * | `deletesIn` | 写侧 | 按**描述符**删表（复合主键的 `system_user_post` 建不出模型） |
 * | `updatesIn` | 写侧 | 按**描述符**条件更新（Excel 导入的「按 code 命中就 PATCH」） |
 *
 * `deletes`（池上版本）**不在**名单里：岗位的删除全在事务里，池上那条会让
 * 「中间表已清、主行没删」的半条数据留下来。
 */
export type PostDbConnection = Pick<
  Db,
  'queries' | 'queriesIn' | 'modelNamed' | 'connection' | 'transaction' | 'deletesIn' | 'updatesIn'
>

/** `common_status` 字典码；岗位状态与角色、菜单、部门共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/** 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。 */
const POST_MODEL = 'Post'
const DICT_DATA_MODEL = 'DictData'

/**
 * `system_post` 的投影属性。
 *
 * 不选 `updater` / `creator`：契约 `MODEL:post` 没有 `fetchPaths`，Jimmer 的
 * `allScalarFields()` 不含关联，实测响应里这两个键**从不出现**（`get` 与 `page` 都一样）。
 *
 * `id` 不在这里手写 `CAST`：描述符把它声明成 `bigint`，`db.queries()` 自动投影成
 * `cast(… as text)` —— 两条读路径（这里与 `db.view()`）同一口径，见 `tgm-ext/backend/text.ts`。
 */
const POST_PROPERTIES: readonly string[] = [
  'id', 'createTime', 'updateTime', 'code', 'name', 'remark', 'sort', 'status',
]

/**
 * `MODEL:post.queryFields`，顺序**逐字照抄契约**。
 *
 * 顺序是可见行为：两个参数都非法时先报靠前的那个。实测 `?sort=abc&status=abc` 与
 * `?status=abc&sort=abc` 都回 `请求参数 sort 格式错误`（契约里 `sort` 在 `status` 前）。
 *
 * `property` 写模型属性名（驼峰），不是列名 —— 列名由命名策略给，
 * 功能包不复制一份（见 `tgm-ext/backend/filter.ts` 文件头）。
 */
const POST_QUERY_FIELDS: readonly QueryFilterSpec[] = [
  { parameter: 'code', property: 'code', kind: 'like', errorName: 'code' },
  { parameter: 'name', property: 'name', kind: 'like', errorName: 'name' },
  { parameter: 'remark', property: 'remark', kind: 'text', errorName: 'remark' },
  { parameter: 'sort', property: 'sort', kind: 'int', errorName: 'sort' },
  { parameter: 'status', property: 'status', kind: 'int', errorName: 'status' },
]

/**
 * `POST list-by-condition` 的判据表（Jimmer `buildCondition`）。
 *
 * 与 `queryFields` **不是同一条路径**：这里字符串一律 `ilike '%v%'`（不 trim）、
 * 非字符串 `eq`，而且 `id` / `createTime` / `updateTime` **参与过滤**（不看 `queryFields`）。
 * 实测 `{"createTime":"2021-01-05 17:03:48"}` 回 2 行、`{"id":2}` 回 1 行。
 */
const POST_ENTITY_SPEC: EntityFilterSpec = {
  scalars: {
    id: { property: 'id', kind: 'long' },
    createTime: { property: 'createTime', kind: 'datetime' },
    updateTime: { property: 'updateTime', kind: 'datetime' },
    code: { property: 'code', kind: 'text' },
    name: { property: 'name', kind: 'text' },
    remark: { property: 'remark', kind: 'text' },
    sort: { property: 'sort', kind: 'int' },
    status: { property: 'status', kind: 'int' },
  },
  ignored: {
    // `updater` / `creator` 是关联：合法形状是对象或 `null`，但 `supportsEntityCondition()`
    // 跳过它们。形状错了仍然是 400（`{"updater":1}`），所以必须登记成 ignored。
    updater: 'association',
    creator: 'association',
  },
}

/**
 * `page` 与 `list-by-condition` 的排序：`id DESC`。
 *
 * 写**模型属性名**（不是列名，也不是投影别名）：迁移前这里是 `p.id` 原始列引用，
 * 因为当时的投影把 `id` 别名成文本列，`ORDER BY id` 会解析成字典序。现在端口走
 * `ExpressionOrder(table.id, desc)`，别名不参与解析，所以这个坑在结构上消失了。
 *
 * `simple-list` 一族**不给** `orders` —— 那是另一条实测口径（无 ORDER BY）。
 */
const POST_ORDERS: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[] = [
  { property: 'id', direction: 'desc' },
]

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

/** 一行 `system_post`（`db.queries()` 的返回形状，属性名与描述符一致）。 */
interface PostRow {
  readonly id: unknown
  readonly createTime: unknown
  readonly updateTime: unknown
  readonly code: unknown
  readonly name: unknown
  readonly remark: unknown
  readonly sort: unknown
  readonly status: unknown
}

/**
 * 六个 `SIMPLE_LIST` 别名共用的条件：全是字符串，解析在服务里做。
 *
 * `ParameterConditions` 是 `system-api` 的解析输入形状（`Record<string, string[]>`），
 * 与 model 层的 {@link PostConditions} 结构相同；这里再 `export type` 一次是为了让
 * 「服务层接受的入参」在签名上直接可见，而不是让调用方去 model 里猜。
 */
export type PostConditions = ParameterConditions

/**
 * 岗位读侧（Kotlin `PostService` 的读半边）。
 *
 * 四个端点共用 {@link rowsOf} 一份投影，`total` 与列表也就不会用两套 WHERE。
 *
 * `@Single` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致：消费者注入
 * `PostReadService` 就能拿到它）。这一点很关键：页面的 `PostService`
 * （`shared/index.ts`）被前端 HTTP 适配器同样以 `@Single(PostService)` 绑着，
 * 后端实现若也绑那个抽象类，`get()` 会报 `Ambiguous bindings`，而 `getAll()`
 * 只是静默返回两个 —— 失败点离得很远。两个契约不共用 token。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const POST_READ_SERVICE: ServiceToken<PostReadService> =
  Symbol.for('zjarlin.system-post.post-read') as ServiceToken<PostReadService>

@Single(POST_READ_SERVICE)
export class PostReadService {
  constructor(@inject(GRM_DB) private readonly db: PostDbConnection) {}

  /**
   * 六个 `SIMPLE_LIST` 别名共用的实现。
   *
   * `SIMPLE_LIST_PATHS` 是 `simple-list` / `list` / `list-all` /
   * `list-by-condition`(GET) / `list-simple` / `list-all-simple`，全部落到
   * `operations.simpleList(conditions)`：同一份实现、同一份形状、**没有 ORDER BY**。
   * 实测六个别名逐字节相同。
   */
  async findSimpleList(conditions: PostConditions = {}): Promise<readonly PostView[]> {
    const rows = await this.port().list({ filters: parameterFilters(conditions, POST_QUERY_FIELDS) })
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
    const filters = parameterFilters(conditions, POST_QUERY_FIELDS)
    if (UNLIMITED_PAGE_SIZES.has(pageSize)) {
      const rows = await this.port().list({ filters, orders: POST_ORDERS })
      return { list: await this.viewsOf(rows), total: String(rows.length) }
    }
    if (pageNo < 1) {
      return { list: [], total: '0' }
    }
    if (pageSize < -1) {
      throw platformError('validation', '分页范围非法')
    }
    const offset = (pageNo - 1) * pageSize
    // 越界判断自己做而不是交给端口：端口回的是 `{rows: [], totalRowCount: 真实总数}`，
    // 而这里要的是**不发第二条语句**（旧实现同样在 `offset >= total` 时不查列表）。
    const total = await this.port().count({ filters })
    if (!Number.isSafeInteger(offset) || offset >= total) {
      return { list: [], total: String(total) }
    }
    const rows = await this.port().range({ filters, orders: POST_ORDERS, limit: pageSize, offset })
    return { list: await this.viewsOf(rows), total: String(total) }
  }

  /**
   * `POST /system/post/list-by-condition`。
   *
   * 空体 / 空白体 / `null` / `{}` 都是「无条件」→ 全量、`id DESC`
   * （实测四种输入逐字节相同）。
   */
  async findListByCondition(condition: Readonly<Record<string, unknown>>): Promise<readonly PostView[]> {
    const rows = await this.port().list({
      filters: entityFilters(condition, POST_ENTITY_SPEC),
      orders: POST_ORDERS,
    })
    return this.viewsOf(rows)
  }

  /** `get?id=`：形状与列表行相同；不存在时回 `null`（不是 404）。 */
  async findOne(id: string): Promise<PostView | null> {
    // `id` 是 `long`：判据用 `equals` + **字符串**值（19 位编号过 `Number` 会丢精度），
    // 端口把它原样绑到 `cast(id as text) = cast($1 as text)` 两侧 —— 两种方言都精确。
    const filters: readonly FieldFilter[] = [{ kind: 'equals', property: 'id', value: id }]
    const rows = await this.port().list({ filters })
    const [view] = await this.viewsOf(rows)
    return view ?? null
  }

  /** 岗位行的唯一读入口：投影只有这一份，于是「某个端点忘了 cast id」不可能发生。 */
  private port(): QueryPort<PostRow> {
    return this.db.queries<PostRow>(POST_MODEL, POST_PROPERTIES)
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
    const rows = await this.db
      .queries<{ value: unknown; label: unknown }>(DICT_DATA_MODEL, ['value', 'label'])
      .list({
        filters: [
          { kind: 'equals', property: 'dictType', value: COMMON_STATUS_DICT },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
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
 *
 * `createTime` / `updateTime` 过 `dateTimeText()`：PostgreSQL 把 `timestamp` 交成 `Date`
 * （实测 `Tue Jan 05 2021 17:03:48 GMT+0800`），sql.js 交回原样 TEXT —— 不归一会让
 * 同一个端点在两种方言上给出两种格式。
 */
function postViewOf(row: PostRow, labels: ReadonlyMap<string, string>): PostView {
  const status = Number(row.status)
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    ...optional('updateTime', dateTimeText(row.updateTime) ?? undefined),
    code: String(row.code),
    ...optional('name', optionalText(row.name)),
    ...optional('remark', optionalText(row.remark)),
    ...optional('sort', optionalInt(row.sort)),
    status,
    status_dictText: labels.get(String(status)) ?? '',
  }
}
