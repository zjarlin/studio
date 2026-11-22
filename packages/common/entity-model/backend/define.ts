import { EntitySchema, type EntitySchemaColumnOptions } from "typeorm"

import {
  allTraits,
  type ColumnDefault,
  type ColumnSpec,
  type ColumnTrait,
  type ColumnType,
  type TraitCode,
} from "./traits.ts"

/**
 * `EntitySchema.options.columns` 的形状。
 *
 * 值必须容忍 `undefined`：TypeORM 把 `columns` 声明成 mapped type
 * `{ [P in keyof T]?: EntitySchemaColumnOptions }`，于是**每个键都是可选的**，
 * `Object.entries()` 拿到的值在类型上就带 `| undefined`。调用方逐个过滤掉，
 * 不要用 `!` 断言 —— 那会让「某列是 undefined」变成运行时才发现的崩溃。
 */
type EntityColumns = Readonly<Record<string, EntitySchemaColumnOptions | undefined>>

/**
 * `BaseEntity` 的可组合替身：把「trait 序列 + 自有列」展开成一份 `EntitySchema`。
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
 * 列序会进 TypeORM 元数据（`meta.columns` 的顺序 = 默认 SELECT 的顺序）。这条**不影响
 * 任何行为**：本包的第一条纪律就是读侧不走默认投影（`find()` 在 sql.js 上会把 `bigint`
 * 交成有损 double），各功能包也都是显式列清单。但它确实与「旧代码把 `tenantId` 写在
 * 业务列中间」不同：三张带租户的表里 `tenantId` 从中间挪到了 trait 块末尾。
 * 这里刻意不做「保持原位」的兼容处理 —— 那要靠把某个 trait 拆成两半，代价远大于收益，
 * 而且会让「能力」这个概念重新散回列里。
 */
export function defineEntity(
  name: string,
  tableName: string,
  traits: readonly ColumnTrait[],
  columns: Readonly<Record<string, ColumnSpec>>,
): EntitySchema {
  const expanded: Record<string, EntitySchemaColumnOptions> = {}

  for (const trait of traits) {
    for (const [prop, spec] of Object.entries(trait.columns)) {
      // 两个 trait 撞同一列：必有一份定义被静默覆盖，且覆盖结果取决于 trait 顺序 ——
      // 这种「顺序决定正确性」的缺陷不会报错，只会在某张表上把 `nullable` 丢掉。
      if (prop in expanded) {
        throw new Error(`entity-model: ${name} 的列 ${prop} 被多个 trait 声明，先到的那份会静默失效`)
      }
      expanded[prop] = toColumnOptions(prop, spec)
    }
  }

  for (const [prop, spec] of Object.entries(columns)) {
    // 自有列与 trait 撞名同理：调用方以为「我覆盖一下」，实际是两份定义二选一。
    // 真要不同的定义，就说明它不该用那个 trait。
    if (prop in expanded) {
      throw new Error(`entity-model: ${name} 的自有列 ${prop} 与 trait 列重名，会让其中一份定义静默失效`)
    }
    expanded[prop] = toColumnOptions(prop, spec)
  }

  return new EntitySchema({ name, tableName, columns: expanded })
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
export function traitsOf(columns: EntityColumns): ColumnTrait[] {
  return allTraits().filter((trait) => Object.entries(trait.columns).every(([prop, spec]) => {
    const actual = columns[prop]
    return actual !== undefined && sameColumn(actual, toColumnOptions(prop, spec))
  }))
}

/**
 * 属性名 → 列名。
 *
 * 只有驼峰转蛇形这一条规则，因为**实测这套规则对本域 147 列里的 146 列成立**：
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

function toColumnOptions(prop: string, spec: ColumnSpec): EntitySchemaColumnOptions {
  return {
    type: spec.type,
    // 列名永远显式写出来：TypeORM 的默认是 `namingStrategy.columnName(prop)`，
    // 而那条命名策略可以被数据源选项整体换掉 —— 换掉之后所有默认列名一起变。
    // 显式写死在本层，让「列名」只由这里的规则决定。
    name: spec.name ?? columnNameOf(prop),
    ...(spec.primary === true ? { primary: true } : {}),
    ...(spec.nullable === true ? { nullable: true } : {}),
    ...(spec.default === undefined ? {} : { default: spec.default }),
  }
}

function sameColumn(
  left: EntitySchemaColumnOptions,
  right: EntitySchemaColumnOptions,
): boolean {
  return left.type === right.type
    && left.name === right.name
    && left.primary === right.primary
    && left.nullable === right.nullable
    && left.default === right.default
}

/**
 * 一份实体的**纯数据**形态。
 *
 * 与 `EntitySchema` 的关系是「真相 ↔ 投影」：`EntitySchema` 是喂给 TypeORM 的运行时
 * 对象，`EntityDescriptor` 是本仓自己认得的可序列化声明。两者可以互转
 * （{@link descriptorOf} / {@link entityFromDescriptor}），并且往返是**逐字相等**的。
 *
 * 为什么值得多这一层（低代码的直接需求）：
 *
 * 1. **能存进数据库再读回来**。`runtime_resource.definition` 是一列 JSON，实体模型
 *    要能被低代码编辑器改完之后落进去；`EntitySchema` 里塞得下函数（`default` /
 *    `transformer` / `namingStrategy`），JSON 里塞不下 —— 存进去再读出来就少了一半。
 *    descriptor 的类型里没有函数位（`ColumnSpec.default` 只允许字面量），这是**类型保证**
 *    而不是纪律。
 * 2. **能按差量比对**。两份 descriptor 用 `JSON.stringify` 比就是答案；比两份
 *    `EntitySchema` 得先剥掉 TypeORM 自己加的 `@instanceof`、`columns[].length`、
 *    `options.target` 等不可序列化字段。
 * 3. **不泄漏 TypeORM**。前端要渲染「这张表有哪些列、哪列是审计列」时，拿 descriptor
 *    就够；把 `EntitySchema` 交给浏览器会把 `typeorm` 的 `fs` / `net` 拖进产物
 *    （`platform-db/shared/index.ts` 的入口注释里有同样的红线）。
 */
export interface EntityDescriptor {
  /** 元数据名（`getRepository("SystemDept")` 用的那个）。 */
  readonly name: string
  readonly tableName: string
  /** 用到的能力，**按 code 记**（不是对象引用）—— 这样整份 descriptor 可以 JSON 往返。 */
  readonly traits: readonly TraitCode[]
  /** 自有列（不含 trait 列）。 */
  readonly columns: Readonly<Record<string, ColumnSpec>>
}

/**
 * 把 `EntitySchema` 还原成 descriptor。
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
 */
export function descriptorOf(schema: EntitySchema): EntityDescriptor {
  const traits = traitsOf(schema.options.columns)
  const traitProps = new Set(traits.flatMap((trait) => Object.keys(trait.columns)))
  const columns: Record<string, ColumnSpec> = {}

  for (const [prop, options] of Object.entries(schema.options.columns)) {
    if (traitProps.has(prop) || options === undefined) {
      continue
    }
    columns[prop] = toColumnSpec(prop, options)
  }

  return {
    name: schema.options.name,
    tableName: schema.options.tableName ?? schema.options.name,
    traits: traits.map((trait) => trait.code),
    columns,
  }
}

/** descriptor → `EntitySchema`。trait code 找不到时**抛错**：静默忽略等于少几列。 */
export function entityFromDescriptor(descriptor: EntityDescriptor): EntitySchema {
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
 * `EntitySchemaColumnOptions` → `ColumnSpec`。
 *
 * 刻意只认本域用得上的五个键：`transformer` / `select` / `insert` / `update` 这些
 * 在 descriptor 里**没有位置**，遇到了就说明有人绕过 `defineEntity` 手写了实体 ——
 * 那种列一旦进 descriptor 就会被静默丢属性，所以这里直接抛错，让它暴露在导入时。
 */
function toColumnSpec(prop: string, options: EntitySchemaColumnOptions): ColumnSpec {
  const extra = Object.keys(options).filter((key) => !KNOWN_COLUMN_KEYS.has(key))
  if (extra.length > 0) {
    throw new Error(`entity-model: 列 ${prop} 带了 descriptor 无法表达的选项 ${extra.join("/")}`)
  }
  const type = options.type
  if (typeof type !== "string" || !KNOWN_COLUMN_TYPES.has(type)) {
    throw new Error(`entity-model: 列 ${prop} 的类型 ${String(type)} 不是本域的可序列化类型`)
  }
  const defaulted = options.default
  return {
    type: type as ColumnType,
    name: typeof options.name === "string" ? options.name : columnNameOf(prop),
    ...(options.primary === true ? { primary: true } : {}),
    ...(options.nullable === true ? { nullable: true } : {}),
    ...(defaulted === undefined
      ? {}
      : { default: defaulted as ColumnDefault }),
  }
}

const KNOWN_COLUMN_KEYS: ReadonlySet<string> = new Set([
  "type",
  "name",
  "primary",
  "nullable",
  "default",
])

const KNOWN_COLUMN_TYPES: ReadonlySet<string> = new Set([
  "bigint",
  "varchar",
  "integer",
  "boolean",
  "simple-json",
  "double precision",
])
