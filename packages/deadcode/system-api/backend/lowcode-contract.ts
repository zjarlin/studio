/**
 * `lowcode_runtime_contract` 的**读取与解释**：把业务库里那份已编译的低代码契约快照
 * 还原成运行时可用的模型描述，并提供 Kotlin `LowcodeRuntimeValidator` 的写侧校验。
 *
 * ## 为什么这条能力落在 `system-api` 而不是某个业务包
 *
 * 这张表是**平台级协议**：`contract_key` / `target_module` / `route_config` /
 * `contract_config` 四列由 `V20260820_143000__lowcode_runtime_contract.sql` 定义，
 * 86 行数据由各模块的 `R__lowcode_runtime_contract_*.sql` 灌入，读它的是
 * `SqlLowcodeContractResolver`（`lib/common/lowcode/lowcode-runtime`）。
 * 它是**任何**低代码实体的公共前置，不是部门或角色的私有资产。
 *
 * 放进 `system-user` 会让下一个模块（menu / area / post）各抄一份；放进
 * `system-runtime-crud` 会混淆两件事 —— 那个包服务的是 `runtime_resource`
 * 登记表驱动的**表级** CRUD，与这里的「实体契约」不是同一条通道。
 *
 * ## 数据形状
 *
 * `route_config` 是 `LsiLowcodeRoute` 的 JSON（`@Serialized @Column(sqlType = "JSONB")`）。
 * 本文件只认**校验器真正会读**的那几个字段，其余（`fetchPaths` / `tree` / `excel` /
 * `queryFields` / `dtoSchemas` …）原样保留但在类型上标 `unknown`：
 * 声明一个用不到的强类型，会让「契约里加了字段」变成一次假的编译失败。
 *
 * 19 个属性里本模型真正走得到的规则只有 `required`（再经 `createWritable` /
 * `updateWritable` / `identifier` 三层过滤）；`maxLength` 与 `enumValues` 在
 * `systemDept` 上全是空，但校验器**必须**通用 —— 下一个模型就会用上。
 *
 * ## 读不到就抛，不静默降级
 *
 * Kotlin `SqlLowcodeContractResolver.requireRecord` 找不到行时 `error(...)`，
 * 经 `StatusPages` 变成 500 `服务器内部错误`。这里照抄：契约缺失是**部署事故**
 * （迁移没跑），不是业务错误。降级成「跳过校验」会让写侧静默接受坏数据，
 * 而那正是这套校验要防的。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { descriptorOfModelNamed, type Db } from '@zjarlin/tgm-ext/backend'

/** 校验阶段，与 Kotlin `LowcodeValidationPhase` 逐字对应。 */
export type LowcodeValidationPhase = 'CREATE' | 'UPSERT' | 'UPDATE'

/**
 * 契约里一个属性的**校验相关**投影。
 *
 * 刻意不照抄 `LowcodeSchemaProperty` 的全部 19 个字段：`label` / `orderNo` /
 * `listVisible` / `formVisible` / `formControl` / `dictionaryCode` /
 * `referenceTargetModelCode` 是表单渲染与读侧的东西，校验器一个都不看。
 * 带上它们只会让「改字段」与「改校验」看起来相关。
 */
export interface LowcodeModelProperty {
  readonly name: string
  readonly required: boolean
  readonly identifier: boolean
  readonly createWritable: boolean
  readonly updateWritable: boolean
  /** 只有用到时才非空；`null` 与「键缺失」同义。 */
  readonly maxLength: number | null
  /** 空数组表示「没有枚举约束」，与 `null` 不是一回事（后者在契约里不存在）。 */
  readonly enumValues: readonly string[]
  /** 仅用于 `maxLength` 的默认文案（`字段 xxx 长度不能超过 N` 用的是它）。 */
  readonly description: string | null
}

/** `MODEL:<modelCode>` 的校验相关投影。 */
export interface LowcodeModelContract {
  readonly contractKey: string
  readonly modelCode: string | null
  readonly className: string | null
  /** 契约里的原始属性顺序；校验器的报错顺序就是它。 */
  readonly properties: readonly LowcodeModelProperty[]
  /**
   * 这个模型里**有库侧默认值**的属性（Kotlin `property.defaultValueRef != null`）。
   *
   * 契约快照本身不带默认值信息（`LowcodeSchemaProperty` 的 19 个字段里没有 default），
   * 所以这一位在解释契约时用 `className` 去问实体描述符（见 {@link defaultedPropertiesOf}）。
   * 放在契约对象上而不是让每个调用点各算一遍：漏传的症状是「某个接口的 400 文案
   * 与 JVM 不同」，而那种分叉要在 86 个模型里按端点逐个对比才找得到。
   */
  readonly defaulted: ReadonlySet<string>
  /** 原始 JSON，调用方需要其它字段时自己取（本包不解释）。 */
  readonly route: Readonly<Record<string, unknown>>
}

/**
 * 本包对数据库的最小要求：**一条按契约键读 `route_config` 的能力**。
 *
 * ## 为什么不是 `{ manager(): EntityManager }`
 *
 * 那个形状把本包焊在 TypeORM 上：后端正在把 ORM 统一到 ts-grm（`tgm-ext` 的 `Db`），
 * 而 `Db` 上**没有** `manager()`（见 `tgm-ext/backend/index.ts` 的公开面）。
 * 保留 TypeORM 形状的后果是每迁一个写侧包，都要给 `tgm-ext` 造一个假的
 * `manager()` 兼容面 —— 那等于把「已经决定要删掉的那个 ORM」再加一层壳。
 *
 * 收成「一个方法」还顺带解决了另一个问题：本包要的其实只是一列文本
 * （`route_config`），而 `EntityManager` 把整张表的读写刀都递过来了。
 *
 * ## 唯一的实现
 *
 * | 来源 | 实现 | 用在 |
 * | --- | --- | --- |
 * | `tgm-ext` 的 `Db` | {@link grmContractSource} | 全部功能包（五个写侧都已迁到 ts-grm） |
 *
 * 迁移期这里还并存过一份 `typeormContractSource`（走 `platform-db` 的
 * `EntityManager`）。它随「部门 / 菜单 / 租户三包的写侧迁到 ts-grm」一起删掉了：
 * 五个写侧包（`post` / `dept` / `menu` / `tenant` / `tenant-package`）现在全部
 * `new LowcodeContractResolver(grmContractSource(db))`，再留一份就只是
 * 「同一个语义两份实现，各自有机会漂移」——
 * 而它实测过一处真实漂移的形状：`.select([])` 少了就会得到 `c_routeConfig`
 * 这个前缀键，症状是「契约在库里却报不存在」。
 *
 * 守实现的用例：`system-post` / `system-user` / `system-tenant` 的真 sql.js 用例
 * 里都有「契约缺失是 500」「必填 400」这两条（走真 `MODEL:*` 快照）。
 * 本文件自己的 `tests/lowcode-contract.test.ts` 只守**端口协议**（缓存、缺行、
 * 坏 JSON、非对象），与实现无关。
 */
export interface LowcodeContractSource {
  /** 读一行的 `route_config` 原文；没有这一行就回 `null`（不是抛错）。 */
  routeConfigOf(contractKey: string): Promise<unknown>
}

/**
 * 契约表的**模型名**（`@zjarlin/entity-model` 的 `LowcodeRuntimeContract`，
 * 也就是 `db.modelNamed()` 用的那个名字）。
 *
 * `route_config` 的列类型是 `varchar`：真库是 `jsonb`，但读侧只要**原始 JSON 文本**
 * （`parseRouteConfig` 自己 `JSON.parse`）。`queries()` 是直投影，两种方言各自
 * 交回原样（PG 给对象、sql.js 给字符串），`parseRouteConfig` 两种都认。
 */
const CONTRACT_MODEL = 'LowcodeRuntimeContract'
/** 条件列的**模型属性名**（驼峰）；列名由命名策略给。 */
const CONTRACT_KEY_PROPERTY = 'contractKey'
/** 投影列的模型属性名。 */
const CONTRACT_ROUTE_PROPERTY = 'routeConfig'
/** `contract_config` 的模型属性名（`CONTRACT:*` 行的操作表在这一列）。 */
const CONTRACT_CONFIG_PROPERTY = 'contractConfig'

/**
 * 读取并缓存 `MODEL:*` 契约。
 *
 * 缓存是**进程级、无失效**：契约快照只在部署时由 Flyway repeatable migration 整体
 * 覆盖（`ON CONFLICT (contract_key) DO UPDATE`），运行期不会变。Kotlin 侧每次校验
 * 都查一次库（`requireModel` 里就是一条 `createQuery`），这里缓存是为了不给每个
 * 写请求多加一条往返；两者对「部署后立刻生效」的语义相同，因为进程与部署同生命周期。
 *
 * 若以后出现「热发布契约」，加失效钩子比关掉缓存更合适 —— 关掉会让
 * `POST /create` 变成两条 SQL。
 */
export class LowcodeContractResolver {
  private readonly cache = new Map<string, LowcodeModelContract>()

  constructor(private readonly source: LowcodeContractSource) {}

  /** `MODEL:<modelCode>`；不存在时抛 500（不是 400、不是 404）。 */
  async requireModel(modelCode: string): Promise<LowcodeModelContract> {
    const key = modelContractKey(modelCode)
    const cached = this.cache.get(key)
    if (cached !== undefined) {
      return cached
    }
    const raw = await this.source.routeConfigOf(key)
    if (raw === undefined || raw === null) {
      // Kotlin: `error("运行时低代码契约不存在: $key，请先发布最新元数据")` → 500。
      // 这里不带英文类名，语气保持一致。
      throw new Error(`运行时低代码契约不存在：${key}，请先发布最新元数据`)
    }
    const route = parseRouteConfig(raw, key)
    const contract = toContract(key, route)
    this.cache.set(key, contract)
    return contract
  }

  /** 只读缓存，给测试与诊断用；没有就返回 `undefined`，不会查库。 */
  peek(modelCode: string): LowcodeModelContract | undefined {
    return this.cache.get(modelContractKey(modelCode))
  }
}

/** `MODEL:<modelCode>`。与 Kotlin `modelContractKey` 同一个拼法。 */
export function modelContractKey(modelCode: string): string {
  return `MODEL:${modelCode}`
}

/**
 * 契约来源：**ts-grm**（`@zjarlin/tgm-ext` 的 `Db`）。
 *
 * ## 为什么走 `db.queries()` 而不是 `db.view()` + `db.reads()`
 *
 * `reads()` 只能表达 `Criteria`（等值 / `$in` / `$icontains` 那组固定操作符），
 * 这里要的恰好是最简单的等值 —— 但 `reads()` 的输出受视图声明约束：视图里写
 * `routeConfig` 会得到 `prop.str(255)` 的类型，而这张表的真列在 PostgreSQL 上是
 * `jsonb`，读回来是**对象**、在 sql.js 上是 TEXT 读回来是**字符串**。
 * `queries()` 走 `createQuery().select(map)` 的直投影，两种方言各自交回原样，
 * `parseRouteConfig()` 才有一致的判断依据（它两种都认）。
 *
 * ## 收窄成 `Pick<Db, 'queries'>`
 *
 * 契约解析器只需要读一列。把整个 `Db` 收进来会让「谁在写契约」这种问题重新出现
 * —— 这张表是部署期的快照，运行期一个字典缓存不该有写它的手。
 *
 * 返回 `null` 而不是抛错：**找不到行**是调用方（`requireModel`）要翻译成
 * 500 `运行时低代码契约不存在` 的事，来源层只回答「有没有」。
 */
export function grmContractSource(db: Pick<Db, 'queries'>): LowcodeContractSource {
  return {
    async routeConfigOf(contractKey) {
      const rows = await db.queries<{ routeConfig: unknown }>(
        CONTRACT_MODEL,
        [CONTRACT_ROUTE_PROPERTY],
      ).list({ filters: [{ kind: 'equals', property: CONTRACT_KEY_PROPERTY, value: contractKey }] })
      const [row] = rows
      return row === undefined ? null : row.routeConfig
    },
  }
}

/**
 * `route_config` 可能是 JSONB（驱动给对象）或 TEXT（sql.js 给字符串）。
 *
 * 两种方言都要认：生产是 PostgreSQL（对象），单机打包走 sql.js（TEXT）。
 * 这不是「宽容」，是同一个仓库的两个交付目标 —— 只认一种会让另一条在启动后
 * 第一次写请求上炸，而那台机器通常没有 JVM 可以对拍。
 */
function parseRouteConfig(raw: unknown, key: string): Readonly<Record<string, unknown>> {
  const value = typeof raw === 'string' ? parseJsonText(raw, key) : raw
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`运行时低代码契约类型错误，模型契约不是对象：${key}`)
  }
  return value as Readonly<Record<string, unknown>>
}

function parseJsonText(text: string, key: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`运行时低代码契约类型错误，route_config 不是合法 JSON：${key}`)
  }
}

function toContract(
  contractKey: string,
  route: Readonly<Record<string, unknown>>,
): LowcodeModelContract {
  const properties = asArray(route.properties)
    .map(toProperty)
    // 契约里缺 `name` 的属性无法参与校验（校验器按名字取值），
    // 静默丢掉比在报错文案里塞 `undefined` 好。
    .filter((property): property is LowcodeModelProperty => property !== null)
  const className = asText(route.className)
  return {
    contractKey,
    modelCode: asText(route.modelCode),
    className,
    properties,
    defaulted: defaultedPropertiesOfClass(className),
    route,
  }
}

function toProperty(value: unknown): LowcodeModelProperty | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const property = value as Readonly<Record<string, unknown>>
  const name = asText(property.name)
  if (name === null) {
    return null
  }
  return {
    name,
    required: property.required === true,
    identifier: property.identifier === true,
    // Kotlin 的默认值是 `true`（`LowcodeSchemaProperty` 里
    // `createWritable: Boolean = true`）：契约里缺这个键时属性是**可写的**。
    // 写成 `=== true` 会让「缺键」变成「不可写」，于是必填校验被整体跳过。
    createWritable: property.createWritable !== false,
    updateWritable: property.updateWritable !== false,
    maxLength: asInt(property.maxLength),
    enumValues: asArray(property.enumValues)
      .map((item) => asText(item))
      .filter((item): item is string => item !== null),
    description: asText(property.description),
  }
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : []
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null
}

/** 某个属性在这一阶段是否可写。与 Kotlin `LowcodeSchemaProperty.isWritable` 同义。 */
export function isWritable(property: LowcodeModelProperty, phase: LowcodeValidationPhase): boolean {
  return phase === 'UPDATE' ? property.updateWritable : property.createWritable
}

/**
 * 校验器对**一个属性**的取值：`undefined` = 没提交，`null` = 显式空。
 *
 * 这两者的区别是整套校验的核心，见 {@link validateModelValues}。
 */
export type LowcodeValue = unknown

/**
 * `LowcodeRuntimeValidator.validateModel` 的逐条翻译。
 *
 * ## 一、两个阶段的「必填」判据不同（最容易写错的地方）
 *
 * Kotlin 的源码（`LowcodeRuntimeValidation.kt` 95-125 行）：
 *
 * ```kotlin
 * val requiredValueMissing = when (phase) {
 *     CREATE, UPSERT -> propertyValue.isAbsent()      // null 或缺失
 *     UPDATE -> propertyValue?.isNull == true         // 只有显式 null
 * }
 * val defaultedValueMissing = requiredValueMissing && !value.hasDefaultValue(property.name, phase)
 * if (property.required && property.isWritable(phase) && !property.identifier && defaultedValueMissing)
 * ```
 *
 * 于是 `UPDATE` 阶段**只提交 id** 时 `leafFlag` 是「缺失」而不是 `null`，**不报错**
 * —— 182 干净库实测 `PUT /system/dept/update {"id":105}` 是 `200 data=1`，
 * 库里除了 `update_time` 一位不动。按常识会写成「UPDATE 也要求必填」，
 * 那会让「只改一个字段」的表单全部 400。
 *
 * ## 二、NOT NULL 列传显式 `null` 也是 200（且**不写库**）
 *
 * 干净库逐条实测（每组独立恢复基线）：
 *
 * | 提交 | `data` | 落库 |
 * | --- | --- | --- |
 * | `{"id":105,"leafFlag":null}` | `1` | `leaf_flag` **不变** |
 * | `{"id":105,"status":null}` | `1` | `status` **不变** |
 * | `{"id":105,"name":null}` | `1` | `name` → **NULL** |
 * | `{"id":105,"sort":null}` | `1` | `sort` → **NULL** |
 * | `{"id":105,"parentId":null}` | `1` | `parent_id` → **NULL** |
 *
 * 前两行是 NOT NULL 列（`leaf_flag` / `status`），后三行是可空列。两条行为一起
 * 说明同一件事：Jimmer 把「非空属性给 `null`」折成**未加载**（这也解释了为什么
 * 写库时那一列被跳过），而 `toValidationNode` 只输出已加载属性 ⇒
 * `node.get("leafFlag")` 拿到的是**键缺失**，不是 `NullNode` ⇒
 * `propertyValue?.isNull == true` 求值为 **false** ⇒ 必填校验放行。
 *
 * 后三行是**可空列**：属性被加载成 `null` ⇒ 校验器会看到 `NullNode` ⇒
 * `required` 为假所以不报错，同时写库真的写 NULL。
 *
 * 所以本函数对 `UPDATE` 的判据是「**键存在且值为 `null`**」，而不是
 * 「值为 `null` 或键缺失」。
 *
 * ⚠️ 这条要求**调用方**先做一次折叠：把「非空列 + 显式 null」从映射里**删掉**，
 * 因为契约本身没有 `nullable` 字段（`LowcodeSchemaProperty` 里没有这一项）。
 * 折叠是写库层的知识（哪一列 NOT NULL），不是契约层的，见
 * `system-user` 的 `dept-write.ts` 里 `nonNullScalars`。
 *
 * ## 三、`maxLength` 与 `enumValues` 对「没给」不校验
 *
 * `validateRule` 的 `MAX_LENGTH` 分支是
 * `value != null && !value.isNull && value.stringValue().length > maximum`
 * —— 缺失与显式 `null` 都跳过；「必填」由第一节那条独立负责。
 * `validateEnum` 同理（`value.isAbsent()` 直接返回 `null`）。
 *
 * 这两个规则在 `MODEL:systemDept` 上走不到（19 个属性的 `maxLength` 全 `null`、
 * `enumValues` 全空），但校验器必须通用：下一个模型就会用上，而「只给本模型写」
 * 会让第二个模型上线时才发现规则是空的。
 */
export function validateModelValues(
  contract: LowcodeModelContract,
  phase: LowcodeValidationPhase,
  values: ReadonlyMap<string, LowcodeValue>,
): void {
  const errors: string[] = []
  for (const property of contract.properties) {
    const present = values.has(property.name)
    const value = present ? values.get(property.name) : undefined
    if (
      property.required
      && isWritable(property, phase)
      && !property.identifier
      && defaultedValueMissing(phase, present, value, contract.defaulted.has(property.name))
    ) {
      errors.push(`字段 ${property.name} 不能为空`)
    }
    // maxLength 走 `validateRule`：值为空（缺失或 null）时**不校验**，
    // 因为「必填」由上面那条负责，长度规则不该为「没给」再报一次。
    if (property.maxLength !== null && present && value !== null && value !== undefined) {
      const text = textOf(value)
      if (text.length > property.maxLength) {
        errors.push(`${displayName(property)}长度不能超过 ${property.maxLength}`)
      }
    }
    if (property.enumValues.length > 0 && present && value !== null && value !== undefined) {
      const text = textOf(value)
      if (!property.enumValues.includes(text)) {
        errors.push(
          `字段 ${property.name} 的值必须是 ${[...property.enumValues].sort().join(',')} 之一`,
        )
      }
    }
  }
  if (errors.length > 0) {
    throw validationErrors(errors)
  }
}

/**
 * 「必填且**没有**默认值才算缺」——Kotlin `defaultedValueMissing` 的逐条翻译。
 *
 * ```kotlin
 * val defaultedValueMissing = requiredValueMissing && !value.hasDefaultValue(property.name, phase)
 * ```
 *
 * ## 为什么必须补这一层（本轮实测的真缺陷）
 *
 * `deleted` 在四张日志表的契约里是 `required: true` + `createWritable: true`，
 * 但 `BaseDeleted` 上还挂着 `@Default("0")`。JVM 的判据是「实体属性有
 * `defaultValueRef` ⇒ 这一位不校验」：`create {}` 回的是
 * `字段 action 不能为空；字段 bizId 不能为空；…`，**没有** `deleted`
 * （252 干净库 `POST /admin-api/system/operate-log/create {}` 实测）。
 *
 * 漏掉这一层，`create {}` 的文案会凭空多一句 `字段 deleted 不能为空`，
 * 于是「契约校验对拍」在第一个带 `@Default` 的模型上就红了。
 *
 * ## 上报集合由谁给
 *
 * 契约快照里**没有**默认值信息（`LowcodeSchemaProperty` 19 个字段里没有 default），
 * 默认值只存在于实体声明。所以这一位是调用侧传进来的 —— 用
 * {@link defaultedPropertiesOf} 从模型描述符投影，不要手抄列名。
 *
 * ## UPDATE 阶段恒不豁免
 *
 * Kotlin 的 `hasDefaultValue` 第一行是 `if (phase == UPDATE) return false`。
 * 照抄：`update {id, deleted: null}` 在 JVM 上是 200（因为 Jimmer 把 NOT NULL 列
 * 的显式 `null` 折成「未加载」，走的是另一条判据），不是因为默认值豁免。
 * 把豁免放宽到 UPDATE 会让「显式把必填列清空」这条真的被漏掉。
 */
function defaultedValueMissing(
  phase: LowcodeValidationPhase,
  present: boolean,
  value: LowcodeValue,
  hasDefault: boolean,
): boolean {
  if (!requiredValueMissing(phase, present, value)) {
    return false
  }
  return phase === 'UPDATE' || !hasDefault
}

/** 没有默认值信息时的空集：写成常量而不是每次 `new Set()`，热路径上少一次分配。 */
const EMPTY_DEFAULTED: ReadonlySet<string> = new Set<string>()

/**
 * 契约里的 `className` → 默认值集合。
 *
 * 契约快照的 `className` 就是**实体类名**，也就是 `db.modelNamed()` 的口径
 * （`MODEL:operateLog` 的 `className` 是 `OperateLog`）。核不上时回空集、不抛错：
 * 这张表里也可能有运行期登记的表（低代码动态实体），它们的契约没有对应的
 * `EntityDefinition` —— 那是正常的，不是部署事故。
 */
function defaultedPropertiesOfClass(className: string | null): ReadonlySet<string> {
  if (className === null || descriptorOfModelNamed(className) === undefined) {
    return EMPTY_DEFAULTED
  }
  return defaultedPropertiesOf(className)
}

/**
 * 「这个模型哪些属性有**库侧默认值**」——`LowcodeModelContract.defaulted` 的来源。
 *
 * 判据只有一条：实体描述符里那一列写了 `default`。这正是 Kotlin
 * `property.defaultValueRef != null` 的等价物 —— `@Default("0")` 编译进 Jimmer
 * 元数据，`{ type: 'integer', default: 0 }` 编译进本仓的 `EntityColumn`，
 * 两者都表示「没给这一列时库/实体自己会填」。
 *
 * ## 为什么不手抄一份列名清单
 *
 * `deleted` 现在只来自 `LOGICAL_DELETED` 这一个 trait，抄一份清单是 3 行的事。
 * 但第二个带默认值的 trait 出现时（`CREATE_TIME` 加 `default` 之类），
 * 手抄的那份不会报错、只会让某个模型重新开始多报一句必填 —— 而症状是
 * 「某个接口的 400 文案与 JVM 不同」，在 86 个模型里找它要按端点逐个对比。
 *
 * ## 模型不存在就抛
 *
 * 调用侧的下一步一定是 `db.modelNamed(modelName)`（`saveModel` 要模型），
 * 那一步同样会抛。这里提前抛并把模型名写进消息，比让「豁免集合静默为空
 * ⇒ 多报一句必填」好：后者看起来像校验器缺陷。
 */
export function defaultedPropertiesOf(modelName: string): ReadonlySet<string> {
  const descriptor = descriptorOfModelNamed(modelName)
  if (descriptor === undefined) {
    throw new Error(
      `低代码契约校验：模型 "${modelName}" 没有对应的描述符，无法判断哪些必填列有默认值。`
      + '检查装配层的 registerGrmModels() 是否漏了这张表。',
    )
  }
  const defaulted = new Set<string>()
  for (const [property, column] of Object.entries(descriptor.columns)) {
    if (column.default !== undefined) {
      defaulted.add(property)
    }
  }
  return defaulted
}

/**
 * 「必填值缺失」的判据，逐条对齐 Kotlin。
 *
 * - `CREATE` / `UPSERT`：键缺失**或**值为 `null` 都算缺（`isAbsent()`）。
 * - `UPDATE`：只有「键存在且值为 `null`」算缺 —— 见上面第二节的长注释：
 *   Jimmer 把 NOT NULL 列传 `null` 折成「未加载」，校验器据此放行。
 */
function requiredValueMissing(
  phase: LowcodeValidationPhase,
  present: boolean,
  value: LowcodeValue,
): boolean {
  if (phase !== 'UPDATE') {
    return !present || value === null || value === undefined
  }
  return present && value === null
}

/**
 * 去重后用 `；` 连接，再抛成一个 400。
 *
 * Kotlin 是 `distinct().joinToString("；")` → `ValidationException`，经
 * `StatusPages` 变成 `http=200 {"code":400,"msg":"…"}`。`distinct()` 不是装饰：
 * 同一个属性既缺必填又超长时会报两次同一个字段（实测 `c_leaf_absent_status_absent`
 * 的 `字段 leafFlag 不能为空；字段 status 不能为空` 就是两条不同属性）。
 */
function validationErrors(errors: readonly string[]): Error {
  return platformError('validation', [...new Set(errors)].join('；'))
}

/** `maxLength` 的默认文案用 `description` 首行，与 Kotlin `displayName()` 一致。 */
function displayName(property: LowcodeModelProperty): string {
  const first = property.description?.split('\n')[0]?.trim() ?? ''
  const trimmed = first.endsWith('。') ? first.slice(0, -1) : first
  return trimmed.length > 0 ? trimmed : property.name
}

/**
 * 属性值 → 用于长度/枚举比较的文本。
 *
 * Kotlin 是 `JsonNode.stringValue()`：对字符串节点就是内容，对数字/布尔是
 * 它的字面量。这里对数字/布尔走 `String(...)`，与 `legacyBodyText` 的强制转换
 * 同一套规则（`{"name": 123}` 在 JVM 上落库 `"123"`）。
 */
function textOf(value: LowcodeValue): string {
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (typeof value === 'bigint') {
    return value.toString()
  }
  // 容器（数组 / 对象）不参与 maxLength / enum 比较：Kotlin 的
  // `stringValue()` 对它们返回空串，长度 0 永远不超限。
  return ''
}
