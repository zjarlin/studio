/**
 * `/system/post` 的通用 CRUD 写侧：`create` / `upsert` / `update` / `delete` /
 * `delete-list`。
 *
 * 整条写路径落在平台通用实现 `PersistentCrudOperations` 上，外面套
 * `MetadataValidatedCrudMutationImpl` 的低代码契约校验：
 *
 * ```
 * POST /system/post/create
 *   → PersistentCrudOperations.create
 *       ├ withWriteContext(includeCreator = true)   ← 写 updater / creator
 *       ├ mutationSpi.prepareCreate                 ← LowcodeRuntimeValidator.validateModel("post", CREATE, …)
 *       ├ INSERT_ONLY
 *       └ 响应 = saveResult.modifiedEntity（**不回读**）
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
 */
import { affectedOf, bindId, repoOf } from '@zjarlin/entity-model/backend'
import { platformError, userIdOf, type CallContext } from '@zjarlin/platform-http/shared'
import {
  dateTimeText,
  isWritable,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacyIdGenerator,
  LowcodeContractResolver,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
  optional,
  optionalInt,
  optionalText,
  validateModelValues,
} from '@zjarlin/system-api/backend'
import { type EntityManager, In } from 'typeorm'
import type { PostDbConnection } from './post-read.ts'

/** `MODEL:post` 的契约键（`lowcode_runtime_contract.contract_key` 的后半段）。 */
const POST_MODEL_CODE = 'post'
const POST_ENTITY = 'Post'
const USER_POST_ENTITY = 'SystemUserPost'
const DICT_DATA_ENTITY = 'DictData'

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
 * 写响应的键集合（Jimmer `modifiedEntity`），**键序即声明序**。
 *
 * 三处与读侧不同，都来自 182 实测：
 *
 * 1. `status_dictText` 查不到字典时**整个键缺失**（读侧是空串）；
 * 2. `updater` / `creator` 与它们的 id 视图 `updaterId` / `creatorId` **同时**出现，
 *    值是裸 id 字符串（读侧根本没有这四个键 —— 契约 `MODEL:post` 的
 *    `fetchPaths` 是空数组）；
 * 3. 没提交过的列**键缺失**，`upsert` 命中已有行时尤其明显：
 *    `{"id":4,"code":"user","status":0}` 的响应里没有 `sort` / `remark`
 *    （库里明明是 4 / NULL）。
 *
 * 为什么除三个时间/主键外**全是可选**：这个接口描述的是 `writeView` 的求和形状
 * （「加载过且非 null 才有键」），不是某一个端点的定值。`code` 与 `status` 在
 * `create` / `upsert` 上运行期必然有值（契约里它们 `required && createWritable`，
 * 两条分支都先过 CREATE 阶段校验），由 `tests/post-write.test.ts` 逐条断言键集与键序，
 * 而不是靠类型去表达「这一次一定有」。
 */
export interface PostWriteView {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  /** 当前用户（`withWriteContext` 写入）；无登录上下文时缺键。 */
  readonly updater?: string
  /** `create` 恒在；`upsert` 只在提交了 `creatorId` 时在。 */
  readonly creator?: string
  /** 提交过就有；`code` 在 `create` / `upsert` 上必然有。 */
  readonly code?: string
  readonly name?: string
  readonly remark?: string
  readonly sort?: number
  /** 提交过就有；`create` / `upsert` 上必然有。 */
  readonly status?: number
  /** `updater` 的 id 视图：与 `updater` 同值同现。 */
  readonly updaterId?: string
  /** `creator` 的 id 视图：与 `creator` 同值同现。 */
  readonly creatorId?: string
  /** `common_status` 的翻译；字典里查不到时**没有这个键**。 */
  readonly status_dictText?: string
}

/** 岗位写侧。五条端点共用一份解析与一份视图，`create` 与 `upsert` 只在两处不同。 */
export class PostWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    private readonly db: PostDbConnection,
    contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(db)
  }

  /** `POST /system/post/create`。 */
  async create(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<PostWriteView> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('CREATE', contract, parsed.scalars)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const values = {
        id: bindId(id) ?? id,
        createTime: now,
        updateTime: now,
        updater: userId,
        creator: userId,
        code: textOf(parsed.scalars, 'code') ?? '',
        name: textOf(parsed.scalars, 'name') ?? null,
        remark: textOf(parsed.scalars, 'remark') ?? null,
        sort: intOf(parsed.scalars, 'sort') ?? null,
        status: intOf(parsed.scalars, 'status') ?? 0,
      }
      await repoOf(manager, POST_ENTITY).insert(values)
      return await this.writeView(manager, {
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
  async upsert(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<PostWriteView> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('UPSERT', contract, parsed.scalars)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const manager = session.manager()
      const existing = parsed.id === null ? undefined : await this.existingOf(manager, parsed.id)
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
        await repoOf(manager, POST_ENTITY).insert({
          id: bindId(id) ?? id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator,
          code: textOf(parsed.scalars, 'code') ?? '',
          name: textOf(parsed.scalars, 'name') ?? null,
          remark: textOf(parsed.scalars, 'remark') ?? null,
          sort: intOf(parsed.scalars, 'sort') ?? null,
          status: intOf(parsed.scalars, 'status') ?? 0,
        })
        return await this.writeView(manager, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          ...(creator === null ? {} : { creator }),
          scalars: parsed.scalars,
        })
      }
      await repoOf(manager, POST_ENTITY).update(
        { id: bindId(existing.id) ?? existing.id },
        patchOf(parsed, now, userId),
      )
      return await this.writeView(manager, {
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
   */
  async update(context: CallContext, body: Readonly<Record<string, unknown>>): Promise<number> {
    const parsed = parsePostBody(body)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    validate('UPDATE', contract, parsed.scalars)
    if (parsed.id === null) {
      throw new Error('更新岗位时缺少主键，无法执行 UPDATE_ONLY')
    }
    const now = currentTimestamp()
    return await this.db.transaction(async (session) =>
      affectedOf(
        await repoOf(session.manager(), POST_ENTITY).update(
          { id: bindId(parsed.id) ?? parsed.id },
          patchOf(parsed, now, userId),
        ),
      ))
  }

  /** `DELETE /system/post/delete?id=`：不存在回 `false`（不是 403、不是 404）。 */
  async delete(id: string): Promise<boolean> {
    return await this.db.transaction(async (session) => this.deleteAll(session.manager(), [id]))
  }

  /** `DELETE /system/post/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList(ids: readonly string[]): Promise<boolean> {
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(async (session) => this.deleteAll(session.manager(), distinct))
  }

  /** 中间表先清，再删主行；返回「主行是否有被删的」。 */
  private async deleteAll(manager: EntityManager, ids: readonly string[]): Promise<boolean> {
    const bound = ids.map((each) => bindId(each) ?? each)
    await repoOf(manager, USER_POST_ENTITY).delete({ postId: In(bound) })
    const removed = await repoOf(manager, POST_ENTITY).delete({ id: In(bound) })
    return affectedOf(removed) > 0
  }

  /** `upsert` 的「行存在吗」：只为拿 `id` 与预取的 `createTime`。 */
  private async existingOf(
    manager: EntityManager,
    id: string,
  ): Promise<{ readonly id: string; readonly createTime: string } | undefined> {
    // 读回 `create_time` 用的是**原始列值**：`pg` 把 `timestamp` 解析成 `Date`，
    // 直接 `String()` 会变成 `Sat Nov 21 …`（前端 `dayjs` 解析不了）。
    const rows: readonly { readonly id: unknown; readonly create_time: unknown }[] =
      await repoOf(manager, POST_ENTITY)
        .createQueryBuilder('p')
        .select([])
        .addSelect('CAST(p.id AS TEXT)', 'id')
        .addSelect('p.createTime', 'create_time')
        .where('CAST(p.id AS TEXT) = :postId', { postId: id })
        .limit(1)
        .getRawMany()
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    return { id: String(row.id), createTime: dateTimeText(row.create_time) ?? '' }
  }

  /** 写响应 = `modifiedEntity`；键序见 {@link PostWriteView}。 */
  private async writeView(
    manager: EntityManager,
    input: {
      readonly id: string
      readonly createTime: string
      readonly updateTime: string
      readonly updater: string | null
      readonly creator?: string
      readonly scalars: ReadonlyMap<string, string | number | null>
    },
  ): Promise<PostWriteView> {
    const labels = await statusLabelsOf(manager)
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

/** `UPDATE` 的赋值集：提交过的标量 + `updater`/`update_time` 的上下文覆盖。 */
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
function auditOf(context: CallContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/** `common_status` 的 `value → label`（与读侧同一份判据，含 `deleted = 0`）。 */
async function statusLabelsOf(manager: EntityManager): Promise<ReadonlyMap<string, string>> {
  const entity = repoOf(manager, DICT_DATA_ENTITY)
  const rows: readonly { readonly value: unknown; readonly label: unknown }[] = await entity
    .createQueryBuilder('dd')
    .select([])
    .addSelect('dd.value', 'value')
    .addSelect('dd.label', 'label')
    .where('dd.dictType = :statusDict', { statusDict: COMMON_STATUS_DICT })
    .andWhere('dd.deleted = :notDeleted', { notDeleted: 0 })
    .getRawMany()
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
