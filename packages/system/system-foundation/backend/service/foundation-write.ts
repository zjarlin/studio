/**
 * 字典与系统参数的**写侧**：`create` / `upsert` / `update` / `delete` / `delete-list`，
 * 一个引擎跑三个模型（`/system/dict-type`、`/system/dict-data`、`/infra/config`）。
 *
 * 语义照 Kotlin 的 `PersistentCrudOperations` + `MetadataValidatedCrudMutationImpl` +
 * `SystemConfigCrudMutationImpl` 翻译，但**不再借用平台写入口**：
 *
 * ```
 * POST /system/dict-type/create
 *   → parseFoundationBody（Jackson 口径的强转）
 *   → 新行注入（deleted = 0；config 再补 type = 2）
 *   → validateModelValues(CREATE)          ← lowcode_runtime_contract 的 MODEL:dictType
 *   → saveModelOnSession(root: 'INSERT')   ← ts-grm 写入口（`grm-db` 的 save 一族）
 *   → viewOf（modifiedEntity 的形状）
 * ```
 *
 * ## 为什么三个模型共用一个引擎
 *
 * Kotlin 侧本来就是**一份** `PersistentCrudOperations` 加三份模型元数据：三个
 * Controller 只声明 `routeKey` 与主键类型，CRUD 的十个分支一行都不重复。TS 侧照抄
 * 这个形状 —— 差别只在元数据（`SPECS`）与一个钩子（`newRowDefaults`，即
 * `SystemConfigCrudMutationImpl` 的全部内容）。三个模型各写一遍 `create` 的后果不是
 * 「多 300 行」，而是**三份会各自漂移**的 `modifiedEntity` 键序。
 *
 * ## 一、`deleted` 是拦截器位，不是用户字段
 *
 * 契约里 `deleted` 是 `required && createWritable`，但真库上：
 *
 * | 提交 | 响应 / 落库 |
 * | --- | --- |
 * | 不提交 | `0` |
 * | `{"deleted":0}` | `0` |
 * | `{"deleted":1}` | **`0`**（`g1.py` C 组） |
 * | `{"deleted":1}` + `PUT update` | 更新后仍是 `0`（`g3.py`） |
 * | `{"deleted":1}` + `upsert` 已有行 | 库里仍是 `0`，**响应回显 `1`**（`g8.py` 组 3） |
 * | 显式 `null` | 等价没提交（必填校验**不**报 `deleted`，`g8.py` 组 1 / 2） |
 *
 * 原因是 `@LogicalDeleted("1")` 的草稿拦截器在**校验之前**把这一位写成 0。
 * 所以本层：`create` / `upsert` 建新行时恒注入 `0`；`update` 的赋值集里没有它；
 * 而**校验副本**上（`validate()`）对每个阶段都补一个 `0` —— 否则 PATCH 一行的请求
 * 会在 400 文案里凭空多出一句「字段 deleted 不能为空」。
 * 谁按契约的 `required` 去收这个字段，`create {"type":…,"name":…,"status":0}` 就会
 * 变成 400 —— 而真库上是 200（`g1.py` A 组）。
 *
 * ## 二、`SystemConfigCrudMutationImpl`：`type` 缺省 2，**只在新行**
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | `create` 不带 `type` | `200`，响应与库里都是 `2`（`g1.py` F 组） |
 * | `create` 显式 `type: 1` | `1`（不被覆盖，`g1.py` H 组） |
 * | `upsert` **新建**不带 `type` | `2`（`g6.py` AA 组） |
 * | `upsert` **已有行**不带 `type` | `400 字段 type 不能为空`（`g2.py` N 组） |
 * | `update` 带 `type: null` | `200 data=1`，库里 `type` **不变**（`g2.py` O 组） |
 *
 * 第四行是这套钩子的关键：既有行的 upsert 走的是 UPDATE 草稿，Impl 不补默认值，
 * 而 `type` 在契约里 `required`，于是必填校验当场报错。把补默认值提到「校验之前、
 * 与行状态无关」会把这条 400 变成 200 —— 于是「只改一个字段」在 JVM 上失败、在 TS 上成功。
 *
 * ## 三、`upsert` 已有的行**仍按 CREATE 阶段校验**
 *
 * `g6.py` AC 组：`POST /system/dict-data/upsert {"id":…,"label":"AC2"}` →
 * `400 字段 dictType 不能为空；字段 status 不能为空；字段 value 不能为空`。
 * 按直觉写成「有 id 就走 UPDATE 校验」会让这条 400 变成 200 且真改库。
 *
 * ## 四、审计列：上下文用户赢 `updater`，`creator` 看 `includeCreator`
 *
 * | 请求 | 落库 |
 * | --- | --- |
 * | `create` 带 `updaterId:777` / `creatorId:777` / `creator:{"id":777}` | 全 `1`（当前用户赢，`g1.py` / `g6.py` Y 组） |
 * | `create` 用 `creator:{"id":5}` | `1`（同上） |
 * | `upsert` **新建** 带 `creatorId:5` / `creator:{"id":6}` | `5` / `6`，响应里 `creator` + `creatorId` 一起出现 |
 * | `upsert` **新建** 不带 | 库里 NULL，响应里两个键都**不出现**（`includeCreator = false`，`g1.py` I 组） |
 * | `upsert` **已有行** 带 `creatorId:5` | `5`，响应 `creator:"5"` |
 * | `upsert` **已有行** 带 `creatorId:null` | 清成 NULL，响应只有 `creatorId:null`（**没有** `creator` 键，`g5.py` V 组） |
 * | `update` 带 `creatorId:7` / `creatorId:null` | `7` / 清成 NULL（`g5.py` R / U 组） |
 * | `update` 带 `updaterId:8` / `updater:{"id":9}` | 仍是 `1`（`g5.py` S / T 组） |
 *
 * `creator` 的「关联对象」入口与平铺 `creatorId` 是**同一个列**的两个反序列化器，
 * 两条都生效；`updater` 两条都不生效（上下文恒覆盖）。所以解析时两条都要读、
 * 写入时只写 `creator` 那一列。
 *
 * ## 五、软删两个模型、硬删一个
 *
 * | 端点 | `system_dict_type` / `system_dict_data` | `infra_config` |
 * | --- | --- | --- |
 * | `delete?id=` | `update … set deleted = 1 where id = ? and deleted = 0` | `delete from … where id in (?)` |
 * | 返回 | `true` / `false`（受影响行数 > 0） | 同左 |
 * | 再删一次 | `false`（`deleted` 已是 1，`g3.py`） | `false`（行已不在，`g2.py` J 组） |
 * | `updater` / `update_time` | **不动**（`g2.py` K 组实测两列原样） | —— |
 *
 * `infra_config` 没有 `deleted` 列（`entity-model/entities.ts` 的声明里就没有），
 * 所以它是**物理删除**。按「所有删除都是软删」一把梭的后果是配置项删不掉：
 * `delete` 会写一个不存在的列，两种方言各报一种错。
 *
 * ## 六、唯一键冲突是 500，不是 400
 *
 * 重复 `type` / 重复 `(value, dictType)` / 重复 `config_key` 全部由库报约束错
 * （`g3.py`：`500` + Jimmer 英文栈）。本层不预先查重、也不翻译 —— 与 JVM 同结果。
 * 顺带一条：`uk_system_dict_type_type_deleted` 实际只含 `type`，**软删后重建同
 * `type` 也 500**（`g6.py` AF 组）。这是库的现状，不是本层的判断。
 */
import { platformError, userIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import { inject, Single, unmanaged } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type OrmSession } from '@zjarlin/grm-db/backend'
import { saveModelOnSession } from '@zjarlin/grm-db/backend'
import {
  dateTimeText,
  grmContractSource,
  legacyBodyBool,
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
import type {
  FoundationDbConnection,
  FoundationWriteApi,
  FoundationWriteModelCode,
} from '../contract.ts'
import type { FoundationWriteView, WriteViewOf } from '../model/write-view.ts'

/** 提交值的三种标量类型 + `null`（`null` = 显式清空，`undefined` = 没提交）。 */
type BodyValue = string | number | boolean | null

/** 一个可写标量在反序列化时的类型。`bool` 只有 `SystemConfig.visible`。 */
type ScalarKind = 'text' | 'int' | 'bool'

interface ScalarSpec {
  readonly name: string
  readonly kind: ScalarKind
  /**
   * 由拦截器维护的列（目前只有 `deleted`）。
   *
   * 仍然参与**反序列化**：`{"deleted":"abc"}` 在 JVM 上是 400（Jackson 转 Int 失败，
   * `g4.py`），不解析就等于把它当未知键静默忽略。但它不进 `update` 的赋值集，
   * 建新行时也恒被覆盖成 0。
   */
  readonly managed?: boolean
}

/** 一个模型的写侧元数据。它就是 Kotlin `CrudController<T>` 那个 `T` 的可写投影。 */
interface ModelSpec {
  readonly code: FoundationWriteModelCode
  /** 契约键的后半段（`lowcode_runtime_contract.contract_key` = `MODEL:<contractCode>`）。 */
  readonly contractCode: string
  /** `db.modelNamed()` 的口径（模型名，不是表名）。 */
  readonly modelName: string
  /** 500 文案里的中文名（`更新字典类型时缺少主键…`）。 */
  readonly label: string
  /** 逻辑删除（`system_dict_type` / `system_dict_data`）；`false` = 物理删除。 */
  readonly softDelete: boolean
  /** 可写标量，**顺序即契约属性顺序**（写响应的键序也是它）。 */
  readonly scalars: readonly ScalarSpec[]
  /** NOT NULL 列：显式 `null` 折成「没提交」（Jimmer 的非空属性语义）。 */
  readonly nonNull: readonly string[]
  /** 建新行时补的默认值（`SystemConfigCrudMutationImpl` 的全部内容）。 */
  readonly newRowDefaults?: (values: Map<string, BodyValue>) => void
}

/**
 * 三个模型的元数据。
 *
 * `scalars` 的每一项都能在迁移里的 `MODEL:*` 契约找到同名属性；顺序也照契约
 * （`deleted` 排在审计列之后、业务列之前）。
 */
const SPECS: { readonly [M in FoundationWriteModelCode]: ModelSpec } = {
  dictType: {
    code: 'dictType',
    contractCode: 'dictType',
    modelName: 'DictType',
    label: '字典类型',
    softDelete: true,
    scalars: [
      { name: 'deleted', kind: 'int', managed: true },
      { name: 'enumOutputMode', kind: 'text' },
      { name: 'enumOutputPackage', kind: 'text' },
      { name: 'enumTargetModule', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'ownerPackage', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'status', kind: 'int' },
      { name: 'type', kind: 'text' },
    ],
    nonNull: ['name', 'status', 'type'],
  },
  dictData: {
    code: 'dictData',
    contractCode: 'dictData',
    modelName: 'DictData',
    label: '字典数据',
    softDelete: true,
    scalars: [
      { name: 'deleted', kind: 'int', managed: true },
      { name: 'colorType', kind: 'text' },
      { name: 'cssClass', kind: 'text' },
      { name: 'dictType', kind: 'text' },
      { name: 'label', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'sort', kind: 'int' },
      { name: 'status', kind: 'int' },
      { name: 'value', kind: 'text' },
    ],
    nonNull: ['dictType', 'label', 'status', 'value'],
  },
  systemConfig: {
    code: 'systemConfig',
    contractCode: 'systemConfig',
    modelName: 'SystemConfig',
    label: '系统参数',
    softDelete: false,
    scalars: [
      { name: 'category', kind: 'text' },
      { name: 'key', kind: 'text' },
      { name: 'name', kind: 'text' },
      { name: 'remark', kind: 'text' },
      { name: 'type', kind: 'int' },
      { name: 'visible', kind: 'bool' },
      { name: 'value', kind: 'text' },
      { name: 'deletable', kind: 'bool' },
    ],
    nonNull: ['category', 'key', 'name', 'type', 'visible', 'value', 'deletable'],
    // `SystemConfigCrudMutationImpl` 逐字：新行且 `type` 缺省（含显式 `null`）时补 2。
    // 只碰新行是这条钩子的要害 —— 已有行的 upsert 不补，于是必填校验报 400（见文件头第二节）。
    newRowDefaults: (values) => {
      const type = values.get('type')
      if (type === undefined || type === null) {
        values.set('type', 2)
      }
      if (values.get('deletable') === undefined || values.get('deletable') === null) {
        values.set('deletable', true)
      }
    },
  },
}

/** 一次写请求解析出来的东西。`undefined` = 没提交，`null` = 显式清空。 */
interface ParsedBody {
  readonly id: string | null
  /**
   * `creator` 列的目标值：平铺 `creatorId` 或关联对象 `creator: {"id": …}`，前者先手。
   *
   * `undefined`（没提交）与 `null`（显式清空）必须分开：`upsert` 新建时前者是
   * `includeCreator = false`（不写这一列），后者是真写 NULL。
   */
  readonly creator: string | null | undefined
  /** 提交过的标量（含被 `managed` 的 `deleted`，写入时另行处置）。 */
  readonly scalars: ReadonlyMap<string, BodyValue>
}

/**
 * 字典与系统参数写侧的实现。
 *
 * 与读侧同理用**类自身**做 token：`FoundationApi` 已被 `FoundationService` 占用，
 * 共用会让容器出现两个绑定。
 *
 * `LowcodeContractResolver` 不接受注入：它带进程级契约缓存，每次请求重建一个会让
 * 每条写请求多一次 `lowcode_runtime_contract` 查询。构造函数保留第二参是为了用例
 * 能注入夹具契约表（与 `PostWriteService` 同一处置）。
 */
@Single()
export class FoundationWriteService implements FoundationWriteApi {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: FoundationDbConnection,
    // 可选第二参必须标 `unmanaged`：TS 的可选参数仍计入 `constructor.length`，
    // 不标会让 Inversify 在桥接构造期报「缺注入元数据」，整个宿主起不来。
    @unmanaged() contracts?: LowcodeContractResolver,
  ) {
    this.contracts = contracts ?? new LowcodeContractResolver(grmContractSource(db))
  }

  /** `POST /{module}/create`：发号或采用提交的 `id`，`creator` 由上下文覆盖。 */
  async create<M extends FoundationWriteModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<WriteViewOf[M]> {
    const spec = SPECS[model]
    const parsed = parseFoundationBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    // 新行注入必须在**校验之前**：`deleted` 由拦截器写、`type` 由 Impl 补，
    // 两者在 JVM 上都在校验器看到草稿之前发生。顺序反过来时 `create` 不带
    // `deleted` 会 400（真库是 200）。
    const values = newRowValues(spec, parsed.scalars)
    validate(spec, 'CREATE', contract, values)
    const now = currentTimestamp()
    const id = parsed.id ?? legacyIdGenerator.next()
    return await this.db.transaction(async (session) => {
      await insertRow(this.db, session, spec, values, {
        id,
        now,
        userId,
        // `create` 恒走 `includeCreator = true`：上下文用户赢（`g6.py` Y 组）。
        creator: userId,
      })
      return viewOf(spec, {
        id,
        createTime: now,
        updateTime: now,
        updater: userId,
        creator: userId ?? undefined,
      }, values) as WriteViewOf[M]
    })
  }

  /**
   * `POST /{module}/upsert`。
   *
   * 有 `id` 且行存在 → PATCH；否则按 INSERT。**两条分支都按 CREATE 阶段校验**
   * （见文件头第三节）。
   */
  async upsert<M extends FoundationWriteModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<WriteViewOf[M]> {
    const spec = SPECS[model]
    const parsed = parseFoundationBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      // `id` 缺省必然是新建：不预查（多一次往返，而这正是最常见的那条分支）。
      const existing = parsed.id === null
        ? undefined
        : await this.existingOf(session, spec, parsed.id)
      if (existing === undefined) {
        const values = newRowValues(spec, parsed.scalars)
        validate(spec, 'UPSERT', contract, values)
        const id = parsed.id ?? legacyIdGenerator.next()
        await insertRow(this.db, session, spec, values, {
          id,
          now,
          userId,
          // `upsert` 走 `includeCreator = false`：**提交了才写**（没提交就是 NULL）。
          creator: parsed.creator ?? null,
        })
        return viewOf(spec, {
          id,
          createTime: now,
          updateTime: now,
          updater: userId,
          // 响应里 `creator` / `creatorId` 只在提交过时出现（新建行见 `g1.py` I 组）。
          creator: parsed.creator,
        }, values) as WriteViewOf[M]
      }
      validate(spec, 'UPSERT', contract, parsed.scalars)
      const save = saveModelOnSession(this.db, session)
      await save(
        this.db.modelNamed(spec.modelName),
        { id: existing.id, ...updatePatch(spec, parsed, now, userId) },
        { root: 'UPDATE' },
      )
      return viewOf(spec, {
        id: existing.id,
        // 预取的 `createTime` 是唯一从库里读回来的标量：拦截器要用它判「是不是新行」。
        createTime: existing.createTime,
        updateTime: now,
        updater: userId,
        creator: parsed.creator,
      }, writableViewValues(spec, parsed.scalars)) as WriteViewOf[M]
    })
  }

  /**
   * `PUT /{module}/update`：返回**受影响行数**（0/1），不是实体。
   *
   * 没有 id 时 JVM 抛 `SaveException$NeitherIdNorKey`（经 `StatusPages` 变 500 英文栈）。
   * 这里回一句中文 500 —— 与部门 / 岗位同一处置，台账已记账。
   */
  async update<M extends FoundationWriteModelCode>(
    model: M,
    context: HttpContext,
    body: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    const spec = SPECS[model]
    const parsed = parseFoundationBody(body, spec)
    const userId = auditOf(context)
    const contract = await this.contracts.requireModel(spec.contractCode)
    validate(spec, 'UPDATE', contract, parsed.scalars)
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

  /** `DELETE /{module}/delete?id=`：不存在（或已软删）回 `false`。 */
  async delete<M extends FoundationWriteModelCode>(model: M, id: string): Promise<boolean> {
    return await this.db.transaction(async (session) => this.deleteAll(session, SPECS[model], [id]))
  }

  /** `DELETE /{module}/delete-list?ids=`：整批原子，且**不要求全存在**。 */
  async deleteList<M extends FoundationWriteModelCode>(
    model: M,
    ids: readonly string[],
  ): Promise<boolean> {
    const spec = SPECS[model]
    const distinct = [...new Set(ids)]
    if (distinct.length === 0) {
      // Kotlin `if (ids.isEmpty()) return@transaction true`；HTTP 上不可达
      // （`?ids=` 在参数层就是 400），只有内部调用会走到。
      return true
    }
    return await this.db.transaction(async (session) => this.deleteAll(session, spec, distinct))
  }

  /**
   * 软删：`update … set deleted = 1 where id in (…) and deleted = 0`。
   *
   * 为什么不是 `saveModelOnSession(root: 'UPDATE')`：那条入口的条件恒为「主键 = ?」，
   * 于是「已软删的行再删一次」照样写 1 并回 `affected = 1` —— 而 JVM 回 `false`
   * （`g3.py`：对已软删的行再 delete 是 `false`）。条件里带上 `deleted = 0` 才是
   * 「有没有真的删到一行」的判据。
   *
   * 也**不**顺手写 `update_time` / `updater`：真库实测软删后那两列原样
   * （`g2.py` K 组），Jimmer 的逻辑删除只发 `set deleted = 1`。
   */
  private async deleteAll(
    session: OrmSession,
    spec: ModelSpec,
    ids: readonly string[],
  ): Promise<boolean> {
    if (spec.softDelete) {
      const removed = await this.db
        .updatesIn(session, spec.modelName)
        .whereIn('id', ids)
        .where({ deleted: 0 })
        .set({ deleted: 1 })
      return removed > 0
    }
    // 物理删除：`infra_config` 没有 `deleted` 列（见文件头第五节）。
    if (spec.modelName === 'SystemConfig') {
      // `deletable = false` 的配置项（历史系统参数）拒绝删除：库侧没有约束，只有这一道。
      const rows = await this.db
        .queriesIn<{ id: unknown; deletable: unknown }>(session, spec.modelName, ['id', 'deletable'])
        .list({ filters: [{ kind: 'oneOf', property: 'id', value: ids }] })
      if (rows.some((row) => row.deletable !== true && row.deletable !== 1 && row.deletable !== '1')) {
        throw platformError('validation', '该配置项不可删除')
      }
    }
    const removed = await this.db.deletesIn(session, spec.modelName).whereIn('id', ids)
    return removed > 0
  }

  /** `upsert` 的「行存在吗」：只为拿 `id` 与预取的 `createTime`。 */
  private async existingOf(
    session: OrmSession,
    spec: ModelSpec,
    id: string,
  ): Promise<{ readonly id: string; readonly createTime: string } | undefined> {
    const filters: { readonly kind: 'equals'; readonly property: string; readonly value: unknown }[] = [
      { kind: 'equals', property: 'id', value: id },
    ]
    if (spec.softDelete) {
      // Jimmer 的 `@LogicalDeleted` 给每条查询都补「未删除」谓词，包括 upsert 的预查。
      // 少了它，软删过的 id 会被当成「行存在」→ PATCH 到一行读不出来的数据上。
      filters.push({ kind: 'equals', property: 'deleted', value: 0 })
    }
    const rows = await this.db
      .queriesIn<{ id: unknown; createTime: unknown }>(session, spec.modelName, ['id', 'createTime'])
      .list({ filters })
    const [row] = rows
    if (row === undefined) {
      return undefined
    }
    // `id` 由描述符的 `bigint` 自动 `cast(… as text)`（`grm-db/backend/text.ts`）；
    // `createTime` 必须过格式化：PostgreSQL 给 `Date`，sql.js 给原样 TEXT。
    return { id: String(row.id), createTime: dateTimeText(row.createTime) ?? '' }
  }
}

/**
 * 请求体 → {@link ParsedBody}。
 *
 * 走 `legacyBody*` 一族而不是 `Number()` / `String()`：那些函数的注释里逐条记着
 * Jackson 的可观测行为（`1.7` 截断成 `1`、`" 1 "` 去空白后收、`""` 折成 null、
 * `{"visible":"1"}` 是 400）。自己写一遍就是第三份会分叉的判据。
 *
 * 三个 `creator` 入口都要读：`creatorId`（平铺 Long）、`creator`（关联对象）、
 * 以及没有任何 creator 信息时的 `undefined`。`updater` 只做**形状**校验
 * （`{"updater":1}` 在 JVM 上是 400），值本身不入库 —— 上下文用户恒覆盖
 * （`g5.py` S / T 组）。
 */
function parseFoundationBody(
  body: Readonly<Record<string, unknown>>,
  spec: ModelSpec,
): ParsedBody {
  const scalars = new Map<string, BodyValue>()
  for (const scalar of spec.scalars) {
    const value = scalarValueOf(body, scalar)
    if (value !== undefined) {
      scalars.set(scalar.name, value)
    }
  }
  assertUpdaterShape(body)
  const creatorId = legacyBodyLong(body, 'creatorId')
  const creatorRef = legacyBodyRef(body, 'creator')
  return {
    id: legacyBodyLong(body, 'id') ?? null,
    creator: creatorId !== undefined ? creatorId : creatorRef,
    scalars,
  }
}

/**
 * `updater` 只做**形状**校验：`{"updater":1}` 在 JVM 上是 400（Jackson 读不成对象），
 * 而 `{"updater":{"id":9}}` / `{"updaterId":8}` 都不入库 —— 上下文用户恒覆盖
 * （`g5.py` S / T 组）。写成有返回值的函数会让下一个人以为它参与写入。
 */
function assertUpdaterShape(body: Readonly<Record<string, unknown>>): void {
  legacyBodyRef(body, 'updater')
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
    case 'bool':
      return legacyBodyBool(body, scalar.name)
  }
}

/**
 * 建新行的赋值集：提交过的标量 + 拦截器注入。
 *
 * 两次注入都必须在**校验之前**（见文件头第一、二节）。
 */
function newRowValues(spec: ModelSpec, scalars: ReadonlyMap<string, BodyValue>): Map<string, BodyValue> {
  const values = new Map(scalars)
  if (spec.softDelete) {
    values.set('deleted', 0)
  }
  spec.newRowDefaults?.(values)
  return values
}

/**
 * 已有行（`update` / `upsert` 的 PATCH 分支）的视图取值。
 *
 * 普通标量：**提交过就回显**（`null` 也回显，那是真写进库的 NULL）。
 * 受管列（`deleted`）：只有提交了**真值**才回显 —— 这条不对称是实测的，
 * 不是随手加的判据：
 *
 * | 请求 | 响应里 | 库里 |
 * | --- | --- | --- |
 * | `upsert` 已有行 带 `deleted: 1` | `deleted: 1`（夹在 `updater` 与业务列之间） | **`0`** |
 * | `upsert` 已有行 带 `deleted: null` / 不带 | **没有** `deleted` 键 | `0` |
 *
 * 两行见 `g8.py` 组 2 / 3：拦截器把库里的值写死成 0，但 `modifiedEntity` 回显的是
 * **草稿**里那个提交值。所以视图与库在这一列上本来就会不一致 —— 照抄，不「修」。
 */
function writableViewValues(
  spec: ModelSpec,
  scalars: ReadonlyMap<string, BodyValue>,
): ReadonlyMap<string, BodyValue> {
  const values = new Map<string, BodyValue>()
  for (const scalar of spec.scalars) {
    const value = scalars.get(scalar.name)
    if (value === undefined) {
      continue
    }
    if (scalar.managed && value === null) {
      // 受管列的显式 `null` 等价「没提交」（拦截器会把库里的位写成 0）。
      continue
    }
    values.set(scalar.name, value)
  }
  return values
}

/**
 * 契约校验前先把「NOT NULL 列 + 显式 `null`」折掉，再补上**受管列**的拦截器默认值。
 *
 * Jimmer 把非空属性给 `null` 折成**未加载**：校验器看到的是「键缺失」→ `isAbsent()`
 * → 必填报错；而同一次请求里可空列的 `null` 会原样落到校验器眼里并在写库时真的
 * 写 NULL。折叠是**写库层**的知识（哪一列 NOT NULL），契约层没有 `nullable` 字段。
 *
 * 受管列（`deleted`）的默认值**只折在这一份校验副本上**，不回写调用方的 `values`：
 *
 * | 请求 | 落库 | 校验器看到 | 响应 |
 * | --- | --- | --- | --- |
 * | `upsert` 已有行 / `update` 不带 `deleted` | 不变 | `deleted = 0`（不报必填） | 无 `deleted` 键 |
 * | `upsert` 已有行 / `update` 带 `deleted: null` | 不变（仍 `0`） | `deleted = 0` | 无 `deleted` 键 |
 * | `upsert` 已有行 带 `deleted: 1` | **仍 `0`** | `deleted = 1`（放行） | 回显 `deleted: 1` |
 *
 * 三行都是 `g8.py` 打出来的：JVM 的 `@LogicalDeleted("1")` 草稿拦截器在**校验器之前**
 * 就把这一位写成 `0`，所以 `deleted` 在契约里虽然 `required && createWritable`，
 * 真库上**永远不报**「字段 deleted 不能为空」—— 哪怕只是 PATCH 一行。
 * 把默认值漏在校验之后，`upsert {"id":…,"label":"只改标签"}` 的 400 文案里就会
 * 多出一句 `字段 deleted 不能为空`（`g6.py` AC 组的对拍就是这么红的）。
 */
function validate(
  spec: ModelSpec,
  phase: LowcodeValidationPhase,
  contract: LowcodeModelContract,
  values: ReadonlyMap<string, BodyValue>,
): void {
  const folded = new Map<string, unknown>()
  for (const [name, value] of values) {
    if (value === null && spec.nonNull.includes(name)) {
      continue
    }
    folded.set(name, value)
  }
  if (spec.softDelete) {
    const deleted = folded.get('deleted')
    if (deleted === undefined || deleted === null) {
      folded.set('deleted', 0)
    }
  }
  validateModelValues(contract, phase, folded)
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
 * 每个标量都显式给值（没提交的给 `null`）：`INSERT` 的语义是「这一行现在就长这样」，
 * 让库默认值接手会让「响应里的键」与「库里的列」从第一次写入起就不一致。
 */
async function insertRow(
  db: FoundationDbConnection,
  session: OrmSession,
  spec: ModelSpec,
  values: ReadonlyMap<string, BodyValue>,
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
    row[scalar.name] = values.get(scalar.name) ?? null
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
  spec: ModelSpec,
  parsed: ParsedBody,
  now: string,
  userId: string | null,
): Readonly<Record<string, unknown>> {
  const patch: Record<string, unknown> = { updateTime: now }
  if (userId !== null) {
    patch.updater = userId
  }
  for (const scalar of spec.scalars) {
    if (scalar.managed) {
      // `deleted` 不进 UPDATE：逻辑删除位由 `delete` 端点自己写（见文件头第五节）。
      continue
    }
    if (!parsed.scalars.has(scalar.name)) {
      continue
    }
    const value = parsed.scalars.get(scalar.name) ?? null
    if (value === null && spec.nonNull.includes(scalar.name)) {
      // NOT NULL 列给 `null` = 「不动这一列」（`g2.py` O 组：`{"type":null}` 回 200 且列不变）。
      continue
    }
    patch[scalar.name] = value
  }
  if (parsed.creator !== undefined) {
    // `null` 也是合法赋值：`{"creatorId":null}` 把 `creator` 清成 NULL（`g5.py` R / U 组）。
    patch.creator = parsed.creator
  }
  return patch
}

/** 写视图的头部（审计列）。`creator: undefined` = 键不出现、`null` = 键在值为 null。 */
interface ViewAudit {
  readonly id: string
  readonly createTime: string
  readonly updateTime: string
  readonly updater: string | null
  readonly creator: string | null | undefined
}

/**
 * `modifiedEntity` 的键序：头部五键 → 标量按**契约序** → `updaterId` / `creatorId`。
 *
 * 三段顺序都是实测的（见 `model/write-view.ts` 的键序表）：`deleted` 之所以夹在
 * `creator` 与业务列之间，只是因为它在契约里是第一个标量。
 *
 * `creator: null` 时**不写** `creator` 键但写 `creatorId: null` —— 这条不对称来自
 * 真库（`g5.py` V 组），不是笔误。
 */
function viewOf(
  spec: ModelSpec,
  audit: ViewAudit,
  values: ReadonlyMap<string, BodyValue>,
): FoundationWriteView {
  const view: Record<string, unknown> = {
    id: audit.id,
    createTime: audit.createTime,
    updateTime: audit.updateTime,
  }
  if (audit.updater !== null) {
    view.updater = audit.updater
  }
  if (audit.creator !== undefined && audit.creator !== null) {
    view.creator = audit.creator
  }
  for (const scalar of spec.scalars) {
    const value = values.get(scalar.name)
    if (value !== undefined) {
      view[scalar.name] = value
    }
  }
  if (audit.updater !== null) {
    view.updaterId = audit.updater
  }
  if (audit.creator !== undefined) {
    view.creatorId = audit.creator
  }
  return view as unknown as FoundationWriteView
}

/** 上下文用户编号；没有登录上下文时是 `null`（写 `updater`/`creator` 为 NULL）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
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
