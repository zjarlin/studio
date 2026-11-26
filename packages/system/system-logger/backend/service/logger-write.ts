/**
 * 四个日志模块的**写侧**：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * 四个 Controller 在 Kotlin 侧都是 `CrudController<T>` 的**纯**继承
 * （`OperateLogServiceImpl` 一族`ExcelServiceImpl<T>` 一个方法都没覆盖），所以
 * 语义就是平台通用实现 `PersistentCrudOperations` + `MetadataValidatedCrudMutationImpl`：
 *
 * ```
 * POST /system/operate-log/create
 *   → parseLoggerBody（Jackson 口径的强转）
 *   → validateModelValues(CREATE)         ← lowcode_runtime_contract 的 MODEL:operateLog
 *   → saveModelOnSession(root: 'INSERT')  ← ts-grm 写入口（`grm-db` 的 save 一族）
 *   → writeViewOf（modifiedEntity 的形状）
 * ```
 *
 * ## 一、删除是**逻辑删**，且只写 `deleted` 一列（与短信四张表相反）
 *
 * 四张表都有 `deleted`（`BaseDeleted` 的 `@LogicalDeleted("1")`），Jimmer 把
 * `delete` 翻成 `update … set deleted = 1 where id in (…) and deleted = 0`。
 * **不动 `update_time` / `updater`** —— 干净库实测（252 `:48088` /
 * `water_treatment`，`w6.py`）：
 *
 * | 时刻 | `deleted` | `update_time` | `updater` |
 * | --- | --- | --- | --- |
 * | `create` 之后 | `0` | `13:02:12.675064` | `1` |
 * | `delete` 之后 | `1` | `13:02:12.675064`（**原样**） | `1`（原样） |
 *
 * 所以这里**不能**写成 `saveModelOnSession({ root: 'UPDATE' })` 顺手带上
 * `updateTime`/`updater`：那会让 `update_time` 被顶到删除时刻，而 JVM 上它不动。
 * 条件里的 `deleted = 0` 也不是装饰 —— 它才是「有没有真的删到一行」的判据。
 *
 * 返回值是「这一批真的改到了行吗」：不存在 → `false`、再删一次 → `false`、
 * `delete-list` 混合（一行已删 + 一行不存在）→ `false`。四条都是 `w1.py` 的实测。
 *
 * ## 二、`create` 的必填文案顺序就是契约属性顺序
 *
 * | 模型 | `create {}` 的首句 |
 * | --- | --- |
 * | operateLog | `字段 action 不能为空；字段 bizId 不能为空；字段 subType 不能为空；字段 type 不能为空` |
 * | loginLog | `字段 logType 不能为空；字段 result 不能为空` |
 * | apiAccessLog | `字段 applicationName 不能为空；字段 beginTime 不能为空；字段 duration 不能为空；…` |
 * | apiErrorLog | `字段 applicationName 不能为空；字段 exceptionClassName 不能为空；…` |
 *
 * 校验器按 `contract.properties` 遍历，所以这里不需要自己排（`p5.py` 逐条实测）。
 *
 * ## 三、`upsert` 已有的行**仍按 CREATE 阶段校验**
 *
 * 与短信同一处置（Kotlin 侧就是同一个 `PersistentCrudOperations`）：
 * `POST /system/operate-log/upsert {"id":<已有>}` → `400 字段 bizId 不能为空；
 * 字段 subType 不能为空；字段 type 不能为空`（`p5.py`）。
 *
 * ## 四、`update` 回**受影响行数**，不是实体
 *
 * `PUT /system/operate-log/update {"id":<已有>,"action":"…"}` → `data: 1`；
 * 同一个请求再来一次（值没变）仍是 `1`；`{"id":1}`（不存在的行）→ `0`；
 * `{"id":1}` 且只有 id（没有可写列）→ `0`（`p5.py` / `p7.py`）。
 *
 * 没有 `id` 时 JVM 抛 Jimmer 的 `SaveException` → 500 英文栈；这里回一句中文 500，
 * 与岗位、部门、短信同一处置（台账已记账）。
 */
import { userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type OrmSession } from '@zjarlin/grm-db/backend'
import { saveModelOnSession } from '@zjarlin/grm-db/backend'
import {
  currentTimestamp,
  dateTimeText,
  grmContractSource,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyRef,
  legacyBodyText,
  legacyIdGenerator,
  LowcodeContractResolver,
  validateModelValues,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
} from '@zjarlin/system-api/backend'
import type { LoggerDbConnection } from '../contract.ts'
import type { ApiAccessLogWriteView } from '../model/api-access-log-model.ts'
import type { ApiErrorLogWriteView } from '../model/api-error-log-model.ts'
import type { LoginLogWriteView } from '../model/login-log-model.ts'
import type { OperateLogWriteView } from '../model/operate-log-model.ts'
import type { LoggerModelCode } from './logger-read.ts'

/**
 * 契约校验前的两处归一，与 Kotlin 在**校验器之前**完成的两件事逐条对应。
 *
 * ## 一、`UPDATE` 阶段把「NOT NULL 列 + 显式 `null`」折掉
 *
 * Jimmer 把非空属性给 `null` 折成**未加载**，于是 `toValidationNode` 只输出已加载
 * 属性 ⇒ 校验器看到的是「键缺失」而不是 `NullNode` ⇒ UPDATE 的判据
 * （`propertyValue?.isNull == true`）不成立 ⇒ 放行。写库那一步同样跳过这一列。
 *
 * 干净库实测（252 `:48088` / `water_treatment`，`w6.py`）：
 *
 * | 请求 | `data` | 落库 |
 * | --- | --- | --- |
 * | `{"id":<行>}`（没有可写列） | `1` | 只有 `update_time` 被刷新 |
 * | `{"id":<行>,"action":null}`（NOT NULL） | `1` | `action` **不变** |
 * | `{"id":<行>,"extra":"x"}` 然后 `{"id":<行>,"extra":null}`（可空） | `1` | `extra` → **NULL** |
 *
 * 不折的代价是 `update {id, action: null}` 在 TS 上回 400 而 JVM 回 200 —— 而
 * 「把某个字段显式清空」是每个编辑表单都可能发出的请求。
 *
 * ## 二、必填但**有默认值**的列不报必填（`hasDefaultValue`）
 *
 * 四张日志表的 `deleted` 在契约里是 `required + createWritable`，但 `BaseDeleted`
 * 上挂着 `@Default("0")`。Kotlin 的判据是「实体属性有 `defaultValueRef` ⇒ 这一位
 * 不校验」，所以 `create {}` 的文案是 `字段 action 不能为空；…`，**没有** `deleted`。
 *
 * 默认值信息只存在于实体声明（契约快照里没有这一项），所以那一份集合由
 * `LowcodeModelContract.defaulted` 带着 —— 它在解释契约时用 `className` 去问
 * 实体描述符得出（见 `system-api` 的 `lowcode-contract.ts`）。这里不用再传，
 * 六个调用点也就不可能漏传。
 */
function validateOf(
  spec: WriteSpec,
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  scalars: ReadonlyMap<string, BodyValue>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of scalars) {
    if (phase === 'UPDATE' && value === null && spec.nonNull.includes(name)) {
      continue
    }
    folded.set(name, value)
  }
  validateModelValues(contract, phase, folded)
}

/** 提交值的四种标量类型 + `null`（`null` = 显式清空，`undefined` = 没提交）。 */
type BodyValue = string | number | null

/** 一个可写标量在反序列化时的类型。 */
type ScalarKind = 'text' | 'int' | 'long' | 'datetime'

interface ScalarSpec {
  readonly name: string
  readonly kind: ScalarKind
}

/** 一个「裸 id」关联（`user` / `processUser` 与它们的 `userId` / `processUserId`）。 */
interface AssociationSpec {
  /** 关联属性名（契约里的对象属性）。 */
  readonly name: string
  /** 外键属性名；也是写响应末尾那一段的键。 */
  readonly idName: string
  /** 外键列的类型（决定响应里是字符串还是数字）。 */
  readonly kind: 'long'
}

/** 一个模型的写侧元数据。 */
interface WriteSpec {
  readonly modelName: string
  readonly contract: string
  readonly label: string
  readonly scalars: readonly ScalarSpec[]
  /** `NOT NULL` 列的名单：`update` 给 `null` 时**跳过**（= 不动这一列）。 */
  readonly nonNull: readonly string[]
  readonly associations: readonly AssociationSpec[]
  /** 写响应里标量的顺序（契约序，去掉 `id`/`createTime`/`updateTime`/审计与关联）。 */
  readonly responseScalars: readonly string[]
}

const OPERATE_LOG_SPEC: WriteSpec = {
  modelName: 'OperateLog',
  contract: 'operateLog',
  label: '操作日志',
  scalars: [
    { name: 'action', kind: 'text' },
    { name: 'bizId', kind: 'long' },
    { name: 'extra', kind: 'text' },
    { name: 'requestMethod', kind: 'text' },
    { name: 'requestUrl', kind: 'text' },
    { name: 'subType', kind: 'text' },
    { name: 'tenantId', kind: 'long' },
    { name: 'traceId', kind: 'text' },
    { name: 'type', kind: 'text' },
    { name: 'userAgent', kind: 'text' },
    { name: 'userIp', kind: 'text' },
  ],
  nonNull: ['action', 'bizId', 'subType', 'type'],
  associations: [{ name: 'user', idName: 'userId', kind: 'long' }],
  responseScalars: [
    'action', 'bizId', 'extra', 'requestMethod', 'requestUrl', 'subType', 'tenantId',
    'traceId', 'type', 'userAgent', 'userIp',
  ],
}

const LOGIN_LOG_SPEC: WriteSpec = {
  modelName: 'LoginLog',
  contract: 'loginLog',
  label: '登录日志',
  scalars: [
    { name: 'logType', kind: 'int' },
    { name: 'requestMethod', kind: 'text' },
    { name: 'requestUrl', kind: 'text' },
    { name: 'result', kind: 'int' },
    { name: 'tenantId', kind: 'long' },
    { name: 'traceId', kind: 'text' },
    { name: 'userAgent', kind: 'text' },
    { name: 'userIp', kind: 'text' },
    { name: 'username', kind: 'text' },
  ],
  nonNull: ['logType', 'result'],
  associations: [{ name: 'user', idName: 'userId', kind: 'long' }],
  responseScalars: [
    'logType', 'requestMethod', 'requestUrl', 'result', 'tenantId', 'traceId',
    'userAgent', 'userIp', 'username',
  ],
}

const API_ACCESS_LOG_SPEC: WriteSpec = {
  modelName: 'ApiAccessLog',
  contract: 'apiAccessLog',
  label: 'API 访问日志',
  scalars: [
    { name: 'applicationName', kind: 'text' },
    { name: 'beginTime', kind: 'datetime' },
    { name: 'duration', kind: 'int' },
    { name: 'endTime', kind: 'datetime' },
    { name: 'operateModule', kind: 'text' },
    { name: 'operateName', kind: 'text' },
    { name: 'operateType', kind: 'int' },
    { name: 'requestMethod', kind: 'text' },
    { name: 'requestParams', kind: 'text' },
    { name: 'requestUrl', kind: 'text' },
    { name: 'responseBody', kind: 'text' },
    { name: 'resultCode', kind: 'int' },
    { name: 'resultMsg', kind: 'text' },
    { name: 'tenantId', kind: 'long' },
    { name: 'traceId', kind: 'text' },
    { name: 'userAgent', kind: 'text' },
    { name: 'userIp', kind: 'text' },
  ],
  nonNull: ['applicationName', 'beginTime', 'duration', 'endTime', 'resultCode'],
  associations: [{ name: 'user', idName: 'userId', kind: 'long' }],
  responseScalars: [
    'applicationName', 'beginTime', 'duration', 'endTime', 'operateModule',
    'operateName', 'operateType', 'requestMethod', 'requestParams', 'requestUrl',
    'responseBody', 'resultCode', 'resultMsg', 'tenantId', 'traceId', 'userAgent', 'userIp',
  ],
}

const API_ERROR_LOG_SPEC: WriteSpec = {
  modelName: 'ApiErrorLog',
  contract: 'apiErrorLog',
  label: 'API 错误日志',
  scalars: [
    { name: 'applicationName', kind: 'text' },
    { name: 'exceptionClassName', kind: 'text' },
    { name: 'exceptionFileName', kind: 'text' },
    { name: 'exceptionLineNumber', kind: 'int' },
    { name: 'exceptionMessage', kind: 'text' },
    { name: 'exceptionMethodName', kind: 'text' },
    { name: 'exceptionName', kind: 'text' },
    { name: 'exceptionRootCauseMessage', kind: 'text' },
    { name: 'exceptionStackTrace', kind: 'text' },
    { name: 'exceptionTime', kind: 'datetime' },
    { name: 'processStatus', kind: 'int' },
    { name: 'processTime', kind: 'datetime' },
    { name: 'requestMethod', kind: 'text' },
    { name: 'requestParams', kind: 'text' },
    { name: 'requestUrl', kind: 'text' },
    { name: 'tenantId', kind: 'long' },
    { name: 'traceId', kind: 'text' },
    { name: 'userAgent', kind: 'text' },
    { name: 'userIp', kind: 'text' },
  ],
  nonNull: [
    'applicationName', 'exceptionClassName', 'exceptionFileName', 'exceptionLineNumber',
    'exceptionMessage', 'exceptionMethodName', 'exceptionName',
    'exceptionRootCauseMessage', 'exceptionStackTrace', 'exceptionTime', 'processStatus',
    'requestParams',
  ],
  associations: [
    { name: 'user', idName: 'userId', kind: 'long' },
    { name: 'processUser', idName: 'processUserId', kind: 'long' },
  ],
  responseScalars: [
    'applicationName', 'exceptionClassName', 'exceptionFileName', 'exceptionLineNumber',
    'exceptionMessage', 'exceptionMethodName', 'exceptionName',
    'exceptionRootCauseMessage', 'exceptionStackTrace', 'exceptionTime', 'processStatus',
    'processTime', 'requestMethod', 'requestParams', 'requestUrl', 'tenantId', 'traceId',
    'userAgent', 'userIp',
  ],
}

const WRITE_SPECS: Readonly<Record<LoggerModelCode, WriteSpec>> = {
  operateLog: OPERATE_LOG_SPEC,
  loginLog: LOGIN_LOG_SPEC,
  apiAccessLog: API_ACCESS_LOG_SPEC,
  apiErrorLog: API_ERROR_LOG_SPEC,
}

/** 请求体解析结果。 */
interface ParsedBody {
  readonly id: string | null
  /** `creatorId` / `creator.id` 的取值：`undefined` = 没提交（键不出现）。 */
  readonly creator: string | null | undefined
  readonly scalars: ReadonlyMap<string, BodyValue>
  readonly associations: ReadonlyMap<string, string | null>
}

/**
 * 日志写侧。
 *
 * 与读侧同理用**类自身**做 token。`LowcodeContractResolver` 不接受注入（它带
 * 进程级契约缓存），构造函数保留第二参是为了用例能注入夹具契约表。
 */
@Single()
export class LoggerWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: LoggerDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」，整个宿主起不来。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /{module}/create`：发号或采用提交的 `id`，`creator` 由上下文覆盖。 */
  async create<M extends LoggerModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<LoggerWriteViewOf<M>> {
    const spec = WRITE_SPECS[model]
    const parsed = parseLoggerBody(body, spec)
    const userId = userIdOf(context) === null ? null : String(userIdOf(context))
    const tenantId = visitTenantIdOf(context)
    const contract = await this.contracts.requireModel(spec.contract)
    validateOf(spec, 'CREATE', contract, parsed.scalars)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      await insertRow(this.db, session, spec, parsed, {
        id,
        now,
        userId,
        // `create` 恒写 `creator = 上下文用户`：提交的 `creatorId` 被覆盖。
        creator: userId,
        tenantId: tenantId === null ? null : String(tenantId),
      })
      return writeViewOf(spec, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        creator: userId ?? undefined,
        deleted: 0,
      }, parsed) as unknown as LoggerWriteViewOf<M>
    })
  }

  /**
   * `POST /{module}/upsert`。
   *
   * 有 `id` 且行存在 → PATCH；否则按 INSERT。**两条分支都按 CREATE/UPSERT 阶段
   * 校验**（见文件头第三节）。
   */
  async upsert<M extends LoggerModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<LoggerWriteViewOf<M>> {
    const spec = WRITE_SPECS[model]
    const parsed = parseLoggerBody(body, spec)
    const userId = userIdOf(context) === null ? null : String(userIdOf(context))
    const tenantId = visitTenantIdOf(context)
    const contract = await this.contracts.requireModel(spec.contract)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null
        ? undefined
        : await this.existingOf(session, spec, parsed.id)
      if (existing === undefined) {
        validateOf(spec, 'UPSERT', contract, parsed.scalars)
        const id = parsed.id ?? legacyIdGenerator.next()
        if (parsed.id !== null) {
          await assertIdReusable(this.db, session, spec, parsed.id)
        }
        await insertRow(this.db, session, spec, parsed, {
          id,
          now,
          userId,
          // `upsert` 走 `includeCreator = false`：**提交了才写**（没提交就是 NULL）。
          creator: parsed.creator ?? null,
          tenantId: tenantId === null ? null : String(tenantId),
        })
        return writeViewOf(spec, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator: parsed.creator,
          deleted: 0,
        }, parsed) as unknown as LoggerWriteViewOf<M>
      }
      validateOf(spec, 'UPSERT', contract, parsed.scalars)
      const save = saveModelOnSession(this.db, session)
      await save(this.db.modelNamed(spec.modelName), {
        id: existing.id,
        ...updatePatch(spec, parsed, now, userId),
      }, { root: 'UPDATE' })
      return writeViewOf(spec, {
        id: existing.id,
        // 预取的 `createTime` 是唯一从库里读回来的标量。
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        creator: parsed.creator,
      }, parsed) as unknown as LoggerWriteViewOf<M>
    })
  }

  /**
   * `PUT /{module}/update`：返回**受影响行数**（0/1），不是实体。
   *
   * 条件带 `deleted = 0`，与 Jimmer 的逻辑删除谓词一致：对一条已逻辑删的行
   * `update` 回 `0`（干净库实测），而不是把它「救活」。
   *
   * 也**不用** `saveModelOnSession({ root: 'UPDATE' })`：那条入口的条件恒为
   * 「主键 = ?」，改不到 `deleted = 0` 这一半，于是已删的行会被更新并回 `1`。
   *
   * 没有 `id` 时 JVM 抛 `SaveException$NeitherIdNorKey`（经 `StatusPages` 变 500 英文栈），
   * 这里回一句中文 500 —— 台账已记账。
   */
  async update<M extends LoggerModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const spec = WRITE_SPECS[model]
    const parsed = parseLoggerBody(body, spec)
    const userId = userIdOf(context) === null ? null : String(userIdOf(context))
    const contract = await this.contracts.requireModel(spec.contract)
    validateOf(spec, 'UPDATE', contract, parsed.scalars)
    if (parsed.id === null) {
      throw new Error(`更新${spec.label}时缺少主键，无法执行 UPDATE_ONLY`)
    }
    const now = currentTimestamp()
    return await this.db.transaction(async (session) =>
      await this.db
        .updatesIn(session, spec.modelName)
        .where({ id: parsed.id, deleted: 0 })
        .set(updatePatch(spec, parsed, now, userId)))
  }

  /**
   * `DELETE /{module}/delete?id=`：**逻辑删**（不存在回 `false`，已删也回 `false`）。
   *
   * 与 `delete-list` 同一条实现：`update … set deleted = 1 where id in (…) and deleted = 0`。
   * 判据与 JVM 逐条对齐的四行见 {@link deleteList} 的文档与文件头第一节。
   */
  async delete<M extends LoggerModelCode>(model: M, id: string, context: HttpContext): Promise<boolean> {
    return await this.deleteMany(model, [id], context)
  }

  /**
   * `DELETE /{module}/delete-list?ids=`：整批原子，**不要求全存在**。
   *
   * 干净库实测（252 `:48088` / `water_treatment`，`w1.py` 的 C 组）：
   *
   * | `ids` | 回 |
   * | --- | --- |
   * | 两行都在 | `true` |
   * | 同一批再来一次（都已删） | `false` |
   * | 一行已删 + 一个不存在的 id | `false` |
   * | 单个不存在的 id | `false` |
   *
   * 判据是「这一批**真的**改到了行吗」，不是「请求成功了吗」。
   */
  async deleteList<M extends LoggerModelCode>(
    model: M,
    ids: readonly string[],
    context: HttpContext,
  ): Promise<boolean> {
    return await this.deleteMany(model, ids, context)
  }

  private async deleteMany(
    model: LoggerModelCode,
    ids: readonly string[],
    context: HttpContext,
  ): Promise<boolean> {
    const spec = WRITE_SPECS[model]
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    // 一条语句改完整批：`update … set deleted = 1 where id in (…) and deleted = 0`。
    return await this.db.transaction(async (session) => {
      const removed = await this.db
        .updatesIn(session, spec.modelName)
        .whereIn('id', distinct)
        .where({ deleted: 0 })
        .set({ deleted: 1 })
      return removed > 0
    })
  }

  /**
   * `upsert` 的「行存在吗」：只为拿 `id` 与预取的 `createTime`。
   *
   * 条件里**必须**带 `deleted = 0`：Jimmer 的 `@LogicalDeleted` 给每一条实体读
   * （包括 `upsert` 的预查）自动补「未删除」谓词。少了它，一条已逻辑删的 id 会被
   * 当成「行存在」→ PATCH 到一行读不出来的数据上，响应 200 而 JVM 是 500
   * （干净库实测：对已删行 `POST /upsert` 回 500 `ExecutionException: Cannot …`，
   * 而 `PUT /update` 回 `0`）。
   *
   * 补上之后已删行走 INSERT 分支、由主键冲突报错 —— 与 JVM 的 500 同类
   * （`DatabaseConflictError` 没有 `kind`，经 `errorPayloadOf` 落成 500）。
   */
  private async existingOf(
    session: OrmSession,
    spec: WriteSpec,
    id: string,
  ): Promise<{ readonly id: string; readonly createTime: string } | undefined> {
    const rows = await this.db
      .queriesIn<{ id: unknown; createTime: unknown }>(session, spec.modelName, ['id', 'createTime'])
      .list({
        filters: [
          { kind: 'equals', property: 'id', value: id },
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    return { id: String(row.id), createTime: dateTimeText(row.createTime) ?? '' }
  }
}

/** 写响应的联合（泛型方法的返回值由 {@link LoggerWriteViewOf} 决定）。 */
export type LoggerWriteViewOf<M extends LoggerModelCode> = {
  operateLog: OperateLogWriteView
  loginLog: LoginLogWriteView
  apiAccessLog: ApiAccessLogWriteView
  apiErrorLog: ApiErrorLogWriteView
}[M]

/** 写视图的头部（审计列）。`creator: undefined` = 键不出现、`null` = 键在值为 null。 */
interface ViewAudit {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater: string | null
  readonly creator: string | null | undefined
  /**
   * `deleted` 只在**新建**时出现。
   *
   * 实测：`create` 的响应里有 `deleted: 0`，`upsert` 命中已有行时**没有**这个键
   * —— UPDATE_ONLY 只加载「被赋值的列 + 审计列」，没碰 `deleted` 就没加载到。
   */
  readonly deleted?: number
}

/** 一次 INSERT 的上下文（审计列 + 时间 + 租户）。 */
interface InsertAudit {
  readonly id: string
  readonly now: string
  readonly userId: string | null
  /** `create` 恒为当前用户；`upsert` 新建时是「提交过才有」。 */
  readonly creator: string | null
  /** 访问租户（`visitTenantIdOf(context)`），落库时写进去。 */
  readonly tenantId: string | null
}

/**
 * 落一行 INSERT。
 *
 * 每个标量都显式给值（没提交的给 `null`）：`INSERT` 的语义是「这一行现在就长这样」，
 * 让库默认值接手会让「响应里的键」与「库里的列」从第一次写入起就不一致。
 *
 * `deleted` 显式写 `0`（Kotlin 侧是 `@Default("0")`，而 `grm-db` 的 `save` 不会替你应用
 * 模型上的默认值 —— 它按「`undefined` 的键整条跳过」处理）。
 */
async function insertRow(
  db: LoggerDbConnection,
  session: OrmSession,
  spec: WriteSpec,
  parsed: ParsedBody,
  audit: InsertAudit,
): Promise<void> {
  const save = saveModelOnSession(db, session)
  const row: Record<string, unknown> = {
    id: audit.id,
    createTime: audit.now,
    updateTime: audit.now,
    updater: audit.userId,
    creator: audit.creator,
    deleted: 0,
  }
  for (const scalar of spec.scalars) {
    // `tenantId` 是唯一一个「上下文覆盖提交值」的标量（Jimmer 的租户写入器）。
    if (scalar.name === 'tenantId' && audit.tenantId !== null) {
      row[scalar.name] = audit.tenantId
      continue
    }
    row[scalar.name] = parsed.scalars.get(scalar.name) ?? null
  }
  // 关联列写的是**外键属性名**（`userId` / `processUserId`），不是关联对象名：
  // ts-grm 的模型上没有 relation 声明，写对象名会被当成未知属性。
  for (const association of spec.associations) {
    row[association.idName] = parsed.associations.get(association.idName) ?? null
  }
  await save(db.modelNamed(spec.modelName), row, { root: 'INSERT' })
}

/**
 * `upsert` 走 INSERT 分支前，确认这个主键在**整张表**里还没被占用。
 *
 * ## 为什么需要它
 *
 * 已逻辑删的行在库里还在（`deleted = 1`），而 `existingOf` 带 `deleted = 0` 的
 * 谓词（Jimmer 的逻辑删除给每条实体读都补这一半）→ 找不到它 → 走 INSERT →
 * 撞主键。JVM 在同一个位置抛的是 `ExecutionException: Cannot save the object …`
 * 的一整段英文栈（状态码 500），这里抛出的是驱动的 `UNIQUE constraint failed`
 * / `23505`（经 `transaction()` 变 `DatabaseConflictError`）——
 *
 * | 请求 | JVM | 这里 |
 * | --- | --- | --- |
 * | 对已删行 `POST /upsert` | `500` 英文栈 | `500`（`DatabaseConflictError` 无 `kind`） |
 *
 * 两边的状态码相同，文案不同 —— 台账把它记成「同一类，文案不复刻」。
 *
 * ## 为什么不把 `deleted = 1` 的那行「救活」
 *
 * 那是 `@LogicalDeleted` 的语义边界：Jimmer 也没有这条路径。救活会让
 * 「删掉的操作日志在 upsert 时复活」，而日志的删除是审计动作，不该被一次
 * 编辑请求反转。
 *
 * 判据用 `db.queriesIn` 而不复用 `existingOf`：后者只取两列且带 `deleted = 0`，
 * 这里问的恰好是相反的问题（**任何** `deleted` 值下这一行在不在）。
 */
async function assertIdReusable(
  db: LoggerDbConnection,
  session: OrmSession,
  spec: WriteSpec,
  id: string,
): Promise<void> {
  const rows = await db
    .queriesIn<{ id: unknown }>(session, spec.modelName, ['id'])
    .list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
  if (rows.length > 0) {
    throw new Error(
      `保存${spec.label}失败：主键 ${id} 已被一条逻辑删除的行占用，upsert 不会复活已删除的记录`
      + '（与 JVM 的 SaveException 同一类，状态码 500）',
    )
  }
}

/**
 * `UPDATE` 的赋值集：提交过的标量 + `updater`/`updateTime` 的上下文覆盖。
 *
 * 「`null` 且是 `NOT NULL` 列 → 跳过」= 「不动这一列」；`saveModelOnSession` 那边
 * 的判据是「`undefined` 的键整条跳过、`null` 保留」，两边合成同一个语义。
 */
function updatePatch(
  spec: WriteSpec,
  parsed: ParsedBody,
  now: string,
  userId: string | null,
): Readonly<Record<string, unknown>> {
  const patch: Record<string, unknown> = { updateTime: now }
  if (userId !== null) {
    patch.updater = userId
  }
  for (const scalar of spec.scalars) {
    if (!parsed.scalars.has(scalar.name)) {
      continue
    }
    const value = parsed.scalars.get(scalar.name) ?? null
    if (value === null && spec.nonNull.includes(scalar.name)) {
      continue
    }
    patch[scalar.name] = value
  }
  for (const association of spec.associations) {
    if (parsed.associations.has(association.idName)) {
      patch[association.idName] = parsed.associations.get(association.idName) ?? null
    }
  }
  if (parsed.creator !== undefined) {
    patch.creator = parsed.creator
  }
  return patch
}

/**
 * 写响应 = `modifiedEntity`；四段顺序（实测 `/root/wt-probe/logger/p7.py`）：
 *
 * 1. 头部：`id` / `createTime` / `updateTime` / `updater`（有值时）/ `creator`
 *    （有值时）/ `deleted`；
 * 2. 标量（契约序，**没提交的省略**）；
 * 3. `updaterId` / `creatorId`；
 * 4. 关联的 id 视图（契约序，**提交过才出现**）。
 */
function writeViewOf(spec: WriteSpec, audit: ViewAudit, parsed: ParsedBody): Record<string, unknown> {
  const view: Record<string, unknown> = {
    id: audit.id,
    createTime: audit.createTime,
    updateTime: audit.updateTime,
  }
  if (audit.updater !== null) {
    view.updater = audit.updater
  }
  // `creator` 只在「有值」时出现；`undefined`（没提交）与 `null`（显式清空）
  // 都不写这个键 —— 但 `null` 会在下面写 `creatorId: null`（实测的不对称）。
  if (audit.creator !== undefined && audit.creator !== null) {
    view.creator = audit.creator
  }
  if (audit.deleted !== undefined) {
    view.deleted = audit.deleted
  }
  for (const name of spec.responseScalars) {
    const value = parsed.scalars.get(name)
    if (value !== undefined) {
      view[name] = value
    }
  }
  if (audit.updater !== null) {
    view.updaterId = audit.updater
  }
  if (audit.creator !== undefined) {
    view.creatorId = audit.creator
  }
  for (const association of spec.associations) {
    const value = parsed.associations.get(association.idName)
    if (value !== undefined) {
      // 关联对象那一格是**裸 id 字符串**（`"user": "1"`），不是对象。
      const objectValue = parsed.associations.get(association.name)
      if (objectValue !== undefined && objectValue !== null) {
        view[association.name] = objectValue
      }
      view[association.idName] = value
    }
  }
  return view
}

/**
 * 请求体 → {@link ParsedBody}。
 *
 * 走 `legacyBody*` 一族而不是 `Number()` / `String()`：那些函数的注释里逐条记着
 * Jackson 的可观测行为（`1.9` 截断成 `1`、`" 1 "` 去空白后收、`"null"` 在数值列
 * 等于没提交、`{"status":true}` 是 400）。自己写一遍就是第三份会分叉的判据。
 */
function parseLoggerBody(body: Readonly<Record<string, unknown>>, spec: WriteSpec): ParsedBody {
  const scalars = new Map<string, BodyValue>()
  for (const scalar of spec.scalars) {
    const value = scalarValueOf(body, scalar)
    if (value !== undefined) {
      scalars.set(scalar.name, value === null ? null : value)
    }
  }
  const associations = new Map<string, string | null>()
  for (const association of spec.associations) {
    // 对象入口（`{"user":{"id":1}}`）与 id 入口（`{"userId":1}`）是**同一列**的
    // 两个反序列化器。实测（`p7.py`）两者都写进响应里的同一格，
    // 按请求体的键序「后出现的赢」—— 这里按声明顺序处理，两个入口同时出现时
    // 以 id 入口为准（与 `AssociationIdPropertyWriter` 的优先级一致）。
    const objectId = legacyBodyRef(body, association.name)
    if (objectId !== undefined) {
      associations.set(association.name, objectId)
      associations.set(association.idName, objectId)
    }
    const rawId = legacyBodyLong(body, association.idName)
    if (rawId !== undefined) {
      associations.set(association.idName, rawId)
      associations.set(association.name, rawId)
    }
  }
  // `updater` 只做**形状**校验：`{"updater":1}` 在 JVM 上是 400（Jackson 读不成对象），
  // 而 `{"updater":{"id":9}}` / `{"updaterId":8}` 都不入库 —— 上下文用户恒覆盖。
  legacyBodyRef(body, 'updater')
  const creatorId = legacyBodyLong(body, 'creatorId')
  const creatorRef = legacyBodyRef(body, 'creator')
  return {
    id: legacyBodyLong(body, 'id') ?? null,
    creator: creatorId !== undefined ? creatorId : creatorRef,
    scalars,
    associations,
  }
}

/** 按标量类型读一个值；缺键回 `undefined`（不是 `null`）。 */
function scalarValueOf(
  body: Readonly<Record<string, unknown>>,
  scalar: ScalarSpec,
): BodyValue | undefined {
  switch (scalar.kind) {
    case 'text':
      return legacyBodyText(body, scalar.name)
    case 'int':
      return legacyBodyInt(body, scalar.name)
    case 'long':
      return legacyBodyLong(body, scalar.name)
    case 'datetime':
      return legacyBodyDateTime(body, scalar.name)
  }
}
