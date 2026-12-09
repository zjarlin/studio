/**
 * 装配的**配置校验**：Kotlin `DevicePlans.compile()` + `ThingModels.compose()` 的等价物。
 *
 * ## 为什么必须有这一层
 *
 * Kotlin 侧任何真正「用」装配的地方（导出 TD、试读点位、执行写入、采集 worker）
 * 都先过 `reader.plan(view)`，而那一步会 `require(...)` 掉一整套不自洽的配置。
 * 本仓早先把这些判据分散着写（有的在写侧 `assembly-write-service`，有的干脆没有），
 * 于是**空装配**这类最常见的情形出现了两种答案：
 *
 * | 端点 | JVM | 本仓（修前） |
 * | --- | --- | --- |
 * | `GET /iot/device/assembly/description` | `400 设备尚未配置物模型` | 200，凭空生成一份 TD |
 * | `GET /iot/device/assembly/thing/properties/x` | `400 设备尚未配置物模型` | `400 属性 x 不属于当前设备` |
 * | `POST /iot/device/assembly/read` | `400 设备尚未配置物模型` | 200 `[]` |
 *
 * 三处的分叉不是三个 bug，而是「缺了同一道前置校验」。补在这里之后，三条端点
 * 的错误顺序与文案就自动对齐了 —— 这也是为什么它是独立文件而不是各服务里各抄一遍。
 *
 * ## 判据与文案逐条照抄
 *
 * 文案是**契约的一部分**：前端按 `msg` 直接展示，运维拿它搜日志。所以下面每一条
 * `require` 都对着 `DevicePlans.kt` 的行，一个字都没改（含 `动作步骤不能超过 100 项`
 * 这种带数字的）。改动前请先回读 Kotlin 原文。
 *
 * ## 一处**有意**的宽容
 *
 * Kotlin 的 `ThingModels.parse()` 会把文档喂给 WoT 的 JSON Schema。本仓的
 * `EffectiveModelService.affordancesOf()` 早先就定下「坏文档按空处理，不让整张装配页
 * 500」（见该文件注释），这里沿用同一处置：文档解析不出来就当它没有能力项，
 * 于是「有本体模型但文档坏了」会落到「属性不存在：x」而不是 schema 报错。
 * 这不是遗漏 —— 平台还没有 JS 侧的 WoT schema，硬造一套校验会引入比它挡住的更多偏差。
 */
import { businessError } from '@zjarlin/system-api/backend'
import { parseJsonPreservingIntegers, stringifyJsonPreservingIntegers } from '@zjarlin/json-kit/shared'
import type {
  ActionBinding,
  AssemblyConfiguration,
  AssemblyView,
  PropertyConfiguration,
} from '../../shared/assembly.ts'
import { hasCapabilities, sectionsOf } from '../../shared/private-model.ts'

/** 组件标识的形状（Kotlin `ThingComponent.init` 的两条正则，逐字相同）。 */
const COMPONENT_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/

/** 组合后的一份能力项；`kind` 与 Kotlin `InteractionKind` 同名。 */
export interface PlanInteraction {
  readonly key: string
  readonly kind: 'PROPERTY' | 'ACTION' | 'EVENT'
  /** 原始 schema 的 JSON 文本（Kotlin `ThingInteraction.schema`）。 */
  readonly schema: string
  readonly readable: boolean
  readonly writable: boolean
}

/** `DevicePlans.compile()` 的产物：校验过的配置 + 有效能力清单。 */
export interface AssemblyPlan {
  readonly configuration: AssemblyConfiguration
  readonly interactions: readonly PlanInteraction[]
}

/**
 * 校验一份装配视图，返回它的「可执行计划」。
 *
 * 参数是 `view`（不是 `configuration`）是因为 Kotlin 那一侧也是这样：能力清单来自
 * `view.models`（各模型文档），点位/动作/事件的合法性要对**组合后**的键判，
 * 而组合规则本身就要求文档在场。
 */
export function compileAssemblyPlan(view: AssemblyView): AssemblyPlan {
  const configuration = view.configuration
  const nodeId = String(view.nodeId ?? '')
  const revision = String(view.revision ?? '')
  // ① `require(configuration.deviceId.isNotBlank() && configuration.revision.isNotBlank())`
  // —— 摸不到 `iot_assembly_state` 行时 revision 是字符串 `"0"`（非空），所以这一条
  // 只在 nodeId 缺失时才会命中；文案照抄。
  if (nodeId.trim().length === 0 || revision.trim().length === 0) {
    throw businessError(400, '设备标识及配置版本不能为空')
  }

  // ② 「本体模型、或至少一个组件、或至少一条私有能力」—— 空装配就是这一条命中，
  // 它是三条端点的共同根因。私有能力也算「配置了物模型」：它提供的属性/动作/事件
  // 与本体模型里那批同处一个无前缀命名空间，点位绑定、告警、组态按完整标识对齐，
  // 下游没有理由把它们当成两种东西。
  //
  // 文案保持 `设备尚未配置物模型` 不变：私有能力本来就是物模型的一种来源，
  // 而前端按 `msg` 直接展示、运维按它搜日志，改字会让两边的口径对不上。
  const components = configuration.components ?? []
  const noModelId = configuration.modelId === undefined || configuration.modelId === null
  if (noModelId && components.length === 0 && !hasCapabilities(sectionsOf(configuration.privateModel))) {
    throw businessError(400, '设备尚未配置物模型')
  }

  // ③ `ThingModels.compose()`：前缀形状 → 前缀重复 → 组合后键冲突。
  const interactions = composeInteractions(view)
  if (interactions.length === 0) {
    // 与 ② 同义：模型边在，但文档里一个能力也没有 —— Kotlin 那边 `compose` 给出
    // 空清单，随后 `DevicePlans.compile` 的 per-binding 校验自然会以「属性不存在」失败。
    // 这里不额外抛错，交给 ⑦ 那一段（它对每条绑定都有话说）。
  }

  // ④ 五组唯一性（Kotlin 的五个 `unique(...)`，顺序也照抄）。
  uniqueOf((configuration.connections ?? []).map((connection) => String(connection.id ?? '')), '连接标识')
  uniqueOf((configuration.properties ?? []).map((point) => String(point.key ?? '')), '属性绑定')
  uniqueOf((configuration.properties ?? []).map((point) => String(point.id ?? '')), '属性实例标识')
  uniqueOf((configuration.actions ?? []).map((action) => String(action.key ?? '')), '动作绑定')
  uniqueOf((configuration.events ?? []).map((event) => String(event.key ?? '')), '事件绑定')

  const connectionIds = new Set((configuration.connections ?? []).map((connection) => String(connection.id ?? '')))
  const properties = configuration.properties ?? []
  const actions = configuration.actions ?? []
  const events = configuration.events ?? []

  // ⑤ `configuration.properties.forEach { … }`
  for (const point of properties) {
    const key = point.key
    const property = interactions.find((item) => item.kind === 'PROPERTY' && item.key === key)
    if (property === undefined) throw businessError(400, `属性不存在：${key}`)
    if (!connectionIds.has(String(point.connectionId ?? ''))) {
      throw businessError(400, `属性连接不存在：${key}`)
    }
    const readAddress = addressOf(point.readAddress)
    const writeAddress = addressOf(point.writeAddress)
    if (readAddress === null && writeAddress === null) {
      throw businessError(400, `属性尚未绑定协议地址：${key}`)
    }
    if (readAddress !== null && !property.readable) throw businessError(400, `属性不可读：${key}`)
    if (writeAddress !== null && !property.writable) throw businessError(400, `属性只读：${key}`)
    if (![point.scale, point.offset, point.quadratic].every(isFiniteNumber)) {
      throw businessError(400, '点位二次项、倍率和偏移必须是有限数值')
    }
    if (writeAddress !== null && numberOr(point.quadratic, 0) !== 0) {
      throw businessError(400, '可写属性暂不支持二次项补偿')
    }
    if (writeAddress !== null && numberOr(point.scale, 1) === 0) {
      throw businessError(400, '可写属性倍率不能为零')
    }
  }

  // ⑥ `configuration.actions.forEach { … }`
  for (const action of actions) {
    if (!interactions.some((item) => item.kind === 'ACTION' && item.key === action.key)) {
      throw businessError(400, `动作不存在：${action.key}`)
    }
    const steps = action.steps ?? []
    const hasMethod = action.methodAddress !== undefined && action.methodAddress !== null
    // Kotlin: `require((action.methodAddress != null) != action.steps.isNotEmpty())`
    if (hasMethod === (steps.length > 0)) {
      throw businessError(400, '动作必须选择原生方法或步骤编排')
    }
    if (hasMethod) {
      const objectAddress = addressOf(action.objectAddress)
      if (!connectionIds.has(String(action.connectionId ?? '')) || objectAddress === null) {
        throw businessError(400, '原生动作需要连接及对象地址')
      }
    }
    if (steps.length > 100) throw businessError(400, '动作步骤不能超过 100 项')
    for (const step of steps) {
      if (!inRange(step.timeoutMillis, 100, 60_000) || !inRange(step.delayMillis, 0, 60_000)) {
        throw businessError(400, '动作步骤时间不合法')
      }
      if (step.kind !== 'DELAY') {
        const binding = propertyBindingOf(properties, step.propertyKey)
        if (binding === undefined) {
          throw businessError(400, `动作引用的属性尚未绑定：${step.propertyKey ?? ''}`)
        }
        // Kotlin: WRITE 要求 writeAddress，其余（WAIT）要求 readAddress。
        const address = step.kind === 'WRITE' ? addressOf(binding.writeAddress) : addressOf(binding.readAddress)
        if (address === null) throw businessError(400, '动作引用的属性不支持指定操作')
      }
    }
  }

  // ⑦ `configuration.events.forEach { … }`
  for (const event of events) {
    if (!interactions.some((item) => item.kind === 'EVENT' && item.key === event.key)) {
      throw businessError(400, `事件不存在：${event.key}`)
    }
    const hasSubscription = event.subscription !== undefined && event.subscription !== null
    const hasCondition = event.condition !== undefined && event.condition !== null
    // Kotlin: `require((event.subscription != null) != (event.condition != null))`
    if (hasSubscription === hasCondition) {
      throw businessError(400, '事件必须选择原生订阅或触发条件')
    }
    if (!inRange(event.intervalMillis, 100, 86_400_000)) {
      throw businessError(400, '事件观察周期不合法')
    }
    if (hasSubscription && !connectionIds.has(String(event.connectionId ?? ''))) {
      throw businessError(400, '事件连接不存在')
    }
    if (hasCondition) {
      const key = event.condition?.propertyKey
      const readable = properties.some((point) => point.key === key && addressOf(point.readAddress) !== null)
      if (!readable) throw businessError(400, '条件引用的属性不可读')
    }
  }

  return { configuration, interactions }
}

// -------------------------------------------------------------------- 组合

/**
 * 事件标识 → 物模型 `data` schema 原文。
 *
 * 采集 worker 只需要这一小段，不应为了校验而要求整份装配通过所有写侧判据：
 * 例如「没有模型」的视图在旧 worker 里本来可以继续轮询，不能因为新增 schema 校验
 * 就变成整台设备停采。因此这里只复用技能组合，不调用 `compileAssemblyPlan()`。
 *
 * 组合本身非法（组件键重复、能力标识冲突）时仍会抛错；worker 捕获后跳过本次校验
 * 并留下告警，采集任务继续运行。`data` 缺失的事件不会进入返回表，调用方按
 * 「没有 schema 就放行」处理。
 */
export function eventDataSchemasOf(
  view: Pick<AssemblyView, 'configuration' | 'models'>,
): ReadonlyMap<string, string> {
  const schemas = new Map<string, string>()
  const documents = new Map((view.models ?? []).map((model) => [String(model.id), model.document]))
  for (const interaction of composeInteractions(view)) {
    if (interaction.kind !== 'EVENT') continue
    const data = eventDataSchemaOf(interaction.key, view.configuration, documents)
    if (data === undefined) continue
    schemas.set(interaction.key, data)
  }
  return schemas
}

/**
 * 从原始模型文档里取出事件的 `data` 小段，同时保留 19 位数字 token 原文。
 *
 * 不能从 `PlanInteraction.schema` 取：它在 `interactionsOf()` 里经过
 * `JSON.stringify(fields)`，安全整数以下的边界会被折成 double。这里按交互键
 * 回到原始文档中找 `events.<key>.data`，先保真解析再保真序列化；找不到事件或
 * `data` 形状不合规时返回 `undefined`，调用方沿用「没有 schema 就放行」。
 */
function eventDataSchemaOf(
  interactionKey: string,
  configuration: Pick<AssemblyConfiguration, 'modelId' | 'privateModel' | 'components'>,
  documents: ReadonlyMap<string, string>,
): string | undefined {
  const coreDocument = configuration.modelId === null || configuration.modelId === undefined
    ? undefined
    : documents.get(String(configuration.modelId))
  if (coreDocument !== undefined) {
    const coreKey = eventDataSchemaIn(coreDocument, interactionKey)
    if (coreKey !== undefined) return coreKey
  }
  // 私有能力与本体模型同处无前缀命名空间，也要从它自己的文档里找。
  if (configuration.privateModel !== null && configuration.privateModel !== undefined) {
    const privateKey = eventDataSchemaIn(configuration.privateModel, interactionKey)
    if (privateKey !== undefined) return privateKey
  }
  // 组件事件带 `<组件键>.<实例键>.` 前缀，原文档中的键要去掉这段。
  const separator = interactionKey.indexOf('.')
  if (separator <= 0) return undefined
  const second = interactionKey.indexOf('.', separator + 1)
  if (second <= 0) return undefined
  const componentKey = interactionKey.slice(0, separator)
  const instanceKey = interactionKey.slice(separator + 1, second)
  const localKey = interactionKey.slice(second + 1)
  const component = (configuration.components ?? []).find(
    (item) => item.key === componentKey && item.instanceKey === instanceKey,
  )
  if (component === undefined) return undefined
  const document = documents.get(String(component.modelId))
  return document === undefined ? undefined : eventDataSchemaIn(document, localKey)
}

/** 在模型文档里按事件键取 `data` schema 原文。 */
function eventDataSchemaIn(documentText: string, eventKey: string): string | undefined {
  let document: unknown
  try {
    document = parseJsonPreservingIntegers(documentText)
  } catch {
    return undefined
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) return undefined
  const events = (document as Record<string, unknown>).events
  if (events === null || typeof events !== 'object' || Array.isArray(events)) return undefined
  const event = (events as Record<string, unknown>)[eventKey]
  if (event === null || typeof event !== 'object' || Array.isArray(event)) return undefined
  const data = (event as Record<string, unknown>).data
  if (data === null || data === undefined || typeof data !== 'object' || Array.isArray(data)) return undefined
  return stringifyJsonPreservingIntegers(data)
}

/**
 * 条件事件（`condition` 型）的数据 schema 不能声明成对象或数组。
 *
 * 条件事件由 `CollectionWorker` 从点位读数合成，载荷是单个工程值；只有协议订阅
 * 事件才可能带对象。物模型把事件 `data` 声明成对象/数组时，运行期
 * `validateEventData()` 会在每条上升沿丢弃标量载荷，界面却显示保存成功。
 * 启用装配在保存期显式拒绝，和协议能力检查一样把配置错误停在保存动作上。
 *
 * 只看 JSON Schema 顶层的 `type`：没有 `type`、或类型数组里仍含标量类型的
 * 组合结构，运行期照常逐值校验，保存期不做超出 schema 语义的推断。
 */
export function validateConditionEventSchemas(
  configuration: Pick<AssemblyConfiguration, 'events'>,
  schemas: ReadonlyMap<string, string>,
): void {
  for (const event of configuration.events) {
    if (event.condition === undefined || event.condition === null) continue
    const schemaText = schemas.get(event.key)
    if (schemaText === undefined || !declaresOnlyNonScalarType(schemaText)) continue
    throw businessError(400, `条件事件的数据 schema 不能是对象或数组：${event.key}`)
  }
}

/** schema 的顶层 `type` 是否只允许对象/数组（标量永远不可能通过）。 */
function declaresOnlyNonScalarType(schemaText: string): boolean {
  let schema: unknown
  try {
    schema = JSON.parse(schemaText)
  } catch {
    // 非法 JSON 由运行期 `EventSchemaError` 报出；保存期不重复造一条 schema 解析错误。
    return false
  }
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return false
  const type = (schema as Record<string, unknown>).type
  const nonScalar = (value: unknown): boolean => value === 'object' || value === 'array'
  if (typeof type === 'string') return nonScalar(type)
  if (Array.isArray(type)) return type.length > 0 && type.every(nonScalar)
  return false
}

/**
 * `ThingModels.compose(core, components)`：本体能力保持原键，私有能力同样保持原键
 * （它与本体模型同处一个无前缀命名空间），组件能力加 `组件键.实例键.` 前缀；
 * 前缀形状/重复/组合后键冲突都在这里判。
 */
function composeInteractions(
  view: Pick<AssemblyView, 'configuration' | 'models'>,
): readonly PlanInteraction[] {
  const documents = new Map((view.models ?? []).map((model) => [String(model.id), model.document]))
  const result: PlanInteraction[] = []
  const coreId = view.configuration.modelId
  if (coreId !== undefined && coreId !== null) {
    // Kotlin `documents.getValue(it)` 在文档缺失时抛 `NoSuchElementException` → 500。
    // 这里给空清单：装配页对「模型边指向已归档文档」的现有处置就是「看不见就当没有」，
    // 与 `EffectiveModelService.affordancesOf()` 一致。
    result.push(...interactionsOf(documents.get(String(coreId)), ''))
  }
  // 私有能力并进本体命名空间（无前缀）：合并语义只有一份，见 `shared/private-model.ts`。
  // 它与本体模型里的同名键由最后那道 `seen` 判据统一报冲突 —— 不复用「静默覆盖」，
  // 因为覆盖之后页面会安静地只显示一半能力，而模型库里那份并没有消失。
  result.push(...interactionsOf(view.configuration.privateModel ?? undefined, ''))
  const components = view.configuration.components ?? []
  // `require(components.map { it.prefix }.distinct().size == components.size)`
  const prefixes = new Set<string>()
  for (const component of components) {
    if (!COMPONENT_KEY_PATTERN.test(component.key)) throw businessError(400, '组件键格式不合法')
    if (!COMPONENT_KEY_PATTERN.test(component.instanceKey)) throw businessError(400, '组件实例键格式不合法')
    const prefix = `${component.key}.${component.instanceKey}`
    if (prefixes.has(prefix)) throw businessError(400, '组件实例键不能重复')
    prefixes.add(prefix)
    result.push(...interactionsOf(documents.get(String(component.modelId)), `${prefix}.`))
  }
  // `require(interactions.map { it.kind to it.key }.distinct().size == interactions.size)`
  const seen = new Set<string>()
  for (const item of result) {
    const identity = `${item.kind}:${item.key}`
    if (seen.has(identity)) throw businessError(400, '组合后的能力标识冲突')
    seen.add(identity)
  }
  return result
}

/**
 * 一份模型文档的能力清单（`ThingModels.parse()` 的 `interactions` 那一段）。
 *
 * 与 `EffectiveModelService.affordancesOf()` 同一套宽容：文档解析不出来就当作
 * 没有能力项。`readable` / `writable` 的判据照抄：
 * `writeOnly != true` → 可读，`readOnly != true` → 可写（**只对 PROPERTY 有意义**）。
 */
function interactionsOf(document: string | undefined, prefix: string): readonly PlanInteraction[] {
  if (document === undefined || document.trim().length === 0) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(document)
  } catch {
    return []
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const root = parsed as Record<string, unknown>
  const result: PlanInteraction[] = []
  for (const [section, kind] of [['properties', 'PROPERTY'], ['actions', 'ACTION'], ['events', 'EVENT']] as const) {
    const definitions = root[section]
    if (definitions === null || typeof definitions !== 'object' || Array.isArray(definitions)) continue
    for (const [key, schema] of Object.entries(definitions as Record<string, unknown>)) {
      if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) continue
      const fields = schema as Record<string, unknown>
      result.push({
        key: `${prefix}${key}`,
        kind,
        schema: JSON.stringify(fields),
        readable: kind === 'PROPERTY' && fields.writeOnly !== true,
        writable: kind === 'PROPERTY' && fields.readOnly !== true,
      })
    }
  }
  return result
}

// -------------------------------------------------------------------- 小工具

function uniqueOf(values: readonly string[], label: string): void {
  const allPresent = values.every((value) => value.trim().length > 0)
  if (!allPresent || new Set(values).size !== values.length) {
    throw businessError(400, `${label}不能为空或重复`)
  }
}

/** 空串与缺省都算「没填地址」（Kotlin 侧是 `null`，写侧会 trim 成 undefined）。 */
function addressOf(value: string | undefined | null): string | null {
  if (value === undefined || value === null) return null
  return value.trim().length === 0 ? null : value
}

function propertyBindingOf(
  properties: readonly PropertyConfiguration[],
  key: string | undefined,
): PropertyConfiguration | undefined {
  if (key === undefined) return undefined
  return properties.find((point) => point.key === key)
}

function isFiniteNumber(value: number | undefined): boolean {
  return typeof value === 'number' && Number.isFinite(value)
}

function numberOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function inRange(value: number | undefined, low: number, high: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high
}
