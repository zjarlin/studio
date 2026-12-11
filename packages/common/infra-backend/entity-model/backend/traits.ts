/**
 * 列能力（trait）：`BaseEntity` 那套 `@MappedSuperclass` 在 TS 侧的等价物。
 *
 * 为什么不是「一个基类 + 继承」：TypeScript 的接口继承只继承**类型**，不继承**列**。
 * `interface SystemDept extends BaseEntity {}` 编译期合法，运行时 `columns` 里一个
 * 审计列都没有 —— 于是每一次「继承一下就好了」都是一次静默缺陷。这里改成
 * **值组合**：trait 是一份列的声明片段，`defineEntity()` 把它展开进最终的
 * `EntityDefinition.columns`。展开发生在导入时，漏不掉。
 *
 * 为什么 trait 必须是纯数据（不能有函数）：低代码侧要把实体模型存进
 * `runtime_resource.definition`、在另一个进程里读回来重建。函数在那里就是
 * `undefined`。所以 {@link ColumnSpec} 的类型里**放不下** `() => string`
 * （TypeORM 原生的 `default` 允许函数），这不是纪律问题 —— 是类型不允许。
 *
 * 为什么只有这几个 trait，而不是把 Kotlin 的 `BaseNamed` / `BaseStatus` /
 * `BaseSort` / `BaseRemark` 也搬过来：**只有列定义逐字相同的才配成 trait**。
 * `SystemMenu.name` 是 `NOT NULL`，`SystemDept.name` 是可空，两者放进同一个
 * "name 能力" 只会把差异藏进参数里，最后没人知道哪张表允许空名。共享的前提是
 * 定义完全一致，否则共享就是掩盖。
 */

/**
 * 本域用到的列类型。**字符串字面量**，不是构造函数（`Number` 之类不可 JSON 化）。
 *
 * `double precision` 而不是 `float`：`float` 在 TypeORM 里是「按方言猜一个浮点」
 * （SQLite 侧落成 `float`，PostgreSQL 侧落成 `double precision` 的同义词），
 * 而我们声明列类型只为建元数据、不生成 DDL，猜出来的名字会与真表的
 * `DOUBLE PRECISION`（`iot_scada_variable_latest.alarm_limit`）对不上，
 * 于是「元数据类型 = 真表类型」这条可核对性就没了。实测（2026-11-25，
 * typeorm 0.3.31 + sqljs）：元数据里 `float` 存成 `"float"`、`double precision`
 * 存成 `"double precision"`，两者都能建 schema 成功。
 */
export type ColumnType =
  | "bigint"
  | "varchar"
  | "integer"
  | "boolean"
  | "simple-json"
  | "double precision"

/** 列默认值：只能是字面量。写成 `() => "0"` 在这里编译不过。 */
export type ColumnDefault = string | number | boolean

/**
 * 一列的声明。
 *
 * 字段全是可选的，是因为**默认值有语义**而不只是省字：
 * `nullable` 省略 = `NOT NULL`（与 TypeORM 一致），`name` 省略 = 由属性名推导蛇形。
 */
export interface ColumnSpec {
  readonly type: ColumnType
  /** 列名。只在**蛇形推导推错**时写，例如 `key` → `config_key`。 */
  readonly name?: string
  readonly nullable?: boolean
  readonly primary?: boolean
  readonly default?: ColumnDefault
  /**
   * 读侧把这一列**当文本取**（投影成 `cast(<列> as text)`），而不是让驱动先解析。
   *
   * 与 `tgm-ext` 的 `DescriptorColumn.readAs` 是同一件事、同一份判据。需要它是因为
   * `type` 只能描述「绑定到什么」，描述不了「物理列上有几位小数」：
   * `pg` 把 `timestamptz` 解析成 JS `Date` 时**只有毫秒精度**，而库里的值可能有
   * 微秒（`…:00.123456`）。那是信息丢失，任何后置补零都补不回来。
   *
   * 声明成 `varchar` 而物理列是 `timestamp` 的那些列（本仓的低代码时间列、
   * 装配运行时的 `sampled_at` / `source_time` / `received_at` …）是它的使用者。
   */
  readonly readAs?: "text"
}

/** trait 的稳定标识。会落进 JSON（低代码编辑器靠它判断「这列能不能关」），改名等于改协议。 */
export type TraitCode =
  | "id"
  | "createTime"
  | "updateTime"
  | "auditStaff"
  | "tenant"
  | "logicalDeleted"

/**
 * 一项列能力。
 *
 * `readFilter` 是**行为**，跟着列一起声明：`deleted` 这个列存在，就意味着
 * 读侧必须补 `deleted <> 1`（Jimmer 的 `@LogicalDeleted("1")` 是自动加的，
 * 本仓的读侧全是裸 SQL，没人替你加）。把过滤谓词和列绑在同一个 trait 上，
 * 展开某一列的同时就把它的义务一起带走 —— 分开写就一定会有人只加了列。
 */
export interface ColumnTrait {
  readonly code: TraitCode
  /** 中文语义，用于低代码编辑器与报错文案。 */
  readonly label: string
  readonly columns: Readonly<Record<string, ColumnSpec>>
  /** 读侧必须自带的过滤谓词。没有就是没有 —— 不要返回空串（`WHERE ` 是语法错）。 */
  readonly readFilter?: string
}

/**
 * trait 的登记表。
 *
 * 为什么用「工厂自动登记」而不是一张手写的 `ALL_TRAITS` 数组：手写清单与 trait 定义
 * 是两份真相，加了一项忘了登记**不会报错**，只会在 {@link allTraits} 的结果里悄悄
 * 少一项 —— 于是低代码编辑器「关不掉某一列」这种缺陷要在几个月后才被发现。
 * 这里登记发生在定义那一行，漏不掉。
 */
const REGISTRY: ColumnTrait[] = []

function trait(
  code: TraitCode,
  label: string,
  columns: Readonly<Record<string, ColumnSpec>>,
  readFilter?: string,
): ColumnTrait {
  const defined: ColumnTrait = {
    code,
    label,
    columns,
    ...(readFilter === undefined ? {} : { readFilter }),
  }
  REGISTRY.push(defined)
  return defined
}

/**
 * 全部已定义的 trait。
 *
 * 返回的是模块级数组本体（不是副本）：调用方只读，复制一份只会在热路径上多分配。
 * 顺序 = 定义顺序 = 本文件从上到下的阅读顺序。
 */
export function allTraits(): readonly ColumnTrait[] {
  return REGISTRY
}

/**
 * 雪花主键。
 *
 * 只给 `bigint` 主键用。`system_area.id` 是 32 位 `integer`、`runtime_resource.code`
 * 是 `varchar`、四张关联表是复合主键 —— 它们**不能**套这个 trait，套了就会在
 * PostgreSQL 上把超范围的值变成 500（`current_area_id` 的注释里有同样的坑）。
 */
export const SNOWFLAKE_ID = trait("id", "雪花主键", {
  id: { type: "bigint", primary: true },
})

/** 创建时间。`varchar` 而不是 `timestamp`：写侧统一传 `yyyy-MM-dd HH:mm:ss` 文本。 */
export const CREATE_TIME = trait("createTime", "创建时间", {
  createTime: { type: "varchar" },
})

/** 更新时间。可空：行刚创建时还没被更新过。 */
export const UPDATE_TIME = trait("updateTime", "更新时间", {
  updateTime: { type: "varchar", nullable: true },
})

/**
 * 创建人 / 更新人编号。
 *
 * 是 `bigint` 而不是关联：本仓不声明 TypeORM `relations`（读侧全是手写投影），
 * 声明成 `many-to-one` 换不来任何加载能力，只会多一份要维护的 `inverseSide`。
 */
export const AUDIT_STAFF = trait("auditStaff", "操作人", {
  updater: { type: "bigint", nullable: true },
  creator: { type: "bigint", nullable: true },
})

/** 租户隔离。可空：`infra_config` 这类全局表没有租户。 */
export const TENANT = trait("tenant", "租户隔离", {
  tenantId: { type: "bigint", nullable: true },
})

/**
 * 数值逻辑删除（Kotlin `@LogicalDeleted("1")` + `@Default("0")`）。
 *
 * `readFilter` 是本 trait 的另一半：**每一处读都要显式带上它**。
 * 别指望 ORM —— `repository.find()` 不会替你加，本仓的读侧更是裸 SQL。
 */
export const LOGICAL_DELETED = trait(
  "logicalDeleted",
  "逻辑删除",
  { deleted: { type: "integer", default: 0 } },
  "deleted <> 1",
)

/**
 * `BaseEntity` = 主键 + 两个时间戳；`BaseAudit` = 再由 `BaseAuditIds` 补操作人。
 *
 * 两个常量只是**排列好的 trait 序列**，本身也是纯数据 —— 想只要创建时间就
 * 直接 `[SNOWFLAKE_ID, CREATE_TIME]`，不必为了少一列去改基类。
 */
export const BASE_ENTITY: readonly ColumnTrait[] = [SNOWFLAKE_ID, CREATE_TIME, UPDATE_TIME]
export const BASE_AUDIT: readonly ColumnTrait[] = [...BASE_ENTITY, AUDIT_STAFF]
