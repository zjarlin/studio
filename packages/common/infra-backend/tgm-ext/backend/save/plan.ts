import { spi, type AnyModel } from '@ts-grm/core'
import type { DbStrategy } from '../contract.ts'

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

/** 元数据形状：上游非类型化但运行期稳定，`tgm-ext` 的 `write.ts` 用的是同一条路径。 */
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
  const idStorage = columnOf(entity.idProp, strategy, entity.name)
  const fields = planOfFields(
    entity,
    // `ref` 隐式字段（关联外键的平铺视图）没有 `paths`，它的值由关联对象推导。
    mapper.fields
      .filter((field) => !field.ref)
      .flatMap((field) => {
        const path = field.paths[0]
        if (typeof path !== 'string') return []
        // `nullable` 取 **Input 字段**的那一位，不是属性的：Input 可以比模型更严。
        return [{ prop: field.prop, key: path, nullable: field.nullable }]
      }),
    strategy,
  )
  const idKey = fields.find((field) => field.id)?.key
  if (idKey === undefined) {
    throw new Error(
      `tgm-ext.save: 模型 ${entity.name} 的 Input 没有声明主键 "${entity.idProp.name}"，`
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
      'tgm-ext.save: 第一个参数必须是 dto.input(...) 的产物（缺少 mapper 字段）；'
      + '传模型或视图都会被拒绝',
    )
  }
  const mapper = (input as { mapper: unknown }).mapper
  if (typeof mapper !== 'object' || mapper === null) {
    throw new Error('tgm-ext.save: dto.input(...).mapper 不是对象，元数据形态与预期不符')
  }
  const candidate = mapper as Partial<RawMapper>
  if (typeof candidate.entity !== 'object' || candidate.entity === null) {
    throw new Error('tgm-ext.save: mapper.entity 缺失，无法确定目标表')
  }
  if (!Array.isArray(candidate.fields)) {
    throw new Error('tgm-ext.save: mapper.fields 缺失，无法确定可写列')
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
      `tgm-ext.save: 模型 ${entityName} 的属性 "${prop.name}" 是嵌入属性（落库为多列），`
      + '请在 dto.input 里逐个映射嵌入的子属性',
    )
  }
  const column = storage as ProxyColumn | undefined
  if (column === undefined || column.kind !== 'COLUMN') {
    throw new Error(
      `tgm-ext.save: 模型 ${entityName} 的属性 "${prop.name}" 没有单一落库列`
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

/**
 * 从 **ts-grm 模型**（不是 `dto.input`）读出写入计划。
 *
 * ## 为什么需要第二条入口
 *
 * 上游 `save(input, obj)` 的 `input` 必须是 `dto.input(Model, …)` 的产物，而
 * 「按主键改一列」这种写法的调用方手里往往只有一个模型（`db.modelNamed('Post')`），
 * 手边既没有 Input DTO 也不想为一个端点声明一份 —— 本仓 5 个写侧包里有 4 个是
 * 这种形态（`system-area` / `system-tenant` / `system-user` / `scada-asset`）。
 *
 * 让它去写 Input DTO 的代价是「每迁一个包多一份声明」，而那份声明只服务一次调用，
 * 迁完之后还得跟着模型漂移。这一层把模型自身当成声明来源：
 * `Entity.declaredPropMap` 就是「这张表有哪些可写属性」的权威答案。
 *
 * ## 与 {@link planOf} 的差别只有一处：键名
 *
 * Input 可以把属性改名（`c.code.as('codeX')`），所以按 Input 走时 `key` 与 `property`
 * 可以不同；按模型走时没有改名这一层，两者恒等。其余判据（跳过关联 / 公式 / 嵌入、
 * 主键必须在列集合里）逐条相同 —— 两个函数共享 {@link fieldPlanOf} 与
 * {@link planOfFields}，不各写一份。
 */
export function planOfModel(model: AnyModel, strategy: DbStrategy): EntityPlan {
  const entity = spi.Entity.of(model) as unknown as RawEntityProps
  const table = entity.toTableName(strategy)
  const idStorage = columnOf(entity.idProp, strategy, entity.name)
  const fields = planOfFields(
    entity,
    [...entity.declaredPropMap].map(([name, prop]) => ({ prop: prop as RawProp, key: name, nullable: prop.nullable === true })),
    strategy,
  )
  const idKey = fields.find((field) => field.id)?.key
  if (idKey === undefined) {
    throw new Error(
      `tgm-ext.save: 模型 ${entity.name} 的可写列里没有主键 "${entity.idProp.name}"，`
      + 'saveModel 无法判断 UPSERT / UPDATE 的定位条件',
    )
  }
  return { entityName: entity.name, table, idKey, idColumn: idStorage, fields }
}

/**
 * 按模型入口需要的 `Entity` 面。
 *
 * `spi.Entity` 的类型里有 `declaredPropMap: ReadonlyMap<string, EntityProp>` 与
 * `idProp` / `toTableName`，但 `spi` 命名空间只在 `import type` 下可用 ——
 * 这里声明**结构化**的形状，与 `tgm-ext` 的 `write.ts::metadataOf` 是同一条路径
 * （那是本仓唯一另一处按模型读元数据的地方，两边必须问上游同一批 getter）。
 */
interface RawEntityProps extends RawEntity {
  readonly declaredPropMap: ReadonlyMap<string, RawProp>
}

/** 一条候选列：属性 + 它在 `obj` 上的键名 + 这次写入是否允许 `null`。 */
interface FieldCandidate {
  readonly prop: RawProp
  /** `obj` 上的键名。Input 可以是别名（`c.code.as('codeX')`），模型恒等于属性名。 */
  readonly key: string
  /** 这一列是否允许 `null`：Input 路径取字段声明，模型路径取属性的 `nullable`。 */
  readonly nullable: boolean
}

/**
 * 字段清单的公共段：Input 与模型两条入口都走它。
 *
 * `candidates` 的 `key` 是 `obj` 上的键名（Input 可以是别名，模型恒等于属性名）。
 * 跳过与去重规则见 {@link planOf} 的注释 —— 这里不重复一遍，避免两处注释漂移后
 * 只有一处是对的。
 */
function planOfFields(
  entity: RawEntity,
  candidates: ReadonlyArray<FieldCandidate>,
  strategy: DbStrategy,
): WriteFieldPlan[] {
  const fields: WriteFieldPlan[] = []
  const seen = new Map<string, string>()
  for (const { prop, key, nullable } of candidates) {
    if (prop.associationType !== undefined && prop.associationType !== null) continue
    if (prop.isFormula === true || prop.calculationStrategy !== undefined) continue
    const column = columnOf(prop, strategy, entity.name)
    const previous = seen.get(prop.name)
    if (previous !== undefined) {
      throw new Error(
        `tgm-ext.save: 模型 ${entity.name} 的属性 "${prop.name}" 出现两次`
        + `（键 "${previous}" 与 "${key}"），save 无法确定以哪个为准`,
      )
    }
    seen.set(prop.name, key)
    fields.push({ key, property: prop.name, column, nullable, id: prop.isIdProp === true })
  }
  return fields
}
