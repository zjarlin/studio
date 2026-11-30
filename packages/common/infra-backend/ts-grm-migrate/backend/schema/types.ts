/**
 * 类型可表达性 —— 「模型能忠实表达哪些列类型」。
 *
 * ## 为什么需要这一层
 *
 * ts-grm 的模型侧类型只有 5 个标量（本仓实测：`varchar` 367 / `bigint` 191 /
 * `integer` 69 / `boolean` 16 / `double precision` 9），而库里真实存在的类型有
 * `timestamp(±tz)` / `jsonb` / `uuid` / `date` / `numeric(p,s)` / `bytea` / `time` /
 * `smallint` / `character varying(n)` 十几种。
 *
 * 于是「模型说 `varchar`、库里是 `timestamp`」有两种完全不同的含义：
 *
 * 1. **模型把类型压扁了**（`create_time` 声明成 `varchar`，写侧统一传
 *    `yyyy-MM-dd HH:mm:ss` 文本）—— 这是本仓**有意**的设计，见
 *    `entity-model/traits.ts` 的 `CREATE_TIME` 注释。此时把列改成 `timestamp`
 *    是**错的**：写侧还在传字符串，读侧按 text 取。
 * 2. **模型真的想改类型**（原本 `integer`，业务涨到 `bigint`）。
 *
 * 上游分不出这两者，一律生成 `alter column ... type ...`。本仓必须分：
 * **目标类型比现状「更宽/更中性」时不 alter** —— 那只是模型表达不了，不是模型要改。
 *
 * ## 判据：单调的「表达力」序
 *
 * 把类型按「能无损装下另一种类型的值吗」排一个偏序：
 *
 * | 现状（库里） | 模型声明 | 结论 |
 * | --- | --- | --- |
 * | `text` / `varchar(n)` | `varchar` | 一致（模型只有 varchar，长度不表达） |
 * | `timestamp` / `date` / `uuid` / `jsonb` | `varchar` | **模型压扁** → 不动 |
 * | `bigint` | `integer` | 模型更窄 → 报冲突（这是真的要改，且可能丢数据） |
 * | `integer` | `bigint` | 模型更宽 → alter（安全扩宽） |
 * | `smallint` | `integer` | **存储放粗，不是收窄** → 不动（见下） |
 *
 * ## `smallint` 为什么不算「模型更宽」
 *
 * 模型侧**没有 `smallint` 这个词**（`ColumnType` 只有六个词）。所以「库是 `smallint`、
 * 模型声明 `integer`」两种可能都有：
 *
 * 1. 模型真的想扩宽到 `integer`；
 * 2. 模型只是「声明了一个整数」，而 `smallint` 是历史迁移链为了省 2 字节选的。
 *
 * 情形 2 在本仓是常态（`system_notice_scope.deleted` 是 `smallint DEFAULT 0`，
 * 而 `LOGICAL_DELETED` trait 声明的是 `integer`）。把它判成 `widen` 会产出
 * `alter column deleted type integer` —— 一次全表重写，换来的只有「元数据里看着一致」，
 * 而值域一点没变（`smallint` 的 ±32767 全在 `integer` 里）。
 *
 * 判据是**值域**而不是**字节宽度**：`smallint ⊂ integer ⊂ bigint` 全是包含关系，
 * 所以这三个方向都是「安全但无必要」。模型一侧永远无法表达「我要更窄」，
 * 所以「库更窄」也不构成要改的理由。真正该 alter 的收窄是 `bigint → integer`
 * （值域真的可能溢出），那一条仍然报 `conflict`。
 *
 * 反过来说：如果哪天模型加了 `smallint` 词，这条规则必须重看 —— 那时「库是 int、
 * 模型要 smallint」就成了模型表达得出的真实要求。
 *
 * 判据只回答「该不该 alter」，不回答「alter 成什么」—— 后者仍由 DDL 层决定。
 */

/** 模型侧能声明的标量类型（与 `entity-model` 的 `ColumnType` 对齐）。 */
export type ModelScalarType =
  | 'bigint'
  | 'integer'
  | 'varchar'
  | 'boolean'
  | 'double precision'
  | 'simple-json'

/**
 * 类型比较的三种结论。
 *
 * - `same`：等价，不产生变更；
 * - `widen`：模型比现状更宽（安全扩宽），应当 alter；
 * - `model-collapsed`：模型把现状压扁了（表达不了），**不 alter**；
 * - `conflict`：模型比现状更窄或语义不相容，alter 可能丢数据 —— 交给破坏性判定。
 */
export type TypeVerdict = 'same' | 'widen' | 'model-collapsed' | 'conflict'

/** 把方言类型字符串归一到一个「族」，去掉长度/精度参数后比较。 */
export function typeFamily(raw: string): string {
  const lower = raw.trim().toLowerCase()
  const base = lower.replace(/\(.*\)$/, '').replace(/\s+/g, ' ')
  switch (base) {
    case 'character varying':
    case 'varchar':
    case 'character':
    case 'char':
    case 'text':
    case 'citext':
      return 'text'
    case 'timestamp with time zone':
    case 'timestamptz':
      return 'timestamp'
    case 'timestamp without time zone':
    case 'timestamp':
      return 'timestamp'
    case 'timetz':
    case 'time with time zone':
    case 'time without time zone':
      return 'time'
    case 'int8':
    case 'bigint':
      return 'bigint'
    case 'int4':
    case 'integer':
    case 'int':
      return 'integer'
    case 'int2':
    case 'smallint':
      return 'smallint'
    case 'bool':
    case 'boolean':
      return 'boolean'
    case 'float8':
    case 'double precision':
      return 'double'
    case 'float4':
    case 'real':
      return 'real'
    case 'numeric':
    case 'decimal':
      return 'numeric'
    case 'json':
    case 'jsonb':
      return 'json'
    case 'uuid':
      return 'uuid'
    case 'bytea':
      return 'binary'
    case 'date':
      return 'date'
    default:
      return base
  }
}

/**
 * 模型的标量类型 → 它所属的族。
 *
 * `simple-json` 在本仓也是**文本列**（`data_scope_dept_ids` 由写侧自己
 * `JSON.stringify`），所以归到 `text` 而不是 `json` —— 归错会让「库里是
 * `jsonb`、模型是 `simple-json`」被判成一致，从而漏掉真实的类型差异。
 */
export function modelFamily(type: ModelScalarType): string {
  switch (type) {
    case 'varchar':
    case 'simple-json':
      return 'text'
    case 'bigint':
      return 'bigint'
    case 'integer':
      return 'integer'
    case 'boolean':
      return 'boolean'
    case 'double precision':
      return 'double'
  }
}

/** 数值族的宽度序：只为「谁更宽」这一件事服务。 */
const INTEGER_RANK: Readonly<Record<string, number>> = {
  smallint: 0,
  integer: 1,
  bigint: 2,
  numeric: 3,
}

/**
 * 判定「现状类型 → 模型类型」该不该 alter。
 *
 * 注意参数顺序：`actual` 是**库里现在的**，`desired` 是**模型声明的**。
 * 反过来会让「模型压扁」被读成「库更宽」，结论正好相反。
 */
export function compareTypes(actual: string, desired: string): TypeVerdict {
  const from = typeFamily(actual)
  const to = typeFamily(desired)
  if (from === to) return 'same'

  // 模型侧只有 text 一种字符串类型：任何「库是文本类、模型是 text」都一致（已在上面判过）。
  // 反过来「库是 timestamp / uuid / json / date / binary，模型是 text」= 模型压扁。
  if (to === 'text') {
    // 库里的整数/布尔被声明成 varchar 也是压扁（写侧传字符串），但那是另一类问题：
    // 模型确实把它当文本存，值域相同（`123` ↔ `'123'`），所以同样不动。
    return 'model-collapsed'
  }

  // 模型声明了数值类型：只有「库也是数值」时才谈宽窄。
  if (to in INTEGER_RANK) {
    if (from in INTEGER_RANK) {
      // `smallint → integer` 是「存储放粗」：模型没有 smallint 这个词（见文件头的表），
      // 所以目标态说 `integer` 只表示「这是一个整数」，不表示「我要把 smallint 改掉」。
      // 值域上是包含关系，alter 只会换来一次全表重写。
      if (from === 'smallint' && to === 'integer') return 'model-collapsed'
      return INTEGER_RANK[to]! > INTEGER_RANK[from]! ? 'widen' : 'conflict'
    }
    // 库里是 text/json/uuid…，模型声明成整数：这是真的收窄，可能丢数据。
    return 'conflict'
  }

  // 其余（boolean / double / ...）：库不同族就是冲突，让破坏性判定兜住。
  return 'conflict'
}
