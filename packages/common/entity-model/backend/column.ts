import type {
  EntityManager,
  EntityMetadata,
  EntityTarget,
  ObjectLiteral,
  SelectQueryBuilder,
} from "typeorm"

/**
 * 编号列的方言安全投影。
 *
 * **为什么不能直接用 `find()` / `select("x.id")`**：`platform-db` 的两种方言在
 * **驱动层**就把大整数不同的处理掉了，而且两种都是错的（对 19 位雪花编号而言）：
 *
 * | 方言 | `bigint` 列的驱动返回值 | 结果 |
 * | --- | --- | --- |
 * | sql.js | JS `number`（`sql.js` 自己 parse 成 double） | `2080523674778288146` → `...288000`，**最后一毫秒的可逆性丢了** |
 * | PostgreSQL | `string`（`pg` 为防精度损失默认按文本给 `int8`） | 精确，但形状与 sql.js 不同 |
 *
 * 两种方言上**都验证过**的事实（2026-11-24，`platform-db` 0.3.31 + sql.js 1.16 + pg 15.19）：
 * 一旦值离开 SQL 进入驱动，sql.js 侧已经是有损的 number，`transformer` 只能把
 * 已经舍入的数字转成字符串 —— **在 JS 里补救不回来**。所以在 SQL 侧 `CAST(… AS TEXT)`，
 * 让两种方言在**同一条路径**上交出精确原文，是唯一被实测证明可行的手法。
 *
 * 已实测：`CAST(别名.属性名 AS TEXT)` 在**两种方言上**都会被 TypeORM 的
 * `replacePropertyNames` 翻译成真实列名（`CAST("d"."leafValue" AS TEXT)` →
 * `CAST("d"."leaf_value" AS TEXT)`），所以调用方用**属性名**、不用记列名。
 *
 * 不要把它退回成 `select("d.id")` 的「简化」：那在 182 真库上会让
 * `get?id=2080523674778288146` 查不回同一行，而单测（夹具都用小整数）全绿。
 */
export function castText(alias: string, propertyName: string): string {
  return `CAST(${alias}.${propertyName} AS TEXT)`
}

/**
 * 把一批属性名加成 `CAST(… AS TEXT) AS <属性名>` 投影。
 *
 * 别名的默认值**逐字等于属性名**：读出来是 `getRawOne()` 的扁平对象，键名要与
 * 协议里的驼峰对齐，否则调用方要为每个字段再写一遍映射（那种映射表是「加一列忘一处」的来源）。
 *
 * `aliasName` 显式给值时用于「同一个属性要在一条 SQL 里出现两次」的场景
 * （例如自连接时父子两张表各取一次 `id`）—— 不给时两类键会互相覆盖。
 */
export function selectCastText<Entity extends ObjectLiteral>(
  qb: SelectQueryBuilder<Entity>,
  alias: string,
  propertyNames: readonly string[],
  aliasNames: Readonly<Record<string, string>> = {},
): SelectQueryBuilder<Entity> {
  let next = qb
  for (const propertyName of propertyNames) {
    next = next.addSelect(castText(alias, propertyName), aliasNames[propertyName] ?? propertyName)
  }
  return next
}

/**
 * 实体元数据里的「标识列」（主键 + 所有 `bigint` 列）。
 *
 * 为什么按**列类型**而不是按「叫 id 的都算」：`system_dept.leader_user_id`
 * 是 `bigint` 外键、`system_menu.parent_id` 也是，它们与主键一样会越过 2^53；
 * 而 `sort` / `status` 是 `integer`，走 CAST 只会让前端拿到字符串再做一次
 * `Number()` —— 那是把「精确」换成「多余的一跳」。
 */
export function identifierProperties(metadata: EntityMetadata): string[] {
  return metadata.columns
    .filter((column) => column.isPrimary || column.type === "bigint")
    .map((column) => column.propertyName)
}

/**
 * 按实体自动取「所有 bigint / 主键列」的 `CAST` 投影集合。
 *
 * 与 {@link selectCastText} 的分工：这个函数从元数据**推导**要 CAST 哪些列，
 * 适合「整行读回但要保证编号精确」；后者接收显式清单，适合「只读几列」的窄投影。
 * 推导版不会漏列，但也无法排除「这次不需要的 bigint 列」—— 两者都留着。
 */
export function castIdentifiers<Entity extends ObjectLiteral>(
  qb: SelectQueryBuilder<Entity>,
  alias: string,
  metadata: EntityMetadata,
  aliasNames: Readonly<Record<string, string>> = {},
): SelectQueryBuilder<Entity> {
  return selectCastText(qb, alias, identifierProperties(metadata), aliasNames)
}

/**
 * 取实体元数据。
 *
 * 走 `EntityManager.connection.getMetadata()`：`getMetadata` 在 `DataSource` 上，
 * 不在 `EntityManager` 上（`EntityManager` 只转出 `connection`）。不用
 * `QueryBuilder.connection` 是因为那个字段在类型上是 `protected`
 * （运行时可用、编译期过不去）。
 *
 * 也不去读 `qb.expressionMap.mainAlias.metadata`：`mainAlias` 是可选的，
 * 每次都要非空断言 —— 那些断言写多了就没人看了，出问题时会静默拿到 `undefined`。
 */
export function metadataOf<Entity extends ObjectLiteral>(
  manager: EntityManager,
  entity: EntityTarget<Entity>,
): EntityMetadata {
  return manager.connection.getMetadata(entity)
}
