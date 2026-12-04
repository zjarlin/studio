import {
  allTraits,
  type ColumnDefault,
  type ColumnSpec,
  type ColumnTrait,
  type ColumnType,
  type TraitCode,
} from "./traits.ts"

/**
 * 一列的**最终**声明：`ColumnSpec` 再把列名回落补上。
 *
 * 与 `ColumnSpec` 的差别只有一条：`name` 由 `defineEntity` 算好并写死。
 * 于是「这一列在库里叫什么」在实体声明那一刻就定了，运行期没有第二处规则
 * （旧版这一步发生在 TypeORM 的命名策略里，而那条策略可以被数据源选项整体换掉）。
 */
export interface EntityColumn {
  readonly type: ColumnType
  /** 库里的列名（不是属性名）。 */
  readonly name: string
  readonly primary?: boolean
  /** 省略 = `NOT NULL`（与 SQL DDL 一致）。 */
  readonly nullable?: boolean
  readonly default?: ColumnDefault
  /** 读侧当文本取（见 `ColumnSpec.readAs`）。 */
  readonly readAs?: "text"
}

/**
 * 一份实体声明（**纯数据**）。
 *
 * ## 为什么不再是 TypeORM 的 `EntitySchema`
 *
 * 这个包原先导出 `EntitySchema` 实例，是所有功能包与宿主的实体真相。本轮换掉
 * TypeORM 之后，`EntitySchema` 只剩一个作用：把列声明翻译成 TypeORM 的元数据 ——
 * 而那个翻译的目的地已经没有消费者了（读走 `grm-db` 的 `queries()`，写走
 * `grm-db` 的 `saveModel*`，迁移走 `system-database` 的 Flyway 兼容层）。
 *
 * 留着它的代价是可核对性：`EntitySchema` 是**运行期对象**，带 `@instanceof`、
 * `options.target`、函数位的 `default` / `transformer`，既不能 `JSON.stringify`
 * 往返，也不能与本包自己的 `EntityDescriptor` 用一次 `toEqual` 比对。而现在
 * 这份声明同时是「低代码编辑器的元数据」与「ts-grm 模型的输入」，两件事都要求纯数据。
 *
 * 所以这里把声明收成字面量：`{ name, tableName, columns }`。闭环由
 * `grm-db/tests/descriptor.test.ts` 与宿主的 `entity-model-bridge.test.ts` 守 ——
 * 后者拿**真实迁移链**建出的库去对每一列。
 */
export interface EntityDefinition {
  /** 元数据名（也是 `db.modelNamed()` 的名字）。 */
  readonly name: string
  readonly tableName: string
  /** 属性名 → 列声明，**trait 已展开**。 */
  readonly columns: Readonly<Record<string, EntityColumn>>
}

/**
 * `BaseEntity` 的可组合替身：把「trait 序列 + 自有列」展开成一份 `EntityDefinition`。
 *
 * 与「继承一个基类」的差别（这是本文件存在的全部理由）：
 *
 * | | 继承 `BaseEntity` | 组合 trait |
 * | --- | --- | --- |
 * | 能力从哪来 | 类型系统（接口无运行时） | 值（展开进 `columns`） |
 * | 漏一列会不会静默 | 会：编译过、查的时候才 `no such column` | 不会：`columns` 就是全部列 |
 * | 只要创建时间不要更新时间 | 做不到（要么全要，要么自己重写一遍） | `[SNOWFLAKE_ID, CREATE_TIME]` |
 * | 反查「这张表有哪些能力」 | 看 Kotlin 接口 | {@link traitsOf} 从列反推 |
 * | 归档成 JSON 给低代码编辑 | 不行 | 可以（trait 全是纯数据） |
 *
 * 展开顺序：先 trait（按传入顺序），再自有列。
 *
 * 列序会进模型元数据（顺序 = 建 `INSERT` 时的列序，也就是写侧对拍的字节序）。这条**不影响
 * 任何行为**：本包的第一条纪律就是读侧不走默认投影（裸投影在两种方言上都会把 `bigint`
 * 舍成 double），各功能包也都是显式列清单。但它确实与「旧代码把 `tenantId` 写在
 * 业务列中间」不同：三张带租户的表里 `tenantId` 从中间挪到了 trait 块末尾。
 * 这里刻意不做「保持原位」的兼容处理 —— 那要靠把某个 trait 拆成两半，代价远大于收益，
 * 而且会让「能力」这个概念重新散回列里。
 */
export function defineEntity(
  name: string,
  tableName: string,
  traits: readonly ColumnTrait[],
  columns: Readonly<Record<string, ColumnSpec>>,
): EntityDefinition {
  const expanded: Record<string, EntityColumn> = {}

  for (const trait of traits) {
    for (const [prop, spec] of Object.entries(trait.columns)) {
      // 两个 trait 撞同一列：必有一份定义被静默覆盖，且覆盖结果取决于 trait 顺序 ——
      // 这种「顺序决定正确性」的缺陷不会报错，只会在某张表上把 `nullable` 丢掉。
      if (prop in expanded) {
        throw new Error(`entity-model: ${name} 的列 ${prop} 被多个 trait 声明，先到的那份会静默失效`)
      }
      expanded[prop] = resolveColumn(prop, spec)
    }
  }

  for (const [prop, spec] of Object.entries(columns)) {
    // 自有列与 trait 撞名同理：调用方以为「我覆盖一下」，实际是两份定义二选一。
    // 真要不同的定义，就说明它不该用那个 trait。
    if (prop in expanded) {
      throw new Error(`entity-model: ${name} 的自有列 ${prop} 与 trait 列重名，会让其中一份定义静默失效`)
    }
    expanded[prop] = resolveColumn(prop, spec)
  }

  return { name, tableName, columns: expanded }
}

/**
 * 从最终列集合反推「这张表用了哪些 trait」。
 *
 * 不需要额外登记表：trait 的判定条件是**它的列名与列定义逐字都在**。这条可逆性
 * 是低代码编辑器能不能「关掉更新时间列」的前提 —— 关不掉就说明模型里没有
 * 「更新时间」这个可寻址的概念，只有一个 `update_time` 列。
 *
 * 返回顺序跟 `allTraits()` 的登记顺序，与 `defineEntity` 的展开顺序无关：调用方问的是
 * 「有哪些能力」，不是「当初按什么顺序拼的」。
 */
export function traitsOf(columns: Readonly<Record<string, EntityColumn | undefined>>): ColumnTrait[] {
  return allTraits().filter((trait) => Object.entries(trait.columns).every(([prop, spec]) => {
    const actual = columns[prop]
    return actual !== undefined && sameColumn(actual, resolveColumn(prop, spec))
  }))
}

/**
 * 属性名 → 列名。
 *
 * 只有驼峰转蛇形这一条规则，因为**实测这套规则对本域 151 列里的 150 列成立**：
 * 唯一例外是 `SystemConfig.key → config_key`（`key` 是 SQL 关键字，列名带了前缀），
 * 由 `ColumnSpec.name` 显式覆盖。旧代码写了 75 处 `name`，其中 74 处是这条规则
 * 算得出来的 —— 手写它们不增加信息，只在打错字时产生一个「查不到列」的运行时错误。
 *
 * 不做复数化、不处理连续大写：`leafFlag → leaf_flag`、`menuId → menu_id` 都对，
 * 而 `HTTPServer` 这类名字在本域不存在，写一条没人验证过的规则比不写更危险。
 */
export function columnNameOf(prop: string): string {
  return prop.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()
}

/**
 * `ColumnSpec` → `EntityColumn`：把列名回落算出来。
 *
 * 列名永远显式写出来：本仓的列名不总是蛇形推导的结果（`SystemConfig.key → config_key`
 * 是唯一的例外），而推导规则一旦被「某个框架的命名策略」接管，换一处配置就会让
 * 全部默认列名一起变。写死在本层，让「列名」只由这里的规则决定。
 */
function resolveColumn(prop: string, spec: ColumnSpec): EntityColumn {
  return {
    type: spec.type,
    name: spec.name ?? columnNameOf(prop),
    ...(spec.primary === true ? { primary: true } : {}),
    ...(spec.nullable === true ? { nullable: true } : {}),
    ...(spec.default === undefined ? {} : { default: spec.default }),
    ...(spec.readAs === undefined ? {} : { readAs: spec.readAs }),
  }
}

function sameColumn(left: EntityColumn, right: EntityColumn): boolean {
  return left.type === right.type
    && left.name === right.name
    && left.primary === right.primary
    && left.nullable === right.nullable
    && left.default === right.default
    // `readAs` 不参与 trait 反推：trait 的列声明里没有它（也没人会给
    // `create_time` 单独挂「按文本读」），而把它算进来会让「某实体给自己的
    // 一列加了 readAs」被误判成「这一列不再来自那个 trait」，症状是 trait 被
    // 拆成自有列 —— 那是 `descriptorOf` 的可逆性断言要抓的东西，不是这里。
    // 真正需要比它的是 `sameDescriptor()`（运行期 CRUD 的重新登记判据）。
    && left.readAs === right.readAs
}

/**
 * 一份实体的**折叠**形态（trait 按 code 记，不展开）。
 *
 * 与 `EntityDefinition` 的关系是「投影 ↔ 真相」：
 * {@link EntityDefinition} 是展开过的字面量（trait 的列已经摊进 `columns`），
 * `EntityDescriptor` 是它折叠回去、可以存进数据库再读回来的那一份。
 * {@link descriptorOf} / {@link entityFromDescriptor} 互转，往返**逐字相等**。
 *
 * 为什么折叠有独立价值（低代码的直接需求）：
 *
 * 1. **能存进数据库再读回来**。`runtime_resource.definition` 是一列 JSON，实体模型
 *    要能被低代码编辑器改完之后落进去。展开形态能 JSON 往返，但编辑器的粒度是
 *    「这张表有没有『更新时间』这个能力」—— 它要的是 code，不是把那四列再摊开一遍。
 * 2. **能按差量比对**。两份 descriptor 用 `JSON.stringify` 比就是答案。
 * 3. **trait 的判定可逆**。见 {@link traitsOf}。
 */
export interface EntityDescriptor {
  /** 元数据名（也是 `db.modelNamed()` 用的那个名字）。 */
  readonly name: string
  readonly tableName: string
  /** 用到的能力，**按 code 记**（不是对象引用）—— 这样整份 descriptor 可以 JSON 往返。 */
  readonly traits: readonly TraitCode[]
  /** 自有列（不含 trait 列）。 */
  readonly columns: Readonly<Record<string, ColumnSpec>>
}

/**
 * 把一份展开过的实体**折叠**回 descriptor。
 *
 * `traits` 由 {@link traitsOf} 从列定义反推，不需要实体自己记住「当初用了哪些 trait」——
 * 少一份要维护的状态，也就少一处会漂移的地方。
 *
 * 反推的边界（说清楚免得被当成 bug）：判定条件是「trait 的每一列都在，且定义逐字相同」。
 * 于是**一列都不能少的 trait 才能被认出来**：一张只有 `create_time`、没有 `update_time`
 * 的表会反推出 `["createTime"]`，而不会反推成 `["createTime","updateTime"]` ——
 * 这正是「有些只需要创建时间」被如实表达的样子。
 *
 * 反推不出的列留在 `columns` 里。所以 `descriptorOf` ∘ `entityFromDescriptor` 是恒等
 * （有测试守着），而反过来只在「trait 列被手写拆开」时才不等价 —— 那种情况本来
 * 也不该用 trait。
 *
 * ## 运行期仍校验列形状
 *
 * 入参在类型上是 `EntityDefinition`，但这份函数也是「外部声明进本包」的唯一闸门
 * （低代码编辑器、`runtime_resource` 里那份 JSON、以及迁移期还没改完的调用点）。
 * 所以仍然逐键检查：多一个 `transformer` 之类的选项就抛错，而不是把它静默丢掉 ——
 * 丢掉的症状是「编辑器里那列看着在、落库时少一个转换」，而它不会在写这一段时暴露。
 */
export function descriptorOf(definition: EntityDefinition): EntityDescriptor {
  const traits = traitsOf(definition.columns)
  const traitProps = new Set(traits.flatMap((trait) => Object.keys(trait.columns)))
  const columns: Record<string, ColumnSpec> = {}

  for (const [prop, column] of Object.entries(definition.columns)) {
    if (traitProps.has(prop) || column === undefined) {
      continue
    }
    columns[prop] = toColumnSpec(prop, column)
  }

  return {
    name: definition.name,
    tableName: definition.tableName,
    traits: traits.map((trait) => trait.code),
    columns,
  }
}

/** descriptor → `EntityDefinition`。trait code 找不到时**抛错**：静默忽略等于少几列。 */
export function entityFromDescriptor(descriptor: EntityDescriptor): EntityDefinition {
  const byCode = new Map(allTraits().map((trait) => [trait.code, trait]))
  const traits = descriptor.traits.map((code) => {
    const found = byCode.get(code)
    if (found === undefined) {
      throw new Error(`entity-model: ${descriptor.name} 引用了未登记的 trait "${code}"`)
    }
    return found
  })
  return defineEntity(descriptor.name, descriptor.tableName, traits, descriptor.columns)
}

/**
 * `EntityColumn` → `ColumnSpec`。
 *
 * 刻意只认本域用得上的五个键：`transformer` / `select` / `insert` / `update` 这些
 * 在 descriptor 里**没有位置**，遇到了就说明有人绕过 `defineEntity` 手写了实体 ——
 * 那种列一旦进 descriptor 就会被静默丢属性，所以这里直接抛错，让它暴露在导入时。
 */
function toColumnSpec(prop: string, column: EntityColumn): ColumnSpec {
  const extra = Object.keys(column).filter((key) => !KNOWN_COLUMN_KEYS.has(key))
  if (extra.length > 0) {
    throw new Error(`entity-model: 列 ${prop} 带了 descriptor 无法表达的选项 ${extra.join("/")}`)
  }
  const type: unknown = column.type
  if (typeof type !== "string" || !KNOWN_COLUMN_TYPES.has(type)) {
    throw new Error(`entity-model: 列 ${prop} 的类型 ${String(type)} 不是本域的可序列化类型`)
  }
  return {
    type: type as ColumnType,
    name: typeof column.name === "string" ? column.name : columnNameOf(prop),
    ...(column.primary === true ? { primary: true } : {}),
    ...(column.nullable === true ? { nullable: true } : {}),
    ...(column.default === undefined ? {} : { default: column.default }),
    ...(column.readAs === undefined ? {} : { readAs: column.readAs }),
  }
}

const KNOWN_COLUMN_KEYS: ReadonlySet<string> = new Set([
  "type",
  "name",
  "primary",
  "nullable",
  "default",
  "readAs",
])

const KNOWN_COLUMN_TYPES: ReadonlySet<string> = new Set([
  "bigint",
  "varchar",
  "integer",
  "boolean",
  "simple-json",
  "double precision",
])
