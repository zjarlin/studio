/**
 * 三个 `/system/sms-*` 模块的**写侧**：`create` / `upsert` / `update` / `delete` /
 * `delete-list`，一个引擎跑三个模型。
 *
 * 语义照 Kotlin 的 `PersistentCrudOperations` + `MetadataValidatedCrudMutationImpl`
 * 翻译，但**不借用平台写入口**：
 *
 * ```
 * POST /system/sms-channel/create
 *   → parseSmsBody（Jackson 口径的强转）
 *   → validateModelValues(CREATE)          ← lowcode_runtime_contract 的 MODEL:smsChannel
 *   → saveModelOnSession(root: 'INSERT')   ← ts-grm 写入口（`tgm-ext` 的 save 一族）
 *   → writeViewOf（modifiedEntity 的形状）
 * ```
 *
 * ## 为什么三个模型共用一个引擎
 *
 * Kotlin 侧本来就是**一份** `PersistentCrudOperations` 加三份模型元数据：三个
 * Controller 只声明 `routeKey` 与主键类型，CRUD 的十个分支一行都不重复。TS 侧照抄
 * 这个形状 —— 差别只在元数据（`SPECS`）。三个模型各写一遍 `create` 的后果不是
 * 「多 400 行」，而是**三份会各自漂移**的 `modifiedEntity` 键序。
 *
 * ## 一、`create` 的必填与响应（`v1.py` / `w1.py` 逐条实测）
 *
 * | 模块 | `create {}` 的文案 |
 * | --- | --- |
 * | channel | `字段 code 不能为空；字段 signature 不能为空；字段 status 不能为空` |
 * | template | `字段 code 不能为空；字段 content 不能为空；字段 name 不能为空；字段 status 不能为空；字段 type 不能为空` |
 * | log | **200**（21 个业务标量全可空，`{}` 就能建成一行） |
 *
 * 文案顺序就是契约里的属性顺序 —— 校验器按 `contract.properties` 遍历，
 * 所以这里不需要自己排。
 *
 * ## 二、`upsert` 已有的行**仍按 CREATE 阶段校验**
 *
 * 实测 `POST /system/sms-channel/upsert {"id":…,"signature":"S2"}` →
 * `400 字段 code 不能为空；字段 status 不能为空`（`w2.py`），一行没写。
 * 按直觉写成「有 id 就走 UPDATE 校验」会让这条 400 变成 200 且真改库。
 *
 * ## 三、`creator` 的两个入口与一条不对称
 *
 * | 请求 | 落库 | 响应 |
 * | --- | --- | --- |
 * | `create` 带 `creatorId:777` / `creator:{"id":777}` | 上下文用户（`1`） | `creator:"1"` |
 * | `upsert` **新建** 不带 | NULL | 两个键都**不出现** |
 * | `upsert` **新建** 带 `creatorId:5` | `5` | `creator:"5"` + `creatorId:"5"` |
 * | `upsert` **已有行** 带 `creatorId:5` / `creator:{"id":6}` | `5` / `6` | `creator` + `creatorId` 一起出现 |
 * | `upsert` **已有行** 带 `creatorId:null` | 清成 NULL | **没有** `creator` 键，但 `"creatorId":null` 在 |
 *
 * 最后一行是不对称的来源（`w2.py`）：`AssociationIdPropertyWriter` 写的是
 * `associated?.id`，值取不到时它仍然写 `null`。**照抄**。
 *
 * ## 四、关联双键「后出现的赢」
 *
 * `template` 的 `channel: {"id":7}` 与 `channelId: 4` 是**同一列**的两个反序列化器。
 * 实测按请求 JSON 的**原文键序**取后者：
 *
 * | 请求体 | 落库 |
 * | --- | --- |
 * | `{"channel":{"id":7},"channelId":4}` | `4` |
 * | `{"channelId":4,"channel":{"id":7}}` | `7` |
 *
 * `JSON.parse` 保序（非整数键），所以解析按 `Object.keys()` 走一遍即可，不需要
 * 第二套「哪个优先」的规则。
 *
 * ## 五、四张表全是物理删除
 *
 * 迁移里**都没有 `deleted` 列**（`V20260926_110006__system_sms_baseline.sql`）。
 * 走 `db.deletesIn()`，返回「有没有真的删到一行」：
 * 不存在 → `false`、再删一次也 `false`、混合（存在 + 不存在）→ `true`（`w2.py`）。
 */
import { platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import type { OrmSession } from '@zjarlin/tgm-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { saveModelOnSession } from '@zjarlin/tgm-ext/backend'
import {
  currentTimestamp,
  dateTimeText,
  grmContractSource,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyRef,
  legacyBodyText,
  legacyBodyTextArray,
  legacyIdGenerator,
  LowcodeContractResolver,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
  validateModelValues,
} from '@zjarlin/system-api/backend'
import {
  DICT_DATA_MODEL,
  SMS_CHANNEL_CONTRACT,
  SMS_CHANNEL_MODEL,
  SMS_LOG_CONTRACT,
  SMS_LOG_MODEL,
  SMS_TEMPLATE_CONTRACT,
  SMS_TEMPLATE_MODEL,
  type SmsDbConnection,
} from '../contract.ts'
import type { SmsChannelWriteView } from '../model/sms-channel-model.ts'
import type { SmsLogWriteView } from '../model/sms-log-model.ts'
import type { SmsTemplateWriteView } from '../model/sms-template-model.ts'
import type { SmsModelCode } from './sms-read.ts'

/** 提交值的四种标量类型 + `null`（`null` = 显式清空，`undefined` = 没提交）。 */
type BodyValue = string | number | null

/** 一个可写标量在反序列化时的类型。 */
type ScalarKind = 'text' | 'int' | 'long' | 'datetime'

interface ScalarSpec {
  readonly name: string
  readonly kind: ScalarKind
}

/**
 * 一个 `@Serialized` 集合列的解析方式。
 *
 * `list` 是 `List<String>`（模板的 `params`）、`map` 是 `Map<String,String>`
 * （日志的 `templateParams`）。两者的**落库形态都是 JSON 文本** ——
 * PG 侧是 `jsonb`（文本会被库自己 cast）、sqlite 侧是 `TEXT`。不走
 * `simple-json` prop：那条会在写入前再 `JSON.stringify` 一次，得到双重编码
 * （`entity-model/entities.ts` 的 `SmsTemplate.params` 注释里有同一句）。
 */
interface CollectionSpec {
  readonly name: string
  readonly kind: 'list' | 'map'
}

/** 一个关联：`name` 是对象入口，`idName` 是平铺外键入口（同一列的两个反序列化器）。 */
interface AssociationSpec {
  readonly name: string
  readonly idName: string
}

/** 一个字典翻译：`<property>_dictText`，值取自 `dictType` 里同 `value` 的那一行的 `label`。 */
interface DictSpec {
  readonly property: string
  readonly dictType: string
}

/** 一个模型的写侧元数据。它就是 Kotlin `CrudController<T>` 那个 `T` 的可写投影。 */
interface WriteSpec {
  readonly code: SmsModelCode
  /** 契约键的后半段（`lowcode_runtime_contract.contract_key` = `MODEL:<contractCode>`）。 */
  readonly contractCode: string
  readonly modelName: string
  /** 500 文案里的中文名（`更新短信渠道时缺少主键…`）。 */
  readonly label: string
  /** 可写标量，**顺序即契约属性顺序**（写响应的键序也是它）。 */
  readonly scalars: readonly ScalarSpec[]
  /** NOT NULL 列：显式 `null` 折成「没提交」（Jimmer 的非空属性语义）。 */
  readonly nonNull: readonly string[]
  /** `@Serialized` 集合列（`List<String>` / `Map<String,String>`）。 */
  readonly collections?: readonly CollectionSpec[]
  /** 关联（可写）。 */
  readonly associations?: readonly AssociationSpec[]
  /** 字典翻译，顺序即响应里 `_dictText` 的键序。 */
  readonly dicts: readonly DictSpec[]
}

/** `common_status`：渠道与模板的 `status` 共用同一份字典。 */
const COMMON_STATUS_DICT = 'common_status'
/** `system_sms_template_type`。 */
const TEMPLATE_TYPE_DICT = 'system_sms_template_type'
/** `system_sms_receive_status`。 */
const RECEIVE_STATUS_DICT = 'system_sms_receive_status'
/** `system_sms_send_status`。 */
const SEND_STATUS_DICT = 'system_sms_send_status'

/**
 * 三个模型的元数据。`scalars` 的每一项都能在迁移里的 `MODEL:*` 契约找到同名属性，
 * 顺序也照契约（审计列之后、业务列按字母序）。
 */
const SPECS: Readonly<Record<SmsModelCode, WriteSpec>> = {
  smsChannel: {
    code: 'smsChannel',
    contractCode: SMS_CHANNEL_CONTRACT,
    modelName: SMS_CHANNEL_MODEL,
    label: '短信渠道',
    scalars: [
      { name: 'apiKey', kind: 'text' },
      { name: 'apiSecret', kind: 'text' },
      { name: 'callbackUrl', kind: 'text' },
      { name: 'code', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'signature', kind: 'text' },
      { name: 'status', kind: 'int' },
    ],
    nonNull: ['code', 'signature', 'status'],
    dicts: [{ property: 'status', dictType: COMMON_STATUS_DICT }],
  },
  smsTemplate: {
    code: 'smsTemplate',
    contractCode: SMS_TEMPLATE_CONTRACT,
    modelName: SMS_TEMPLATE_MODEL,
    label: '短信模板',
    scalars: [
      { name: 'apiTemplateId', kind: 'text' },
      { name: 'code', kind: 'text' },
      { name: 'content', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'status', kind: 'int' },
      { name: 'type', kind: 'int' },
    ],
    nonNull: ['code', 'content', 'name', 'status', 'type'],
    collections: [{ name: 'params', kind: 'list' }],
    associations: [{ name: 'channel', idName: 'channelId' }],
    dicts: [
      { property: 'status', dictType: COMMON_STATUS_DICT },
      { property: 'type', dictType: TEMPLATE_TYPE_DICT },
    ],
  },
  smsLog: {
    code: 'smsLog',
    contractCode: SMS_LOG_CONTRACT,
    modelName: SMS_LOG_MODEL,
    label: '短信日志',
    scalars: [
      { name: 'apiReceiveCode', kind: 'text' },
      { name: 'apiReceiveMsg', kind: 'text' },
      { name: 'apiRequestId', kind: 'text' },
      { name: 'apiSendCode', kind: 'text' },
      { name: 'apiSendMsg', kind: 'text' },
      { name: 'apiSerialNo', kind: 'text' },
      { name: 'apiTemplateId', kind: 'text' },
      { name: 'channelCode', kind: 'text' },
      { name: 'mobile', kind: 'text' },
      { name: 'receiveStatus', kind: 'int' },
      { name: 'receiveTime', kind: 'datetime' },
      { name: 'sendStatus', kind: 'int' },
      { name: 'sendTime', kind: 'datetime' },
      { name: 'templateCode', kind: 'text' },
      { name: 'templateContent', kind: 'text' },
      { name: 'templateType', kind: 'int' },
      { name: 'userId', kind: 'long' },
      { name: 'userType', kind: 'int' },
    ],
    nonNull: [],
    collections: [{ name: 'templateParams', kind: 'map' }],
    associations: [
      { name: 'channel', idName: 'channelId' },
      { name: 'template', idName: 'templateId' },
    ],
    dicts: [
      { property: 'receiveStatus', dictType: RECEIVE_STATUS_DICT },
      { property: 'sendStatus', dictType: SEND_STATUS_DICT },
      { property: 'templateType', dictType: TEMPLATE_TYPE_DICT },
    ],
  },
}

/** 一次写请求解析出来的东西。`undefined` = 没提交，`null` = 显式清空。 */
interface ParsedSmsBody {
  readonly id: string | null
  /**
   * `creator` 列的目标值：平铺 `creatorId` 或关联对象 `creator: {"id": …}`，
   * 按请求 JSON 原文键序「后出现的赢」。
   */
  readonly creator: string | null | undefined
  /** 提交过的标量（含显式 `null`）。 */
  readonly scalars: ReadonlyMap<string, BodyValue>
  /** 提交过的集合列：值是**落库文本**（JSON），`null` = 显式清空。 */
  readonly collections: ReadonlyMap<string, string | null>
  /** 提交过的关联：值是外键字符串，`null` = 显式清空。 */
  readonly associations: ReadonlyMap<string, string | null>
}

/**
 * 短信三个模型的写侧。
 *
 * 与读侧同理用**类自身**做 token（见 `sms-read.ts` 的类注释）。
 *
 * `LowcodeContractResolver` 不接受注入：它带进程级契约缓存，每次请求重建一个会让
 * 每条写请求多一次 `lowcode_runtime_contract` 查询。构造函数保留第二参是为了用例
 * 能注入夹具契约表（与 `PostWriteService` / `FoundationWriteService` 同一处置）。
 */
@Single()
export class SmsWriteService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: SmsDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」，整个宿主起不来。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /{module}/create`：发号或采用提交的 `id`，`creator` 由上下文覆盖。 */
  async create<M extends SmsModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<SmsWriteViewOf<M>> {
    const spec = SPECS[model]
    const parsed = parseSmsBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const values = new Map(parsed.scalars)
    validate(spec, 'CREATE', contract, values)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      await insertRow(this.db, session, spec, parsed, {
        id,
        now,
        userId,
        // `create` 恒写 `creator = 上下文用户`：提交的 `creatorId` 被覆盖（`w1.py`）。
        creator: userId,
      })
      return await this.writeViewOf(session, spec, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        // `create` 恒为当前用户；无登录上下文时是 `undefined`（两个键都不出现）。
        creator: userId ?? undefined,
      }, parsed) as SmsWriteViewOf<M>
    })
  }

  /**
   * `POST /{module}/upsert`。
   *
   * 有 `id` 且行存在 → PATCH；否则按 INSERT。**两条分支都按 CREATE/UPSERT 阶段
   * 校验**（见文件头第二节）。
   */
  async upsert<M extends SmsModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<SmsWriteViewOf<M>> {
    const spec = SPECS[model]
    const parsed = parseSmsBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = parsed.id === null ? undefined : await this.existingOf(session, spec, parsed.id)
      if (existing === undefined) {
        const values = new Map(parsed.scalars)
        validate(spec, 'UPSERT', contract, values)
        const id = parsed.id ?? legacyIdGenerator.next()
        await insertRow(this.db, session, spec, parsed, {
          id,
          now,
          userId,
          // `upsert` 走 `includeCreator = false`：**提交了才写**（没提交就是 NULL）。
          creator: parsed.creator ?? null,
        })
        return await this.writeViewOf(session, spec, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          creator: parsed.creator,
        }, parsed) as SmsWriteViewOf<M>
      }
      validate(spec, 'UPSERT', contract, new Map(parsed.scalars))
      const save = saveModelOnSession(this.db, session)
      await save(
        this.db.modelNamed(spec.modelName),
        { id: existing.id, ...updatePatch(spec, parsed, now, userId) },
        { root: 'UPDATE' },
      )
      return await this.writeViewOf(session, spec, {
        id: existing.id,
        // 预取的 `createTime` 是唯一从库里读回来的标量：拦截器要用它判「是不是新行」。
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        creator: parsed.creator,
      }, parsed) as SmsWriteViewOf<M>
    })
  }

  /**
   * `PUT /{module}/update`：返回**受影响行数**（0/1），不是实体。
   *
   * 没有 id 时 JVM 抛 `SaveException$NeitherIdNorKey`（经 `StatusPages` 变 500 英文栈）。
   * 这里回一句中文 500 —— 与岗位、部门、字典、系统参数同一处置，台账已记账。
   */
  async update<M extends SmsModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const spec = SPECS[model]
    const parsed = parseSmsBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    validate(spec, 'UPDATE', contract, new Map(parsed.scalars))
    if (parsed.id === null) {
      throw new Error(`更新${spec.label}时缺少主键，无法执行 UPDATE_ONLY`)
    }
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const save = saveModelOnSession(this.db, session)
      const result = await save(
        this.db.modelNamed(spec.modelName),
        { id: parsed.id, ...updatePatch(spec, parsed, now, userId) },
        { root: 'UPDATE' },
      )
      return result.affected.$total
    })
  }

  /** `DELETE /{module}/delete?id=`：不存在回 `false`（不是 403、不是 404）。 */
  async delete<M extends SmsModelCode>(model: M, id: string): Promise<boolean> {
    const spec = SPECS[model]
    return await this.db.transaction(
      async (session) => await this.db.deletesIn(session, spec.modelName).whereIn('id', [id]) > 0,
    )
  }

  /** `DELETE /{module}/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList<M extends SmsModelCode>(model: M, ids: readonly string[]): Promise<boolean> {
    const spec = SPECS[model]
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(
      async (session) => await this.db.deletesIn(session, spec.modelName).whereIn('id', distinct) > 0,
    )
  }

  /** `upsert` 的「行存在吗」：只为拿 `id` 与预取的 `createTime`。 */
  private async existingOf(
    session: OrmSession,
    spec: WriteSpec,
    id: string,
  ): Promise<{ readonly id: string; readonly createTime: string } | undefined> {
    // 投影只要两列，且 `id` 由描述符的 `bigint` 自动 `cast(… as text)` —— 19 位编号
    // 裸投影在两种方言上都会舍入。`createTime` 必须过 `dateTimeText()`：
    // PostgreSQL 把 `timestamp` 交成 `Date`，sql.js 交回原样 TEXT。
    const rows = await this.db
      .queriesIn<{ id: unknown; createTime: unknown }>(session, spec.modelName, ['id', 'createTime'])
      .list({ filters: [{ kind: 'equals', property: 'id', value: id }] })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    return { id: String(row.id), createTime: dateTimeText(row.createTime) ?? '' }
  }

  /**
   * 写响应 = `modifiedEntity`；键序见三个 `*WriteView` 的类型注释。
   *
   * 五段顺序：头部五键 → 标量（契约序）→ 集合（声明序）→ 关联（声明序，裸 id）
   * → `updaterId` / `creatorId` → 关联 id 视图（契约序）→ 字典翻译（声明序）。
   *
   * `creator` / `creatorId` 的三种状态由 `audit.creator` 一个值表达：
   * `undefined` = 两个键都不出现（`upsert` 新建且没提交 `creatorId`）、
   * `null` = 只有 `creatorId: null`、字符串 = 两个键都出现。Kotlin 的
   * `includeCreator` 布尔等价于「`ksql.save(..., includeCreator = …)` 之后
   * `modifiedEntity` 里那个属性有没有被加载」，用三态表达比布尔更贴近实测。
   */
  private async writeViewOf(
    session: OrmSession,
    spec: WriteSpec,
    audit: ViewAudit,
    parsed: ParsedSmsBody,
  ): Promise<SmsChannelWriteView | SmsTemplateWriteView | SmsLogWriteView> {
    const labels = await this.dictLabelsOf(session, spec)
    const view: Record<string, unknown> = {
      id: audit.id,
      createTime: audit.createTime,
      updateTime: audit.updateTime,
    }
    if (audit.updater !== null) {
      view.updater = audit.updater
    }
    // `creator` 只在「有值」时出现；`undefined`（没提交）与 `null`（显式清空）
    // 都不写这个键 —— 但 `null` 会在下面写 `creatorId: null`（`w2.py` 的不对称）。
    if (audit.creator !== undefined && audit.creator !== null) {
      view.creator = audit.creator
    }
    for (const scalar of spec.scalars) {
      const value = parsed.scalars.get(scalar.name)
      if (value !== undefined) {
        view[scalar.name] = value
      }
    }
    for (const collection of spec.collections ?? []) {
      const value = parsed.collections.get(collection.name)
      // 集合列的显式 `null` 等价「没提交」：库里写 NULL、响应里没有这个键
      // （`template params:null` 实测键缺失，`v1.py`）。
      if (value !== undefined && value !== null) {
        // 回的是**解析后的 JS 值**（数组 / 对象），不是库里的文本：`modifiedEntity`
        // 上这个属性已经是 `List<String>` / `Map<String,String>`，Jackson 序列化成
        // 数组 / 对象（`w1.py`：`"params":["a","b"]`、`"templateParams":{"a":"1"}`）。
        view[collection.name] = JSON.parse(value) as unknown
      }
    }
    for (const association of spec.associations ?? []) {
      const value = parsed.associations.get(association.name)
      // 关联的显式 `null` **不写**这个槽位（`create {"channelId":null}` 的响应里
      // 没有 `channel` 键），但下面的 id 视图会写 `null` —— 这条不对称是实测的。
      if (value !== undefined && value !== null) {
        view[association.name] = value
      }
    }
    if (audit.updater !== null) {
      view.updaterId = audit.updater
    }
    if (audit.creator !== undefined) {
      view.creatorId = audit.creator
    }
    for (const association of spec.associations ?? []) {
      const value = parsed.associations.get(association.idName)
      if (value !== undefined) {
        view[association.idName] = value
      }
    }
    for (const dict of spec.dicts) {
      const value = parsed.scalars.get(dict.property)
      const text = typeof value === 'number'
        ? labels.get(dict.dictType)?.get(String(value))
        : undefined
      if (text !== undefined) {
        view[`${dict.property}_dictText`] = text
      }
    }
    return view as unknown as SmsChannelWriteView | SmsTemplateWriteView | SmsLogWriteView
  }

  /**
   * 本模型需要的 `dictType → (value → label)`，一次 `oneOf` 取回。
   *
   * 走**事务内**的谓词读端口：`create` / `upsert` 的响应要在写完之后立刻翻译状态，
   * 而池上的 `db.queries()` 在 PostgreSQL 上会看到事务外的快照。
   */
  private async dictLabelsOf(
    session: OrmSession,
    spec: WriteSpec,
  ): Promise<ReadonlyMap<string, ReadonlyMap<string, string>>> {
    const rows = await this.db
      .queriesIn<{ dictType: unknown; value: unknown; label: unknown }>(
        session,
        DICT_DATA_MODEL,
        ['dictType', 'value', 'label'],
      )
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: spec.dicts.map((dict) => dict.dictType) },
          // `deleted = 0`（**精确等于**，不是 `<> 1`）：与读侧同一判据。
          { kind: 'equals', property: 'deleted', value: 0 },
        ],
      })
    const labels = new Map<string, Map<string, string>>()
    for (const row of rows) {
      const type = String(row.dictType)
      const bucket = labels.get(type) ?? new Map<string, string>()
      bucket.set(String(row.value), String(row.label))
      labels.set(type, bucket)
    }
    return labels
  }
}

/** 三个写响应的联合（泛型方法的返回值由 {@link SmsWriteViewOf} 决定）。 */
export type SmsWriteViewOf<M extends SmsModelCode> =
  M extends 'smsChannel' ? SmsChannelWriteView
    : M extends 'smsTemplate' ? SmsTemplateWriteView
      : SmsLogWriteView

/** 写视图的头部（审计列）。`creator: undefined` = 键不出现、`null` = 键在值为 null。 */
interface ViewAudit {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater: string | null
  readonly creator: string | null | undefined
}

/** 一次 INSERT 的上下文（审计列 + 时间）。 */
interface InsertAudit {
  readonly id: string
  readonly now: string
  readonly userId: string | null
  /** `create` 恒为当前用户；`upsert` 新建时是「提交过才有」。 */
  readonly creator: string | null
}

/**
 * 落一行 INSERT。
 *
 * 每个标量与每个集合列都显式给值（没提交的给 `null`）：`INSERT` 的语义是「这一行
 * 现在就长这样」，让库默认值接手会让「响应里的键」与「库里的列」从第一次写入起就不一致。
 */
async function insertRow(
  db: SmsDbConnection,
  session: OrmSession,
  spec: WriteSpec,
  parsed: ParsedSmsBody,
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
  for (const scalar of spec.scalars) {
    row[scalar.name] = parsed.scalars.get(scalar.name) ?? null
  }
  for (const collection of spec.collections ?? []) {
    row[collection.name] = parsed.collections.get(collection.name) ?? null
  }
  // 关联列写的是**外键属性名**（`channelId` / `templateId`），不是关联对象名：
  // ts-grm 的模型上没有 relation 声明（`entity-model` 把 `@ManyToOne` 投影成了
  // 一个 `bigint` 列），写对象名会被当成未知属性丢弃。
  for (const association of spec.associations ?? []) {
    row[association.idName] = parsed.associations.get(association.idName) ?? null
  }
  await save(db.modelNamed(spec.modelName), row, { root: 'INSERT' })
}

/**
 * `UPDATE` 的赋值集：提交过的标量 + `updater`/`updateTime` 的上下文覆盖。
 *
 * 返回的映射直接交给 `saveModelOnSession(…, { root: 'UPDATE' })`：那条入口的判据是
 * 「`undefined` 的键整条跳过、`null` 保留」，与这里「`null` 且非空列 → 跳过」的
 * 折叠合成同一个语义 —— 不需要再判一次「提交过没有」。
 */
function updatePatch(
  spec: WriteSpec,
  parsed: ParsedSmsBody,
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
      // NOT NULL 列给 `null` = 「不动这一列」（实测 `{"status":null}` 回 200 数据 1、列不变）。
      continue
    }
    patch[scalar.name] = value
  }
  for (const collection of spec.collections ?? []) {
    // 集合列的 `null` 是真写 NULL（可空列，`{"params":null}` 把库里的清掉）。
    if (parsed.collections.has(collection.name)) {
      patch[collection.name] = parsed.collections.get(collection.name) ?? null
    }
  }
  for (const association of spec.associations ?? []) {
    if (parsed.associations.has(association.idName)) {
      patch[association.idName] = parsed.associations.get(association.idName) ?? null
    }
  }
  if (parsed.creator !== undefined) {
    // `null` 也是合法赋值：`{"creatorId":null}` 把 `creator` 清成 NULL。
    patch.creator = parsed.creator
  }
  return patch
}

/**
 * 请求体 → {@link ParsedSmsBody}。
 *
 * 走 `legacyBody*` 一族而不是 `Number()` / `String()`：那些函数的注释里逐条记着
 * Jackson 的可观测行为（`1.9` 截断成 `1`、`" 1 "` 去空白后收、`"null"` 在数值列
 * 等于没提交、`{"status":true}` 是 400）。自己写一遍就是第三份会分叉的判据。
 */
function parseSmsBody(
  body: Readonly<Record<string, unknown>>,
  spec: WriteSpec,
): ParsedSmsBody {
  const scalars = new Map<string, BodyValue>()
  for (const scalar of spec.scalars) {
    const value = scalarValueOf(body, scalar)
    if (value !== undefined) {
      scalars.set(scalar.name, value === null ? null : value)
    }
  }
  const collections = new Map<string, string | null>()
  for (const collection of spec.collections ?? []) {
    const value = collectionValueOf(body, collection)
    if (value !== undefined) {
      collections.set(collection.name, value)
    }
  }
  const associations = new Map<string, string | null>()
  for (const association of spec.associations ?? []) {
    const value = associationValueOf(body, association)
    if (value !== undefined) {
      associations.set(association.name, value)
      // id 视图的取值与对象入口是**同一列**，所以两者必然一致（`w1.py`：
      // `{"channel":{"id":4}}` 的响应里 `channel` 与 `channelId` 都是 `"4"`）。
      associations.set(association.idName, value)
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
    collections,
    associations,
  }
}

/** 按标量类型读一个值；缺键回 `undefined`（不是 `null`）。 */
function scalarValueOf(body: Readonly<Record<string, unknown>>, scalar: ScalarSpec): BodyValue | undefined {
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

/**
 * 一个 `@Serialized` 集合列 → 落库文本。
 *
 * 三种结果，各不相同：
 *
 * | 提交 | 返回 | 落库 / 响应 |
 * | --- | --- | --- |
 * | 缺键 | `undefined` | 不动这一列（`insert` 写 NULL） |
 * | `null` | `null` | 写 NULL；响应里**没有**这个键 |
 * | 有值 | JSON 文本 | 写进去；响应里回数组 / 对象 |
 *
 * 值是**文本**而不是 JS 值：PG 的 `jsonb` 列收文本（库自己 cast），sqlite 的
 * `TEXT` 列也收文本，两种方言同一份写法。
 */
function collectionValueOf(
  body: Readonly<Record<string, unknown>>,
  collection: CollectionSpec,
): string | null | undefined {
  if (collection.kind === 'list') {
    const values = legacyBodyTextArray(body, collection.name)
    if (values === undefined || values === null) {
      return values === undefined ? undefined : null
    }
    // 元素保持 `null`（`[null]` 在 JVM 上真落库成 `[null]`，`v1.py`）。
    return JSON.stringify(values)
  }
  const values = mapOf(body, collection.name)
  if (values === undefined || values === null) {
    return values === undefined ? undefined : null
  }
  return JSON.stringify(values)
}

/**
 * `Map<String,String>?` 属性（日志的 `templateParams`）。
 *
 * Jackson 只收真对象：`"x"` / `[]` / `1` / `true` 全是 400（`v1.py` 逐条实测）。
 * 值按 `String` 反序列化，所以数字与布尔都收（`{a:1,b:true}` → `{"a":"1","b":"true"}`），
 * `null` 值原样保留（`{"c":null}` → `{"c":null}`）。
 */
function mapOf(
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
    throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
  }
  const values: Record<string, string | null> = {}
  for (const [name, element] of Object.entries(raw as Record<string, unknown>)) {
    if (element === null) {
      values[name] = null
    } else if (typeof element === 'string') {
      values[name] = element
    } else if (typeof element === 'number' || typeof element === 'boolean') {
      values[name] = String(element)
    } else {
      throw platformError('validation', '请求体缺失、格式错误或 Content-Type 不受支持')
    }
  }
  return values
}

/**
 * 一个关联的两条入口（对象 / 平铺外键）→ 外键字符串。
 *
 * **按请求 JSON 的原文键序「后出现的赢」**（文件头第四节）：`JSON.parse` 保序，
 * 所以这里只需按 `Object.keys()` 走一遍。两条入口都要解析 —— 即使前一条会被后一条
 * 覆盖，它的**形状**仍然必须合法（JVM 上是 Jackson 反序列化整个实体，
 * 不会因为后面有值就跳过前面那一项的校验）。
 */
function associationValueOf(
  body: Readonly<Record<string, unknown>>,
  association: AssociationSpec,
): string | null | undefined {
  let resolved: string | null | undefined
  for (const key of Object.keys(body)) {
    if (key === association.name) {
      resolved = legacyBodyRef(body, association.name) ?? null
    } else if (key === association.idName) {
      resolved = legacyBodyLong(body, association.idName) ?? null
    }
  }
  return resolved
}

/**
 * 契约校验前先把「NOT NULL 列 + 显式 `null`」折掉。
 *
 * Jimmer 把非空属性给 `null` 折成**未加载**，于是校验器看到的是「键缺失」→
 * `isAbsent()` → 必填报错；而同一次请求里可空列的 `null` 会原样落到校验器眼里
 * 并在写库时真的写 NULL。折叠是**写库层**的知识（哪一列 NOT NULL），
 * 契约层没有 `nullable` 字段，所以只能在这里做。
 */
function validate(
  spec: WriteSpec,
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  scalars: ReadonlyMap<string, BodyValue>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of scalars) {
    if (value === null && spec.nonNull.includes(name)) {
      continue
    }
    folded.set(name, value)
  }
  validateModelValues(contract, phase, folded)
}

/** 上下文用户编号；没有登录上下文时是 `null`（写 `updater`/`creator` 为 NULL）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}
