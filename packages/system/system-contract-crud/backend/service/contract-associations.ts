/**
 * **关联投影**：主线行里的外键 → 响应里的嵌套对象（`device` / `processor` /
 * `account` / `template` / `thingModel` / `categories` / `sceneRules` / `pushRecipients`
 * 与它们对应的 id 视图）。
 *
 * ## 哪些关联要投影，由契约的 `fetchPaths` 决定，不由 `referenceTarget` 决定
 *
 * 这是最反直觉的一处：`iotDeviceCommandLog` 的契约里 `deviceId` 明明有
 * `referenceTargetModelCode: 'iotDevice'`，但它的 `fetchPaths` 里**没有**
 * `device.*` —— JVM 的 `ResponseFetcher` 因此不取，响应里连 `device` 带
 * `deviceId` 一起没有（实测两次，换行换租户都一样）。反过来
 * `iotFaultAlarm.fetchPaths` 里有 `device.*` + `processor.*`，两个对象都出现。
 *
 * 所以「这一位出不出」的判据是 `fetchPaths`，而 `referenceTargets` 只回答
 * 「这个对象去查哪张表」。
 *
 * ## 一批行一次 `in (…)`，不是逐行
 *
 * 20 行的 `page` 若逐行查关联就是 20 条 `select`（而 JVM 用
 * `@BatchSize` + `FetchType` 一趟取回）。这里按「这批行里出现过的外键集合」
 * 发**一次** `selects().whereIn()`，然后按 id 建映射。
 *
 * ## 关联表也走**完整可见性**
 *
 * 逻辑删除 + 租户都要过滤。实测：
 *
 * | 表 | 边 | `/get` 回什么 |
 * | --- | --- | --- |
 * | `iot_alert_config_scene_rule` | 3 条（存在 / `deleted=1` / `tenant=3000`） | 只回**存在**那条 |
 * | `iot_alert_config_push_recipient` | 4 条（存在 / 同租户 / 别的租户 / `deleted=1`） | 只回**存在 + 同租户** |
 *
 * 少了这一层，`/get` 会把别的租户的接收人一起返回 —— 那是一条越权读。
 * 判据在 `declaration.ts` 的 `ASSOCIATION_SCOPE`（逐表显式声明，不按列名推）。
 */

import type { Db } from '@zjarlin/tgm-ext/backend'
import type { ContractCrudSpec } from '../model/contract-spec.ts'
import {
  ASSOCIATION_MODELS,
  ASSOCIATION_PROPERTIES,
  ASSOCIATION_SCOPE,
  categoryViewOf,
  deviceViewOf,
  faultAlarmDeviceViewOf,
  mailAccountViewOf,
  mailTemplateViewOf,
  processorViewOf,
  pushRecipientViewOf,
  sceneRuleViewOf,
  thingModelViewOf,
} from '../model/declaration.ts'
import { canonicalTenantId } from '../model/tenant-id.ts'

/** 读侧服务需要的那几位。 */
export type AssociationDb = Pick<Db, 'selects'>

/** 一行库值。 */
type Row = Readonly<Record<string, unknown>>

/**
 * 一批行 → 每行的 `extras`（键与契约属性同名）。
 *
 * 返回的数组与 `rows` **逐位对应**：调用方（`contract-read.ts` 的 `viewsOf`）
 * 直接按下标合并，不需要按 id 反查。
 */
export async function associationViewsOf(
  db: AssociationDb,
  spec: ContractCrudSpec,
  rows: readonly Row[],
  tenantId: string | null,
): Promise<readonly Readonly<Record<string, unknown>>[]> {
  const builder = new AssociationBuilder(db, spec, tenantId)
  return builder.build(rows)
}

/**
 * 一趟投影的上下文。
 *
 * 做成类而不是一串自由函数：一次 `page` 里「哪种关联要查」与「查回来的映射」
 * 都是**这一趟**的状态，跨趟共享会把「上一个请求的租户」带进下一个请求。
 */
class AssociationBuilder {
  /** 关联表名 → `id → 行`（同一趟内两张表共用一份缓存）。 */
  private readonly cache = new Map<string, ReadonlyMap<string, Row>>()

  constructor(
    private readonly db: AssociationDb,
    private readonly spec: ContractCrudSpec,
    private readonly tenantId: string | null,
  ) {}

  async build(rows: readonly Row[]): Promise<readonly Readonly<Record<string, unknown>>[]> {
    if (rows.length === 0) return []
    const fetches = new Set(this.spec.fetchPaths)
    const extras: Record<string, unknown>[] = rows.map(() => ({}))

    // ---- 一级关联（`<prop>.*` 或裸 `<prop>Id`）----
    for (const node of this.oneToManyNodes(fetches)) {
      await this.fillOne(rows, extras, node.property, node.model, node.view)
    }
    // ---- 多对多（`pushRecipients.*` / `device.categories.*`）----
    for (const node of this.manyToManyNodes(fetches)) {
      await this.fillMany(rows, extras, node)
    }
    // ---- 二级关联（`template.account.*`）----
    if (this.spec.modelCode === 'mailLog' && fetches.has('template.account.*')) {
      await this.fillNestedAccount(rows, extras)
    }
    return extras
  }

  /**
   * 一级关联：契约里 `fetchPaths` 有一项以 `<property>.` 开头，或恰好是
   * `<property>Id`（后者表示「只要 id 视图，不要对象」）。
   *
   * `device` 在 `fault-alarm` 上要额外查分类（`categories` / `categoryIds`），
   * 在别的模型上不用 —— 判据是 `fetchPaths` 里有没有 `device.categories.*`。
   */
  private oneToManyNodes(fetches: ReadonlySet<string>): readonly {
    readonly property: string
    readonly model: string
    readonly view: (row: Row) => Record<string, unknown>
  }[] {
    const nodes: { property: string; model: string; view: (row: Row) => Record<string, unknown> }[] = []
    const has = (property: string): boolean =>
      [...fetches].some((path) => path === `${property}Id` || path.startsWith(`${property}.`))
    if (has('thingModel')) {
      // `device-command-log` 与 `thing-binding` 都取 `thingModel.*`。
      nodes.push({
        property: 'thingModel',
        model: ASSOCIATION_MODELS.iotThingModel,
        view: thingModelViewOf,
      })
    }
    if (has('device')) {
      nodes.push({
        property: 'device',
        model: ASSOCIATION_MODELS.iotDevice,
        view: deviceViewOf,
      })
    }
    if (has('processor')) {
      nodes.push({
        property: 'processor',
        model: ASSOCIATION_MODELS.systemUser,
        view: processorViewOf,
      })
    }
    if (has('account')) {
      nodes.push({
        property: 'account',
        model: ASSOCIATION_MODELS.mailAccount,
        view: mailAccountViewOf,
      })
    }
    if (has('template')) {
      nodes.push({
        property: 'template',
        model: ASSOCIATION_MODELS.mailTemplate,
        view: mailTemplateViewOf,
      })
    }
    return nodes
  }

  /** 多对多：`pushRecipients` / `sceneRules` / `device.categories`。 */
  private manyToManyNodes(fetches: ReadonlySet<string>): readonly {
    readonly property: string
    readonly idsProperty: string | null
    readonly mapping: string
    readonly target: string
    readonly foreign: string
    readonly view: (row: Row) => Record<string, unknown>
  }[] {
    const nodes: {
      property: string
      idsProperty: string | null
      mapping: string
      target: string
      foreign: string
      view: (row: Row) => Record<string, unknown>
    }[] = []
    if ([...fetches].some((path) => path.startsWith('pushRecipients.'))) {
      nodes.push({
        property: 'pushRecipients',
        idsProperty: 'pushRecipientIds',
        mapping: ASSOCIATION_MODELS.alertConfigPushRecipient,
        target: ASSOCIATION_MODELS.iotPushRecipient,
        foreign: 'pushRecipientId',
        view: pushRecipientViewOf,
      })
    }
    if ([...fetches].some((path) => path.startsWith('sceneRules.'))) {
      nodes.push({
        property: 'sceneRules',
        idsProperty: 'sceneRuleIds',
        mapping: ASSOCIATION_MODELS.alertConfigSceneRule,
        target: ASSOCIATION_MODELS.iotSceneRule,
        foreign: 'sceneRuleId',
        view: sceneRuleViewOf,
      })
    }
    return nodes
  }

  /** 一级关联的填充。 */
  private async fillOne(
    rows: readonly Row[],
    extras: Record<string, unknown>[],
    property: string,
    model: string,
    view: (row: Row) => Record<string, unknown>,
  ): Promise<void> {
    const idProperty = `${property}Id`
    // 外键属性可能**不存在**（`mailLog.template` 的 `templateId` 有；`device` 的
    // `deviceId` 也有；但 `sceneRules` 走中间表）。这里只要「有这一列、有值」。
    const ids = uniqueIds(rows.map((row) => row[idProperty]))
    if (ids.length === 0) return
    const byId = await this.rowsById(model, ids)
    rows.forEach((row, index) => {
      const id = row[idProperty]
      if (id === null || id === undefined) return
      const target = byId.get(String(id))
      /**
       * 查不到时**必须显式把 id 视图压成 `null`**，不能只是「不产出对象」。
       *
       * JVM 的 `@IdView` 与它的对象是**同一次 fetch** 的产物：关联目标不可见
       * （被逻辑删除 / 别的租户 / 外键指向不存在的行）时，`device` 与 `deviceId`
       * **一起**变成 `null`。实测（48099，同库，`/iot/fault-alarm/page` 与 `/get`
       * 同结论）：
       *
       * | 行 | `device_id` | 设备状态 | JVM `device` | JVM `deviceId` |
       * | --- | --- | --- | --- | --- |
       * | `5550000000000000216` | `5550000000000000215` | `tenant_id = 3000` | 缺席 | **`null`** |
       * | `5550000000000000212` | `5550000000000000211` | `deleted = 1` | 缺席 | **`null`** |
       * | `2126829607911641088` | `999999999999997` | 行不存在 | 缺席 | **`null`** |
       *
       * 只跳过对象会让 `rowOf()` 照原样把库里的外键交出去 —— 前端拿到一个
       * 「有 id 但取不到对象」的悬空引用，而它按 `deviceId ? 查详情 : 不查` 分支，
       * 于是对一条**已经看不见的设备**发请求（越权探测面）。27 行真实数据上命中。
       */
      if (target === undefined) {
        extras[index] = { ...extras[index], [idProperty]: null }
        return
      }
      extras[index] = { ...extras[index], [property]: view(target) }
    })
    // `device` 上的 `categories` / `categoryIds` 由**契约**决定，不是按模型名硬编码：
    // `iotFaultAlarm` 与 `powerFaultPrediction` 的 `fetchPaths` 都写了
    // `device.categories.id` / `device.categories.name`，两者的设备分类形状必须一致。
    // 按模型名分支会让后加进受管清单的模型静默少两个键 —— 前端写
    // `device.categories.map(...)` 时只在这类行上炸。
    if (property === 'device' && this.spec.fetchPaths.some((path) => path.startsWith('device.categories.'))) {
      await this.fillDeviceCategories(rows, extras, byId)
    }
  }

  /** `device.categories[]`（一个设备可挂多个分类；契约 `fetchPaths` 声明了才补）。 */
  private async fillDeviceCategories(
    rows: readonly Row[],
    extras: Record<string, unknown>[],
    devices: ReadonlyMap<string, Row>,
  ): Promise<void> {
    const deviceIds = uniqueIds(rows.map((row) => row.deviceId))
    /**
     * **没有映射行时也要落两个空数组**，不能直接 return。
     *
     * JVM 的 `device` 对象上 `categories` / `categoryIds` **恒在**（没有分类时是
     * `[]`）—— 实测 178 行 `/iot/fault-alarm/page` 与 `/get` 里，带 `device` 的
     * 每一行两个键都在，缺键的行数 **0**。
     *
     * 提前返回的症状只有一种，但很隐蔽：设备刚好没有分类的那几行，`device` 里少两个
     * 键而其余行的都有 —— 前端按 `device.categories?.map(...) ?? []` 写才不炸，
     * 而它一旦写成 `device.categories.map(...)` 就只在这些行上 500。
     */
    if (deviceIds.length === 0) return
    const mappings = await this.db
      .selects<Row>(ASSOCIATION_MODELS.deviceCategoryMapping, ['deviceId', 'categoryId'])
      .whereIn('deviceId', deviceIds)
    const categoryIds = uniqueIds(mappings.map((row) => row.categoryId))
    const categories = categoryIds.length === 0
      ? new Map<string, Row>()
      : await this.rowsById(ASSOCIATION_MODELS.iotDeviceCategory, categoryIds)
    const byDevice = new Map<string, string[]>()
    for (const mapping of mappings) {
      const deviceId = String(mapping.deviceId)
      const list = byDevice.get(deviceId) ?? []
      const categoryId = String(mapping.categoryId)
      if (categories.has(categoryId)) list.push(categoryId)
      byDevice.set(deviceId, list)
    }
    rows.forEach((row, index) => {
      const current = extras[index]
      if (current === undefined || current.device === undefined) return
      const id = row.deviceId === null || row.deviceId === undefined ? null : String(row.deviceId)
      const ids = id === null ? [] : (byDevice.get(id) ?? [])
      const views = ids.map((categoryId) => categoryViewOf(categories.get(categoryId) as Row))
      const deviceRow = devices.get(String(row.deviceId))
      if (deviceRow === undefined) return
      extras[index] = {
        ...current,
        device: faultAlarmDeviceViewOf(deviceRow, views),
      }
    })
  }

  /** 多对多的填充（中间表 + 目标表，两次 `in (…)`）。 */
  private async fillMany(
    rows: readonly Row[],
    extras: Record<string, unknown>[],
    node: {
      readonly property: string
      readonly idsProperty: string | null
      readonly mapping: string
      readonly target: string
      readonly foreign: string
      readonly view: (row: Row) => Record<string, unknown>
    },
  ): Promise<void> {
    const ownerIds = uniqueIds(rows.map((row) => row.id))
    if (ownerIds.length === 0) return
    const mappings = await this.db
      .selects<Row>(node.mapping, ['alertConfigId', node.foreign])
      .whereIn('alertConfigId', ownerIds)
    // 中间表**不带**逻辑删除/租户列（它是纯边表，实测两张表都只有两列），
    // 所以这里不需要 `ASSOCIATION_SCOPE`；目标表要用。
    const targetIds = uniqueIds(mappings.map((row) => row[node.foreign]))
    const targets = targetIds.length === 0
      ? new Map<string, Row>()
      : await this.rowsById(node.target, targetIds)
    const byOwner = new Map<string, string[]>()
    for (const mapping of mappings) {
      const owner = String(mapping.alertConfigId)
      const target = String(mapping[node.foreign])
      if (!targets.has(target)) continue
      const list = byOwner.get(owner) ?? []
      list.push(target)
      byOwner.set(owner, list)
    }
    rows.forEach((row, index) => {
      const ids = byOwner.get(String(row.id)) ?? []
      const views = ids.map((id) => node.view(targets.get(id) as Row))
      const next: Record<string, unknown> = { ...extras[index], [node.property]: views }
      if (node.idsProperty !== null) next[node.idsProperty] = ids
      extras[index] = next
    })
  }

  /** `mailLog.template.account`：模板对象里再嵌一层账户。 */
  private async fillNestedAccount(
    rows: readonly Row[],
    extras: Record<string, unknown>[],
  ): Promise<void> {
    const templateIds = uniqueIds(rows.map((row) => row.templateId))
    if (templateIds.length === 0) return
    const templates = await this.rowsById(ASSOCIATION_MODELS.mailTemplate, templateIds)
    const accountIds = uniqueIds([...templates.values()].map((row) => row.accountId))
    const accounts = accountIds.length === 0
      ? new Map<string, Row>()
      : await this.rowsById(ASSOCIATION_MODELS.mailAccount, accountIds)
    rows.forEach((row, index) => {
      const template = row.templateId === null || row.templateId === undefined
        ? undefined
        : templates.get(String(row.templateId))
      if (template === undefined) return
      const accountId = template.accountId
      const account = accountId === null || accountId === undefined
        ? undefined
        : accounts.get(String(accountId))
      extras[index] = {
        ...extras[index],
        template: mailTemplateViewOf(template, account === undefined ? undefined : mailAccountViewOf(account)),
      }
    })
  }

  /** 按 id 批量取关联表行，并**叠加该表的逻辑删除 / 租户条件**。 */
  private async rowsById(model: string, ids: readonly string[]): Promise<ReadonlyMap<string, Row>> {
    const cached = this.cache.get(model)
    if (cached !== undefined && ids.every((id) => cached.has(id))) {
      return cached
    }
    const properties = ASSOCIATION_PROPERTIES[model]
    if (properties === undefined) {
      throw new Error(
        `system-contract-crud: 关联模型 ${model} 没有声明读侧列集合（ASSOCIATION_PROPERTIES）。`,
      )
    }
    const scope = ASSOCIATION_SCOPE[model]
    // 投影 = 读侧清单 ∪ 可见性要读的列。`deleted` 不在这 8 份读侧清单里
    // （那里是「响应里出现哪些键」的清单，见 ASSOCIATION_PROPERTIES 的注释），
    // 而 `inScope()` 要读它做逻辑删除判定 —— 不补进投影的话
    // `row[deleted]` 恒是 `undefined`，`String(value) === '1'` 恒假，
    // **逻辑删除过滤会整体静默失效**（实测：四张带 `deleted` 的关联表全中）。
    const rows = await this.db.selects<Row>(model, associationProjectionOf(properties, scope)).whereIn('id', ids)
    const visible = rows.filter((row) => inScope(row, scope, this.tenantId))
    const byId = new Map(visible.map((row) => [String(row.id), row] as const))
    const merged = new Map([...(cached ?? []), ...byId])
    this.cache.set(model, merged)
    return merged
  }
}

/**
 * 一次关联读要选哪些列：读侧清单 + 可见性判定要用的列（`deleted` / `tenantId`）。
 *
 * 这两份清单**故意分开**：`ASSOCIATION_PROPERTIES` 回答「响应里出现哪些键」，
 * 而 `deleted` 不进响应；`ASSOCIATION_SCOPE` 回答「按哪一列做过滤」。
 * 合并只能发生在 `selects()` 的参数上 —— 把 `deleted` 直接加进
 * `ASSOCIATION_PROPERTIES` 会连带让 `deviceViewOf()` 多一个键（前端契约变更）。
 *
 * 只在**描述符真声明了那一列**时补：`system_users` 没有 `deleted`，
 * `iot_device_category` 两列都没有，补多了 `selects()` 会报「没有这个属性」。
 */
function associationProjectionOf(
  properties: readonly string[],
  scope: { readonly deleted: string | null; readonly tenant: string | null } | undefined,
): readonly string[] {
  if (scope === undefined) return properties
  const extra: string[] = []
  for (const name of [scope.deleted, scope.tenant]) {
    if (name !== null && !properties.includes(name)) extra.push(name)
  }
  // 额外列只用于过滤，**不参与**视图投影（`*ViewOf()` 只读自己点名的键）。
  // 这里不担心多出来的键：视图函数是逐键 `present()` 的，不会把整行摊开。
  return extra.length === 0 ? properties : [...properties, ...extra]
}

/**
 * 关联行的可见性：逻辑删除 + 租户，**在内存里过滤**。
 *
 * ## 为什么不是给 `selects()` 加条件
 *
 * `SelectPort.whereIn()` 只有「一个 `in` + 可选等值 AND」，而租户那一条在
 * `tenantId === null` 时**必须整条不加**（不是 `= null`）。两个条件都表达得出来，
 * 但 `whereIn(property, values, match)` 的 `match` 只收等值，逻辑删除要的是
 * `<> 1` —— 于是只能分成两支，一支能用 API、一支不能，反而更难读。
 *
 * 而这一层过滤的**数据量**是「一次 `page` 涉及的关联行」，最多几十行；
 * 在内存里做与在 SQL 里做的结果逐字节相同（`deleted <> 1` 对 `NULL` 不命中，
 * `undefined !== '1'` 同样不命中）。
 */
function inScope(
  row: Row,
  scope: { readonly deleted: string | null; readonly tenant: string | null } | undefined,
  tenantId: string | null,
): boolean {
  if (scope === undefined) return true
  if (scope.deleted !== null) {
    const value = row[scope.deleted]
    // `deleted` 是 `NOT NULL DEFAULT 0`，只有 `1` 不可见（`2` 可见，实测）。
    if (value !== null && value !== undefined && String(value) === '1') return false
  }
  if (scope.tenant !== null && tenantId !== null) {
    const value = row[scope.tenant]
    if (value === null || value === undefined) return false
    if (canonicalTenantId(String(value)) !== canonicalTenantId(tenantId)) return false
  }
  return true
}

/** 去掉 `null` / `undefined` 与重复，保持首次出现序。 */
function uniqueIds(values: readonly unknown[]): readonly string[] {
  const seen = new Set<string>()
  for (const value of values) {
    if (value === null || value === undefined) continue
    seen.add(String(value))
  }
  return [...seen]
}
