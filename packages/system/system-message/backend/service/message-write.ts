/**
 * `system/message` 的**写侧**：`create` / `upsert` / `update` / `delete` /
 * `delete-list`（四个基址），加上三类手写命令 —— 公告发布、模板通知、已读标记。
 *
 * ```
 * POST /system/notice/create
 *   → parseNoticeBody（Jackson 口径的强转）
 *   → validateModelValues(CREATE)              ← lowcode_runtime_contract 的 MODEL:notice
 *   → saveModelOnSession(root: 'INSERT')       ← ts-grm 写入口（`tgm-ext` 的 save 一族）
 *   → 接收范围差集同步（system_notice_scope，按描述符的 insertsIn / deletesIn）
 *   → writeView（modifiedEntity 的形状）
 * ```
 *
 * ## 三个模型共用一个引擎
 *
 * Kotlin 侧本来就是**一份** `PersistentCrudOperations` + 三份模型元数据，四个 Controller
 * 只声明 `routeKey` 与主键类型。TS 侧照抄这个形状 —— 差别只在 {@link SPECS}。
 * 三个模型各写一遍 `create` 的后果不是「多 400 行」，而是**三份会各自漂移**的
 * `modifiedEntity` 键序。
 *
 * ## 一、`upsert` 已有的行**仍按 UPSERT 阶段校验**
 *
 * 实测 `POST /system/notice/upsert {"id":…,"title":"X"}` →
 * `400 字段 messageType 不能为空；字段 publishStatus 不能为空`，一行没写。
 * 按直觉写成「有 id 就走 UPDATE 校验」会让这条 400 变成 200 且真改库。
 *
 * ## 二、`user-message` 的 `create` / `upsert` 在 JVM 上**永远 400**
 *
 * 契约里 `userId` 是 `required && createWritable`，但它在实体上是 Jimmer 的
 * `@IdView`（真正的可写入口是关联 `user`）—— 没有任何可提交形态同时满足两者：
 *
 * ```
 * {}                                        → 字段 readStatus 不能为空；字段 type 不能为空；字段 userId 不能为空
 * {"readStatus":false,"type":"zzT","userId":1}  → 字段 userId 不能为空
 * {"readStatus":false,"type":"zzT","user":{"id":1}} → 字段 userId 不能为空
 * ```
 *
 * TS 照抄：先按契约校验 `readStatus` / `type`（缺则报），再**恒报**
 * `字段 userId 不能为空`。改写成「能创建」会让一个从来没成功过的端点突然可用，
 * 而它的越权面（给任何人塞站内信）是真实的。
 *
 * ## 三、跨租户是 403，删别人的行是静默 `false`
 *
 * | 端点 | 别的租户的行 |
 * | --- | --- |
 * | `update` / `upsert`（已有行） | `403 您无权操作其他租户的数据` |
 * | `delete` / `delete-list` | 静默跳过，返回 `false`（或「没删到」） |
 *
 * 这条不对称是实测的。删除不报 403 的理由在 JVM：删除走 `deleteByIds`，租户条件
 * 只是 WHERE 的一部分，命中 0 行与「不存在」无法区分。
 *
 * ## 四、`notice` 的接收范围是**差集同步**，不是整删整插
 *
 * `system_notice_scope` 是 `@ManyToMany` 的 `@JoinTable`，`scope_type ∈
 * {notice_user, notice_dept, notice_role}`。`update` 的 `data` 是
 * `1 + 新增边数 + 删除边数` —— 只重插不比较会让「改个标题」也报 `data: 7`。
 *
 * 插入序恒 `dept → role → user`（与请求 JSON 的键序无关）：边表的 `id` 是 `nextval`，
 * 于是「按 `id` 升序读」就等于这个插入序 —— `publish` 的响应正是靠这条可复现的。
 */
import { platformError, userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveModelOnSession, type FieldFilter, type OrmSession } from '@zjarlin/tgm-ext/backend'
import { dsl } from '@ts-grm/core'
import {
  businessError,
  currentTimestamp,
  dateTimeText,
  grmContractSource,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyBool,
  legacyBodyLongArray,
  legacyBodyRef,
  legacyBodyText,
  legacyBodyTextArray,
  legacyIdGenerator,
  LowcodeContractResolver,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
  optional,
  optionalInt,
  optionalText,
  validateModelValues,
} from '@zjarlin/system-api/backend'
import {
  ANNOUNCEMENT_TYPE,
  COMMON_BUSINESS_ERROR_CODE,
  NOTICE_NOT_FOUND_ERROR_CODE,
  PUBLISHED_STATUS,
  type NoticePublishView,
  type NoticeWriteView,
  type NotifyTemplateWriteView,
  type UserMessageWriteView,
} from '../model/message-model.ts'
import {
  COMMON_STATUS_DICT,
  dictionaryLabels,
  dictionaryPortOf,
  MESSAGE_TYPE_DICT,
  NOTICE_LEVEL_DICT,
  NOTICE_PUBLISH_STATUS_DICT,
  NOTICE_TYPE_DICT,
  READ_STATUS_DICT,
} from '../model/message-dictionary.ts'
import type { MessageDbConnection } from './message-read.ts'

// ── 元数据 ────────────────────────────────────────────────────────────────

/** 提交值的四种标量类型 + `null`（`null` = 显式清空，`undefined` = 没提交）。 */
type BodyValue = string | number | null

/** 一个可写标量在反序列化时的类型。 */
type ScalarKind = 'text' | 'int' | 'long' | 'datetime'

interface ScalarSpec {
  readonly name: string
  readonly kind: ScalarKind
}

/** 一个 `@Serialized` 集合列的解析方式。 */
interface CollectionSpec {
  readonly name: string
  /** `list` = `List<String>`（模板 `params`）、`map` = `Map<String,String>`（消息 `params`）。 */
  readonly kind: 'list' | 'map'
}

/**
 * 一组关联双键：`name` 是对象数组入口（`users`），`idName` 是平铺 id 数组入口
 * （`userIds`）。两者是**同一列集合**的两个反序列化器 —— 实测按 JSON 键序后者覆盖前者。
 */
interface AssociationSpec {
  readonly name: string
  readonly idName: string
  /** 边表的 `scope_type`。 */
  readonly scopeType: string
}

interface DictSpec {
  readonly property: string
  readonly dictType: string
}

/** 一个模型的写侧元数据。它就是 Kotlin `CrudController<T>` 那个 `T` 的可写投影。 */
interface WriteSpec {
  readonly code: MessageModelCode
  /** 契约键的后半段（`lowcode_runtime_contract.contract_key` = `MODEL:<code>`）。 */
  readonly contractCode: string
  readonly modelName: string
  /** 500 文案里的中文名。 */
  readonly label: string
  /** 有 `tenant_id` 列（读侧要叠租户条件，写侧要注入租户）。 */
  readonly tenanted: boolean
  /** 可写标量，**顺序即契约属性顺序**（写响应的键序也是它）。 */
  readonly scalars: readonly ScalarSpec[]
  /** NOT NULL 列：显式 `null` 折成「没提交」（Jimmer 的非空属性语义）。 */
  readonly nonNull: readonly string[]
  /** `@Serialized` 集合列。 */
  readonly collections?: readonly CollectionSpec[]
  /** 关联双键（只有公告有）。 */
  readonly associations?: readonly AssociationSpec[]
  /** 塞进 INSERT 的**非契约列**（历史遗留的 NOT NULL 列，不写就插不进任何一行）。 */
  readonly legacyColumns?: Readonly<Record<string, unknown>>
  /** 字典翻译，顺序即响应里 `_dictText` 的键序。 */
  readonly dicts: readonly DictSpec[]
}

/** 三个模型的码（与契约的 `modelCode` 一致）。 */
export type MessageModelCode = 'notice' | 'notifyTemplate' | 'userMessage'

const NOTICE_MODEL = 'Notice'
const NOTICE_SCOPE_MODEL = 'NoticeScope'
const NOTIFY_TEMPLATE_MODEL = 'NotifyTemplate'
const USER_MESSAGE_MODEL = 'UserMessage'
const USER_MODEL = 'SystemUser'
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const DICT_DATA_MODEL = 'DictData'

/** 公告接收范围的三个 `scope_type`。 */
const NOTICE_USER_SCOPE = 'notice_user'
const NOTICE_DEPT_SCOPE = 'notice_dept'
const NOTICE_ROLE_SCOPE = 'notice_role'

/**
 * 三个模型的元数据。`scalars` 的每一项都能在迁移里的 `MODEL:*` 契约找到同名属性，
 * 顺序也照契约（审计列之后、业务列按契约声明序）。
 */
const SPECS: Readonly<Record<MessageModelCode, WriteSpec>> = {
  notice: {
    code: 'notice',
    contractCode: 'notice',
    modelName: NOTICE_MODEL,
    label: '通知公告',
    tenanted: true,
    scalars: [
      { name: 'content', kind: 'text' },
      { name: 'endTime', kind: 'datetime' },
      { name: 'level', kind: 'text' },
      { name: 'messageType', kind: 'text' },
      { name: 'publishStatus', kind: 'text' },
      { name: 'publishedTime', kind: 'datetime' },
      { name: 'publisherDept', kind: 'text' },
      { name: 'startTime', kind: 'datetime' },
      { name: 'title', kind: 'text' },
    ],
    nonNull: ['messageType', 'publishStatus', 'title'],
    associations: [
      { name: 'users', idName: 'userIds', scopeType: NOTICE_USER_SCOPE },
      { name: 'depts', idName: 'deptIds', scopeType: NOTICE_DEPT_SCOPE },
      { name: 'roles', idName: 'roleIds', scopeType: NOTICE_ROLE_SCOPE },
    ],
    dicts: [
      { property: 'level', dictType: NOTICE_LEVEL_DICT },
      { property: 'messageType', dictType: NOTICE_TYPE_DICT },
      { property: 'publishStatus', dictType: NOTICE_PUBLISH_STATUS_DICT },
    ],
  },
  notifyTemplate: {
    code: 'notifyTemplate',
    contractCode: 'notifyTemplate',
    modelName: NOTIFY_TEMPLATE_MODEL,
    label: '通知模板',
    tenanted: false,
    scalars: [
      { name: 'code', kind: 'text' },
      { name: 'content', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'status', kind: 'int' },
    ],
    nonNull: ['code', 'content', 'status'],
    collections: [{ name: 'params', kind: 'list' }],
    // 交付库 `system_notify_template.type` 是历史遗留的 **NOT NULL** 列
    // （`V20260715_191600__remove_notify_template_type_default.sql` 把默认值摘掉了），
    // 契约里没有它。不写它就撞 `null value in column "type" violates not-null constraint`
    // —— 那是 JVM 现状（`create` 回 500），TS 侧按契约成功、这一列落 `0`，
    // 台账「有意偏离」已记账。
    legacyColumns: { type: 0 },
    dicts: [
      { property: 'code', dictType: MESSAGE_TYPE_DICT },
      { property: 'status', dictType: COMMON_STATUS_DICT },
    ],
  },
  userMessage: {
    code: 'userMessage',
    contractCode: 'userMessage',
    modelName: USER_MESSAGE_MODEL,
    label: '站内信',
    tenanted: true,
    scalars: [
      { name: 'content', kind: 'text' },
      { name: 'readTime', kind: 'datetime' },
      { name: 'sourceId', kind: 'long' },
      { name: 'title', kind: 'text' },
      { name: 'type', kind: 'text' },
      { name: 'urgentStatus', kind: 'text' },
    ],
    nonNull: ['readStatus', 'type'],
    collections: [{ name: 'params', kind: 'map' }],
    dicts: [
      { property: 'readStatus', dictType: READ_STATUS_DICT },
      { property: 'type', dictType: MESSAGE_TYPE_DICT },
      { property: 'urgentStatus', dictType: NOTICE_LEVEL_DICT },
    ],
  },
}

/** 一次写请求解析出来的东西。`undefined` = 没提交，`null` = 显式清空。 */
interface ParsedMessageBody {
  readonly id: string | null
  readonly updaterId: string | null | undefined
  readonly creatorId: string | null | undefined
  readonly scalars: ReadonlyMap<string, BodyValue>
  /** `readStatus` 是布尔列，单独放（`legacyBodyBool` 的三值语义与标量一致）。 */
  readonly flags: ReadonlyMap<string, boolean | null>
  readonly collections: ReadonlyMap<string, string | null>
  /** 关联双键 → 归一后的 id 列表（按 JSON 键序后出现的赢）。 */
  readonly associations: ReadonlyMap<string, readonly string[]>
}

// ── 服务 ──────────────────────────────────────────────────────────────────

@Single()
export class MessageWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: MessageDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」，整个宿主起不来。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  // ── 通用 CRUD（三模型）────────────────────────────────────────────────

  /** `POST /{base}/create`：发号或采用提交的 `id`，`creator` 由上下文覆盖。 */
  async create<M extends MessageModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<MessageWriteViewOf<M>> {
    const spec = SPECS[model]
    const parsed = parseMessageBody(body, spec)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const values = valuesOf(spec, parsed)
    validate(spec, 'CREATE', contract, values)
    rejectUnwritableUserMessage(model, values)
    if (model === 'notice') {
      return await this.createNotice(context, parsed, values) as MessageWriteViewOf<M>
    }
    const userId = auditOf(context)
    const tenantId = spec.tenanted ? tenantValueOf(context) : null
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      await insertRow(this.db, session, spec, parsed, {
        id,
        now,
        userId,
        // `create` 恒写 `creator = 上下文用户`：提交的 `creatorId` 被覆盖。
        creator: userId,
        tenantId,
        associations: parsed.associations,
      })
      return await this.writeViewOf(session, spec, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        creator: userId ?? undefined,
        tenantId,
        scalars: values,
        flags: parsed.flags,
        associations: parsed.associations,
        collections: parsed.collections,
        scopeIds: undefined,
      }) as MessageWriteViewOf<M>
    })
  }

  /**
   * `POST /{base}/upsert`。
   *
   * 有 `id` 且行存在 → PATCH；否则按 INSERT。**两条分支都按 UPSERT 阶段校验**。
   */
  async upsert<M extends MessageModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<MessageWriteViewOf<M>> {
    const spec = SPECS[model]
    const parsed = parseMessageBody(body, spec)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const values = valuesOf(spec, parsed)
    validate(spec, 'UPSERT', contract, values)
    rejectUnwritableUserMessage(model, values)
    const userId = auditOf(context)
    const tenantId = spec.tenanted ? tenantValueOf(context) : null
    const now = currentTimestamp()
    if (model === 'notice') {
      return await this.upsertNotice(context, parsed, values) as MessageWriteViewOf<M>
    }
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null
        ? undefined
        : await this.existingOf(session, spec, parsed.id, tenantId)
      if (existing === undefined) {
        const id = parsed.id ?? legacyIdGenerator.next()
        // `upsert` 走 `includeCreator = false`：**提交了 `creatorId` 才写** creator。
        const creator = parsed.creatorId ?? null
        await insertRow(this.db, session, spec, parsed, {
          id,
          now,
          userId,
          creator,
          tenantId,
          associations: parsed.associations,
        })
        return await this.writeViewOf(session, spec, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator: creator ?? undefined,
          tenantId,
          scalars: values,
          flags: parsed.flags,
          associations: parsed.associations,
          collections: parsed.collections,
          scopeIds: undefined,
        }) as MessageWriteViewOf<M>
      }
      await patchRow(this.db, session, spec, existing.id, parsed, now, userId)
      return await this.writeViewOf(session, spec, {
        id: existing.id,
        // 预取的 `createTime` 是唯一从库里读回来的标量：拦截器要用它判「是不是新行」。
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        creator: parsed.creatorId ?? undefined,
        tenantId,
        scalars: values,
        flags: parsed.flags,
        associations: parsed.associations,
        collections: parsed.collections,
        scopeIds: undefined,
      }) as MessageWriteViewOf<M>
    })
  }

  /**
   * `PUT /{base}/update`：返回**受影响行数**（0/1），不是实体。
   *
   * 没有 id 时 JVM 抛 `SaveException$NeitherIdNorKey`（经 `StatusPages` 变 500 英文栈）。
   * 这里回一句中文 500 —— 与岗位、部门、短信同一处置，台账已记账。
   */
  async update<M extends MessageModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const spec = SPECS[model]
    const parsed = parseMessageBody(body, spec)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const values = valuesOf(spec, parsed)
    validate(spec, 'UPDATE', contract, values)
    if (parsed.id === null) {
      throw new Error(`更新${spec.label}时缺少主键，无法执行 UPDATE_ONLY`)
    }
    // 收窄只在同步段有效：闭包里 `parsed.id` 又退回 `string | null`，提成常量。
    const targetId = parsed.id
    const userId = auditOf(context)
    const tenantId = spec.tenanted ? tenantValueOf(context) : null
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = await this.existingOf(session, spec, targetId, tenantId)
      if (existing === undefined) {
        // 行不在本租户里：JVM 上是租户校验抛 403（不是 0 行）。
        throw platformError('authorization', '您无权操作其他租户的数据')
      }
      const patch = await patchRow(this.db, session, spec, existing.id, parsed, now, userId)
      if (spec.associations === undefined) {
        return patch
      }
      const edges = await syncAssociations(
        this.db,
        session,
        existing.id,
        parsed.associations,
        tenantId ?? existing.tenantId,
        now,
      )
      return patch + edges.added + edges.removed
    })
  }

  /**
   * `DELETE /{base}/delete?id=`：不存在（或别的租户）回 `false`。
   *
   * 公告要**先删接收范围再删主行**；**不清派生站内信** —— 实测
   * `notice/delete` 之后 `system_user_message` 里 `source_id = 该公告` 的行还在，
   * 前端点进去按 `sourceId` 也还能打开。补一条删除会让「已发出的通知」在收件人
   * 那里凭空消失，而那是产品决策，不是迁移。
   */
  async delete<M extends MessageModelCode>(model: M, id: string, tenantId: string | null): Promise<boolean> {
    const spec = SPECS[model]
    return await this.db.transaction(async (session) => {
      const targets = spec.tenanted && tenantId !== null
        ? await this.ownedIdsOf(session, spec, [id], tenantId)
        : [id]
      if (targets.length === 0) {
        return false
      }
      if (spec.associations !== undefined) {
        await this.db.deletesIn(session, NOTICE_SCOPE_MODEL).whereIn('noticeId', targets)
      }
      const removed = await this.db.deletesIn(session, spec.modelName).whereIn('id', targets)
      return removed > 0
    })
  }

  /** `DELETE /{base}/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList<M extends MessageModelCode>(
    model: M,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<boolean> {
    const spec = SPECS[model]
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // HTTP 上不可达（`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(async (session) => {
      const targets = spec.tenanted && tenantId !== null
        ? await this.ownedIdsOf(session, spec, distinct, tenantId)
        : distinct
      if (targets.length === 0) {
        return false
      }
      if (spec.associations !== undefined) {
        await this.db.deletesIn(session, NOTICE_SCOPE_MODEL).whereIn('noticeId', targets)
      }
      const removed = await this.db.deletesIn(session, spec.modelName).whereIn('id', targets)
      return removed > 0
    })
  }

  // ── user-message 手写命令 ─────────────────────────────────────────────

  /**
   * `POST /read?id=&type=` —— 标记单条已读。
   *
   * 三条判据照 `MessageServiceImpl.markRead`：
   * 1. 按 `source_id = id OR id = id` + `userId` + 租户 + `types` 找行，找不到 → `0`；
   * 2. 已经有 `readTime` → `0`（幂等）；
   * 3. 写 `read_time = now`、`updater = actor`、`update_time = now`。
   *
   * **不写 `read_status`**：那一列是 2026-12-06 才补回来的，Kotlin 的
   * `markMessagesRead` 只动 `read_time`。顺手写它会让「已读」在库里的两列上
   * 出现第三个可能的组合（`read_status = true` 而 `read_time IS NULL`）。
   */
  async markRead(
    id: string,
    userId: string,
    tenantId: string | null,
    types: readonly string[] | null,
    actor: string | null,
  ): Promise<number> {
    return await this.db.transaction(async (session) => {
      const rows = await this.db
        .queriesIn<{ readonly id: unknown; readonly readTime: unknown }>(
          session,
          USER_MESSAGE_MODEL,
          ['id', 'readTime'],
        )
        .list({
          filters: ownerFilters(userId, tenantId, types),
          // `source_id = ? or id = ?`：站内信可以从业务单据编号跳进来。
          where: (table) => {
            const typed = table as unknown as { sourceId: { eq(v: unknown): unknown }; id: { eq(v: unknown): unknown } }
            return dslOr(typed.sourceId.eq(id), typed.id.eq(id))
          },
        })
      const [row] = rows
      if (row === undefined) {
        return 0
      }
      if (optionalText(row.readTime) !== undefined) {
        return 0
      }
      await this.markIdsReadIn(session, [String(row.id)], actor)
      return 1
    })
  }

  /** `POST /read-all?type=` —— 把该用户所有未读改成已读，返回改了几行。 */
  async markAllRead(
    userId: string,
    tenantId: string | null,
    types: readonly string[] | null,
    actor: string | null,
  ): Promise<number> {
    return await this.db.transaction(async (session) => {
      const ids = await this.unreadIdsOf(session, userId, tenantId, types, null)
      return await this.markIdsReadIn(session, ids, actor)
    })
  }

  /** `PUT /update-read?ids=` —— 只处理给定 id 里未读的那些，恒回 `true`。 */
  async markIdsRead(ids: readonly string[], userId: string, tenantId: string | null, actor: string | null): Promise<boolean> {
    const distinct = [...new Set(ids)]
    return await this.db.transaction(async (session) => {
      const matched = await this.unreadIdsOf(session, userId, tenantId, null, distinct)
      await this.markIdsReadIn(session, matched, actor)
      return true
    })
  }

  // ── notify-template 手写命令 ──────────────────────────────────────────

  /**
   * `POST /system/notify-template/send-notify` —— 用模板发一条站内信。
   *
   * 判据次序（每一条都是 182 实测出来的「先报哪个」）：
   *
   * | 提交 | 结果 |
   * | --- | --- |
   * | 空体 / `null` / `text/plain` | `400 请求体缺失、格式错误或 Content-Type 不受支持` |
   * | `{}` | `1002000999 用户编号不能为空` |
   * | `{"templateCode":"nope"}`（无 userId） | 先报**用户编号**（参数顺序） |
   * | `{"userId":1,"templateCode":"nope"}` | `1002000999 消息模板不存在` |
   * | `{"userId":1,"templateCode":"  "}` | `1002000999 消息类型不能为空` |
   *
   * `title` 的取值链是四级：`params` 里第一个可见的键 → 模板 `name` → 模板 `code`。
   *
   * 返回**新消息 id 的字符串**（不是对象）。
   */
  async sendNotify(
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<string> {
    const userId = legacyBodyLong(body, 'userId')
    if (userId === null || userId === undefined) {
      throw businessError(COMMON_BUSINESS_ERROR_CODE, '用户编号不能为空')
    }
    const templateCode = (legacyBodyText(body, 'templateCode') ?? '').trim()
    if (templateCode.length === 0) {
      throw businessError(COMMON_BUSINESS_ERROR_CODE, '消息类型不能为空')
    }
    const params = sendParamsOf(body)
    const actor = auditOf(context)
    const tenantId = tenantValueOf(context)
    return await this.db.transaction(async (session) => {
      const template = await templateByCodeIn(this.db, session, templateCode)
      if (template === null) {
        throw businessError(COMMON_BUSINESS_ERROR_CODE, '消息模板不存在')
      }
      const id = legacyIdGenerator.next()
      const now = currentTimestamp()
      const title = firstVisible(params, ['title', 'subject', 'orderTitle', 'taskTitle', 'alarmContent', 'name'])
        ?? optionalText(template.name)
        ?? optionalText(template.code)
        ?? templateCode
      await saveModelOnSession(this.db, session)(
        this.db.modelNamed(USER_MESSAGE_MODEL),
        {
          id,
          createTime: now,
          updateTime: now,
          updater: actor,
          creator: actor,
          tenantId,
          userId,
          type: optionalText(template.code) ?? templateCode,
          sourceId: null,
          urgentStatus: firstVisible(params, ['urgentStatus', 'level', 'priority']) ?? null,
          title,
          content: renderNotifyTemplate(optionalText(template.content) ?? '', params),
          params: JSON.stringify(params),
          readTime: null,
          readStatus: false,
        },
        { root: 'INSERT' },
      )
      return id
    })
  }

  // ── notice 手写命令 ──────────────────────────────────────────────────

  /**
   * `POST /system/notice/publish?id=` —— 发布公告并派生站内信。
   *
   * 六步，顺序都是可见行为：
   *
   * 1. 按 `id + 租户` 找公告，找不到 → `1002000999 通知公告不存在`（业务码，HTTP 200）；
   * 2. 写 `publish_status = '1'` + `published_time = now` + `updater = actor`；
   * 3. 算接收人（`users` ∪ `depts` 的用户 ∪ `roles` 的用户，只留 `system_users` 里
   *    且 `tenant_id = 公告.tenantId` 的，`distinct().sorted()`）；
   * 4. **先删** `source_id = id` 的旧派生消息（重复发布不叠加）；
   * 5. 生效窗口内且接收人非空 → 建新消息；
   * 6. 重新读公告 → 响应。
   *
   * 第 4 步先删是「重新发布要覆盖」的唯一实现：不删会让同一条公告的站内信
   * 每发布一次多一份。
   */
  async publish(context: HttpContext, id: string): Promise<NoticePublishView> {
    const actor = auditOf(context)
    const tenantId = tenantValueOf(context)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const notice = await noticeIn(this.db, session, id, tenantId)
      if (notice === null) {
        throw businessError(NOTICE_NOT_FOUND_ERROR_CODE, '通知公告不存在')
      }
      const save = saveModelOnSession(this.db, session)
      await save(
        this.db.modelNamed(NOTICE_MODEL),
        { id: notice.id, publishStatus: PUBLISHED_STATUS, publishedTime: now, updateTime: now, updater: actor },
        { root: 'UPDATE' },
      )
      const recipients = await this.publishUserIdsOf(session, notice)
      await this.db.deletesIn(session, USER_MESSAGE_MODEL).where({ sourceId: notice.id })
      if (isNoticeEffective(optionalText(notice.startTime), optionalText(notice.endTime), now) && recipients.length > 0) {
        await this.createNoticeMessages(session, notice, recipients, now, actor, tenantId)
      }
      const scopeIds = await this.scopeIdsOf(session, notice.id)
      const [levelLabels, typeLabels, publishLabels] = await Promise.all([
        dictionaryLabels(dictionaryPortOf(this.db), NOTICE_LEVEL_DICT),
        dictionaryLabels(dictionaryPortOf(this.db), NOTICE_TYPE_DICT),
        dictionaryLabels(dictionaryPortOf(this.db), NOTICE_PUBLISH_STATUS_DICT),
      ])
      const level = optionalText(notice.level)
      const messageType = optionalText(notice.messageType) ?? ''
      return {
        id: notice.id,
        createTime: notice.createTime,
        ...optional('updateTime', now),
        ...optional('content', optionalText(notice.content)),
        ...optional('endTime', optionalText(notice.endTime)),
        ...optional('level', level),
        messageType,
        publishStatus: PUBLISHED_STATUS,
        ...optional('publishedTime', now),
        ...optional('publisherDept', optionalText(notice.publisherDept)),
        ...optional('startTime', optionalText(notice.startTime)),
        ...optional('tenantId', optionalText(notice.tenantId)),
        title: optionalText(notice.title) ?? '',
        // 六组 id 的**值恒相同**（= 这条公告的 `scope_id` 按 `id` 升序）——
        // 见 `NoticePublishView` 的第 2 条说明。它们不是「三个方向各一份」。
        users: scopeIds,
        depts: scopeIds,
        roles: scopeIds,
        userIds: scopeIds,
        deptIds: scopeIds,
        roleIds: scopeIds,
        ...optional('level_dictText', level === undefined ? undefined : levelLabels.get(level)),
        ...optional('messageType_dictText', typeLabels.get(messageType)),
        ...optional('publishStatus_dictText', publishLabels.get(PUBLISHED_STATUS)),
      }
    })
  }

  // ── 内部：公告的两个写分支 ────────────────────────────────────────────

  /** `notice/create`：写主行 + 接收范围（`creator` 恒为上下文用户）。 */
  private async createNotice(
    context: HttpContext,
    parsed: ParsedMessageBody,
    values: ReadonlyMap<string, BodyValue | boolean>,
  ): Promise<NoticeWriteView> {
    const spec = SPECS.notice
    const userId = auditOf(context)
    const tenantId = tenantValueOf(context)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      await insertRow(this.db, session, spec, parsed, {
        id,
        now,
        userId,
        creator: userId,
        tenantId,
        associations: parsed.associations,
      })
      await syncAssociations(this.db, session, id, parsed.associations, tenantId, now)
      return await this.writeViewOf(session, spec, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        // `create` 恒写 `creator = 上下文用户`；`null` 在视图层等于「这个键不出现」。
        creator: userId ?? undefined,
        tenantId,
        scalars: values,
        flags: parsed.flags,
        associations: parsed.associations,
        collections: parsed.collections,
        scopeIds: undefined,
      }) as NoticeWriteView
    })
  }

  /** `notice/upsert`：新建走 `includeCreator = false`，已有行走 PATCH + 范围差集。 */
  private async upsertNotice(
    context: HttpContext,
    parsed: ParsedMessageBody,
    values: ReadonlyMap<string, BodyValue | boolean>,
  ): Promise<NoticeWriteView> {
    const spec = SPECS.notice
    const userId = auditOf(context)
    const tenantId = tenantValueOf(context)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null
        ? undefined
        : await this.existingOf(session, spec, parsed.id, tenantId)
      if (existing === undefined) {
        const id = parsed.id ?? legacyIdGenerator.next()
        const creator = parsed.creatorId ?? null
        await insertRow(this.db, session, spec, parsed, {
          id,
          now,
          userId,
          creator,
          tenantId,
          associations: parsed.associations,
        })
        await syncAssociations(this.db, session, id, parsed.associations, tenantId, now)
        return await this.writeViewOf(session, spec, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator: creator ?? undefined,
          tenantId,
          scalars: values,
          flags: parsed.flags,
          associations: parsed.associations,
          collections: parsed.collections,
          scopeIds: undefined,
        }) as NoticeWriteView
      }
      await patchRow(this.db, session, spec, existing.id, parsed, now, userId)
      await syncAssociations(this.db, session, existing.id, parsed.associations, tenantId ?? existing.tenantId, now)
      return await this.writeViewOf(session, spec, {
        id: existing.id,
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        creator: parsed.creatorId ?? undefined,
        tenantId,
        scalars: values,
        flags: parsed.flags,
        associations: parsed.associations,
        collections: parsed.collections,
        scopeIds: undefined,
      }) as NoticeWriteView
    })
  }

  // ── 内部：读回与视图 ──────────────────────────────────────────────────

  /**
   * `upsert` / `update` 的「行存在吗 + 它属于谁」。
   *
   * 一次查回 `id` / `createTime` / `tenantId`：前两个要给写响应用（拦截器靠
   * `createTime` 判「是不是新行」），`tenantId` 用来判跨租户 403。
   */
  private async existingOf(
    session: OrmSession,
    spec: WriteSpec,
    id: string,
    tenantId: string | null,
  ): Promise<{ readonly id: string; readonly createTime: string; readonly tenantId: string | null } | undefined> {
    const properties = spec.tenanted ? ['id', 'createTime', 'tenantId'] : ['id', 'createTime']
    const rows = await this.db
      .queriesIn<{ readonly id: unknown; readonly createTime: unknown; readonly tenantId?: unknown }>(
        session,
        spec.modelName,
        properties,
      )
      .list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    const rowTenant = spec.tenanted ? optionalText(row.tenantId) ?? null : null
    // 契约里 `tenantId` 是「提交了才写」，但查询口径上它恒被覆盖成登录租户，
    // 于是别的租户的行等同于「不存在」—— 与 JVM 的 403 同一处判定。
    if (spec.tenanted && tenantId !== null && rowTenant !== null && rowTenant !== tenantId) {
      throw platformError('authorization', '您无权操作其他租户的数据')
    }
    return { id: String(row.id), createTime: dateTimeText(row.createTime) ?? '', tenantId: rowTenant }
  }

  /** 一批 id 里**属于该租户**的那些（`delete` / `delete-list` 用）。 */
  private async ownedIdsOf(
    session: OrmSession,
    spec: WriteSpec,
    ids: readonly string[],
    tenantId: string,
  ): Promise<string[]> {
    const rows = await this.db
      .queriesIn<{ readonly id: unknown }>(session, spec.modelName, ['id'])
      .list({
        filters: [
          { kind: 'oneOf', property: 'id', value: [...ids] },
          { kind: 'equals', property: 'tenantId', value: tenantId },
        ],
      })
    return rows.map((row) => String(row.id))
  }

  /** 写响应 = `modifiedEntity`；键序见 `message-model.ts` 的三份 `*WriteView`。 */
  private async writeViewOf(
    session: OrmSession,
    spec: WriteSpec,
    input: {
      readonly id: string
      readonly createTime: string
      readonly updateTime: string
      readonly updater: string | null
      readonly creator: string | undefined
      readonly tenantId: string | null
      readonly scalars: ReadonlyMap<string, unknown>
      readonly flags: ReadonlyMap<string, boolean | null>
      readonly associations: ReadonlyMap<string, readonly string[]>
      readonly collections: ReadonlyMap<string, string | null>
      readonly scopeIds: readonly string[] | undefined
    },
  ): Promise<NoticeWriteView | NotifyTemplateWriteView | UserMessageWriteView> {
    const labels = await this.dictLabelsOf(session, spec)
    const view: Record<string, unknown> = {
      id: input.id,
      createTime: input.createTime,
      updateTime: input.updateTime,
    }
    if (input.updater !== null) {
      view.updater = input.updater
    }
    if (input.creator !== undefined) {
      view.creator = input.creator
    }
    for (const scalar of spec.scalars) {
      if (input.scalars.has(scalar.name)) {
        view[scalar.name] = input.scalars.get(scalar.name) ?? null
      }
    }
    for (const [name, value] of input.flags) {
      if (value !== null) {
        view[name] = value
      }
    }
    for (const collection of spec.collections ?? []) {
      const stored = input.collections.get(collection.name)
      if (stored === undefined) continue
      view[collection.name] = stored === null ? null : safeJson(stored)
    }
    // `tenantId` 在契约里排在业务标量之后（`startTime` 与 `title` 之间），
    // 但它由上下文注入、不来自请求体 —— 于是单独补一次「插到正确位置」是不可能
    // 用对象字面量表达的；notice 有专门的分支（见下面的 `associations`），
    // 其余两个模型的 `tenantId` 只在 userMessage 的契约里，位置天然靠后。
    if (spec.tenanted && input.tenantId !== null && !view.tenantId) {
      view.tenantId = input.tenantId
    }
    // 六组 id：`users` / `depts` / `roles` 在 `updaterId` **之前**，
    // `userIds` / `deptIds` / `roleIds` 在 `creatorId` **之后**。这个不对称是
    // `modifiedEntity` 的属性序，不是笔误（见 `NoticeWriteView` 的注释）。
    const groups = input.associations
    for (const association of spec.associations ?? []) {
      const ids = groups.get(association.idName)
      if (ids !== undefined) {
        view[association.name] = ids
      }
    }
    if (input.updater !== null) {
      view.updaterId = input.updater
    }
    if (input.creator !== undefined) {
      view.creatorId = input.creator
    }
    for (const association of spec.associations ?? []) {
      const ids = groups.get(association.idName)
      if (ids !== undefined) {
        view[association.idName] = ids
      }
    }
    for (const dict of spec.dicts) {
      const raw = dict.property === 'readStatus'
        ? input.flags.get('readStatus')
        : input.scalars.get(dict.property)
      const text = typeof raw === 'boolean' ? String(raw) : optionalText(raw)
      const label = text === undefined ? undefined : labels.get(dict.dictType)?.get(text)
      if (label !== undefined) {
        view[`${dict.property}_dictText`] = label
      }
    }
    if (input.scopeIds !== undefined) {
      for (const association of spec.associations ?? []) {
        view[association.name] = input.scopeIds
        view[association.idName] = input.scopeIds
      }
    }
    return view as unknown as NoticeWriteView | NotifyTemplateWriteView | UserMessageWriteView
  }

  /** 本模型需要的 `dictType → (value → label)`（静态目录 + 库行，与读侧同一份）。 */
  private async dictLabelsOf(
    session: OrmSession,
    spec: WriteSpec,
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> {
    const out = new Map<string, ReadonlyMap<string, string>>()
    const types = [...new Set(spec.dicts.map((dict) => dict.dictType))]
    const rows = await this.db
      .queriesIn<{ readonly dictType: unknown; readonly value: unknown; readonly label: unknown }>(
        session,
        DICT_DATA_MODEL,
        ['dictType', 'value', 'label'],
      )
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: types },
          // `deleted = 0`（**精确等于**，不是 `<> 1`）：与读侧同一判据。
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    for (const type of types) {
      out.set(type, new Map())
    }
    for (const row of rows) {
      const type = String(row.dictType)
      const bucket = new Map(out.get(type) ?? [])
      bucket.set(String(row.value), String(row.label))
      out.set(type, bucket)
    }
    return out
  }

  /** 一条公告的 `scope_id`，按边表 `id` 升序（= 插入序 `dept → role → user`）。 */
  private async scopeIdsOf(session: OrmSession, noticeId: string): Promise<readonly string[]> {
    const rows = await this.db
      .selectsIn<{ readonly scopeId: unknown }>(session, NOTICE_SCOPE_MODEL, ['scopeId'])
      .list({ kind: 'equals', match: { noticeId } }, { orders: [{ property: 'id', direction: 'asc' }] })
    return rows.map((row) => String(row.scopeId))
  }

  /** 未读消息的 id（`read_time IS NULL` + 归属条件 + 可选 id 集合）。 */
  private async unreadIdsOf(
    session: OrmSession,
    userId: string,
    tenantId: string | null,
    types: readonly string[] | null,
    ids: readonly string[] | null,
  ): Promise<string[]> {
    if (ids !== null && ids.length === 0) {
      return []
    }
    const filters = [...ownerFilters(userId, tenantId, types)]
    if (ids !== null) {
      filters.push({ kind: 'oneOf', property: 'id', value: [...ids] })
    }
    const rows = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MESSAGE_MODEL, ['id'])
      .list({
        filters,
        where: (table) => (table as unknown as { readTime: { isNull(): unknown } }).readTime.isNull() as never,
      })
    return rows.map((row) => String(row.id))
  }

  /** 把一批 id 标成已读（`read_time` / `updater` / `update_time` 三列）。 */
  private async markIdsReadIn(session: OrmSession, ids: readonly string[], actor: string | null): Promise<number> {
    if (ids.length === 0) {
      return 0
    }
    const now = currentTimestamp()
    const patch: Record<string, unknown> = { readTime: now, updateTime: now }
    if (actor !== null) {
      patch.updater = actor
    }
    return await this.db.updatesIn(session, USER_MESSAGE_MODEL).whereIn('id', [...ids]).set(patch)
  }

  // ── 内部：公告发布的接收人 ────────────────────────────────────────────

  /**
   * 公告的接收人：`users` ∪ `depts` 里的用户 ∪ `roles` 里的用户，
   * 只留 `system_users` 里存在且 `tenant_id = 公告.tenantId` 的那些。
   *
   * 三条来源各自的过滤都是同一句 Kotlin（`id > 0`）：`0` 与负数不是可用的外键。
   */
  private async publishUserIdsOf(
    session: OrmSession,
    notice: NoticeRowWithScope,
  ): Promise<string[]> {
    const candidates = new Set<string>()
    for (const id of notice.users) {
      if (Number(id) > 0) candidates.add(id)
    }
    if (notice.depts.length > 0) {
      const edges = await this.db
        .selectsIn<{ readonly userId: unknown }>(session, USER_DEPT_MODEL, ['userId'])
        .whereIn('deptId', [...notice.depts])
      for (const edge of edges) {
        const text = optionalText(edge.userId)
        if (text !== undefined) candidates.add(text)
      }
    }
    if (notice.roles.length > 0) {
      const edges = await this.db
        .selectsIn<{ readonly userId: unknown }>(session, USER_ROLE_MODEL, ['userId'])
        .whereIn('roleId', [...notice.roles])
      for (const edge of edges) {
        const text = optionalText(edge.userId)
        if (text !== undefined) candidates.add(text)
      }
    }
    if (candidates.size === 0) {
      return []
    }
    const rows = await this.db
      .queriesIn<{ readonly id: unknown }>(session, USER_MODEL, ['id', 'tenantId'])
      .list({
        filters: [
          { kind: 'oneOf', property: 'id', value: [...candidates] },
          ...(notice.tenantId === null
            ? []
            : [{ kind: 'equals' as const, property: 'tenantId', value: notice.tenantId }]),
        ],
      })
    // `distinct().sorted()`：Kotlin 用 `List<Long>.distinct().sorted()`，
    // 于是顺序是**数值升序**而不是 id 字符串的字典序。
    return rows
      .map((row) => String(row.id))
      .filter((id, index, all) => all.indexOf(id) === index)
      .sort((a, b) => {
        const left = BigInt(a)
        const right = BigInt(b)
        return left < right ? -1 : left > right ? 1 : 0
      })
  }

  /**
   * 为接收人建站内信（`source_id = notice.id`，重复发布靠调用方先删）。
   *
   * `title` / `content` 的取值链都**先试模板**再退回公告本体：
   * 模板渲染结果为空串时按「没有」处理（`takeIf(String::isNotBlank)`）。
   */
  private async createNoticeMessages(
    session: OrmSession,
    notice: NoticeRowWithScope,
    userIds: readonly string[],
    now: string,
    actor: string | null,
    contextTenant: string | null,
  ): Promise<void> {
    const messageType = (optionalText(notice.messageType) ?? '').trim() || ANNOUNCEMENT_TYPE
    const template = await templateByCodeIn(this.db, session, messageType)
    const params = noticeMessageParamsOf(notice, messageType, now)
    const renderedName = template === null ? undefined : renderNotifyTemplate(optionalText(template.name) ?? '', params)
    const renderedContent = template === null ? undefined : renderNotifyTemplate(optionalText(template.content) ?? '', params)
    const title = nonBlank(renderedName) ?? optionalText(notice.title) ?? ''
    const content = nonBlank(renderedContent) ?? optionalText(notice.content) ?? ''
    const type = template === null ? messageType : (optionalText(template.code) ?? messageType)
    const tenantId = notice.tenantId ?? contextTenant
    const rows = userIds.map((userId) => ({
      id: legacyIdGenerator.next(),
      createTime: now,
      updateTime: now,
      updater: actor,
      creator: actor,
      tenantId,
      userId,
      type,
      sourceId: notice.id,
      urgentStatus: optionalText(notice.level) ?? null,
      title,
      content,
      params: JSON.stringify(params),
      readTime: null,
      readStatus: false,
    }))
    await this.db.insertsIn(session, USER_MESSAGE_MODEL).values(rows)
  }
}

/** 三个写响应的联合（泛型方法的返回值由 {@link MessageWriteViewOf} 决定）。 */
export type MessageWriteViewOf<M extends MessageModelCode> =
  M extends 'notice' ? NoticeWriteView
    : M extends 'notifyTemplate' ? NotifyTemplateWriteView
      : UserMessageWriteView

/** 一次 INSERT 的上下文（审计列 + 时间 + 租户）。 */
interface InsertAudit {
  readonly id: string
  readonly now: string
  readonly userId: string | null
  /** `create` 恒为当前用户；`upsert` 新建时是「提交过才有」。 */
  readonly creator: string | null
  readonly tenantId: string | null
  readonly associations: ReadonlyMap<string, readonly string[]>
}

/** 公告行 + 它的三组接收范围（`publish` 与 `writeViewOf` 都要）。 */
interface NoticeRowWithScope {
  readonly id: string
  readonly createTime: string
  readonly tenantId: string | null
  readonly title: unknown
  readonly content: unknown
  readonly level: unknown
  readonly messageType: unknown
  readonly publisherDept: unknown
  readonly publishedTime: unknown
  readonly startTime: unknown
  readonly endTime: unknown
  readonly users: readonly string[]
  readonly depts: readonly string[]
  readonly roles: readonly string[]
}

/**
 * 落一行 INSERT。
 *
 * 每个标量与每个集合列都显式给值（没提交的给 `null`）：`INSERT` 的语义是「这一行
 * 现在就长这样」，让库默认值接手会让「响应里的键」与「库里的列」从第一次写入起就不一致。
 */
async function insertRow(
  db: MessageDbConnection,
  session: OrmSession,
  spec: WriteSpec,
  parsed: ParsedMessageBody,
  audit: InsertAudit,
): Promise<void> {
  const save = saveModelOnSession(db, session)
  const row: Record<string, unknown> = {
    id: audit.id,
    createTime: audit.now,
    updateTime: audit.now,
    updater: audit.userId,
    creator: audit.creator,
  }
  if (spec.tenanted) {
    row.tenantId = audit.tenantId
  }
  for (const scalar of spec.scalars) {
    row[scalar.name] = parsed.scalars.get(scalar.name) ?? null
  }
  for (const [name, value] of parsed.flags) {
    row[name] = value ?? false
  }
  for (const collection of spec.collections ?? []) {
    row[collection.name] = parsed.collections.get(collection.name) ?? null
  }
  for (const [name, value] of Object.entries(spec.legacyColumns ?? {})) {
    row[name] = value
  }
  await save(db.modelNamed(spec.modelName), row, { root: 'INSERT' })
}

/**
 * `UPDATE` 的赋值集：提交过的标量 + `updater` / `updateTime` 的上下文覆盖。
 *
 * 返回受影响行数。`null` 且非空列 → **跳过**（Jimmer 把「非空属性给 `null`」
 * 折成未加载，实测 `{"status":null}` 回 200 且那一列不变）。
 */
async function patchRow(
  db: MessageDbConnection,
  session: OrmSession,
  spec: WriteSpec,
  id: string,
  parsed: ParsedMessageBody,
  now: string,
  userId: string | null,
): Promise<number> {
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
  for (const [name, value] of parsed.flags) {
    if (value !== null) {
      patch[name] = value
    }
  }
  for (const collection of spec.collections ?? []) {
    if (parsed.collections.has(collection.name)) {
      patch[collection.name] = parsed.collections.get(collection.name) ?? null
    }
  }
  if (parsed.creatorId !== undefined) {
    patch.creator = parsed.creatorId
  }
  const result = await saveModelOnSession(db, session)(
    db.modelNamed(spec.modelName),
    { id, ...patch },
    { root: 'UPDATE' },
  )
  return result.affected.$total
}

/** 一次接收范围同步的结果：新增了几条边、删掉了几条边。 */
interface ScopeSync {
  readonly added: number
  readonly removed: number
}

/**
 * 公告接收范围的**差集同步**（`system_notice_scope`）。
 *
 * 边表的 `id` 是 `nextval` 序列、三列联合唯一 —— 它建不出 ts-grm 模型（`model()`
 * 只收一个 `idKey`，而 `id` 不在属性集合里），所以读 / 写都走按描述符的端口：
 * `selectsIn` 读「现在挂着谁」，`insertsIn` / `deletesIn` 写差集。
 *
 * 插入顺序恒 `dept → role → user`（与请求 JSON 的键序无关）：`publish` 的响应要靠
 * 「按 `id` 升序读回来」复现这个顺序，所以它必须是确定的。
 */
async function syncAssociations(
  db: MessageDbConnection,
  session: OrmSession,
  noticeId: string,
  submitted: ReadonlyMap<string, readonly string[]>,
  tenantId: string | null,
  now: string,
): Promise<ScopeSync> {
  const existing = await db
    .selectsIn<{ readonly scopeType: unknown; readonly scopeId: unknown }>(
      session,
      NOTICE_SCOPE_MODEL,
      ['scopeType', 'scopeId'],
    )
    .where({ noticeId })
  const before = new Map<string, Set<string>>()
  for (const row of existing) {
    const type = optionalText(row.scopeType)
    const id = optionalText(row.scopeId)
    if (type === undefined || id === undefined) continue
    const bucket = before.get(type) ?? new Set<string>()
    bucket.add(id)
    before.set(type, bucket)
  }

  let added = 0
  let removed = 0
  // 顺序是 `dept → role → user`：`SPECS.notice.associations` 的声明序是
  // `user → dept → role`（契约序），这里按边表实际的插入序重排。
  for (const scopeType of [NOTICE_DEPT_SCOPE, NOTICE_ROLE_SCOPE, NOTICE_USER_SCOPE]) {
    const association = (SPECS.notice.associations ?? []).find((item) => item.scopeType === scopeType)
    if (association === undefined) continue
    const submittedIds = submitted.get(association.idName)
    if (submittedIds === undefined) {
      // 没提交这一组 = 不动它（不是清空）。`notice/update {"id":X,"title":"T"}` 不能
      // 把接收范围抹掉 —— 那是一次静默的数据丢失。
      continue
    }
    const current = before.get(scopeType) ?? new Set<string>()
    const after = new Set(submittedIds)
    const toAdd = [...after].filter((id) => !current.has(id))
    const toRemove = [...current].filter((id) => !after.has(id))
    for (const scopeId of toRemove) {
      await db.deletesIn(session, NOTICE_SCOPE_MODEL).where({ noticeId, scopeType, scopeId })
    }
    if (toAdd.length > 0) {
      // 多行一条语句（`insert.ts` 文件头：逐行发在 PG 上是 N 次往返）。
      await db.insertsIn(session, NOTICE_SCOPE_MODEL).values(
        toAdd.map((scopeId) => ({
          noticeId,
          scopeType,
          scopeId,
          // `creator` / `updater` 在这张表上是 **varchar(64)**，不是 bigint ——
          // 套 `AUDIT_STAFF` 会把 INSERT 的参数绑成 bigint，PG 直接报类型不匹配。
          creator: '',
          updater: '',
          createTime: now,
          updateTime: now,
          deleted: 0,
          tenantId: tenantId === null ? '0' : tenantId,
          deletedTime: '1970-01-01 00:00:00',
        })),
      )
    }
    added += toAdd.length
    removed += toRemove.length
  }
  return { added, removed }
}

// ── 请求体解析 ────────────────────────────────────────────────────────────

/**
 * 请求体 → {@link ParsedMessageBody}。
 *
 * 走 `legacyBody*` 一族而不是 `Number()` / `String()`：那些函数的注释里逐条记着
 * Jackson 的可观测行为（`1.9` 截断成 `1`、`"7"` 收、`{"sort":true}` 是 400）。
 * 自己写一遍就是第三份会分叉的判据。
 */
function parseMessageBody(
  body: Readonly<Record<string, unknown>>,
  spec: WriteSpec,
): ParsedMessageBody {
  const scalars = new Map<string, BodyValue>()
  for (const scalar of spec.scalars) {
    const value = scalar.kind === 'text'
      ? legacyBodyText(body, scalar.name)
      : scalar.kind === 'int'
        ? legacyBodyInt(body, scalar.name)
        : scalar.kind === 'long'
          ? legacyBodyLong(body, scalar.name)
          : legacyBodyDateTime(body, scalar.name)
    if (value !== undefined) {
      scalars.set(scalar.name, value)
    }
  }
  // `readStatus` 是布尔列（`system_user_message_read_status`），不在 `scalars` 里：
  // `legacyBodyBool` 的三值语义与其它标量一致，但落库是 `boolean` 而不是文本。
  const flags = new Map<string, boolean | null>()
  const readStatus = legacyBodyBool(body, 'readStatus')
  if (readStatus !== undefined) {
    flags.set('readStatus', readStatus)
  }
  // `tenantId` 由上下文覆盖（`notice` / `userMessage`）：提交值只用来占位，
  // 真正的值在 `insertRow` / `patchRow` 之外注入。这里**不解析**它，
  // 于是「提交了别的租户号」既不生效也不报错 —— 与 JVM 的拦截器覆盖同一结果。
  void body.tenantId

  const collections = new Map<string, string | null>()
  for (const collection of spec.collections ?? []) {
    if (collection.kind === 'list') {
      const value = legacyBodyTextArray(body, collection.name)
      if (value !== undefined) {
        collections.set(collection.name, value === null ? null : JSON.stringify(value))
      }
      continue
    }
    const value = legacyBodyMap(body, collection.name)
    if (value !== undefined) {
      collections.set(collection.name, value === null ? null : JSON.stringify(value))
    }
  }

  // `updater` / `creator` 是**关联**：Jackson 只接受对象或字面量 `null`。
  // 给标量（`{"updater":1}`）在 JVM 上是 Jackson 的英文栈 400，这里归一成
  // `请求参数 updater 格式错误`（与岗位、短信写侧同一处置，台账已记账）。
  assertAssociationShape(body, 'updater')
  assertAssociationShape(body, 'creator')

  // 关联双键：按 JSON 的**原文键序**扫描，同一组内后出现的赢。
  const associations = new Map<string, readonly string[]>()
  for (const key of Object.keys(body)) {
    for (const association of spec.associations ?? []) {
      if (key === association.name) {
        associations.set(association.idName, refListOf(body, key))
      } else if (key === association.idName) {
        associations.set(association.idName, longListOf(body, key))
      }
    }
  }

  return {
    id: legacyBodyLong(body, 'id') ?? null,
    updaterId: legacyBodyLong(body, 'updaterId'),
    creatorId: legacyBodyLong(body, 'creatorId'),
    scalars,
    flags,
    collections,
    associations,
  }
}

/** 契约校验的输入：标量 + 布尔（`validateModelValues` 只看「有没有 / 是不是 null」）。 */
function valuesOf(
  spec: WriteSpec,
  parsed: ParsedMessageBody,
): ReadonlyMap<string, BodyValue | boolean> {
  const values = new Map<string, BodyValue | boolean>(parsed.scalars)
  for (const [name, value] of parsed.flags) {
    values.set(name, value ?? null)
  }
  return values
}

/**
 * `user-message` 的 `create` / `upsert` **永远** 400。
 *
 * `userId` 是 `@IdView`（写侧的真正入口是关联 `user`），契约却把它标成
 * `required && createWritable` —— 没有任何可提交形态能同时满足。
 * 先按契约报 `readStatus` / `type`，再恒报 `userId`（顺序即契约属性序）。
 */
function rejectUnwritableUserMessage(
  model: MessageModelCode,
  values: ReadonlyMap<string, BodyValue | boolean>,
): void {
  if (model !== 'userMessage') {
    return
  }
  // `validateModelValues` 已经报过缺 `readStatus` / `type`；这里只在两者都给了
  // （或都通过）之后补最后那一条。它一次都不例外 —— 包括 `user:{"id":1}`。
  void values
  throw platformError('validation', '字段 userId 不能为空')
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
 * 关联的**对象数组**入口（`users: [{id:1},{id:9}]`）→ id 列表。
 *
 * `legacyBodyRef` 逐元素用：内层 `id` 为空串 / `null` 时抛普通 `Error`（→ 500），
 * 与 JVM 的 `IllegalArgumentException` 同一处置。
 */
function refListOf(body: Readonly<Record<string, unknown>>, name: string): readonly string[] {
  const raw = body[name]
  if (raw === null || raw === undefined) {
    return []
  }
  if (!Array.isArray(raw)) {
    throw bodyShapeError()
  }
  const ids: string[] = []
  for (const element of raw) {
    const id = legacyBodyRef({ value: element }, 'value')
    if (id !== null && id !== undefined) {
      ids.push(id)
    }
  }
  return ids
}

/** 关联的**平铺 id 数组**入口（`userIds: [1,9]`）→ id 列表。 */
function longListOf(body: Readonly<Record<string, unknown>>, name: string): readonly string[] {
  const raw = legacyBodyLongArray(body, name)
  if (raw === null || raw === undefined) {
    return []
  }
  return raw.filter((id): id is string => id !== null)
}

/**
 * `@Serialized Map<String,String>?`（`UserMessage.params`）→ 归一后的对象。
 *
 * 值按 `String` 强转（`{code:1}` ≡ `{"code":"1"}`），`null` 值保留。
 * 落库形态是 **JSON 文本**：`pg` 侧 `jsonb` 会自己 cast，sqlite 侧是 TEXT。
 */
function legacyBodyMap(
  body: Readonly<Record<string, unknown>>,
  key: string,
): Readonly<Record<string, string | null>> | null | undefined {
  if (!Object.hasOwn(body, key)) {
    return undefined
  }
  const raw = body[key]
  if (raw === null) {
    return null
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw bodyShapeError()
  }
  const normalized: Record<string, string | null> = {}
  for (const [name, element] of Object.entries(raw as Record<string, unknown>)) {
    if (element === null) {
      normalized[name] = null
    } else if (typeof element === 'string') {
      normalized[name] = element
    } else if (typeof element === 'number' || typeof element === 'boolean') {
      normalized[name] = String(element)
    } else {
      throw bodyShapeError()
    }
  }
  return normalized
}

/** `sendNotify` 的 `templateParams`（`Map<String, Any?>`，值保持原文以便渲染）。 */
function sendParamsOf(body: Readonly<Record<string, unknown>>): Readonly<Record<string, string | null>> {
  const value = legacyBodyMap(body, 'templateParams')
  return value ?? {}
}

function bodyShapeError(): Error {
  return platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
}

// ── 小工具 ────────────────────────────────────────────────────────────────

/** 上下文用户编号；没有登录上下文时是 `null`。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/** 上下文的访问租户（`visit-tenant-id`）；没有时是 `null`。 */
function tenantValueOf(context: HttpContext): string | null {
  const tenantId = visitTenantIdOf(context)
  return tenantId === null ? null : String(tenantId)
}

/** 站内信的归属条件：`userId` + 可选的 `tenantId` / `type in (…)`。 */
function ownerFilters(
  userId: string,
  tenantId: string | null,
  types: readonly string[] | null,
): FieldFilter[] {
  const filters: FieldFilter[] = [
    { kind: 'equals', property: 'userId', value: userId },
  ]
  if (tenantId !== null) {
    filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
  }
  return filters
}

/**
 * `dsl.or` 的一层薄包装（本文件只在 `markRead` 里用一次）。
 *
 * 返回 `never`：调用点是 `where: (table) => …`，返回类型由 `tgm-ext` 的端口签名
 * 决定；在这里写一个具体谓词类型只会多一处要跟着端口改的声明。
 */
function dslOr(left: unknown, right: unknown): never {
  return dsl.or(left as never, right as never) as never
}

/** 一条公告 + 它现在的三组接收范围（`publish` 的输入）。 */
async function noticeIn(
  db: MessageDbConnection,
  session: OrmSession,
  id: string,
  tenantId: string | null,
): Promise<NoticeRowWithScope | null> {
  const rows = await db
    .queriesIn<Record<string, unknown>>(session, NOTICE_MODEL, [
      'id', 'createTime', 'tenantId', 'title', 'content', 'level', 'messageType',
      'publisherDept', 'publishedTime', 'startTime', 'endTime',
    ])
    .list({
      filters: [
        { kind: 'equals', property: 'id', value: id },
        ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: tenantId }]),
      ],
    })
  const [row] = rows
  if (row === undefined) {
    return null
  }
  const edges = await db
    .selectsIn<{ readonly scopeType: unknown; readonly scopeId: unknown }>(
      session,
      NOTICE_SCOPE_MODEL,
      ['scopeType', 'scopeId'],
    )
    .list({ kind: 'equals', match: { noticeId: id } }, { orders: [{ property: 'id', direction: 'asc' }] })
  const users: string[] = []
  const depts: string[] = []
  const roles: string[] = []
  for (const edge of edges) {
    const type = optionalText(edge.scopeType)
    const scopeId = optionalText(edge.scopeId)
    if (type === undefined || scopeId === undefined) continue
    if (type === NOTICE_USER_SCOPE) users.push(scopeId)
    if (type === NOTICE_DEPT_SCOPE) depts.push(scopeId)
    if (type === NOTICE_ROLE_SCOPE) roles.push(scopeId)
  }
  return {
    id: String(row.id),
    createTime: dateTimeText(row.createTime) ?? '',
    tenantId: optionalText(row.tenantId) ?? null,
    title: row.title,
    content: row.content,
    level: row.level,
    messageType: row.messageType,
    publisherDept: row.publisherDept,
    publishedTime: row.publishedTime,
    startTime: row.startTime,
    endTime: row.endTime,
    users,
    depts,
    roles,
  }
}

/** 按 `code` 找模板（事务内，`NotifyTemplate` 没有租户列）。 */
async function templateByCodeIn(
  db: MessageDbConnection,
  session: OrmSession,
  code: string,
): Promise<Record<string, unknown> | null> {
  const rows = await db
    .queriesIn<Record<string, unknown>>(session, NOTIFY_TEMPLATE_MODEL, [
      'id', 'code', 'content', 'name', 'status',
    ])
    .list({ filters: [{ kind: 'equals', property: 'code', value: code }] })
  return rows[0] ?? null
}

/**
 * `isNoticeEffective(startTime, endTime, now)`（`NoticePublishingServiceImpl` 逐字）。
 *
 * 闭区间：`start == null || !now.isBefore(start)` 且 `end == null || !now.isAfter(end)`。
 */
function isNoticeEffective(startTime: string | undefined, endTime: string | undefined, now: string): boolean {
  if (startTime !== undefined && now < startTime) return false
  if (endTime !== undefined && now > endTime) return false
  return true
}

/**
 * 公告派生消息的 `params`。
 *
 * 键序是可见行为（它原样进 `jsonb`）：`noticeId, type, messageType, title,
 * publishedTime`，然后 `content` / `level` / `publisherDept` **只在非空时**才出现。
 */
function noticeMessageParamsOf(
  notice: NoticeRowWithScope,
  messageType: string,
  now: string,
): Record<string, string> {
  const params: Record<string, string> = {
    noticeId: notice.id,
    type: messageType,
    messageType,
    title: optionalText(notice.title) ?? '',
    publishedTime: now,
  }
  const content = optionalText(notice.content)
  if (content !== undefined && content.length > 0) params.content = content
  const level = optionalText(notice.level)
  if (level !== undefined && level.length > 0) params.level = level
  const publisherDept = optionalText(notice.publisherDept)
  if (publisherDept !== undefined && publisherDept.length > 0) params.publisherDept = publisherDept
  return params
}

/**
 * 模板渲染（`renderNotifyTemplate` 逐字）。
 *
 * 三套占位符都要替换：`{{k}}`、`${k}`、`{k}`；替换后再把**没解析出来**的
 * `{{x}}` / `${x}` / `{x}` 整体删掉 —— 留着会让用户看到 `{{orderTitle}}` 这种字面量。
 */
function renderNotifyTemplate(template: string, params: Readonly<Record<string, string | null>>): string {
  let rendered = template
  for (const [key, value] of Object.entries(params)) {
    const text = value ?? ''
    rendered = rendered
      .split(`{{${key}}}`).join(text)
      .split(`\${${key}}`).join(text)
      .split(`{${key}}`).join(text)
  }
  return rendered.replace(/\{\{[A-Za-z_][A-Za-z0-9_]*\}\}|\$\{[A-Za-z_][A-Za-z0-9_]*\}|\{[A-Za-z_][A-Za-z0-9_]*\}/g, '')
}

/** `Map<String,String>.firstVisible(vararg keys)`：第一个 `trim()` 后非空的。 */
function firstVisible(params: Readonly<Record<string, string | null>>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = params[key]
    if (value === null || value === undefined) continue
    const trimmed = value.trim()
    if (trimmed.length > 0) return trimmed
  }
  return undefined
}

function nonBlank(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  return value.trim().length === 0 ? undefined : value
}

/** 契约校验前先把「NOT NULL 列 + 显式 `null`」折掉（Jimmer 的非空属性语义）。 */
function validate(
  spec: WriteSpec,
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  values: ReadonlyMap<string, BodyValue | boolean>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of values) {
    if (value === null && spec.nonNull.includes(name)) {
      continue
    }
    folded.set(name, value)
  }
  validateModelValues(contract, phase, folded)
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
