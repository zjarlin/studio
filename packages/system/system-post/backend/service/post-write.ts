/**
 * `/system/post` 的通用 CRUD 写侧：`create` / `upsert` / `update` / `delete` /
 * `delete-list`。
 *
 * 语义照着 Kotlin 的 `PersistentCrudOperations` + `MetadataValidatedCrudMutationImpl`
 * 翻译，但**不再借用平台写入口**：
 *
 * ```
 * POST /system/post/create
 *   → parsePostBody（Jackson 口径的强转）
 *   → validateModelValues(CREATE)          ← lowcode_runtime_contract 的 MODEL:post
 *   → saveModelOnSession(root: 'INSERT')   ← ts-grm 写入口（`grm-db` 的 save 一族）
 *   → writeView（modifiedEntity 的形状）
 * ```
 *
 * ## 一、响应是 `modifiedEntity`，键集按阶段不同（182 逐条实测）
 *
 * | 阶段 | 响应键 |
 * | --- | --- |
 * | `create` | `id, createTime, updateTime, updater, creator, <提交过的标量>, updaterId, creatorId, status_dictText` |
 * | `upsert`（新建） | 同上但**没有** `creator` / `creatorId`（`includeCreator = false`） |
 * | `upsert`（已有行） | `id, createTime`（预取）`, updateTime, updater, <提交过的标量>, updaterId, status_dictText` |
 * | `update` | 只有受影响行数，没有实体 |
 *
 * `updater` / `creator` 是**裸 id 字符串**，`updaterId` / `creatorId` 是它们的 id 视图，
 * 两者同时出现 —— 与 `get` 的读侧形状（根本没有这两个键）是两份契约。
 *
 * 最后一行最难猜：`upsert {"id":4,"code":"user","status":0,"name":"普通员工2"}` 的响应
 * 里**没有** `sort` / `remark`（库里明明是 4 / NULL）。`modifiedEntity` 是「草稿 ∪
 * 拦截器补的属性」，不是回读整行；Jimmer 只为 `BaseCreateTimeDraftInterceptor`
 * 额外预取 `id` / `createTime`。回读整行会多给两个键。
 *
 * ## 二、`upsert` 已有的行**仍按 CREATE 阶段校验**
 *
 * 实测 `POST /system/post/upsert {"id":4,"status":1}` → `400 字段 code 不能为空`。
 * 也就是说「只改状态」的 upsert 在 JVM 上根本不成立，必须带上 `code`。
 * 按直觉写成「有 id 就按 UPDATE 校验」会让这条 400 变成 200 + 真改库。
 *
 * ## 三、必填只认契约里 `required && createWritable` 的两个字段
 *
 * `MODEL:post` 的 10 个属性里满足条件的是 `code` 与 `status`：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `{"status":0}` | `400 字段 code 不能为空` |
 * | `{"code":"p3"}` | `400 字段 status 不能为空` |
 * | `{}` | `400 字段 code 不能为空；字段 status 不能为空` |
 * | `{"code":"p2","status":0}`（缺 `name` / `sort` / `remark`） | **200**，那三列落 NULL |
 *
 * ## 四、`create` 无视提交的 `updaterId` / `creatorId`
 *
 * 实测 `{"code":"a1","status":1,"updaterId":777,"creatorId":777}` 响应里是
 * `"updater":"1","creator":"1","updaterId":"1","creatorId":"1"` —— `withWriteContext`
 * 在拦截器之后覆盖，上下文用户赢。（部门那边 `creator` 是「提交了才写」，因为部门的
 * `create` 走 `includeCreator = true` 而 `upsert` 走 `false`；岗位同一套。）
 *
 * ## 五、删除会连带删 `system_user_post`
 *
 * 实测：`system_user_post` 里挂 `(2,7)` 时 `DELETE /system/post/delete?id=7` 回
 * `true`，那张表的 `(2,7)` 一起没了。Jimmer 在 `SystemUser.posts` 的 `@ManyToMany`
 * 上维护中间表，删**被引用端**时由它清关联。TS 侧没有 relation 声明，所以这一步手写。
 *
 * 不删除 `system_user_post` 的后果是**孤儿行**：`(user, post)` 指向已不存在的岗位，
 * 而它不会报错 —— 用户详情页会显示一个点不开的岗位标签。
 *
 * 中间表是**复合主键**（`user_id + post_id`），ts-grm 的 `model()` 只收一个 `idKey`
 * 所以它建不出模型（见 `grm-db/backend/model.ts` 的拒绝分支）。因此这一步不走
 * `saveModel`，走 `db.deletesIn()` —— 那条端口只读**描述符**，129 张表全覆盖，
 * 条件仍写属性名（`postId`），列名由命名策略给。
 *
 * ## 六、为什么不再有 `bindId()` / `In()` / `affectedOf()`
 *
 * 三个都是 TypeORM 时代的接头件：
 *
 * | 旧 | 现在 |
 * | --- | --- |
 * | `repo.insert(values)` | `saveModelOnSession(db, session)(model, values, { root: 'INSERT' })` |
 * | `repo.update({ id }, patch)` | 同上，`{ root: 'UPDATE' }`（主键从 `obj.id` 取） |
 * | `repo.delete({ id: In(ids) })` | `db.deletesIn(session, 'Post').whereIn('id', ids)` |
 * | `affectedOf(result)` | 写入口直接回 `affected.$total` |
 * | `bindId(id)` | 编号全程是字符串，写入口按属性名绑参，不再自己 `Number()` |
 *
 * 属性名（驼峰）是唯一的写入键：列名、表名、引号风格都由 ts-grm 的命名策略给，
 * 功能包里不再出现一处 `create_time`。
 */
import { platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type OrmSession } from '@zjarlin/grm-db/backend'
import { saveModelOnSession } from '@zjarlin/grm-db/backend'
import {
  dateTimeText,
  grmContractSource,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyIdGenerator,
  LowcodeContractResolver,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
  optional,
  optionalInt,
  validateModelValues,
} from '@zjarlin/system-api/backend'
// 写响应形状属于**模型**（与 Kotlin `generated/dto` 同职责）：它只描述
// 「`modifiedEntity` 能长什么样」，不含任何写库逻辑。
import type { PostWriteView } from '../model/post-model.ts'
import type { PostDbConnection } from './post-read.ts'

/** `MODEL:post` 的契约键（`lowcode_runtime_contract.contract_key` 的后半段）。 */
const POST_MODEL_CODE = 'post'
/** 读侧同一组模型名（`db.modelNamed()` 的口径，不是表名）。 */
const POST_MODEL = 'Post'
const USER_POST_MODEL = 'SystemUserPost'
const DICT_DATA_MODEL = 'DictData'

/** `common_status`：与读侧同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'

/**
 * 落库列里 **NOT NULL** 的那几个标量。
 *
 * 契约里没有 `nullable` 字段，所以「显式 `null` 折成未加载」这条 Jimmer 行为
 * 只能由写库层提供：`{"code":null}` 在 JVM 上等价于「没提交」→ `400 字段 code 不能为空`；
 * 而 `{"name":null}` 是真的写 NULL。表在迁移里是
 * `code varchar NOT NULL` / `status integer NOT NULL`，其余三列可空。
 */
const NON_NULL_SCALARS: ReadonlySet<string> = new Set(['code', 'status'])

/** 契约里可写的标量，顺序即 `MODEL:post` 的属性顺序（响应的键序也是它）。 */
const WRITABLE_SCALARS: readonly string[] = ['code', 'name', 'remark', 'sort', 'status']

/** 一次写请求解析出来的东西。`undefined` = 没提交，`null` = 显式清空。 */
interface ParsedPostBody {
  readonly id: string | null
  readonly updaterId: string | null | undefined
  readonly creatorId: string | null | undefined
  readonly scalars: ReadonlyMap<string, string | number | null>
}

/**
 * 岗位写侧（Kotlin `PostServiceImpl` 的写半边）。
 *
 * 五条端点共用一份解析与一份视图，`create` 与 `upsert` 只在两处不同。
 *
 * 与读侧同理用**类自身**做 token：页面契约 `PostService` 已被前端 HTTP 适配器
 * 占用，共用会让容器出现两个绑定。
 *
 * `LowcodeContractResolver` 不接受注入：它带进程级契约缓存，每次 `create` 重建一个
 * 会让每条写请求多一次 `lowcode_runtime_contract` 查询（实测口径见文件头）。
 * 构造函数保留第二参是为了用例能注入夹具契约表。
 *
 * 连接收的是 {@link PostDbConnection}（`Pick<Db, …>`）：写侧比读侧多要
 * `transaction` / `deletesIn` / `connection`，但没有 `writes()` 那把刀 ——
 * 本包的每一行写都必须能说清「哪个端点的哪一步」，裸写入端口不该出现在这里。
 */
@Single()
export class PostWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: PostDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」，整个宿主起不来。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    // 契约来源：走 `db.queries()`（ts-grm），不再需要 TypeORM 的 `EntityManager`。
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /system/post/create`。 */
  async create(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<PostWriteView> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('CREATE', contract, parsed.scalars)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      const save = saveModelOnSession(this.db, session)
      await save(this.db.modelNamed(POST_MODEL), {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        creator: userId,
        code: textOf(parsed.scalars, 'code') ?? '',
        name: textOf(parsed.scalars, 'name') ?? null,
        remark: textOf(parsed.scalars, 'remark') ?? null,
        sort: intOf(parsed.scalars, 'sort') ?? null,
        status: intOf(parsed.scalars, 'status') ?? 0,
      }, { root: 'INSERT' })
      return await this.writeView(session, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        // `includeCreator = true`：上下文有用户才有 `creator` 键（没有就整块缺失，
        // 与 `withWriteContext` 在 `values.isEmpty()` 时原样返回实体一致）。
        ...(userId === null ? {} : { creator: userId }),
        scalars: parsed.scalars,
      })
    })
  }

  /**
   * `POST /system/post/upsert`。
   *
   * 有 `id` 且行存在 → PATCH；否则按 INSERT。
   * **两条分支都用 CREATE 阶段校验**（见文件头第二节）。
   */
  async upsert(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<PostWriteView> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('UPSERT', contract, parsed.scalars)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const save = saveModelOnSession(this.db, session)
      const model = this.db.modelNamed(POST_MODEL)
      const existing = parsed.id === null ? undefined : await this.existingOf(session, parsed.id)
      if (existing === undefined) {
        const id = parsed.id ?? legacyIdGenerator.next()
        // `upsert` 的 `includeCreator = false`：**提交了 `creatorId` 才写** creator
        // （实测新建行的响应里没有 `creator`，库里那一列也是 NULL）。
        //
        // 为什么不能像部门那样恒写 `userId`：`create` 与 `upsert` 的差别只在
        // `withWriteContext(includeCreator = …)` 这一个参数上，而它决定的是
        // 「`creator` 要不要进草稿」—— 进了才会被 `BaselineStaffDraftInterceptor`
        // 从上下文补成当前用户。
        const creator = parsed.creatorId ?? null
        await save(model, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator,
          code: textOf(parsed.scalars, 'code') ?? '',
          name: textOf(parsed.scalars, 'name') ?? null,
          remark: textOf(parsed.scalars, 'remark') ?? null,
          sort: intOf(parsed.scalars, 'sort') ?? null,
          status: intOf(parsed.scalars, 'status') ?? 0,
        }, { root: 'INSERT' })
        return await this.writeView(session, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          ...(creator === null ? {} : { creator }),
          scalars: parsed.scalars,
        })
      }
      // 已存在的行：只写提交过的列（`patchOf` 的键集合就是 `undefined` 的补集，
      // 写入口按「`undefined` 即不动这一列」处理，两者同一套判据）。
      await save(model, { id: existing.id, ...patchOf(parsed, now, userId) }, { root: 'UPDATE' })
      return await this.writeView(session, {
        id: existing.id,
        // 预取的 `createTime` 是唯一从库里读回来的标量：拦截器要用它判「是不是新行」。
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        ...(parsed.creatorId === undefined || parsed.creatorId === null
          ? {}
          : { creator: parsed.creatorId }),
        scalars: parsed.scalars,
      })
    })
  }

  /**
   * `PUT /system/post/update`：返回**受影响行数**（0/1），不是实体。
   *
   * 没有 id 时 JVM 抛 `SaveException$NeitherIdNorKey`（经 `StatusPages` 变 500 英文栈）。
   * 这里回一句中文的 500 —— 与部门同一处置，台账已记账。
   *
   * 走事务而不是池上的 `saveModel()`：写入口的池上版本要 `client()`（带 `view` 时回读
   * 才用得上），而本端点从不需要回读 —— 为了一个用不到的成员把 `client` 加进
   * {@link PostDbConnection} 不划算，事务内入口只要 `connection()`。
   */
  async update(context: HttpContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('UPDATE', contract, parsed.scalars)
    if (parsed.id === null) {
      throw new Error('更新岗位时缺少主键，无法执行 UPDATE_ONLY')
    }
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const save = saveModelOnSession(this.db, session)
      const result = await save(
        this.db.modelNamed(POST_MODEL),
        { id: parsed.id, ...patchOf(parsed, now, userId) },
        { root: 'UPDATE' },
      )
      return result.affected.$total
    })
  }

  /**
   * Excel 导入的写入口（`PersistentCrudOperations.importRows` 的翻译）。
   *
   * ## 两条分支的语义
   *
   * | `updateSupport` | Kotlin | 这里 |
   * | --- | --- | --- |
   * | `false` | `SaveMode.INSERT_ONLY` + `keyUniqueValidator` | 逐行 INSERT（不做 code 唯一性预检） |
   * | `true` | `SaveMode.UPSERT` | 按 `code` 找已有行：命中 PATCH，否则 INSERT |
   *
   * ## 为什么 `true` 分支在这里是这样（JVM 是 500）
   *
   * JVM 的 `updateSupport=true` 实测回
   * `500 SaveException$NeitherIdNorKey` —— Jimmer 的 `UPSERT` 需要 `@Key`，
   * 而 `Post` 没有声明。也就是说这条分支在 JVM 上**根本不可用**。
   *
   * 复刻一个已确认的缺陷没有收益（前端会拿到 500），所以这里按 `UpsertSupport`
   * 的**意图**实现：一次导入里同一 `code` 第二次出现就更新。判据选择 `code` 而不是
   * 别的列，是因为契约里 `Post.code` 是唯一的业务标识（`required` 且建表时
   * `code varchar NOT NULL`，种子数据里 `code` 各不相同）。
   *
   * 台账记「有意偏离」。
   *
   * ## 校验与表单同源
   *
   * `INSERT_ONLY` 分支逐行跑 CREATE 阶段校验（与 `POST /create` 同一份
   * {@link validate}）；`UPSERT` 分支跑 UPSERT 阶段校验。不另写一份「导入专用的
   * 必填判据」—— 那样「表单能过、导入不能过」或反过来都只是时间问题。
   *
   * ## 受影响行数
   *
   * 逐行累加（`affectedRowCount += saveResult.totalAffectedRowCount`）。PostgreSQL
   * 的 `update` 命中但值不变时也回 1，所以「导入 3 行、3 行都存在」是 3 而不是 0 ——
   * 与 JVM 的 `INSERT_ONLY` 分支同一口径（那边恒 1 行/条）。
   *
   * ## 提交时机
   *
   * 整批在**一个**事务里：Kotlin 的 `importRows` 就是 `transaction { … }`，
   * 中途一行校验失败要整体回滚 —— 否则用户拿到「前 5 行进去了、第 6 行报错」的文件，
   * 而重试会撞唯一键。
   */
  async importRows(
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
  ): Promise<number> {
    if (rows.length === 0) {
      return 0
    }
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const save = saveModelOnSession(this.db, session)
      const model = this.db.modelNamed(POST_MODEL)
      let affected = 0
      for (const row of rows) {
        // Excel 给的是「属性名 → 已强转的值」（`excel/operations.ts` 的 `convertRow`）。
        // 走到这里只差三样：审计列、缺省列、以及「按 code 找已有行」的定位。
        const scalars = scalarsOfImportRow(row)
        validate(updateSupport ? 'UPSERT' : 'CREATE', contract, scalars)
        const existing = updateSupport
          ? await this.existingByCode(session, textOf(scalars, 'code') ?? '')
          : undefined
        if (existing === undefined) {
          await save(model, {
            id: legacyIdGenerator.next(),
            createTime: now,
            updateTime: now,
            updater: null,
            creator: null,
            code: textOf(scalars, 'code') ?? '',
            name: textOf(scalars, 'name') ?? null,
            remark: textOf(scalars, 'remark') ?? null,
            sort: intOf(scalars, 'sort') ?? null,
            status: intOf(scalars, 'status') ?? 0,
          }, { root: 'INSERT' })
        } else {
          // 已有行：只写**导入文件里出现过的**列（与 `PATCH` 同一判据：
          // 没提交的列不动 —— 否则「导入一个只有 code/status 的文件」会把 name 清空）。
          const patch: Record<string, unknown> = { updateTime: now }
          for (const name of WRITABLE_SCALARS) {
            if (!scalars.has(name)) {
              continue
            }
            const value = scalars.get(name) ?? null
            if (value === null && NON_NULL_SCALARS.has(name)) {
              continue
            }
            patch[name] = value
          }
          await save(model, { id: existing, ...patch }, { root: 'UPDATE' })
        }
        affected += 1
      }
      return affected
    })
  }

  /**
   * `updateSupport=true` 时按 `code` 定位已有行。
   *
   * 走**事务内**的谓词端口而不是 `updatesIn`：这里要的是「有没有这一行、它的 id 是
   * 什么」，不是「改它」。拿到 id 之后仍旧走 `saveModelOnSession(…, { root: 'UPDATE' })`，
   * 那条入口的判据（`undefined` 跳过、`null` 保留）与 `patchOf` 是同一套。
   *
   * `code` 的等值比较用字符串原值（不是 `like`）：契约 `queryFields` 里 `code` 是
   * `LIKE`（页面搜索要模糊），而这里要的是**精确匹配**。
   */
  private async existingByCode(session: OrmSession, code: string): Promise<string | undefined> {
    const rows = await this.db
      .queriesIn<{ id: unknown }>(session, POST_MODEL, ['id'])
      .list({ filters: [{ kind: 'equals', property: 'code', value: code }] })
    const [row] = rows
    return row === undefined ? undefined : String(row.id)
  }

  /** `DELETE /system/post/delete?id=`：不存在回 `false`（不是 403、不是 404）。 */
  async delete(id: string): Promise<boolean> {
    return await this.db.transaction(async (session) => this.deleteAll(session, [id]))
  }

  /** `DELETE /system/post/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList(ids: readonly string[]): Promise<boolean> {
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(async (session) => this.deleteAll(session, distinct))
  }

  /** 中间表先清，再删主行；返回「主行是否有被删的」。 */
  private async deleteAll(session: OrmSession, ids: readonly string[]): Promise<boolean> {
    // 中间表是复合主键（建不出模型），所以走按描述符的删除端口 —— 条件仍写属性名。
    await this.db.deletesIn(session, USER_POST_MODEL).whereIn('postId', ids)
    const removed = await this.db.deletesIn(session, POST_MODEL).whereIn('id', ids)
    return removed > 0
  }

  /** `upsert` 的「行存在吗」：只为拿 `id` 与预取的 `createTime`。 */
  private async existingOf(
    session: OrmSession,
    id: string,
  ): Promise<{ readonly id: string; readonly createTime: string } | undefined> {
    // 投影只要两列，且 `id` 由描述符的 `bigint` 自动 `cast(… as text)`
    // （见 `grm-db/backend/text.ts`）—— 19 位编号裸投影在两种方言上都会舍入。
    //
    // `createTime` 必须过 `dateTimeText()`：PostgreSQL 把 `timestamp` 交成 `Date`
    // （`Tue Jan 05 2021 17:03:48 GMT+0800`），sql.js 交回原样 TEXT。
    const rows = await this.db
      .queriesIn<{ id: unknown; createTime: unknown }>(session, POST_MODEL, ['id', 'createTime'])
      .list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    return { id: String(row.id), createTime: dateTimeText(row.createTime) ?? '' }
  }

  /** 写响应 = `modifiedEntity`；键序见 {@link PostWriteView}。 */
  private async writeView(
    session: OrmSession,
    input: {
      readonly id: string
      readonly createTime: string
      readonly updateTime: string
      readonly updater: string | null
      readonly creator?: string
      readonly scalars: ReadonlyMap<string, string | number | null>
    },
  ): Promise<PostWriteView> {
    const labels = await statusLabelsOf(this.db, session)
    const status = intOf(input.scalars, 'status')
    const dictText = status === undefined ? undefined : labels.get(String(status))
    return {
      id: input.id,
      createTime: input.createTime,
      updateTime: input.updateTime,
      ...optional('updater', input.updater ?? undefined),
      ...optional('creator', input.creator),
      ...optional('code', textOf(input.scalars, 'code') ?? undefined),
      ...optional('name', textOf(input.scalars, 'name') ?? undefined),
      ...optional('remark', textOf(input.scalars, 'remark') ?? undefined),
      ...optional('sort', intOf(input.scalars, 'sort')),
      ...optional('status', status),
      ...optional('updaterId', input.updater ?? undefined),
      ...optional('creatorId', input.creator),
      ...optional('status_dictText', dictText),
    }
  }
}

/**
 * 请求体 → {@link ParsedPostBody}。
 *
 * 走 `legacyBody*` 一族而不是 `Number()` / `String()`：那些函数的注释里逐条记着
 * Jackson 的可观测行为（`1.9` 截断成 `1`、`"7"` 收、`{"sort":true}` 是 400、
 * `"null"` 字面量在数值列等于没提交）。自己写一遍就是第三份会分叉的判据。
 *
 * `updaterId` / `creatorId` 与 `id` 一样走 `legacyBodyLong`：它们要参与
 * 「提交了 creator 吗」的判定（`upsert` 的 `includeCreator = false` 只在提交时写）。
 */
function parsePostBody(body: Readonly<Record<string, unknown>>): ParsedPostBody {
  const scalars = new Map<string, string | number | null>()
  const texts: readonly string[] = ['code', 'name', 'remark']
  for (const name of texts) {
    const value = legacyBodyText(body, name)
    if (value !== undefined) {
      scalars.set(name, value)
    }
  }
  for (const name of ['sort', 'status'] as const) {
    const value = legacyBodyInt(body, name)
    if (value !== undefined) {
      scalars.set(name, value)
    }
  }
  // `updater` / `creator` 是**关联**：Jackson 只接受对象或字面量 `null`。
  // 给标量（`{"updater":1}`）在 JVM 上是 Jackson 的英文栈 400，这里归一成
  // `请求参数 updater 格式错误`（与部门写侧同一处置，台账已记账）。
  // 形状合法的关联值本身**不进**改库 —— `withWriteContext` 会让上下文用户赢，
  // 而 `upsert` 的 `includeCreator = false` 只认平铺的 `creatorId`。
  assertAssociationShape(body, 'updater')
  assertAssociationShape(body, 'creator')
  return {
    id: legacyBodyLong(body, 'id') ?? null,
    updaterId: legacyBodyLong(body, 'updaterId'),
    creatorId: legacyBodyLong(body, 'creatorId'),
    scalars,
  }
}

/** 关联字段的形状判据：对象或 `null` 合法，其余 400。 */
function assertAssociationShape(body: Readonly<Record<string, unknown>>, name: string): void {
  if (!Object.hasOwn(body, name)) {
    return
  }
  const value = body[name]
  if (value === null || (typeof value === 'object' && !Array.isArray(value))) {
    return
  }
  throw platformError('validation', `请求参数 ${name} 格式错误`)
}

/**
 * 契约校验前先把「NOT NULL 列 + 显式 `null`」折掉。
 *
 * Jimmer 把非空属性给 `null` 折成**未加载**，于是校验器看到的是「键缺失」→
 * `isAbsent()` → 必填报错；而同一次请求里可空列的 `null` 会原样落到校验器眼里
 * 并在写库时真的写 NULL。折叠是**写库层**的知识（哪一列 NOT NULL），契约层没有
 * `nullable` 字段，所以只能在这里做。
 */
function validate(
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  scalars: ReadonlyMap<string, string | number | null>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of scalars) {
    if (value === null && NON_NULL_SCALARS.has(name)) {
      continue
    }
    folded.set(name, value)
  }
  validateModelValues(contract, phase, folded)
}

/**
 * `UPDATE` 的赋值集：提交过的标量 + `updater`/`update_time` 的上下文覆盖。
 *
 * 返回的映射直接交给 `saveModelOnSession(…, { root: 'UPDATE' })`：那条入口的判据是
 * 「`undefined` 的键整条跳过、`null` 保留」，与这里「`null` 且非空列 → 跳过」的
 * 折叠合成同一个语义 —— 不需要再判一次「提交过没有」。
 */
function patchOf(
  parsed: ParsedPostBody,
  now: string,
  userId: string | null,
): Readonly<Record<string, unknown>> {
  const patch: Record<string, unknown> = { updateTime: now }
  if (userId !== null) {
    patch.updater = userId
  }
  for (const name of WRITABLE_SCALARS) {
    if (!parsed.scalars.has(name)) {
      continue
    }
    const value = parsed.scalars.get(name) ?? null
    if (value === null && NON_NULL_SCALARS.has(name)) {
      // NOT NULL 列给 `null` = 「不动这一列」（实测 `{"status":null}` 回 200 且列不变）。
      continue
    }
    patch[name] = value
  }
  // `creator` 不在 `WRITABLE_SCALARS` 里（它在契约里 `createWritable = false`），
  // 只有 `upsert` 的 `includeCreator = false` 分支按「提交了才写」处理它。
  if (parsed.creatorId !== undefined) {
    patch.creator = parsed.creatorId
  }
  return patch
}

/** 上下文用户编号；没有登录上下文时是 `null`（写 `updater`/`creator` 为 NULL）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/**
 * `common_status` 的 `value → label`（与读侧同一份判据，含 `deleted = 0`）。
 *
 * 走**事务内**的谓词读端口：`create` / `upsert` 的响应要在写完之后立刻翻译状态，
 * 而池上的 `db.queries()` 在 PostgreSQL 上会看到事务外的快照 —— 那时字典行刚被
 * 同事务里的别处改掉的话，响应里的 `status_dictText` 会是旧文案。sql.js 单连接
 * 看不出这个差别（这也是只在一种方言上绿过的典型形态）。
 */
async function statusLabelsOf(
  db: PostDbConnection,
  session: OrmSession,
): Promise<ReadonlyMap<string, string>> {
  const rows = await db
    .queriesIn<{ value: unknown; label: unknown }>(session, DICT_DATA_MODEL, ['value', 'label'])
    .list({
      filters: [
        { kind: 'equals', property: 'dictType', value: COMMON_STATUS_DICT },
        { kind: 'equals', property: 'deleted', value: 0 },
      ],
    })
  return new Map(rows.map((row) => [String(row.value), String(row.label)]))
}

function textOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): string | null | undefined {
  const value = scalars.get(name)
  if (value === undefined) {
    return undefined
  }
  return value === null ? null : String(value)
}

function intOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): number | undefined {
  const value = scalars.get(name)
  return typeof value === 'number' ? value : optionalInt(value) ?? undefined
}

/**
 * `yyyy-MM-dd HH:mm:ss`，**本地墙钟**。
 *
 * 不用 `toISOString()`：那是 UTC，东八区会整体偏 8 小时；也不用 `Date` 直接入库
 * （`timestamp without time zone` 会让 `pg` 按本地时区解释，两种方言的结果又不同）。
 * 列在两种方言里都是文本/无时区时间，写文本是唯一在两边都稳定的形态。
 */
function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    + ` ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}

/**
 * Excel 导入的一行 → 标量映射（`string | number | null`）。
 *
 * `excel/operations.ts` 的 `convertRow` 已经按契约类型强转好了（整数是 `number`、
 * int64 是十进制字符串、布尔是 `boolean`、日期是文本）。这里只把它们收成
 * {@link validate} 与写库层认的三种类型：
 *
 * | 输入 | 输出 |
 * | --- | --- |
 * | `number` | 原样（int32 列） |
 * | `string`（int64 列，如 `id` / `userId`） | 字符串（写库层按 bigint 绑参） |
 * | `boolean` | `1` / `0`？**不**—— 岗位没有布尔列，遇到就打日志用的原文 |
 * | 其它 | `String(value)` |
 *
 * 布尔不转 `0/1` 是**故意的**：岗位契约里五个可写标量全是 string/integer，
 * 真出现布尔说明契约改了，而「静默转成 1/0」会让那次改动的错误延后到别处爆发。
 * 这里保留 `String(true)` = `"true"`，随后被 `legacyBodyInt`/`textOf` 判成非法 ——
 * 报错点仍然落在「这一列的类型不对」上。
 */
function scalarsOfImportRow(
  row: Readonly<Record<string, unknown>>,
): ReadonlyMap<string, string | number | null> {
  const scalars = new Map<string, string | number | null>()
  for (const name of WRITABLE_SCALARS) {
    if (!(name in row)) {
      continue
    }
    const value = row[name]
    if (value === null || value === undefined) {
      scalars.set(name, null)
      continue
    }
    if (typeof value === 'number') {
      scalars.set(name, value)
      continue
    }
    scalars.set(name, String(value))
  }
  return scalars
}
