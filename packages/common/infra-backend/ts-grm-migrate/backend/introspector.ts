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
   * **跨出管理范围**的外键边，参数顺序 `(持有方, 被指向方)`。
   *
   * ## 两种方向都要报，因为它们是两件不同的事
   *
   * | 方向 | 事实 | 危险在于 |
   * | --- | --- | --- |
   * | 受管表 M → 被排除表 E | M 的外键依赖一张迁移不管的表 | 改 M 时那条外键要跟着动，而 E 的结构没人保证 |
   * | 被排除表 E → 受管表 M | E 的外键依赖 M | 改 M（换类型、去掉主键/唯一约束）会让 E 的外键失效，而 E 不在补丁范围内 |
   *
   * 上游 `alpha.8` 把这两种情况分散在 `migrator.ts` 的两处（`_diffAgainstDatabase()`
   * 里两个循环），一处是「拿到 diff 后按 `referencedTable` 查」，一处是「先扫一遍
   * `actual.tables` 与 `target.tables` 的约束」。本包把它收成一个回调，由规划器
   * 一次判完 —— introspector 只知道「有哪些边」，不知道 differ 会算出什么变更。
   *
   * ## 为什么由 introspector 报而不是自己抛
   *
   * 抛出时机决定可用性：`compare()` 承诺**永不抛错**（它是 `--json` 与漂移门禁的入口），
   * 而「跨范围外键」只是一条结构事实，不是本次算出来的错误。上游在 `_diffAgainstDatabase()`
   * 里无条件抛，于是同一个库在 `tgm check` 里永远失败 —— 这在本包是退步，所以判定
   * 推迟到「这条边真的被本次变更碰到」时（见 `planner.ts` 的越界闸）。
   *
   * 与上游的差异只有这一处**时机**；「拦不拦」的判据一致：只要边的任一端出现在
   * 本次变更里就拦。
   */
  readonly onExcludedReference?: (table: string, referencedTable: string) => void;
  /**
   * 被 `excludeTables` **实际命中**的表名。
   *
   * ## 为什么需要它（而不是让调用方自己算）
   *
   * 只有 introspector 知道「范围内一共有哪些表」，所以只有它能回答「这条 glob 命中了谁」。
   * 没有这个回调时，`--exclude 'legacy_*'` 拼错成 `'legacy\*'` 或 `'legacy'` 都是**静默空操作**：
   * 规划结果与不配排除项一模一样，而人看着命令行以为自己排除了。
   *
   * 本仓反复记的「检查器静默失效」就是这个形状 —— 判据要么报数，要么报零，
   * 不能「跑了但什么都没说」。规划器把这个集合并进 `ignored`，于是
   * 「配了排除项、一条都没命中」在输出里表现为 `ignored` 里没有那批表，
   * 而「命中了 8 张」会逐张列出来，人一眼能对。
   */
  readonly onExcludedTable?: (table: string) => void;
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
