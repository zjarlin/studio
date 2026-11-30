/**
 * diff 引擎 —— 对比「现状 schema」与「目标 schema」，产出操作集。
 *
 * 现状（数据库 introspection 结果）与目标（模型推导结果）都是 `Schema` 形状，
 * 结构操作是方言无关的；默认值等价比较使用方言与列类型。对应 prisma-engines 的 `sql_schema_differ.rs`。
 *
 * 匹配规则（docs/design.md 设计决策）：
 * - 列按名字匹配（列名在表内唯一）；
 * - 约束/索引**按内容匹配而非名字**——自动生成的约束名（如 ts-grm 的
 *   `{table}_constraint_{n}`）不可靠；内容相同视为同一约束；
 * - CHECK 对已支持的字面量成员判断形式做跨 catalog 格式的比较；
 *   其他任意表达式保持保守的 token 比较。
 * - 列顺序差异忽略（PG/SQLite 都无法在 alter 里调列序）。
 *
 * 「不管理」语义（模型侧缺失字段）：
 * - 列 default / comment：目标态为 undefined = 不参与 diff（现状保留）；
 * - 列 autoIncrement：**仅当模型侧声明了自增**（`ts-grm-patches` 已安装，
 *   见 `src/schema/patches.ts` 的 `autoIncrementManaged`）才参与比较；
 *   未安装补丁时目标态恒 false 表示「不管理」，不能当成「目标态非自增」
 *   去生成 drop identity；
 * - 约束是权威描述；独立索引只在目标态未声明 indexesManaged: false 时管理。
 *
 * 破坏性标注（data-loss 评估）：
 * - DROP_TABLE / DROP_COLUMN / ALTER_COLUMN（类型变化）→ destructive；
 * - 其余（加列、改 nullable、默认值、约束、索引）→ 非破坏。
 *
 * 输出顺序：CREATE_TABLE → ALTER_TABLE → DROP_TABLE（新建先行，删除在后）。
 */

import { diagnostic } from './diagnostics/error.ts';
import type { DialectName } from './dialect.ts';
import type {
  AlterTable,
  Change,
  ColumnChange,
  ConstraintChange,
  DestructiveChange,
  Diff,
  IndexChange,
} from './diff/types.ts';
import { checkKey } from './schema/checks.ts';
import { compareTypes } from './schema/types.ts';
import { sameDefault } from './schema/defaults.ts';
import type { Column, Constraint, Index, Schema, Table } from './schema/model.ts';

export interface Differ {
  /** 计算从 `from` 演进到 `to` 所需的变更 */
  diff(from: Schema, to: Schema): Diff;
}

export class SchemaDiffer implements Differ {
  constructor(private readonly dialect: DialectName = 'postgres') {}
  diff(from: Schema, to: Schema): Diff {
    if (this.dialect !== 'postgres') {
      for (const table of to.tables)
        if (table.constraints.some((c) => c.kind === 'FOREIGN_KEY' && c.deferrable))
          throw diagnostic(
            'unsupported_structure',
            table.name,
            diagnostic('structure_deferred_fk'),
          );
    }
    const fromMap = new Map(from.tables.map((t) => [t.name, t]));
    const toMap = new Map(to.tables.map((t) => [t.name, t]));

    const changes: Array<Change> = [];
    const destructive: Array<DestructiveChange> = [];

    // 1) 目标有的表：新建或变更
    for (const toTable of to.tables) {
      const fromTable = fromMap.get(toTable.name);
      if (fromTable == null) {
        changes.push({ kind: 'CREATE_TABLE', table: toTable });
        continue;
      }
      const alter = this._alterTable(fromTable, toTable);
      if (alter != null) {
        changes.push(alter);
        destructive.push(...this._destructiveOf(alter));
      }
    }

    // 2) 现状有而目标没有的表：删除
    for (const fromTable of from.tables) {
      if (!toMap.has(fromTable.name)) {
        // 带上该表自身的外键名：DDL 层据此在删表前先摘掉它们，
        // 否则被引用的表（同样要删）会因依赖关系删不掉（见 DropTable 注释）。
        // 被删表来自 introspection，约束名必定存在；缺失就宁可不生成语句，
        // 让错误在数据库里暴露，而不是静默跳过。
        const foreignKeyNames = fromTable.constraints
          .filter((c) => c.kind === 'FOREIGN_KEY')
          .map((c) => c.name)
          .filter((name): name is string => name != null);

        changes.push({ kind: 'DROP_TABLE', table: fromTable.name, foreignKeyNames });
        destructive.push({ kind: 'DROP_TABLE', table: fromTable.name, foreignKeyNames });
      }
    }

    return { changes, destructive };
  }

  /**
   * 单表变更；无任何变化返回 null。
   *
   * ## 为什么「特殊索引」不再是硬错误
   *
   * 上游在这里直接抛 `structure_index`，理由是「alter 列时可能牵动那个索引，
   * 而它无法安全重建」。那个理由在**索引归模型管**时成立。
   *
   * 本仓不同：`indexesManaged` 恒为 `false`（模型不声明索引，索引全部来自
   * 历史迁移链，如 `idx_device_data_curve`、`iot_telemetry_*_idx`）。既然不管理，
   * 索引是否存在特殊形态就不该阻断列级规划 —— 否则「库里有 20 个表达式索引」
   * 会让整次规划中止，而真正要做的只是加一列。
   *
   * 代价说清楚：`_indexChanges()` 在 `indexesManaged === false` 时返回空数组
   * （见该方法首行），所以 alter 不会碰任何索引；这些索引在 DDL 里保持原样。
   * 唯一未覆盖的情况是「被索引的列被 DROP」，那种变更本身已经是破坏性的，
   * 由 `allowDestructive` 拦着，轮不到索引这一层。
   */
  private _alterTable(from: Table, to: Table): AlterTable | null {
    const columns = this._columnChanges(from, to);
    const constraints = this._constraintChanges(from, to);
    const indexes = this._indexChanges(from, to);
    if (columns.length === 0 && constraints.length === 0 && indexes.length === 0) {
      return null;
    }
    return { kind: 'ALTER_TABLE', table: to.name, columns, constraints, indexes };
  }

  private _columnChanges(from: Table, to: Table): Array<ColumnChange> {
    const changes: Array<ColumnChange> = [];
    const fromCols = new Map(from.columns.map((c) => [c.name, c]));
    const toCols = new Map(to.columns.map((c) => [c.name, c]));

    for (const toCol of to.columns) {
      const fromCol = fromCols.get(toCol.name);
      if (fromCol == null) {
        changes.push({ kind: 'ADD_COLUMN', column: toCol });
        continue;
      }
      const alter = this._alterColumn(fromCol, toCol);
      if (alter != null) {
        changes.push(alter);
      }
    }
    for (const fromCol of from.columns) {
      if (!toCols.has(fromCol.name)) {
        changes.push({ kind: 'DROP_COLUMN', column: fromCol.name });
      }
    }
    return changes;
  }

  /** 列变更；无变化返回 null */
  private _alterColumn(
    from: Column,
    to: Column,
  ): Extract<ColumnChange, { readonly kind: 'ALTER_COLUMN' }> | null {
    // 模型侧未声明自增（未装补丁）→ 不管理：恒 false 不能当成「目标非自增」
    const autoIncrementChanged =
      to.autoIncrementManaged === true && from.autoIncrement !== to.autoIncrement;
    // 两侧都自增：identity 与 serial（PostgreSQL）是同一种能力的两种数据库写法，
    // 默认值文本差异属于表达差异，不应生成 set/drop default
    const sameAutoIncrement =
      to.autoIncrementManaged === true && to.autoIncrement && from.autoIncrement;
    // 类型变更要按「模型能表达多少」分级，不是字符串不等就 alter。
    // `model-collapsed` = 模型把现状压扁了（如 create_time 声明 varchar、库里是 timestamp），
    // 那是本仓有意的设计（写侧统一传 yyyy-MM-dd HH:mm:ss 文本），alter 会反过来打断写侧。
    // 详见 schema/types.ts 的偏序表。
    const verdict = compareTypes(from.type, to.type);
    const wantsTypeChange = verdict === 'widen' || verdict === 'conflict';
    const change: Extract<ColumnChange, { readonly kind: 'ALTER_COLUMN' }> = {
      kind: 'ALTER_COLUMN',
      column: to.name,
      type: wantsTypeChange && from.type !== to.type ? to.type : undefined,
      nullable: from.nullable !== to.nullable ? to.nullable : undefined,
      // default：目标 undefined = 不管理；"" = 删除；其他 = 设置（仅当与现状不同）
      default: sameAutoIncrement
        ? undefined
        : autoIncrementChanged && to.autoIncrement
          ? from.default !== undefined
            ? ''
            : undefined
          : to.default !== undefined &&
              (to.default === ''
                ? from.default !== undefined
                : !sameDefault(to.default, from.default, to.type, this.dialect))
            ? to.default
            : undefined,
      autoIncrement: autoIncrementChanged ? to.autoIncrement : undefined,
    };
    // 「变了」必须以**可执行字段**为准。
    //
    // `autoIncrement` 在 PG 上表达不了（identity 开关要求手工迁移，见
    // `ddl/postgres.ts` 的 `ddl_postgres_1`）。若把它算进 `changed`，一条只差
    // autoIncrement 的列就会产出一条「type/nullable/default 全是 undefined」的
    // ALTER_COLUMN —— 它既不是有效变更，又会让 DDL 层在渲染时直接抛错，
    // 于是整次规划失败、连其余真差异都拿不到（实测：`system_operate_log.id` 就是这样）。
    //
    // 本仓的雪花主键由应用侧生成，库里本来就没有 identity，所以「模型声明了
    // autoIncrement」是**模型侧的表述**而不是要执行的迁移。跳过它，把
    // autoIncrement 仍留在 change 上，是为了让 `drift` 里的说明保留这一事实。
    const executable =
      change.type != null || change.nullable != null || change.default != null;
    if (!executable) return null;
    return change;
  }

  /** 约束：内容匹配（kind + 列集合 [+ 引用/表达式]），名字不算内容；DROP 先于 ADD 执行 */
  private _constraintChanges(from: Table, to: Table): Array<ConstraintChange> {
    const changes: Array<ConstraintChange> = [];
    // 目标态声明了「能表达哪些约束种类」时，种类外的约束**既不删也不加**。
    //
    // ts-grm 的模型只有主键一个声明位（`prop.primary`），没有外键 / 唯一 / CHECK。
    // 缺了这道闸，「库里有个外键」会被读成「模型要求删除这个外键」——
    // 实测 59 张受管表上 20 余条 DROP_CONSTRAINT，全是不可能由模型声明的种类。
    // 见 `schema/model.ts` 的 `managedConstraintKinds`。
    const managed = to.managedConstraintKinds;
    const isManaged = (c: Constraint): boolean =>
      managed == null || managed.includes(c.kind);
    const key = (c: Constraint, table: Table): string =>
      c.kind === 'CHECK'
        ? checkKey(
            c.comparisonExpression ?? c.expression,
            new Map(table.columns.map((col) => [col.name, col.type])),
          )
        : constraintKey(c);
    const fromKeys = new Set(from.constraints.map((c) => key(c, from)));
    const toKeys = new Set(to.constraints.map((c) => key(c, to)));
    for (const constraint of from.constraints) {
      // 种类不受管：模型本来就表达不了它，库里有它不算差异。
      if (!isManaged(constraint)) continue;
      if (!toKeys.has(key(constraint, from))) {
        changes.push({ kind: 'DROP_CONSTRAINT', constraint });
      }
    }
    for (const constraint of to.constraints) {
      // 目标态的约束一定在种类清单里（清单是产出方按自己填了什么写的），
      // 仍然过一遍是为了「调用方手工构造 target 时清单填窄了」不会悄悄多出 ADD。
      if (!isManaged(constraint)) continue;
      if (!fromKeys.has(key(constraint, to))) {
        changes.push({ kind: 'ADD_CONSTRAINT', constraint });
      }
    }
    return changes;
  }

  /** 索引：内容匹配（唯一性 + 列集合 + 谓词），名字不算内容；DROP 先于 ADD 执行 */
  private _indexChanges(from: Table, to: Table): Array<IndexChange> {
    if (to.indexesManaged === false) return [];
    const unsupported = [...from.indexes, ...to.indexes].find((index) => index.unsupported);
    if (unsupported)
      throw diagnostic(
        'unsupported_structure',
        `${from.name}.${unsupported.name}`,
        diagnostic('structure_index', unsupported.unsupported),
      );
    const changes: Array<IndexChange> = [];
    const managedFrom = from.indexes.filter((index) => !index.implicit);
    const key = (index: Index, table: Table) =>
      indexKey(
        index,
        this.dialect,
        new Map(table.columns.map((column) => [column.name, column.type])),
      );
    const fromKeys = new Set(from.indexes.map((index) => key(index, from)));
    const toKeys = new Set(to.indexes.map((index) => key(index, to)));
    for (const index of managedFrom) {
      if (!toKeys.has(key(index, from))) {
        changes.push({ kind: 'DROP_INDEX', index });
      }
    }
    for (const index of to.indexes) {
      if (!fromKeys.has(key(index, to))) {
        changes.push({ kind: 'ADD_INDEX', index });
      }
    }
    return changes;
  }

  /**
   * ALTER_TABLE 中的破坏性子集。
   *
   * ## 主键变更为什么算破坏性
   *
   * 摘掉一个主键约束在 PG 上是 `alter table ... drop constraint <pk>` —— 它同时摘掉
   * 那个唯一索引，而且**改完之后的表可能允许重复行**。本仓已经有一处真差异
   * （`iot_connection_collection_state`：模型声明 `[device_node_id]`、库里是
   * `[connection_id, device_node_id]`），放它进自动迁移就是静默改掉行的唯一性语义。
   *
   * 加/删别的约束（唯一、外键、CHECK）不算：它们不改「哪一行是这一行」。
   * 注意本仓的模型只表达主键（见 `schema/model.ts` 的 `managedConstraintKinds`），
   * 所以实际上只有主键会走到这里 —— 但判据按**语义**写，不按「本仓恰好只有主键」写。
   */
  private _destructiveOf(alter: AlterTable): Array<DestructiveChange> {
    const destructive: Array<DestructiveChange> = [];
    for (const con of alter.constraints) {
      if (con.kind === 'DROP_CONSTRAINT' && con.constraint.kind === 'PRIMARY_KEY') {
        destructive.push({
          kind: 'DROP_CONSTRAINT',
          table: alter.table,
          constraint: con.constraint.kind,
          columns: con.constraint.columns,
        });
      }
    }
    for (const idx of alter.indexes) {
      if (idx.kind === 'DROP_INDEX' && idx.index.unique)
        destructive.push({ kind: 'DROP_INDEX', table: alter.table, index: idx.index.name });
    }
    for (const col of alter.columns) {
      switch (col.kind) {
        case 'DROP_COLUMN':
          destructive.push({ kind: 'DROP_COLUMN', table: alter.table, column: col.column });
          break;
        case 'ALTER_COLUMN':
          // 类型变化可能丢数据（PG 的类型转换、长度收缩等）；nullable/默认值不破坏
          if (col.type != null) {
            destructive.push({
              kind: 'ALTER_COLUMN',
              table: alter.table,
              column: col.column,
              type: col.type,
            });
          }
          break;
      }
    }
    return destructive;
  }
}

/** 约束的内容签名（匹配依据） */
function constraintKey(constraint: Constraint): string {
  switch (constraint.kind) {
    case 'PRIMARY_KEY':
      return JSON.stringify(['pk', constraint.columns]);
    case 'UNIQUE':
      return JSON.stringify(['uq', constraint.columns]);
    case 'FOREIGN_KEY':
      return JSON.stringify([
        'fk',
        constraint.columns,
        constraint.referencedTable,
        constraint.referencedColumns,
        constraint.onDelete,
        constraint.deferrable,
      ]);
    case 'CHECK':
      return constraint.expression; // CHECK 在 _constraintChanges 中使用区分方言的 key。
  }
}

/** 索引的内容签名（匹配依据） */
function indexKey(index: Index, dialect: DialectName, types: ReadonlyMap<string, string>): string {
  return JSON.stringify([
    index.unique,
    index.columns,
    index.predicate === undefined ? undefined : checkKey(index.predicate, types),
  ]);
}
