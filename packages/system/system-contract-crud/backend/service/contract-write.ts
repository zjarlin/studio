/**
 * 契约驱动的**写侧**：`create` / `upsert` / `update` / `delete` / `delete-list`。
 *
 * ## 一句话概括这一层在做什么
 *
 * JVM 上这五条端点全部由 `PersistentCrudOperations` + `MetadataValidatedCrudMutationImpl`
 * 实现，而它读的信息只有三样：**契约**（`required` / `createWritable` / `updateWritable`）、
 * **实体元数据**（哪一列 NOT NULL、哪一列有 `@Default`）、**调用上下文**（谁、哪个租户）。
 * 这三样在本仓分别是 `ContractCrudSpec`（运行期内省出来的）与 `HttpContext` ——
 * 于是「18 个模块的写侧」可以折叠成**一份**实现，不再是 18 份手写。
 *
 * ```
 * body →（按契约类型强转，Jackson 口径）→ values
 *      →（NOT NULL 列显式 null 折成「未提交」）→ values
 *      →（必填校验，CREATE / UPDATE 两套判据）→ values
 *      →（拦截器：id / createTime / updateTime / updater / creator / tenantId / deleted）
 *      →（关联中间表 diff）
 *      → 写库（事务）
 *      → modifiedEntity（键序与键集都按实测）
 * ```
 *
 * ## 响应是 `modifiedEntity`，不是「这行现在的样子」
 *
 * 这是写侧最容易写错的一处，第四次强调（见 `contract-rows.ts` 的 `writeRowOf`）：
 * `POST /iot/fault-alarm/create {"alarmContent":"x"}` 的响应里**没有** `alarmLevel` /
 * `alarmTime` / `processStatus`（库里那些列此刻是 NULL 或默认值），也没有
 * `alarmStatus`。回读整行会多给十几个键，而前端把它们当「本次写进去的值」渲染。
 *
 * 三份不同的键集（`/tmp/create_full18.json`、`/tmp/p9.py` 实测）：
 *
 * | 阶段 | 键集 |
 * | --- | --- |
 * | `create` | `id, createTime, updateTime, updater, creator, <提交过 ∪ 有库默认值>, updaterId, creatorId, <id 视图>` |
 * | `upsert`（新建） | 同上，但**没有** `creator` / `creatorId`（`includeCreator = false`，库里 `creator` 是 NULL） |
 * | `upsert`（已有行） | `id, createTime`（**原值**）`, updateTime, updater, <提交过>, updaterId, [creator/creatorId 仅当提交了 creatorId]` |
 *
 * 「有库默认值就出现在响应里」这一条是实测的（`create {}` 之后 `deleted: 0`、
 * `status: 1`、`builtin: false`、`required: false`、`sortNo: 0` 全部出现），
 * 而「`upsert` 已有行不出现默认值」也是实测的 —— 差别在于 Jimmer 的
 * `modifiedEntity` 是「草稿 ∪ 拦截器补的属性」，新行走的是「库回填默认值」那条路。
 *
 * ## 六个字段恒由服务端决定（提交什么都不算）
 *
 * | 字段 | 值 | 依据 |
 * | --- | --- | --- |
 * | `id` | 提交的，否则 `legacyIdGenerator.next()` | 表上 `id` 没有 DEFAULT |
 * | `createTime` / `updateTime` | `currentTimestamp()`（`create` 时两者相等） | 实测提交会被拦截器覆盖 |
 * | `updater` / `creator` | 上下文用户 id（**十进制字符串**） | 实测提交 `updaterId: 777` 被覆盖成 `"1"` |
 * | `tenantId` | `visitTenantIdOf(context)` | 实测提交被 `visit-tenant-id` 覆盖 |
 * | `deleted` | 恒 `0` | 实测提交 `0/1/2` 一律落 0 |
 *
 * ## 跨租户写：本包**一律 403**（有意偏离 JVM）
 *
 * JVM 的 `requireWriteAccess` 只在「实体的 `id` 已被加载」时才跑可见性判定，而
 * 「`id` 有没有被加载」取决于每个模型各自的 `CrudMutationSpi` 读不读它 ——
 * 逐模型实测的结果是一张**参差的表**：
 *
 * | 模型 | 跨租户 `update` |
 * | --- | --- |
 * | `iotAlertConfig` / `iotFaultAlarm` / `iotPushRecipient` / `iotSceneRule` | **200，改成功，`tenant_id` 被改写成访问租户** |
 * | `iotDeviceEvent` / `iotDeviceCommandLog` | 403 `您无权操作其他租户的数据` |
 * | `iotDriverBinding` / `iotThingBinding` / `iotRule` | 500（`UnloadedException` 从 Spi 里冒出来） |
 *
 * 第一行是**越权写**：A 租户能把 B 租户的告警配置整个搬到 A 名下。第三行是
 * 实现细节泄漏成 500。两者都不是契约，是缺陷。本包的处置是**统一 403**：
 * 同一句 JVM 文案、同一批模型、无参差 —— 台账记「有意偏离」。
 *
 * `delete` / `delete-list` 的跨租户行为在两个实现上**一致**（回 `false`，不动库），
 * 所以那一支照抄。
 *
 * ## 一个模型有业务规则：`iotPushRecipient` 的「手机号和邮箱至少填写一项」
 *
 * 实测顺序在**契约校验之前**（`{"name":"x"}` → 这句；`{"email":"a@b.c"}` →
 * `字段 name 不能为空`）。所以它是 `parseBody` 之后、`validate` 之前的一次前置检查，
 * 而不是校验器里的第 N 条规则。
 */

import { platformError, userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { rawJsonNumber, stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import { inject, multiInject, Single } from '@zjarlin/cordis-ext/backend'
import {
  descriptorOfModelNamed,
  placeholderOf,
  projectionOfDescriptor,
  namedResultOf,
  type Db,
  type OrmSession,
} from '@zjarlin/tgm-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import {
  currentTimestamp,
  grmContractSource,
  legacyBodyBool,
  legacyBodyDateTime,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyLongArray,
  legacyBodyRef,
  legacyBodyText,
  legacyBodyTextArray,
  legacyIdGenerator,
  LowcodeContractResolver,
  validateModelValues,
  type LowcodeModelContract,
  type LowcodeValidationPhase,
} from '@zjarlin/system-api/backend'
import type { ContractCrudSpec, ContractProperty } from '../model/contract-spec.ts'
import { ContractWriteRule } from '../model/contract-write-rule.ts'
import type { ContractWritePhase, ContractWriteValues } from '../model/contract-write-rule.ts'
import { ASSOCIATION_MODELS } from '../model/declaration.ts'
import { canonicalTenantId } from '../model/tenant-id.ts'
import { writeRowOf } from '../model/contract-rows.ts'
import type { ContractCrudCatalog } from './contract-catalog.ts'
import { ContractCatalogHolder } from '../contract-snapshot.ts'
import { modelNameOf } from './contract-read.ts'
import { statusLabelsIn } from './dictionary.ts'

/**
 * 写侧真正需要的 `Db` 表面。
 *
 * 与读侧一样收窄成 `Pick`：`writes()` / `registerModels()` / `useDriver()` 出现在
 * 签名上，就会有人「顺手」在契约驱动的一条写里再建一个模型。名单是**枚举**的。
 */
export type ContractWriteDb = Pick<
  Db,
  | 'inserts'
  | 'insertsIn'
  | 'updates'
  | 'updatesIn'
  | 'deletes'
  | 'deletesIn'
  | 'selects'
  | 'selectsIn'
  | 'queries'
  | 'queriesIn'
  | 'connection'
  | 'dialect'
  | 'transaction'
>

/** 一次写请求解析出来的草稿：`undefined` = 没提交，`null` = 显式空。 */
type Draft = Map<string, unknown>

/** 事务内锁住并复核过的一行：只带后续判定需要的四个值。 */
interface LockedRow {
  readonly id: string
  readonly createTime: string
  readonly tenantId: string | null
}

/**
 * `alertConfig` 的两条多对多边。
 *
 * 单独一张表而不是从契约推，有两个具体原因：
 *
 * 1. `sceneRules` **不在**契约的 `properties` 里（契约只有 `sceneRuleIds`），
 *    却真的能被提交、也真的出现在响应里（实测 `{"sceneRules":[{"id":"…"}]}` →
 *    `"sceneRules":["…"]` + `"sceneRuleIds":["…"]`）；
 * 2. `sceneRuleIds` 的 `referencePropertyName` 是 `null`（`pushRecipientIds`
 *    才有），所以「id 视图 → 属主属性」那条通用推导在它身上不成立。
 */
const ALERT_CONFIG_EDGES: readonly {
  readonly property: string
  readonly idsProperty: string
  readonly mapping: string
  readonly owner: string
  readonly foreign: string
  readonly targetModel: string
  readonly targetLabel: string
}[] = [
  {
    property: 'sceneRules',
    idsProperty: 'sceneRuleIds',
    mapping: ASSOCIATION_MODELS.alertConfigSceneRule,
    owner: 'alertConfigId',
    foreign: 'sceneRuleId',
    targetModel: ASSOCIATION_MODELS.iotSceneRule,
    targetLabel: '场景规则',
  },
  {
    property: 'pushRecipients',
    idsProperty: 'pushRecipientIds',
    mapping: ASSOCIATION_MODELS.alertConfigPushRecipient,
    owner: 'alertConfigId',
    foreign: 'pushRecipientId',
    targetModel: ASSOCIATION_MODELS.iotPushRecipient,
    targetLabel: '推送对象',
  },
]

/** JVM 的跨租户拒绝文案，逐字。 */
const CROSS_TENANT_MESSAGE = '您无权操作其他租户的数据'

/**
 * 请求体可以写 `processorId` 的模型。
 *
 * 读侧为了对齐 JVM，历史跨租户负责人仍会展开；写侧不能让当前租户新建或修改出
 * 这种外键，否则随后同一条响应就会把别租户的用户资料带出来。
 */
const PROCESSOR_ID_WRITE_GUARDS: ReadonlySet<string> = new Set([
  'iotFaultAlarm',
  'powerFaultPrediction',
])

/** 关联负责人不存在或不可见时的 400 文案。 */
const PROCESSOR_NOT_VISIBLE = '关联的负责人不存在或不可用'

/**
 * 契约驱动的**写侧服务**。
 *
 * 与读侧同样用**类自身**做 DI token（页面契约已被前端 HTTP 适配器占用，
 * 共用会让容器出现两个绑定）。`catalog` 由宿主的编译期插件装成快照传进来 ——
 * 它同时是「哪 18 个模型由本包接管」与「每张表的列事实」的唯一来源。
 */
@Single()
export class ContractWriteService {
  private readonly contracts: LowcodeContractResolver

  /**
   * 生产构造点（容器）。
   *
   * 两个依赖都从容器取：`GRM_DB` 是连接，`ContractCatalogHolder` 是本容器的
   * 目录快照。Holder 自己只在构造时注入一次固定值，读侧方法再按需取
   * `holder.catalog`；写服务构造期不展开目录，避免把路由装配和业务读写绑在一起。
   */
  constructor(
    @inject(GRM_DB) private readonly db: ContractWriteDb,
    @inject(ContractCatalogHolder) private readonly holder: ContractCatalogHolder,
    /**
     * 写侧**业务规则**（贡献点，按 `models` 匹配）。
     *
     * `multiInject` 而不是 `inject`：一个模型可以有多条规则（`iotDriverBinding`
     * 上就挂着两条 —— 能力校验与轮询校验），而 `@Single(Token)` 的多绑定只被
     * `getAll` 读到。零绑定时是**空数组**（实测），于是「没有规则」与「规则为空」
     * 在调用点同形 —— 这正是想要的：本包不装任何业务包时照样跑。
     *
     * 顺序由 {@link ContractWriteRule.order} 决定（升序），不是 `getAll` 的
     * 注册顺序：Inversify 的多绑定顺序取决于模块求值顺序，而「先判能力再判轮询」
     * 是会改变文案的实事（前者先给出 `专有编解码能力不存在`）。
     */
    @multiInject(ContractWriteRule) private readonly rules: readonly ContractWriteRule[],
  ) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db as Pick<Db, 'queries'>))
  }

  /** 目录（惰性穿透到快照，见构造函数的说明）。 */
  private get catalog(): ContractCrudCatalog {
    return this.holder.catalog
  }

  /**
   * 造一份写侧服务（用例与「不走容器」的宿主路径用）。
   *
   * 用一个只带 `catalog` 的最小 holder 兜住第二个构造位：这样 `of()` 与容器
   * 构造走**同一个**构造函数，不会出现「测试里能跑、装配后 403」这类分叉。
   */
  static of(
    db: ContractWriteDb,
    catalog: ContractCrudCatalog,
    rules: readonly ContractWriteRule[] = [],
  ): ContractWriteService {
    return new ContractWriteService(db, { catalog } as unknown as ContractCatalogHolder, rules)
  }

  /**
   * 本次写要跑的业务规则（按 `models` 过滤，按 `order` 升序）。
   *
   * 每次调用现算而不是构造期缓存：宿主可以在这之后 `ctx.di.contribute()`
   * 一条运行期规则（市场插件那种形态），构造期固化成空数组会让它永远不生效。
   * 过滤是小数组上的 `filter`，代价可忽略。
   */
  private rulesOf(spec: ContractCrudSpec): readonly ContractWriteRule[] {
    return this.rules
      .filter((rule) => rule.models.includes(spec.modelCode))
      .sort((left, right) => left.order - right.order)
  }

  /**
   * 跑一条写路径上的 `beforeWrite`。
   *
   * 判据（与 JVM `PersistentCrudOperations` 的调用点逐条对应）：
   *
   * | 调用方 | 阶段 | JVM |
   * | --- | --- | --- |
   * | {@link create} | `create` | `beforeCreate` |
   * | {@link insertRows} 的每一行 | `create` | `beforeCreate`（`importRows` 逐行走的是 create 分支） |
   * | {@link upsert} | `upsert` | `beforeUpsert`（**不分**新建/命中） |
   * | {@link update} | `update` | `beforeUpdate` |
   *
   * `upsert` 不拆成 create + update：JVM 那一条在 `save(NON_IDEMPOTENT_UPSERT)`
   * 之前只调一次 `beforeUpsert`，两条分支都经过它。拆开会让「新建时该拦、命中时
   * 不该拦」的规则在命中那一支上多跑一次。
   */
  private async runBeforeWrite(
    spec: ContractCrudSpec,
    phase: ContractWritePhase,
    values: Draft,
  ): Promise<void> {
    for (const rule of this.rulesOf(spec)) {
      await rule.beforeWrite?.(phase, values as ContractWriteValues)
    }
  }

  /**
   * 跑 `afterWrite`。
   *
   * 单条 `create` / `upsert` / `update` 在事务提交后调用，异常冒到调用方时行已落库。
   * `insertRows()` 在整批事务内逐行调用，异常会回滚整批。
   */
  private async runAfterWrite(
    spec: ContractCrudSpec,
    phase: ContractWritePhase,
    values: Draft,
  ): Promise<void> {
    for (const rule of this.rulesOf(spec)) {
      await rule.afterWrite?.(phase, values as ContractWriteValues)
    }
  }

  /**
   * 响应草稿：契约校验与拦截器完成、写库之前的那一份 `values`。
   *
   * 写侧的三件事都只在这个纯函数里做：
   *
   * 1. **补默认值**（`deleted` / `status` / `builtin` / `required` / `sortNo` /
   *    `publicAccess`）：`create` 与 `upsert` 的新建分支要让它们出现（库会填，
   *    响应也得给）；已有行的 `upsert` 不给 —— 见文件头那张表。
   * 2. **id 视图与它的属主对象**：两者都要出现，且值都是**裸 id 字符串**。
   * 3. **`creator` / `creatorId`**：两者的值必须来自同一个草稿。
   *
   * 这个函数不读库、不写库，也不把 `_dictText` 放进来。调用方在写事务内、
   * 提交前生成本草稿；字典标签仍在同一个写事务里单独预取，提交后只做纯拼接。
   */
  private responseDraftOf(
    context: HttpContext,
    spec: ContractCrudSpec,
    values: Draft,
    options: { readonly includeCreator: boolean; readonly includeColumnDefaults: boolean },
    edges: ReadonlyMap<string, readonly string[]> = new Map(),
  ): Draft {
    const audit = auditOf(context)
    const out: Draft = new Map<string, unknown>()
    for (const [name, value] of values) {
      out.set(name, value)
    }
    // 中间表边在提交草稿里没有自己的列，但 modifiedEntity 会把关联对象与 id 视图
    // 都回显出来。两处引用同一份 edge 列表，避免响应说“空”而库里已有边。
    for (const edge of ALERT_CONFIG_EDGES) {
      const ids = edges.get(edge.idsProperty)
      if (ids === undefined) continue
      out.set(edge.property, [...ids])
      out.set(edge.idsProperty, [...ids])
    }
    // 没提交、但有库默认值的列：新建行在响应里出现，值 = 库会填的那一个。
    // 已有行 upsert 不能重放这些键，否则客户端会把旧默认值误认为本次提交值。
    if (options.includeColumnDefaults) {
      for (const [name, text] of spec.columnDefaults) {
        if (out.has(name)) continue
        const property = spec.properties.find((item) => item.name === name)
        if (property === undefined) continue
        const value = defaultValueOf(property, text)
        if (value === undefined) continue
        out.set(name, value)
      }
    }
    if (audit !== null) {
      out.set('updaterId', audit)
    }
    // `creator` / `creatorId` 是一对，值必须**同一个**：`upsert` 的已有行分支允许
    // 提交平铺的 `creatorId`（见 {@link upsert}），那时响应是
    // `"creator":"7","creatorId":"7"`（JVM 实测），而不是 `"creator":"7","creatorId":"1"`。
    // 硬写成 `audit` 会让前端拿到的「谁创建的」与库里那一列不一致。
    if (options.includeCreator) {
      const creator = out.get('creator')
      if (creator !== null && creator !== undefined) {
        out.set('creatorId', creator)
      } else if (audit !== null) {
        out.set('creatorId', audit)
      }
    } else {
      // `creator` 只在 `includeCreator` 为真时出现（`upsert` 新建分支不给）。
      out.delete('creator')
      out.delete('creatorId')
    }
    return out
  }

  /**
   * 写事务里的响应依赖读取。
   *
   * 当前只有 `_dictText` 一项。读端口固定落在调用方的 `session` 上，因此依赖
   * 失败、事务回滚和主行写入是同一个原子边界。没有字典属性时不发查询。
   */
  private async responseExtrasIn(
    session: OrmSession,
    spec: ContractCrudSpec,
    draft: Draft,
  ): Promise<Record<string, unknown>> {
    const propertyNames = spec.properties
      .map((property) => property.name)
      .filter((name) => {
        if (!spec.dictProperties.includes(name) || !draft.has(name)) return false
        const value = draft.get(name)
        return value !== null && value !== undefined
      })
    if (propertyNames.length === 0) return {}
    const labels = await statusLabelsIn(this.db, session)
    const extras: Record<string, unknown> = {}
    for (const propertyName of propertyNames) {
      const label = labels.get(String(draft.get(propertyName)))
      if (label !== undefined) extras[`${propertyName}_dictText`] = label
    }
    return extras
  }

  /**
   * 写事务提交后的纯序列化。
   *
   * `draft` 与 `extras` 都已生成完毕。这里故意不接收 `Db`，也不安排任何
   * 可能失败的依赖读取：否则响应阶段失败会让客户端重试一个已经提交的写。
   * 与 `Db` 无关的本地转换失败仍会原样抛出，本方法只收窄数据库依赖的失败窗口。
   */
  private serializedResponseOf(
    spec: ContractCrudSpec,
    draft: Draft,
    extras: Record<string, unknown>,
  ): Record<string, unknown> {
    return writeRowOf(spec, draft, extras)
  }

  /** `POST <base>/create`：回 `modifiedEntity`。 */
  async create(
    context: HttpContext,
    spec: ContractCrudSpec,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const draft = foldNonNullNulls(spec, await this.parse(spec, body, 'CREATE'))
    this.requireBusinessRules(spec, draft)
    await this.validate(spec, 'CREATE', draft)
    const audit = auditOf(context)
    const tenantId = canonicalTenantId(visitTenantIdOf(context))
    const now = currentTimestamp()
    const id = legacyBodyLong(body, 'id') ?? legacyIdGenerator.next()

    const values: Draft = new Map<string, unknown>()
    for (const [name, value] of draft) {
      values.set(name, value)
    }
    // 拦截器（顺序无关，都是覆盖）：见文件头那张表。
    values.set('id', id)
    setIfColumn(spec, values, 'createTime', now)
    setIfColumn(spec, values, 'updateTime', now)
    if (audit !== null) {
      setIfColumn(spec, values, 'updater', audit)
      setIfColumn(spec, values, 'creator', audit)
    }
    if (tenantId !== null) {
      setIfColumn(spec, values, 'tenantId', String(tenantId))
    }
    applyDeletedDefault(spec, values)

    const edges = this.edgeValuesOf(spec, body)

    // 业务规则在**写库之前**、拦截器**之后**：JVM 的 `create()` 是
    // `withWriteContext → prepareCreate → keyUniqueValidator → beforeCreate → save`，
    // 而契约校验在更外层（`CrudController`）。所以 `values` 此刻已经带上了
    // id / 时间戳 / auditor / 租户 / deleted —— 规则判「这一行**将要**长什么样」。
    await this.runBeforeWrite(spec, 'create', values)

    const result = await this.db.transaction(async (session) => {
      await this.insertRowOn(session, spec, values, edges, tenantId)
      await this.runAfterWrite(spec, 'create', values)
      const responseDraft = this.responseDraftOf(context, spec, values, {
        includeCreator: audit !== null,
        includeColumnDefaults: true,
      }, edges)
      const extras = await this.responseExtrasIn(session, spec, responseDraft)
      return { draft: responseDraft, extras }
    })

    return this.serializedResponseOf(spec, result.draft, result.extras)
  }

  /**
   * `POST <base>/import` 的落库：**整批一个事务**（回受影响行数）。
   *
   * 与 {@link create} 的关系是「同一条写路径，只是外层事务由调用方开」：
   * 逐行都走 `parse` → 业务规则 → `validate('CREATE')` → 拦截器 → `insertRowOn`，
   * 一行失败就整批 rollback。
   *
   * ## 为什么不能直接循环调 `create()`
   *
   * `create()` 自己 `await this.db.transaction(...)`，而 `tgm-ext` 的
   * `transaction()` 每次都从池里**另取一条连接**（`pool.connect()`）——
   * 外层再套一个 `transaction()` 得到的是**两条不同连接**，两条都各自
   * `BEGIN` / `COMMIT`，于是外层回滚不了内层已经提交的行。症状正是
   * 「第一行留在库里、第二行报 400」。
   *
   * Kotlin 侧是同一条判据：`PersistentCrudOperations.importRows` 整个 for 循环
   * 都在**一个** `transaction { … }` 里（`/tmp/kt/PersistentCrudOperations.kt:212`）。
   *
   * ## `updateSupport = true`
   *
   * JVM 那条分支是 500（`SaveException$NeitherIdNorKey` —— Jimmer 缺 `@Key`，
   * 台账记「有意偏离」）。这里按**意图**处理：逐行 `upsert` 的「按 id 命中就改」，
   * 而模板里没有 `id` 列 ⇒ 实际等价于 INSERT。为了不改「整批原子」这条判据，
   * `updateSupport` 只影响**是否写 `creator`**（`withWriteContext(includeCreator = !updateSupport)`），
   * 与 JVM 的 `importRows` 一致。
   */
  async insertRows(
    context: HttpContext,
    spec: ContractCrudSpec,
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
  ): Promise<number> {
    if (rows.length === 0) return 0
    const audit = auditOf(context)
    const tenantId = canonicalTenantId(visitTenantIdOf(context))
    // 时间戳**整批取一次**：`importRows` 里每一行建的是同一批 `createdEntity`，
    // 逐行 `currentTimestamp()` 会在跨秒时给出一批不同的 `create_time`。
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      let affected = 0
      for (const body of rows) {
        const draft = foldNonNullNulls(spec, await this.parse(spec, body, 'CREATE'))
        this.requireBusinessRules(spec, draft)
        await this.validate(spec, 'CREATE', draft)
        const values: Draft = new Map<string, unknown>()
        for (const [name, value] of draft) {
          values.set(name, value)
        }
        values.set('id', legacyBodyLong(body, 'id') ?? legacyIdGenerator.next())
        setIfColumn(spec, values, 'createTime', now)
        setIfColumn(spec, values, 'updateTime', now)
        if (audit !== null) {
          setIfColumn(spec, values, 'updater', audit)
          // `withWriteContext(includeCreator = !updateSupport)`：upsert 分支不写 creator。
          if (!updateSupport) setIfColumn(spec, values, 'creator', audit)
        }
        if (tenantId !== null) {
          setIfColumn(spec, values, 'tenantId', String(tenantId))
        }
        applyDeletedDefault(spec, values)
        // 导入的每一行都走 create 分支（JVM 的 `importRows` 逐行调 `beforeCreate`，
        // 不是一次 `beforeUpsert`）—— 规则若只实现 `update` 语义，导入这条路会绕过它。
        await this.runBeforeWrite(spec, 'create', values)
        await this.insertRowOn(session, spec, values, this.edgeValuesOf(spec, body), tenantId)
        // JVM 的 `importRows` 在同一事务内逐行调用 `afterCreate`。这里必须保持
        // 同样的事务边界，否则后置回调失败时，前面的行已经提交，调用方会看到
        // “请求失败但数据已落库”的半成功状态。
        await this.runAfterWrite(spec, 'create', values)
        affected += 1
      }
      return affected
    })
  }

  /**
   * 在**给定 session** 上插一行（+ 写中间表边）。
   *
   * 提出来是为了让 `create()`（自己开事务）与 `insertRows()`（外层开事务）
   * 走**同一段** SQL 与同一套拦截器结果 —— 两条路径分叉过就会得到
   * 「导入的行少一个 `tenant_id`」这种只在导入上炸的偏差。
   */
  private async insertRowOn(
    session: OrmSession,
    spec: ContractCrudSpec,
    values: Draft,
    edges: ReadonlyMap<string, readonly string[]>,
    tenantId: string | null,
  ): Promise<void> {
    await this.guardProcessorReference(session, spec, values, tenantId)
    const id = values.get('id')
    await this.db.insertsIn(session, modelNameOf(spec)).values(this.insertRecordOf(spec, values))
    await this.writeEdges(session, String(id), edges, tenantId)
  }

  /** `upsert` 新建分支的字段合并；与 `create` 共用拦截器口径，只是不写 `creator`。 */
  private newUpsertValuesOf(
    spec: ContractCrudSpec,
    draft: Draft,
    id: string,
    audit: string | null,
    tenantId: string | null,
    now: string,
  ): Draft {
    const values: Draft = new Map<string, unknown>()
    for (const [name, value] of draft) {
      values.set(name, value)
    }
    values.set('id', id)
    setIfColumn(spec, values, 'createTime', now)
    setIfColumn(spec, values, 'updateTime', now)
    if (audit !== null) {
      setIfColumn(spec, values, 'updater', audit)
    }
    if (tenantId !== null) {
      setIfColumn(spec, values, 'tenantId', String(tenantId))
    }
    applyDeletedDefault(spec, values)
    return values
  }

  /**
   * `upsert` 命中已有行时的补丁与规则视图。
   *
   * `existing` 必须来自同一事务的 {@link lockedRowOn}：两个 `values` 都在锁内生成，
   * 因而规则看到的 `createTime` 与最终 UPDATE 使用的是同一份快照。
   */
  private existingUpsertValuesOf(
    spec: ContractCrudSpec,
    draft: Draft,
    existing: LockedRow,
    submittedCreator: string | null | undefined,
    audit: string | null,
    tenantId: string | null,
    now: string,
  ): { readonly update: Record<string, unknown>; readonly values: Draft } {
    const patch: Draft = new Map<string, unknown>()
    for (const [name, value] of draft) {
      if (spec.nonNullableColumns.has(name) && value === null) continue
      // 已有行 upsert 的 `deleted` 不参与 UPDATE：JVM 只把它留在响应草稿里，
      // 库内状态仍由 `remove` 改变。否则一次成功响应会把记录静默逻辑删除。
      if (name === spec.deletedProperty) continue
      patch.set(name, value)
    }
    setIfColumn(spec, patch, 'updateTime', now)
    if (audit !== null) {
      setIfColumn(spec, patch, 'updater', audit)
    }
    if (tenantId !== null) {
      setIfColumn(spec, patch, 'tenantId', String(tenantId))
    }
    // `includeCreator = false` 的 upsert **只认提交过的平铺 `creatorId`**
    // （实测 `{"creator":{"id":7}}` 不写，`{"creatorId":7}` 写）。
    if (submittedCreator !== null && submittedCreator !== undefined && spec.columnTypes.has('creator')) {
      patch.set('creator', submittedCreator)
    }

    const values: Draft = new Map<string, unknown>()
    for (const [name, value] of draft) {
      if (spec.nonNullableColumns.has(name) && value === null) continue
      values.set(name, value)
    }
    values.set('id', existing.id)
    // `createTime` 是**预取的原值**（`BaseCreateTimeDraftInterceptor` 要它判新行）。
    setIfColumn(spec, values, 'createTime', existing.createTime)
    setIfColumn(spec, values, 'updateTime', now)
    if (audit !== null) {
      setIfColumn(spec, values, 'updater', audit)
    }
    if (tenantId !== null) {
      setIfColumn(spec, values, 'tenantId', String(tenantId))
    }
    if (submittedCreator !== null && submittedCreator !== undefined) {
      setIfColumn(spec, values, 'creator', submittedCreator)
    }
    return { update: this.updateRecordOf(spec, patch), values }
  }

  /**
   * `POST <base>/upsert`。
   *
   * 两条分支**都按 CREATE 阶段校验**（实测：`upsert {"id":X}` 只给 id → 400 必填清单）。
   * 有 id 且行可见 → PATCH；否则 INSERT。
   */
  async upsert(
    context: HttpContext,
    spec: ContractCrudSpec,
    body: Readonly<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const draft = foldNonNullNulls(spec, await this.parse(spec, body, 'CREATE'))
    this.requireBusinessRules(spec, draft)
    await this.validate(spec, 'CREATE', draft)
    const audit = auditOf(context)
    const tenantId = canonicalTenantId(visitTenantIdOf(context))
    const now = currentTimestamp()
    const submittedId = legacyBodyLong(body, 'id') ?? null
    const edges = this.edgeValuesOf(spec, body)

    if (submittedId === null) {
      // ---- 新建：与 `create` 同一份拦截器，唯一的差别是 `includeCreator = false` ----
      const id = legacyIdGenerator.next()
      const values = this.newUpsertValuesOf(spec, draft, id, audit, tenantId, now)
      // `upsert` 的新建分支也走 `upsert` 阶段（不是 `create`）：JVM 的那一条在
      // `save(NON_IDEMPOTENT_UPSERT)` 之前只调一次 `beforeUpsert`，两条分支都经过它。
      await this.runBeforeWrite(spec, 'upsert', values)
      const record = this.insertRecordOf(spec, values)
      const result = await this.db.transaction(async (session) => {
        await this.guardProcessorReference(session, spec, values, tenantId)
        await this.db.insertsIn(session, modelNameOf(spec)).values(record)
        await this.writeEdges(session, id, edges, tenantId)
        await this.runAfterWrite(spec, 'upsert', values)
        // `includeCreator = false`：`creator` / `creatorId` 两个键都不出现，库里是 NULL。
        const responseDraft = this.responseDraftOf(context, spec, values, {
          includeCreator: false,
          includeColumnDefaults: true,
        }, edges)
        const extras = await this.responseExtrasIn(session, spec, responseDraft)
        return { draft: responseDraft, extras }
      })
      return this.serializedResponseOf(spec, result.draft, result.extras)
    }

    // “命中已有行”与“插入新行”的决定必须和写库、写边在同一个事务里完成：
    // 事务外预查命中后，另一个会话完全可以先逻辑删除或改租户，而这里随后仍按
    // 旧快照发 UPDATE。`lockedRowOn()` 先对目标行加锁，再读一次性快照的决定依据。
    const submittedCreator = legacyBodyLong(body, 'creatorId')
    const outcome = await this.db.transaction(async (session) => {
      const existing = await this.lockedRowOn(session, spec, submittedId)
      if (existing === undefined) {
        // 带 id 命中**已逻辑删除**的行也走这里：逻辑删除让它不可见，而库里那一行
        // 仍在，INSERT 会撞主键并回滚 —— 与 JVM 的 500 同一结果。
        const values = this.newUpsertValuesOf(spec, draft, submittedId, audit, tenantId, now)
        await this.runBeforeWrite(spec, 'upsert', values)
        await this.guardProcessorReference(session, spec, values, tenantId)
        await this.db.insertsIn(session, modelNameOf(spec)).values(this.insertRecordOf(spec, values))
        await this.writeEdges(session, submittedId, edges, tenantId)
        await this.runAfterWrite(spec, 'upsert', values)
        const responseDraft = this.responseDraftOf(context, spec, values, {
          includeCreator: false,
          includeColumnDefaults: true,
        }, edges)
        const extras = await this.responseExtrasIn(session, spec, responseDraft)
        return { values, draft: responseDraft, extras }
      }

      await this.guardTenant(spec, existing.tenantId, tenantId)
      await this.guardProcessorReference(session, spec, draft, tenantId)
      const { update, values } = this.existingUpsertValuesOf(
        spec,
        draft,
        existing,
        submittedCreator,
        audit,
        tenantId,
        now,
      )
      // beforeUpsert 看到的是「库内旧值 ∪ 本次补丁 ∪ 拦截器」的整行，而响应仍只
      // 使用提交值与拦截器。否则省略 capabilityKey 的绑定 UPSERT 会让安全规则
      // 把专有行误认成通用行，最终写出能力键与配置不匹配的数据。
      const ruleValues = this.rulesOf(spec).length === 0
        ? values
        : await this.mergedRowOf(session, spec, existing.id, new Map(Object.entries(update)))
      await this.runBeforeWrite(spec, 'upsert', ruleValues)
      if (Object.keys(update).length > 0) {
        await this.db
          .updatesIn(session, modelNameOf(spec))
          .where({ id: existing.id })
          .set(update)
      }
      await this.writeEdges(session, existing.id, edges, tenantId)
      await this.runAfterWrite(spec, 'upsert', values)
      const responseDraft = this.responseDraftOf(context, spec, values, {
        includeCreator: submittedCreator !== null && submittedCreator !== undefined,
        includeColumnDefaults: false,
      }, edges)
      const extras = await this.responseExtrasIn(session, spec, responseDraft)
      return { values, draft: responseDraft, extras }
    })

    return this.serializedResponseOf(spec, outcome.draft, outcome.extras)
  }

  /**
   * `PUT <base>/update`：回**受影响行数**（含关联中间表的增删），不是实体。
   *
   * 三条实测语义都在这一个函数里：
   *
   * | 提交 | 结果 |
   * | --- | --- |
   * | 行不存在 / 已逻辑删除 | `0`（不是 404、不是 400） |
   * | 只提交 `id` | `1`（仍写 `updateTime` + `updater`） |
   * | `alertConfig` 只改关联 | `1 + 增 + 删`（主行仍被 `updateTime` 命中） |
   */
  async update(
    context: HttpContext,
    spec: ContractCrudSpec,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const draft = foldNonNullNulls(spec, await this.parse(spec, body, 'UPDATE'))
    // 业务规则在契约校验之前、且只看**提交值**：JVM 的 `prepareUpdate` 拿到的是一份
    // Jackson 反序列化出来的 Draft，没提交的属性处于 unloaded，`loaded()` 对它返回
    // null。`iotPushRecipient` 的「手机号与邮箱至少填写一项」因此对
    // `{"id":X,"name":"y"}` 也成立 —— 这一格和「库现值 ∪ 提交值」的方向相反，
    // 因为那会把未提交的旧联系方式算成已填写。
    this.requireBusinessRules(spec, draft)
    const submitted = draft
    await this.validate(spec, 'UPDATE', submitted)
    const id = legacyBodyLong(body, 'id') ?? null
    if (id === null) {
      // JVM 抛 `SaveException$NeitherIdNorKey` 经 `StatusPages` 变 500 英文栈。
      // 本仓归一成一句中文 500（不把 Kimmer 的类名透给前端），台账记「有意偏离」。
      throw new Error('更新时缺少主键，无法执行 UPDATE_ONLY')
    }
    const audit = auditOf(context)
    const tenantId = canonicalTenantId(visitTenantIdOf(context))
    const now = currentTimestamp()
    const patch: Draft = new Map<string, unknown>(submitted)
    // `deleted` 提交什么都不算：`withWriteContext` 恒覆盖成 0（实测 `2` → 库 0）。
    if (spec.deletedProperty !== null && patch.has(spec.deletedProperty)) {
      patch.set(spec.deletedProperty, 0)
    }
    setIfColumn(spec, patch, 'updateTime', now)
    if (audit !== null) {
      setIfColumn(spec, patch, 'updater', audit)
    }
    if (tenantId !== null) {
      setIfColumn(spec, patch, 'tenantId', String(tenantId))
    }
    const update = this.updateRecordOf(spec, patch)
    const edges = this.edgeValuesOf(spec, body)

    // 可见性与租户都在事务内加锁后复核。PostgreSQL 默认 READ COMMITTED，若在
    // 事务外先读，预查与 UPDATE 之间另一个会话完全可能改租户或逻辑删除这一行；
    // 只把可见性预查搬进事务也仍会在读与写之间留下窗口，所以这里先
    // SELECT … FOR UPDATE 再重读，随后所有判定与写都基于同一份已锁定的快照。
    const hasRules = this.rulesOf(spec).length > 0
    let merged: Draft | undefined
    const affected = await this.db.transaction(async (session) => {
      const current = await this.lockedRowOn(session, spec, id)
      if (current === undefined) {
        return 0
      }
      await this.guardTenant(spec, current.tenantId, tenantId)
      await this.guardProcessorReference(session, spec, patch, tenantId)

      // 业务规则要的是「这一行**将要**长什么样」：库里现值 ∪ 本次提交。
      // 只在真有规则时才多读一次整行 —— 没有规则的 16 个模型仍然是一条 UPDATE。
      // 这次读与写共用同一事务，规则看到的现值不会在落笔前被别的会话换掉。
      merged = hasRules ? await this.mergedRowOf(session, spec, current.id, patch) : undefined
      if (merged !== undefined) {
        await this.runBeforeWrite(spec, 'update', merged)
      }

      const mainAffected = Object.keys(update).length === 0
        ? 0
        : await this.db
          .updatesIn(session, modelNameOf(spec))
          .where({ id: current.id })
          .set(update)
      const edgeAffected = await this.writeEdges(session, current.id, edges, tenantId)
      if (merged !== undefined) {
        await this.runAfterWrite(spec, 'update', merged)
      }
      return mainAffected + edgeAffected
    })

    return affected
  }

  /**
   * 「库里现值 ∪ 本次提交」的整行（**只**给业务规则看）。
   *
   * ## 为什么 `update` 需要多读一次，而 `create` / `upsert` 不需要
   *
   * `create` 那一行本来就是全新的，规则看提交值就是全部；`upsert` 的已有行分支
   * 已经拼过一份同样的 `values`。而 `update` 是**部分更新**：规则若只看 `patch`，
   * 「只提交 `configuration`」时 `capabilityKey` 会是 `undefined`，于是
   * `专有编解码能力不存在` 这类判据根本没机会命中 —— 而 JVM 上
   * `beforeUpdate(entity)` 拿到的是 Draft，没提交的列**有**值（它做过预取）。
   *
   * ## 不复制 JVM 的 `UnloadedException`
   *
   * JVM 的预取只取主键，于是 `PUT /update {"id":X}` 一读 `capabilityKey` 就 500
   * （`UnloadedException: capabilityKey is unloaded`）。那是实现细节漏成 500，不是
   * 语义。这里读整行，规则看到的永远是完整的一行 —— 那一格因此从 500 变成
   * 「按库里的现值判」。台账记「有意偏离」。
   */
  private async mergedRowOf(
    session: OrmSession,
    spec: ContractCrudSpec,
    id: string,
    patch: Draft,
  ): Promise<Draft> {
    const properties = spec.columns.filter((name) => name !== 'id')
    const rows = await this.db
      .selectsIn<Record<string, unknown>>(session, modelNameOf(spec), ['id', ...properties])
      .whereIn('id', [id])
    const merged: Draft = new Map<string, unknown>()
    for (const [name, value] of Object.entries(rows[0] ?? {})) {
      merged.set(name, value)
    }
    for (const [name, value] of patch) {
      merged.set(name, value)
    }
    merged.set('id', id)
    return merged
  }

  /** `DELETE <base>/delete?id=`：不存在 / 已删回 `false`。 */
  async remove(
    context: HttpContext,
    spec: ContractCrudSpec,
    id: string,
  ): Promise<boolean> {
    return await this.removeAll(context, spec, [id])
  }

  /** `DELETE <base>/delete-list?ids=`：整批原子，**不要求全存在**。 */
  async removeList(
    context: HttpContext,
    spec: ContractCrudSpec,
    ids: readonly string[],
  ): Promise<boolean> {
    if (ids.length === 0) {
      return false
    }
    return await this.removeAll(context, spec, ids)
  }

  /**
   * 两条删除端点的共用体（可见性 → 规则 → 一个事务）。
   *
   * `delete` 与 `delete-list` 的差别只有「入参是一个还是一批」和「空批早退」；
   * 判据（可见性过滤、逻辑删 vs 物理删、规则的两个钩子位置）逐字相同。
   * JVM 侧也是同两个方法调同一个 `deleteByIds`。
   */
  private async removeAll(
    context: HttpContext,
    spec: ContractCrudSpec,
    ids: readonly string[],
  ): Promise<boolean> {
    const tenantId = canonicalTenantId(visitTenantIdOf(context))
    let visible: readonly string[] = []
    await this.db.transaction(async (session) => {
      // 可见性过滤也要在锁内：事务外算出的 id 列表在 DELETE 之前可能已被另一个
      // 会话改租户或逻辑删除。锁住整批目标行后再过滤，写与判据来自同一份快照。
      visible = await this.lockedVisibleIdsOn(session, spec, ids, tenantId)
      if (visible.length === 0) {
        return
      }
      for (const rule of this.rulesOf(spec)) {
        await rule.beforeDelete?.(visible)
      }
      await this.applyDelete(session, spec, visible)
      for (const rule of this.rulesOf(spec)) {
        await rule.afterDelete?.(visible)
      }
    })
    if (visible.length === 0) {
      return false
    }
    return true
  }

  // ---------------------------------------------------------------------------------
  // 解析
  // ---------------------------------------------------------------------------------

  /**
   * 请求体 → 草稿。
   *
   * 判据按**契约属性**逐个分派（不是按库列类型）：`int32` 与 `int64` 的宽松度不同
   * （`"abc"` 都是 400，但 `2147483648` 只在前者越界），`date-time` 有一套专门的
   * 小数秒规则，`array` 的三种元素类型各有各的强转 —— 这些都在 `system-api` 的
   * `legacyBody*` 一族里逐条实测过，这里只负责「哪一位该走哪一条」。
   *
   * 没有列的属性（关联对象、计算值）分两类：
   *
   * - **id 视图**（契约 `referencePropertyName` 非空，却**没有**列：`pushRecipientIds`、
   *   `sceneRuleIds`）→ 按「id 数组」解析，值进草稿（它驱动中间表与响应）；
   * - **关联对象**（`device` / `processor` / `account` / `template` / `thingModel` /
   *   `protocol`）→ 按「引用」解析（只校验形状，取值交给它自己的 `<prop>Id`）；
   * - **计算值**（`storedFile.url`）→ 不可写，跳过。
   */
  private async parse(
    spec: ContractCrudSpec,
    body: Readonly<Record<string, unknown>>,
    phase: LowcodeValidationPhase,
  ): Promise<Draft> {
    this.requireSpec(spec)
    const draft: Draft = new Map<string, unknown>()
    for (const property of spec.properties) {
      if (property.identifier) continue
      const writable = phase === 'UPDATE' ? property.updateWritable : property.createWritable
      if (!writable) continue
      const hasColumn = spec.columnTypes.has(property.name)
      const isIdView = property.referenceProperty !== null
      if (!hasColumn && !isIdView) {
        // 关联对象：只校验形状。取值一律从 `<prop>Id`（或本属性自己的 `id`）那条通道来。
        if (property.type === 'object') {
          legacyBodyRef(body, property.name)
        } else if (property.type === 'array') {
          // `pushRecipients` / `sceneRules` 这类**有自己名字的关联数组**：
          // 值不进草稿（它们由 {@link edgeValuesOf} 单独解析成 id 列表）。
          assertArrayOrNull(body, property.name)
        }
        continue
      }
      const value = this.valueOf(spec, property, body)
      if (value === undefined) continue
      draft.set(property.name, value)
    }
    // 关联对象的 id 落在 `<prop>Id` 上时，响应里还要有**属主属性名**那一份
    // （`{"deviceId":X}` → 响应 `"device":"X"` + `"deviceId":"X"`，实测）。
    for (const [idView, owner] of ownerNamesOf(spec)) {
      if (!draft.has(idView)) continue
      const value = draft.get(idView)
      if (value === null || value === undefined) continue
      draft.set(owner, value)
    }
    return draft
  }

  /** 一个属性 → 强转后的值；`undefined` = 没提交。 */
  private valueOf(
    spec: ContractCrudSpec,
    property: ContractProperty,
    body: Readonly<Record<string, unknown>>,
  ): unknown {
    if (property.referenceProperty !== null && !spec.columnTypes.has(property.name)) {
      // 无列的 id 视图（`pushRecipientIds` / `sceneRuleIds`）：整体 `null` 是 400
      // （实测 `请求体格式错误`），与 `legacyBodyLongArray` 的「`null` → 清空」相反。
      if (!Object.hasOwn(body, property.name)) return undefined
      if (body[property.name] === null) {
        throw platformError('validation', '请求体格式错误')
      }
      return legacyBodyLongArray(body, property.name) ?? undefined
    }
    if (property.type === 'array') {
      if (!Object.hasOwn(body, property.name)) return undefined
      return arrayColumnOf(property, body)
    }
    if (property.type === 'object') {
      if (!Object.hasOwn(body, property.name)) return undefined
      return objectColumnOf(property, body)
    }
    if (property.type === 'boolean') {
      return legacyBodyBool(body, property.name)
    }
    if (property.type === 'integer') {
      return property.format === 'int32'
        ? legacyBodyInt(body, property.name)
        : legacyBodyLong(body, property.name)
    }
    if (property.format === 'date-time') {
      return legacyBodyDateTime(body, property.name)
    }
    return legacyBodyText(body, property.name)
  }

  /**
   * 业务前置规则（只有一条）：`iotPushRecipient` 的「手机号和邮箱至少填写一项」。
   *
   * ## 为什么这一条**不**做成 {@link ContractWriteRule}
   *
   * 判据在订单上：实测 `{"name":"x"}` → 这句；`{"email":"a@b.c"}` →
   * `字段 name 不能为空`。也就是说它在**契约校验之前**跑 —— 而贡献点的
   * `beforeWrite` 在契约校验**之后**（那是 JVM 的 `CrudController` 与
   * `CrudMutationSpi` 的先后顺序）。
   *
   * 两者不是同一种东西：
   *
   * | 层 | 时机 | 语义 |
   * | --- | --- | --- |
   * | 本方法 | 反序列化之后、契约校验之前 | 「这几列之间的**关系**」（JVM 写在 Service 层） |
   * | `ContractWriteRule.beforeWrite` | 契约校验之后、写库之前 | 「这一行对**外部世界**是否合规」（JVM 写在 `CrudMutationSpi`） |
   *
   * 把这一条挪进贡献点会改变文案顺序：`{"name":"x"}` 会先报 `字段 configuration 不能为空`
   * 那类契约错，而 JVM 报的是「手机号和邮箱至少填写一项」。
   */
  private requireBusinessRules(spec: ContractCrudSpec, draft: Draft): void {
    if (spec.modelCode !== 'iotPushRecipient') return
    const email = draft.get('email')
    const mobile = draft.get('mobile')
    const filled = (value: unknown): boolean =>
      typeof value === 'string' && value.trim().length > 0
    if (filled(email) || filled(mobile)) return
    throw platformError('validation', '手机号和邮箱至少填写一项')
  }

  /**
   * 契约校验。
   *
   * `defaulted` 必须**自己给**：`LowcodeContractResolver` 用契约的 `className`
   * 去静态实体表里找默认值，而这 17 张表没有静态实体 → 它会给出空集 →
   * `deleted` 被判成必填 → `create {}` 的文案凭空多一句 `字段 deleted 不能为空`
   * （JVM 实测没有）。本包的 `spec.defaultedColumns` 来自真库
   * `information_schema.column_default`，但**它比实体注解窄**：`iot_protocol.deleted`
   * 在 DDL 里没有 DEFAULT（实体上有 `@Default("0")`）—— 所以并上逻辑删除列。
   */
  private async validate(
    spec: ContractCrudSpec,
    phase: LowcodeValidationPhase,
    draft: Draft,
  ): Promise<void> {
    const base = await this.contracts.requireModel(spec.modelCode)
    const contract: LowcodeModelContract = {
      ...base,
      defaulted: defaultedOf(spec),
    }
    validateModelValues(contract, phase, draft)
  }

  /**
   * 契约缺失 / 目录里没有这个模型 → 当场抛。
   *
   * 判据是「目录里有没有它」而不是「能不能读契约」：目录在宿主启动时一次装齐
   * （`loadContractCrudCatalog`），而 `parse` 是请求期 —— 两者不一致只可能是
   * 「端点注册了、目录被换掉了」这种装配事故，静默按契约写会让它变成一次脏写。
   */
  private requireSpec(spec: ContractCrudSpec): void {
    if (this.catalog.get(spec.modelCode) === undefined) {
      throw new Error(
        `system-contract-crud: 目录里没有模型 ${spec.modelCode}，无法契约驱动地写入。`
        + '端点由一个已失效的规格注册过 —— 检查宿主是否重新加载了契约目录。',
      )
    }
  }

  // ---------------------------------------------------------------------------------
  // 写库
  // ---------------------------------------------------------------------------------

  /** 插入记录：草稿里有列的属性 + 拦截器补的那些，全部是**库侧形状**。 */
  private insertRecordOf(spec: ContractCrudSpec, values: Draft): Record<string, unknown> {
    const record: Record<string, unknown> = {}
    for (const [name, value] of values) {
      if (!spec.columnTypes.has(name)) continue
      if (value === undefined) continue
      record[name] = value
    }
    return record
  }

  /** 更新记录：跳过 `undefined`（「不动这一列」），保留 `null`（真的清空）。 */
  private updateRecordOf(spec: ContractCrudSpec, values: Draft): Record<string, unknown> {
    const record: Record<string, unknown> = {}
    for (const [name, value] of values) {
      if (!spec.columnTypes.has(name)) continue
      if (value === undefined) continue
      record[name] = value
    }
    return record
  }

  /**
   * 事务内锁住目标行并返回它**当前**的可见性与租户。
   *
   * 这是写侧所有“先判再写”的唯一入口。`FOR UPDATE` 让同一条行上的并发写排队：
   * 另一个会话若在预查与这里之间改租户或逻辑删除，它会先提交，我们再读到新值；
   * 它若在本事务之后才动这一行，则要等本事务提交，于是不会出现「按旧租户/旧删除位
   * 判完，再改一行已经变了的行」。SQLite 的写事务本身串行，且不支持 `FOR UPDATE`。
   *
   * `upsert` 对“没有这一行”和“已逻辑删除”都回 `undefined` 并改走 INSERT：
   * 前者正常新建，后者会撞主键并把整条事务回滚 —— 与 JVM 的 500 同一结果。
   */
  private async lockedRowOn(
    session: OrmSession,
    spec: ContractCrudSpec,
    id: string,
  ): Promise<LockedRow | undefined> {
    const properties = this.visibilityPropertiesOf(spec)
    const row = await this.lockRowAndRead(session, spec, id, properties)
    return lockedRowOf(spec, row)
  }

  /** 可见性复核需要的属性：`id`、`createTime`、逻辑删除位、租户列。 */
  private visibilityPropertiesOf(spec: ContractCrudSpec): readonly string[] {
    const properties: string[] = ['id']
    if (spec.columnTypes.has('createTime')) properties.push('createTime')
    if (spec.deletedProperty !== null && spec.columnTypes.has(spec.deletedProperty)) {
      properties.push(spec.deletedProperty)
    }
    if (spec.tenantProperty !== null && spec.columnTypes.has(spec.tenantProperty)) {
      properties.push(spec.tenantProperty)
    }
    return properties
  }

  /**
   * 事务内 `SELECT … FOR UPDATE` 一条目标行（属性名口径）。
   *
   * 不复用 `db.selectsIn()`：那条端口只拼 `select … where …`，没有加锁子句。
   * 表名、列名与投影仍从描述符取，占位符从连接取 —— 与 `selectsIn()` 同一套来源，
   * 所以方言与命名策略不会分叉。SQLite 不支持该子句，且它的写事务本身串行。
   */
  private async lockRowAndRead(
    session: OrmSession,
    spec: ContractCrudSpec,
    id: string,
    properties: readonly string[],
  ): Promise<Record<string, unknown> | undefined> {
    const statement = this.lockingSelectOf(spec, properties, [id])
    const result = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(statement.sql, statement.params))
    return result.rows[0]
  }

  /**
   * 事务内锁住一批目标行，再按当前快照过滤出真正要删的 id。
   *
   * SQL 的 `IN (…)` 用去重后的 id，过滤结果仍按**原始入参**展开：重复 id 在
   * 语句里无意义；`removeList` 会在进入这里之前先去重，规则钩子与 `visible`
   * 收到的批次因此也只保留一份，顺序按首次出现的位置。`FOR UPDATE` 锁在
   * PostgreSQL 上让同批行的并发改租户、逻辑删除排队；
   * SQLite 的写事务本身串行，不需要也不支持该子句。
   */
  private async lockedVisibleIdsOn(
    session: OrmSession,
    spec: ContractCrudSpec,
    ids: readonly string[],
    tenantId: string | null,
  ): Promise<readonly string[]> {
    if (ids.length === 0) {
      return []
    }
    const distinct = [...new Set(ids)]
    const statement = this.lockingSelectOf(spec, this.visibilityPropertiesOf(spec), distinct)
    const result = namedResultOf<Record<string, unknown>>(await session.sql.rawSql(statement.sql, statement.params))
    return visibleIdsOfRows(spec, ids, result.rows, tenantId)
  }

  /**
   * 拼一条带 `FOR UPDATE` 的 `select … where id in (… )`。
   *
   * 表名、列名与投影都从描述符取，占位符从连接取 —— 与 `selectsIn()` 同一套来源，
   * 所以方言与命名策略不会分叉。`FOR UPDATE` 只在 PostgreSQL 上加：SQLite 不支持
   * 该子句，而它的写事务本身串行。
   */
  private lockingSelectOf(
    spec: ContractCrudSpec,
    properties: readonly string[],
    ids: readonly string[],
  ): { readonly sql: string; readonly params: readonly unknown[] } {
    return this.lockingSelectOfModel(modelNameOf(spec), properties, ids)
  }

  /** 按模型名拼同一条带锁查询，关联目标表也走这里。 */
  private lockingSelectOfModel(
    modelName: string,
    properties: readonly string[],
    ids: readonly string[],
  ): { readonly sql: string; readonly params: readonly unknown[] } {
    const descriptor = descriptorOfModelNamed(modelName)
    if (descriptor === undefined) {
      throw new Error(
        `system-contract-crud: 模型 ${modelName} 没有对应的描述符，无法在事务内加锁复核。`,
      )
    }
    const connection = this.db.connection()
    const quote = (name: string): string => connection.strategy.keywordStrategy.quoteIdentifier(name)
    const projection = projectionOfDescriptor(descriptor, properties, quote)
    const table = quote(descriptor.tableName)
    const idColumn = quote(descriptor.columns.id?.name ?? 'id')
    const slots = ids.map(
      (_, index) => placeholderOf(connection.placeholder, index + 1),
    ).join(', ')
    const forUpdate = this.db.dialect() === 'sqlite' ? '' : ' for update'
    return {
      sql: `select ${projection} from ${table} where ${idColumn} in (${slots})${forUpdate}`,
      params: [...ids],
    }
  }

  /** 逻辑删除还是物理删，由 {@link ContractCrudSpec.deletedProperty} 决定。 */
  private async applyDelete(
    session: OrmSession,
    spec: ContractCrudSpec,
    ids: readonly string[],
  ): Promise<void> {
    const model = modelNameOf(spec)
    if (spec.deletedProperty !== null) {
      // 逻辑删除**不动** `updateTime`（实测：删完那一列还是上一次写的值）。
      await this.db
        .updatesIn(session, model)
        .whereIn('id', ids)
        .set({ [spec.deletedProperty]: 1 })
      return
    }
    await this.db.deletesIn(session, model).whereIn('id', ids)
  }

  /**
   * 告警 / 预测的负责人外键必须是当前访问租户可见的用户。
   *
   * 读侧 `systemUser` 刻意不按租户过滤，因为 JVM 会把历史告警跨租户负责人的
   * 整份 DTO 展开出来；写侧若不拦，当前租户就能先写一个别租户用户 id，再从
   * 同一条响应里读出对方的密码、手机号和邮箱。访问租户为空表示不按租户收窄，
   * 保留全局管理语义；租户行与用户行都在同一事务内加锁复核。
   */
  private async guardProcessorReference(
    session: OrmSession,
    spec: ContractCrudSpec,
    values: Draft,
    tenantId: string | null,
  ): Promise<void> {
    if (!PROCESSOR_ID_WRITE_GUARDS.has(spec.modelCode)) return
    const submitted = values.get('processorId')
    if (submitted === null || submitted === undefined) return
    if (tenantId === null) return
    const statement = this.lockingSelectOfModel(
      ASSOCIATION_MODELS.systemUser,
      ['id', 'tenantId'],
      [String(submitted)],
    )
    const result = await session.query<Record<string, unknown>>(statement.sql, statement.params)
    const rowTenant = result.rows[0]?.tenantId
    if (
      rowTenant !== null
      && rowTenant !== undefined
      && String(rowTenant) === String(tenantId)
    ) {
      return
    }
    throw platformError('validation', PROCESSOR_NOT_VISIBLE)
  }

  /**
   * 跨租户写守卫：目标行的租户 ≠ 本次访问租户 → 403。
   *
   * 访问租户为空时 JVM 的租户条件整条不加，保留该分支；访问租户非空时，
   * `NULL` 租户行与其它租户行一样不可见。读侧只返回 `tenant_id = 当前租户`
   * 的行，写侧若放行 NULL 会形成「看不见但能改删」的越权窗口。
   */
  private async guardTenant(
    spec: ContractCrudSpec,
    rowTenant: string | null,
    tenantId: string | null,
  ): Promise<void> {
    if (spec.tenantProperty === null) return
    if (tenantId === null) return
    if (rowTenant !== null && rowTenant === String(tenantId)) return
    throw platformError('authorization', CROSS_TENANT_MESSAGE)
  }

  // ---------------------------------------------------------------------------------
  // 关联中间表
  // ---------------------------------------------------------------------------------

  /**
   * 请求体里的关联 id 列表（只有 `alertConfig` 有）。
   *
   * `null` 的两种处置**不对称**，都是实测的：
   *
   * | 提交 | 结果 |
   * | --- | --- |
   * | `<property>: null` | 当作没提交（两键都不出） |
   * | `<idsProperty>: null` | **400 `请求体格式错误`** |
   */
  private edgeValuesOf(
    spec: ContractCrudSpec,
    body: Readonly<Record<string, unknown>>,
  ): ReadonlyMap<string, readonly string[]> {
    const result = new Map<string, readonly string[]>()
    if (spec.modelCode !== 'iotAlertConfig') return result
    for (const edge of ALERT_CONFIG_EDGES) {
      const ids = edgeIdsOf(edge, body)
      if (ids !== undefined) result.set(edge.idsProperty, ids)
    }
    return result
  }

  /**
   * 同步一批中间表边，返回**受影响行数**（增 + 删）。
   *
   * ## 不是「先删后插」，是 diff
   *
   * 实测（`/tmp/p11.py`，`alertConfig` 的两条边逐条对拍）：
   *
   * | 操作 | 受影响行数 |
   * | --- | --- |
   * | 空 → `[R1]` | 2（主行 1 + 插 1） |
   * | `[R1]` → `[R1]` | 1（主行；插入撞主键被 `do nothing` 掉不算） |
   * | `[R1]` → `[R2]` | 3（主行 1 + 插 1 + 删 1） |
   * | `[R1,R2]` → `[]` | 3（主行 1 + 删 2） |
   * | 没提交这一位 | 1（主行；边一条不动） |
   *
   * 「先全删再全插」会把第一行算成 3、第二行算成 3 —— 前端的
   * 「已保存 N 条」立刻对不上。
   */
  private async writeEdges(
    session: OrmSession,
    ownerId: string,
    edges: ReadonlyMap<string, readonly string[]>,
    tenantId: string | null,
  ): Promise<number> {
    if (edges.size === 0) return 0
    let affected = 0
    for (const edge of ALERT_CONFIG_EDGES) {
      const wanted = edges.get(edge.idsProperty)
      if (wanted === undefined) continue
      const target = new Set(wanted)
      const distinct = [...target]
      if (distinct.length > 0) {
        // 目标行必须与主行在同一事务里复核并加锁：中间表没有外键，若只校验请求形状，
        // 不存在、已删除或别的租户的目标会被静默写成孤儿边。
        const statement = this.lockingSelectOfModel(
          edge.targetModel,
          ['id', 'tenantId', 'deleted'],
          distinct,
        )
        const result = await session.query<Record<string, unknown>>(statement.sql, statement.params)
        const visible = new Set(result.rows.filter((row) => {
          if (String(row.deleted ?? '') === '1') return false
          if (tenantId === null) return true
          const rowTenant = row.tenantId
          return rowTenant !== null && rowTenant !== undefined && String(rowTenant) === String(tenantId)
        }).map((row) => String(row.id)))
        if (distinct.some((id) => !visible.has(id))) {
          throw platformError('validation', `关联的${edge.targetLabel}不存在或不可用`)
        }
      }
      const current = await this.db
        .selectsIn<Record<string, unknown>>(session, edge.mapping, [edge.foreign])
        .whereIn(edge.owner, [ownerId])
      const present = new Set(current.map((row) => String(row[edge.foreign])))
      const toInsert = [...target].filter((id) => !present.has(id))
      const toDelete = [...present].filter((id) => !target.has(id))
      if (toInsert.length > 0) {
        affected += await this.db
          .insertsIn(session, edge.mapping)
          .values(toInsert.map((id) => ({ [edge.owner]: ownerId, [edge.foreign]: id })))
      }
      if (toDelete.length > 0) {
        affected += await this.db
          .deletesIn(session, edge.mapping)
          .whereIn(edge.foreign, toDelete, { [edge.owner]: ownerId })
      }
    }
    return affected
  }
}

/**
 * 在业务规则与契约校验之前，把「NOT NULL 列 + 显式 null」折成未提交。
 *
 * JVM 的 Jimmer Draft 在进入 `CrudMutationSpi.prepare*()` 与契约校验器之前，
 * 已经把非空属性的 null 视为未加载。create / upsert 的必填判据因此看到「键缺失」，
 * 有默认值的列继续交给数据库默认值；可空列的真实 null 不受影响。
 */
function foldNonNullNulls(spec: ContractCrudSpec, values: Draft): Draft {
  const folded = new Map<string, unknown>()
  for (const [name, value] of values) {
    if (value === null && spec.nonNullableColumns.has(name)) continue
    folded.set(name, value)
  }
  return folded
}

/**
 * 一条边在请求体里的 id 列表：`<property>`（对象数组）或 `<idsProperty>`（id 数组）。
 *
 * 两个都给时 `<property>` 赢 —— 它是「关联对象」那一侧，JVM 的 Jackson 先读它。
 */
function edgeIdsOf(
  edge: { readonly property: string; readonly idsProperty: string },
  body: Readonly<Record<string, unknown>>,
): readonly string[] | undefined {
  if (Object.hasOwn(body, edge.property)) {
    const raw = body[edge.property]
    if (raw === null) return undefined
    if (!Array.isArray(raw)) {
      throw platformError('validation', '请求体格式错误')
    }
    return raw.flatMap((element) => {
      if (element === null || typeof element !== 'object' || Array.isArray(element)) {
        throw platformError('validation', '请求体格式错误')
      }
      const id = legacyBodyLong(element as Readonly<Record<string, unknown>>, 'id')
      return id === null || id === undefined ? [] : [id]
    })
  }
  if (Object.hasOwn(body, edge.idsProperty)) {
    const raw = body[edge.idsProperty]
    if (raw === null) {
      throw platformError('validation', '请求体格式错误')
    }
    const ids = legacyBodyLongArray(body, edge.idsProperty)
    if (ids === undefined || ids === null) return undefined
    return ids.flatMap((id) => (id === null ? [] : [id]))
  }
  return undefined
}

/** `<prop>Id` → 属主属性名（`deviceId` → `device`），按契约声明序。 */
function ownerNamesOf(spec: ContractCrudSpec): readonly (readonly [string, string])[] {
  return spec.properties.flatMap((property) =>
    property.referenceProperty === null
      ? []
      : [[property.name, property.referenceProperty] as const])
}

/** 库侧默认值原文 → 写入值（`undefined` = 解释不了，不补）。 */
function defaultValueOf(property: ContractProperty, text: string): unknown {
  const trimmed = text.trim()
  // `'[]'::jsonb` / `''::text` 这一族：单引号字面量，冒号后面是类型转换。
  if (trimmed.startsWith("'")) {
    const end = trimmed.lastIndexOf("'")
    if (end > 0) {
      const literal = trimmed.slice(1, end).replaceAll("''", "'")
      if (property.type === 'array' || property.type === 'object') {
        try {
          return JSON.stringify(JSON.parse(literal))
        } catch {
          return undefined
        }
      }
      return literal
    }
    return undefined
  }
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^-?\d+$/.test(trimmed)) {
    return property.format === 'int32' ? Number(trimmed) : trimmed
  }
  // `CURRENT_TIMESTAMP` / `now()` / `nextval(…)`：值由服务端另给（`createTime` / `id`），
  // 这里不猜。
  return undefined
}

/** `deleted` 恒写 0（列存在时）。表上没有这一列就什么都不做。 */
function applyDeletedDefault(spec: ContractCrudSpec, values: Draft): void {
  const property = spec.deletedProperty
  if (property === null) return
  if (!spec.columnTypes.has(property)) return
  values.set(property, 0)
}

/** `values.set` 的守卫版：这张表没有这一列就跳过（`tenantId` / `updater` 一类）。 */
function setIfColumn(spec: ContractCrudSpec, values: Draft, name: string, value: unknown): void {
  if (!spec.columnTypes.has(name)) return
  values.set(name, value)
}

/** 默认值集合：库侧 `column_default` ∪ 逻辑删除列（实体上有 `@Default`，DDL 里未必）。 */
function defaultedOf(spec: ContractCrudSpec): ReadonlySet<string> {
  const set = new Set(spec.defaultedColumns)
  if (spec.deletedProperty !== null) set.add(spec.deletedProperty)
  return set
}

/**
 * `createTime` 的**库原文** → `yyyy-MM-dd HH:mm:ss`。
 *
 * `upsert` 的已有行分支要把原值回填进响应（`BaseCreateTimeDraftInterceptor` 的语义），
 * 而 PostgreSQL 交回的是 `Date`、sql.js 交回 TEXT —— 两者都得归成同一串。
 */
function createdTextOf(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') {
    const trimmed = value.trim()
    // PG 的 `timestamp` 经驱动可能给 `2026-11-30 00:29:45.162677`：截到秒。
    const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(trimmed)
    return match === null ? trimmed : `${match[1]} ${match[2]}`
  }
  if (value instanceof Date) {
    const pad = (part: number, width = 2): string => String(part).padStart(width, '0')
    return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
      + ` ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  }
  return String(value)
}

/**
 * 一行库内快照 → {@link LockedRow}。
 *
 * 逻辑删除的行回 `undefined`：调用方据此把 `update` 判成 0、把 `upsert` 改走
 * INSERT（随后撞主键回滚）。租户**不在这里过滤**，由 {@link guardTenant} 单独判，
 * 否则越权写会静默退化成“行不存在”。
 */
function lockedRowOf(
  spec: ContractCrudSpec,
  row: Readonly<Record<string, unknown>> | undefined,
): LockedRow | undefined {
  if (row === undefined) return undefined
  if (spec.deletedProperty !== null && String(row[spec.deletedProperty] ?? '') === '1') {
    return undefined
  }
  const rawTenant = spec.tenantProperty === null ? null : row[spec.tenantProperty]
  return {
    id: String(row.id),
    createTime: createdTextOf(row.createTime),
    tenantId: rawTenant === null || rawTenant === undefined ? null : String(rawTenant),
  }
}

/** 一批库内快照 → 按入参顺序保留的可见 id（逻辑删除 + 租户两重过滤）。 */
function visibleIdsOfRows(
  spec: ContractCrudSpec,
  ids: readonly string[],
  rows: readonly Readonly<Record<string, unknown>>[],
  tenantId: string | null,
): readonly string[] {
  const visible = new Set<string>()
  for (const row of rows) {
    if (spec.deletedProperty !== null && String(row[spec.deletedProperty] ?? '') === '1') continue
    if (spec.tenantProperty !== null && tenantId !== null) {
      const value = row[spec.tenantProperty]
      if (value === null || value === undefined || String(value) !== String(tenantId)) continue
    }
    visible.add(String(row.id))
  }
  return ids.filter((id) => visible.has(id))
}

/** 上下文用户 id：十进制字符串（写进 `bigint` 列，不经 `number`）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/** 关联数组的形状判据：数组或 `null` 合法，其余 400。 */
function assertArrayOrNull(body: Readonly<Record<string, unknown>>, name: string): void {
  if (!Object.hasOwn(body, name)) return
  const value = body[name]
  if (value === null || Array.isArray(value)) return
  throw platformError('validation', '请求体格式错误')
}

/**
 * 真列上的 `array` 属性 → **JSON 文本**（`jsonb` 列只收字符串）。
 *
 * 三种元素类型各有一套强转，判据来自契约的 `arrayItemType`：
 *
 * | `arrayItemType` | 强转 | 依据 |
 * | --- | --- | --- |
 * | `integer` | `legacyBodyLongArray`（`1.0` → `1`、`""` → `null`、`"null"` → `null`） | Jackson `List<Long>` |
 * | `string` | `legacyBodyTextArray`（数字与布尔走 `String.valueOf`） | Jackson `List<String>` |
 * | `object` | 原文 | Jackson 没有元素类型可强转 |
 *
 * 整数一律落成 **JSON number**（`[1,2]` 而不是 `["1","2"]`）：JVM 的
 * `List<Integer>` / `List<Long>` 序列化出来就是数字。超过 2^53 的编号在这里
 * 会与 JVM 一样丢精度 —— 那是 Jackson 的行为，不是本包的。
 */
function arrayColumnOf(
  property: ContractProperty,
  body: Readonly<Record<string, unknown>>,
): unknown {
  const raw = body[property.name]
  if (raw === null) return null
  if (!Array.isArray(raw)) {
    throw platformError('validation', '请求体格式错误')
  }
  if (property.arrayItemType === 'object') {
    return stringifyJsonPreservingIntegers(raw)
  }
  if (property.arrayItemType === 'string') {
    const values = legacyBodyTextArray(body, property.name)
    if (values === undefined || values === null) return null
    return JSON.stringify(values)
  }
  const values = legacyBodyLongArray(body, property.name)
  if (values === undefined || values === null) return null
  return JSON.stringify(values.map((value) => {
    if (value === null) return null
    // 所有 Long 元素都必须是 JSON number，包括 19 位整数。先把字符串放回数组
    // 会让超出安全整数范围的值被 `JSON.stringify` 写成字符串，与 JVM 的
    // `List<Long>` 元素类型分叉。
    return rawJsonNumber(value) ?? Number(value)
  }))
}

/** 真列上的 `object` 属性（`jsonb`）→ JSON 文本。 */
function objectColumnOf(
  property: ContractProperty,
  body: Readonly<Record<string, unknown>>,
): unknown {
  const raw = body[property.name]
  if (raw === null) return null
  // `object` 属性只收 JSON 对象；数组必须走 `array` 分支，不能被 JS 的
  // `typeof [] === 'object'` 混进来写成 jsonb 数组。
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw platformError('validation', '请求体格式错误')
  }
  // **不能**用朴素 `JSON.stringify`：请求体是 `receiveCrudWriteBody` 用
  // `parseJsonPreservingIntegers()` 解析的 —— 19 位整数在**值**上已经舍过，
  // 原文记在旁表里。朴素序列化会把 `{"id":2121000000000000009}` 写成 `…000`，
  // 而 JVM 落库的是原文（Jackson 按 number token 写）。保真序列化从旁表取原文，
  // 只在「两种写法不同」时换成 `JSON.rawJSON`，普通值一个字节都不变。
  return stringifyJsonPreservingIntegers(raw)
}
