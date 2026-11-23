import { spi, type AnyModel } from '@ts-grm/core'
import type { DbStrategy } from '@zjarlin/grm-db/contract'

/**
 * 从 ts-grm 的模型 / Input 元数据读出「写这张表需要知道的那几位」。
 *
 * ## 为什么不手写列名
 *
 * `save(input, obj)` 的 `input` 是 `dto.input(Model, …)` 的产物，`obj` 是它的**输出类型**。
 * 每一列在 `obj` 里的键名（`paths[0]`）与库里的列名（`prop.toStorage(strategy).name`）
 * 是**两条独立的事实**：前者来自 Input 声明（可以 `.as('codeX')` 改名），
 * 后者来自命名策略（可以 `@column` 覆盖）。任何一处硬编码都会在改名后静默写错列。
 *
 * 实测过的反查（`pp.ts`，`@ts-grm/core@0.0.13`）：
 *
 * ```
 * dto.input(M, c => [c.id, c.code.as('codeX'), c.name])
 *   → fields[1] = { paths: ["codeX"], prop: { name: "code" } }
 * spi.Entity.of(M).declaredPropMap.get('code').toStorage(策略).name = "code"
 * ```
 *
 * 即 `paths[0]` 与 `prop.name` 确实可以不同，两者都要取。
 *
 * ## 为什么排除这三类字段
 *
 * - `isFormula()` / `calculationStrategy`：值由 SQL 或 TS 算出来，写进去会被库忽略或报错；
 * - `associationType != null`：关联对象不在本层的支持范围（见 `save.ts` 的边界说明）；
 * - `paths.length === 0`：`ref` 隐式字段（实测 `prop: "refId"`、`paths: []`），
 *   它的值由关联对象推导，本层没有关联语义可依据。
 */
export interface WriteFieldPlan {
  /** `obj` 上的键名。 */
  readonly key: string
  /** 模型属性名（诊断用；同一属性出现两次时用它报错）。 */
  readonly property: string
  /** 库里的列名，未加引号。 */
  readonly column: string
  /** 这一列是否允许 `null`。来自 Input 字段的 `nullable`。 */
  readonly nullable: boolean
  /** 是否主键列。 */
  readonly id: boolean
}

/** 一个实体的写入计划。 */
export interface EntityPlan {
  readonly entityName: string
  /** 表名（已按策略算好，未加引号）。 */
  readonly table: string
  /** 主键在 `obj` 上的键名。 */
  readonly idKey: string
  /** 主键列名。 */
  readonly idColumn: string
  /** 全部可写列，顺序即 Input 声明序（决定 INSERT 的列序，便于对拍）。 */
  readonly fields: readonly WriteFieldPlan[]
}

/** 元数据形状：上游非类型化但运行期稳定，`grm-db` 的 `write.ts` 用的是同一条路径。 */
interface RawMapper {
  readonly entity: RawEntity
  readonly fields: ReadonlyArray<RawField>
}

interface RawField {
  readonly prop: RawProp
  readonly paths: ReadonlyArray<string | ReadonlyArray<string>>
  readonly nullable: boolean
  readonly ref: boolean
  readonly key: boolean
}

interface RawProp {
  readonly name: string
  readonly nullable: boolean
  readonly isIdProp?: boolean
  readonly associationType?: unknown
  readonly isFormula?: boolean
  readonly calculationStrategy?: unknown
  readonly parentProp?: RawProp
  toStorage(strategy: DbStrategy): ProxyColumn | ReadonlyArray<ProxyColumn> | undefined
}

interface ProxyColumn {
  readonly kind: string
  readonly name: string
}

interface RawEntity {
  readonly name: string
  readonly idProp: RawProp
  toTableName(strategy: DbStrategy): string
}

/**
 * 从 `dto.input(...)` 的产物读出写入计划。
 *
 * 抛错而不是猜：元数据形态一旦变化（上游把 `paths` / `toStorage` 改名），
 * 「写进错误的列」会静默毁数据，而「装配期抛错」只是启动失败。
 */
export function planOf(input: unknown, strategy: DbStrategy): EntityPlan {
  const mapper = readMapper(input)
  const entity: RawEntity = mapper.entity
  const table = entity.toTableName(strategy)
  const idProp = entity.idProp
  const idStorage = columnOf(idProp, strategy, entity.name)

  const fields: WriteFieldPlan[] = []
  const seen = new Map<string, string>()
  let idKey: string | undefined

  for (const field of mapper.fields) {
    const prop = field.prop
    // 关联 / 公式 / 计算属性都不进 SET-SELECT：前者由关联语义处理，
    // 后两类的值不来自 `obj`（写进去要么被忽略要么被库拒绝）。
    if (prop.associationType !== undefined && prop.associationType !== null) continue
    if (prop.isFormula === true || prop.calculationStrategy !== undefined) continue
    // `ref` 隐式字段（关联外键的平铺视图）没有 `paths`，它的值由关联对象推导。
    if (field.ref) continue
    const path = field.paths[0]
    if (typeof path !== 'string') continue

    const column = columnOf(prop, strategy, entity.name)
    const previous = seen.get(prop.name)
    if (previous !== undefined) {
      // 同一属性映射到两个键：`save` 无法判断哪个是准的，而「随便挑一个」会
      // 让调用方以为写的是另一个。上游在 Input 构造期就拒绝这种声明（实测
      // `STATE_ERROR: Input DTO for "X" does not accept duplicated fields`），
      // 所以走到这里说明元数据被绕过构造器改了。
      throw new Error(
        `ts-grm-ext: 模型 ${entity.name} 的属性 "${prop.name}" 在 Input 里出现两次`
        + `（键 "${previous}" 与 "${path}"），save 无法确定以哪个为准`,
      )
    }
    seen.set(prop.name, path)

    const isId = prop.isIdProp === true
    if (isId) idKey = path
    fields.push({ key: path, property: prop.name, column, nullable: field.nullable, id: isId })
  }

  if (idKey === undefined) {
    throw new Error(
      `ts-grm-ext: 模型 ${entity.name} 的 Input 没有声明主键 "${idProp.name}"，`
      + 'save 无法判断 UPSERT / UPDATE 的定位条件',
    )
  }

  return { entityName: entity.name, table, idKey, idColumn: idStorage, fields }
}

/**
 * 读 `input.mapper`。
 *
 * `dto.input(...)` 返回的 `Input<TModel, …>` 上 `mapper` 是 `readonly` 的公开字段
 * （`@ts-grm/core` 的 `.d.mts` 里明确写了 `readonly mapper: DtoMapper`），
 * 而 `DtoMapper.entity` / `DtoMapper.fields` 同样是公开的 —— 所以这里读的是**公开面**，
 * 不是私有字段。上游没有给 `Input` 导出「取实体」的辅助函数，`Entity.of(model)`
 * 又要求先有 model，而 `save` 只拿到 `input`。
 */
function readMapper(input: unknown): RawMapper {
  if (typeof input !== 'object' || input === null || !('mapper' in input)) {
    throw new Error(
      'ts-grm-ext: 第一个参数必须是 dto.input(...) 的产物（缺少 mapper 字段）；'
      + '传模型或视图都会被拒绝',
    )
  }
  const mapper = (input as { mapper: unknown }).mapper
  if (typeof mapper !== 'object' || mapper === null) {
    throw new Error('ts-grm-ext: dto.input(...).mapper 不是对象，元数据形态与预期不符')
  }
  const candidate = mapper as Partial<RawMapper>
  if (typeof candidate.entity !== 'object' || candidate.entity === null) {
    throw new Error('ts-grm-ext: mapper.entity 缺失，无法确定目标表')
  }
  if (!Array.isArray(candidate.fields)) {
    throw new Error('ts-grm-ext: mapper.fields 缺失，无法确定可写列')
  }
  return candidate as RawMapper
}

/** 一个属性的落库列名；公式 / 关联 / 嵌入形状统一在这里拒绝。 */
function columnOf(prop: RawProp, strategy: DbStrategy, entityName: string): string {
  const storage: ProxyColumn | ReadonlyArray<ProxyColumn> | undefined = prop.toStorage(strategy)
  // `Array.isArray` 不窄化 `readonly T[]`（TS 的类型守卫签名是 `arg is any[]`），
  // 所以先收成 `unknown` 再判，而不是在分支里跟编译器争论。
  if (Array.isArray(storage as unknown)) {
    // 嵌入属性（`prop.embedded`）落成一组列。上游 `toStorage` 对嵌入返回数组，
    // 而嵌入的**子属性**各自也有 `toStorage`；这里要求调用方按子属性映射
    // （`dto.input` 的 `parentProp` 链就是为此存在），否则写入会漏掉整组列。
    throw new Error(
      `ts-grm-ext: 模型 ${entityName} 的属性 "${prop.name}" 是嵌入属性（落库为多列），`
      + '请在 dto.input 里逐个映射嵌入的子属性',
    )
  }
  const column = storage as ProxyColumn | undefined
  if (column === undefined || column.kind !== 'COLUMN') {
    throw new Error(
      `ts-grm-ext: 模型 ${entityName} 的属性 "${prop.name}" 没有单一落库列`
      + `（storage: ${describe(column)}），save 只支持标量列`,
    )
  }
  return column.name
}

function describe(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (typeof value !== 'object' || value === null) return String(value)
  const kind = (value as { kind?: unknown }).kind
  return typeof kind === 'string' ? `kind=${kind}` : 'object'
}

/** `spi.Entity.of` 的包壳：只给需要按模型（而不是按 Input）取主键的场合用。 */
export function entityNameOf(model: AnyModel): string {
  return (spi.Entity.of(model) as unknown as { name: string }).name
}
