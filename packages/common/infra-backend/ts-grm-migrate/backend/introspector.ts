/**
 * Introspector —— 从真实数据库读取当前 schema。
 *
 * 对应 prisma-engines 的 `introspection.rs` + `sql-schema-describer`。
 * 每个方言一个实现（本起点先做 Postgres）。
 *
 * 注意（外部输入路径，错误处理必须优雅，绝不 fail-fast）：
 * - introspection 读到的所有内容都是「外部输入」，解析失败要变成带方言与表名的可读错误；
 * - 类型字符串原样保留（"bigint"、"varchar(50)"），归一化是 DDL 层/适配层的事；
 * - 标识符大小写按数据库实际存储返回（PG 未加引号建的会是小写）。
 */
import type { Schema } from './schema/model.ts';
import type { SqlQueryable } from './sql.ts';
import type { TablePattern } from './table-filter.ts';

/** 最小查询能力（定义在 `src/sql.ts`，此处再导出以保持既有导入路径） */
export type { SqlQueryable };

/**
 * 单次 introspect 的附加选项 —— 移植自上游 `alpha.8` 的 `IntrospectionOptions`。
 *
 * ## 为什么排除项既能在构造器上给、又能在这里给
 *
 * 上游只有这一条路（`introspect({ excludeTables })`），因为它的 `Introspector`
 * 是个无状态单例，配置在调用点。本包多了构造器参数（`tables` / `prefixes` /
 * `structuralTables`），那是**范围下推**：范围外的表连列都不读。
 *
 * 两者语义不同，不能合并成一个字段：
 *
 * | 维度 | 谁定 | 下推与否 | 典型来源 |
 * | --- | --- | --- | --- |
 * | `tables` / `prefixes` | 构造器 | 是（`where` 里） | `plannerScope()` 的 `readScope` |
 * | `excludeTables` | 构造器 **或** 调用点 | 是（一次表名预查询） | 上游配置的 `excludeTables` |
 *
 * 调用点这一层保留是为了与上游对齐 —— 「接管一个存量库的子集」这件事在两边是
 * 同一个需求，不该因为本包多了一个构造器参数就让文档分叉成两套说法。
 */
export interface IntrospectionOptions {
  /**
   * 这些表**不归迁移管**：不进结果、不读列、不生成任何 DDL。
   *
   * 与构造器的 `tables` 是**补集**关系而不是同义反复：`tables` 说「只管这些」，
   * 这里说「除了这些」。两者同时给出时取交集（先按 `tables` 缩范围，再减掉排除项）。
   */
  readonly excludeTables?: ReadonlyArray<TablePattern>;
  /**
   * 被排除的表仍然被别处的**外键**引用的回调。
   *
   * 上游用它做「越界变更」闸：如果某个受管表被改，而它的外键指向一张被排除的表，
   * 那么改这张受管表就要动那条外键 —— 那是跨管理范围的破坏。
   *
   * 本包保留这个回调而不是直接抛错：是否构成破坏取决于调用方要做什么变更，
   * introspector 只负责把事实报出来（它不知道 differ 会算出什么）。
   */
  readonly onExcludedReference?: (table: string, referencedTable: string) => void;
}

export interface Introspector {
  readonly dialect: Dialect;

  /**
   * 读取数据库的结构。
   *
   * 不传参数 = 读构造器配置的范围（本包的默认路径）；传 `excludeTables` 时在其上
   * 再减一层（上游的调用形态）。
   */
  introspect(options?: IntrospectionOptions): Promise<Schema>;
}

import type { DialectName } from './dialect.ts';

export type { DialectName };

/**
 * 方言标识。
 *
 * 与 `src/dialect.ts` 的 `DialectName` 同义，保留 `Dialect` 这个名字是为了
 * 贴合上游（ts-grm 用 `Driver`/`dialect` 的用词）以及各实现文件现有的写法。
 */
export type Dialect = DialectName;
