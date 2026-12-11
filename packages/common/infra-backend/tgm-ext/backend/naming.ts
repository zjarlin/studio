import type { spi } from '@ts-grm/core'

/**
 * 本仓的表名 / 列名策略：**全小写 snake_case**。
 *
 * 与 `system_post` / `create_time` / `leader_user_id` 这批既有列逐字对齐，
 * 因此实体属性写驼峰（`createTime`）、库里的列仍是下划线 —— 两边都不必迁就对方。
 *
 * ## 为什么类型取自 `spi` 而不是包根
 *
 * `@ts-grm/core@0.0.13` 的 `DatabaseNamingStrategy` / `EntityProp` / `DatabaseKeywordStrategy`
 * 只在 `spi` 命名空间里导出（包根 3567 行的 `export {}` 里没有它们）。从包根
 * `import type { DatabaseNamingStrategy }` 会得到 **TS2459「declares locally, but is not
 * exported」** —— 报错点是命名策略这一行，而不是用到它的地方，容易误判成 ts-grm 没有这个概念。
 *
 * ## 为什么是**普通对象**而不是 ts-grm 自带的 `DefaultDatabaseNamingStrategy`
 *
 * `newSqlClient()` 用 `merge(options, defaults)` 合并选项，而 `merge` 的判据是
 * 「构造器是否在 `CLASSES` 白名单里」（只有 `FilterManager` / `EntityManager`）。
 * 类实例不在白名单 → 被当作普通对象**逐键复制**，原型上的方法全部丢失。
 * 实测症状：
 *
 * ```
 * TypeError: strategy.namingStrategy.tableName is not a function
 * ```
 *
 * 即传入 `new DefaultDatabaseNamingStrategy(true)` 后 `client.strategy.namingStrategy`
 * 只剩自有字段 `{ lower: true }`。改成自有属性的对象字面量就绕开了这条合并规则。
 *
 * **不要「简化」成 `new DefaultDatabaseNamingStrategy(true)`** —— 那会在真库上炸，
 * 而且炸点在 `toTableName()` 里，看起来像是 ts-grm 的 bug。
 */
export const lowerSnakeCaseNaming: spi.DatabaseNamingStrategy = {
  tableName: (entity) => snakeCase(entity.name),
  sequenceName: (entity) => `${snakeCase(entity.name)}_id_seq`,
  columnName: (prop) => snakeCase(prop.name),
  middleTableName: (prop) => `${snakeCase(prop.declaringEntity.name)}_${snakeCase(targetOf(prop).name)}_mapping`,
  middleTableThisRefColumnName: (prop) =>
    `${snakeCase(prop.declaringEntity.name)}_${snakeCase(thisKeyOf(prop).name)}`,
  middleTableTargetRefColumnName: (prop) =>
    `${snakeCase(targetOf(prop).name)}_${snakeCase(targetKeyOf(prop).name)}`,
}

/**
 * 中间表三兄弟只在 **m2m** 属性上被调到；其余属性上 ts-grm 从不问这三项。
 *
 * 类型上 `targetEntity` / `thisKeyProp` / `targetKeyProp` 都是可选的
 * （`EntityProp.targetEntity(): Entity | undefined`），所以直接 `prop.targetEntity.name`
 * 编译不过（实测 TS18048「possibly undefined」四条）。这里不写 `!`：
 * 断言会让「m2m 定义漏了 targetKey」这类建模错误变成运行期的
 * `Cannot read properties of undefined`，堆栈落在命名策略里，看着像 ts-grm 的问题。
 * 显式抛错把「哪个属性、缺哪一项」写进文案，建模错误立刻定位。
 */
function targetOf(prop: spi.EntityProp): spi.Entity {
  const target = prop.targetEntity
  if (target === undefined) {
    throw new Error(
      `tgm-ext: 属性 ${prop.declaringEntity.name}.${prop.name} 没有 targetEntity，`
      + '只有 m2m 属性才会被问到中间表名',
    )
  }
  return target
}

function thisKeyOf(prop: spi.EntityProp): spi.EntityProp {
  const key = prop.thisKeyProp
  if (key === undefined) {
    throw new Error(
      `tgm-ext: 属性 ${prop.declaringEntity.name}.${prop.name} 没有 thisKeyProp，`
      + 'm2m 属性必须声明映射键',
    )
  }
  return key
}

function targetKeyOf(prop: spi.EntityProp): spi.EntityProp {
  const key = prop.targetKeyProp
  if (key === undefined) {
    throw new Error(
      `tgm-ext: 属性 ${prop.declaringEntity.name}.${prop.name} 没有 targetKeyProp，`
      + 'm2m 属性必须声明目标侧映射键',
    )
  }
  return key
}

/**
 * 驼峰 → 下划线小写。
 *
 * 与 ts-grm `toSnakeCase`（`/([a-z])([A-Z])/` 与 `/([A-Z]+)([A-Z][a-z])/` 两段替换）
 * 逐字一致：两处必须同源，否则「读侧用 A 策略、写侧用 B 策略」会得到两张不同的表名，
 * 而症状是「读得到、写不进去」。
 */
export function snakeCase(text: string): string {
  return text
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}

/**
 * 按模型登记的表名 / 列名覆盖。
 *
 * ## 为什么需要它
 *
 * 本仓有**一条**列名推不出来的例外：`SystemConfig.key → config_key`
 * （`key` 是 SQL 关键字，迁移里那一列就叫 `config_key`）。命名策略是**全局**的，
 * 它只收 `Entity` / `EntityProp`，没有「按表覆盖」的位置；而 `prop` 的构造器里
 * 也没有暴露列名（实测 `@ts-grm/core@0.0.13` 的 `prop` 只有 `str/text/bool/i32/…`
 * 这些工厂，`__PropData.columnName` 在内部被读、没有公开写入口）。
 *
 * 所以覆盖只能挂在**命名策略**这一层：同一份策略对象上挂一张 `模型名 → { 表名, 列名 }`
 * 的表，`tableName()` / `columnName()` 先查它。
 *
 * ## 为什么挂在策略对象上而不是另传一个参数
 *
 * `newSqlClient()` 与 `Entity.toTableName(strategy)` 都只认 `DatabaseStrategy`。
 * 多一个参数就要改这两处上游调用；挂在自己的策略对象上，读侧与写侧拿到的是
 * **同一个对象**，覆盖自然同源 —— 这与 `databaseStrategyOf()` 的初衷一致。
 *
 * ## 表名为什么也允许覆盖
 *
 * `system_users`（复数）与 `system_tenant_package` 这类名字推不出来：
 * 默认是 `snakeCase(entity.name)`，`SystemUser → system_user` 少一个 `s`。
 * 模型名与表名本来就不是同一条规则能表达的，所以两者都收。
 */
export interface NamingOverrides {
  /**
   * 模型名 → 表名。不给就用 `snakeCase(模型名)`。
   *
   * 显式带 `| undefined`：宿主可能开 `exactOptionalPropertyTypes`，那种模式下
   * 「值为 `undefined` 的可选字段」不能赋给 `readonly tables?: …` —— 而从 zod
   * 校验结果（`.optional()` 天然带 `undefined`）往这里传是常态。
   */
  readonly tables?: Readonly<Record<string, string>> | undefined
  /** `模型名` → （属性名 → 列名）。不给就用 `snakeCase(属性名)`。 */
  readonly columns?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined
}

/**
 * 带覆盖的命名策略。
 *
 * `EntityProp.declaringEntity` 给出「这个属性属于哪张表」，所以列名覆盖可以精确到表：
 * 两张表都有 `id` 时互不影响（`system_area.id` 与 `system_post.id` 同名列、同名规则，
 * 但一旦某张表要写 `config_key` 这种例外，就必须能只改它那一张）。
 *
 * 未登记的模型/属性回落到 {@link lowerSnakeCaseNaming}，不复制一份规则。
 */
export function namingWithOverrides(overrides: NamingOverrides): spi.DatabaseNamingStrategy {
  const { tables = {}, columns = {} } = overrides
  return {
    ...lowerSnakeCaseNaming,
    tableName: (entity) => tables[entity.name] ?? lowerSnakeCaseNaming.tableName(entity),
    columnName: (prop) => {
      const table = prop.declaringEntity.name
      return columns[table]?.[prop.name] ?? lowerSnakeCaseNaming.columnName(prop)
    },
  }
}

/**
 * 一份 `DatabaseStrategy`：小写 snake_case + 由**驱动**决定引号。
 *
 * 读侧与写侧都从这里取，所以「表名怎么来」只有一处。引号不能自备判定表：
 * 实测 108 个标识符里手写判定表与驱动差 40 个（`update` / `set` / `values` /
 * `delete` / `only` / `analyze` …），症状是读走引号、写不走引号，两种语句打同一张表的
 * 不同列名。驱动是 `DatabaseKeywordStrategy` 的实现方，问它才是唯一正确答案。
 */
export function databaseStrategyOf(
  keywordStrategy: spi.DatabaseKeywordStrategy,
  overrides?: NamingOverrides,
): spi.DatabaseStrategy {
  // 不传覆盖时**仍然返回同一个 `lowerSnakeCaseNaming` 对象**（而不是 `namingWithOverrides({})`）：
  // 那是两个行为等价但身份不同的值，而「两处必须同源」这条约束正是靠对象身份守住的。
  const namingStrategy = overrides === undefined ? lowerSnakeCaseNaming : namingWithOverrides(overrides)
  return { namingStrategy, keywordStrategy }
}
