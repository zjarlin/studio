import { asError, diagnostic } from '../diagnostics/error.ts';
import type { DialectName } from '../dialect.ts';
/**
 * 目标态适配器：ts-grm 原生 TableDef[] → migrate 统一形状 Schema。
 *
 * 原则（见 model.ts 注释）：纯字段搬运，不重新设计表和字段结构。
 * - type 直接用 driver.typeName(columnDef)——与 ts-grm 实际建表行为完全一致，
 *   保证「模型建的表 == 目标态 == 现状 introspection」自洽（不修正 ts-grm 的
 *   映射现状，否则 diff 会永远不相等）；
 * - 模型语义字段（entity/prop/when）丢弃——多态列归一化为普通 nullable 列
 *   （docs/design.md 已定：多态语义的丢失由模型侧适配器负责）；
 * - 列 default / autoIncrement：来源是可选的 `ts-grm-patches`（或上游原生实现），
 *   经 `src/schema/patches.ts` 结构化读取。**补丁未安装时不管理这两个字段**
 *   （default 为 undefined、autoIncrement 恒 false），保持旧行为——绝不因为
 *   模型没声明就删除数据库里已有的默认值；
 * - comment / 索引：模型侧无来源 → 空值，由 introspection 提供现状；
 * - 约束名不填充（ts-grm 自动名 {table}_constraint_{n} 不可靠，diff 按内容匹配）。
 */
import type { ColumnDef, ConstraintDef, SchemaDriver, TableDef } from '../vendor/ts-grm.ts';
import type {
  CheckConstraint,
  Column,
  Constraint,
  ConstraintKind,
  OnDelete,
  Schema,
  Table,
} from './model.ts';
import { readColumnPatch, renderColumnDefault } from './patches.ts';

/**
 * 方言映射能力（上游 Driver 的最小结构化投影）。
 * 定义在 vendor 层（上游适配点），此处再导出以保持既有导入路径。
 */
export type { SchemaDriver };

/** 表名去引号（ts-grm 对保留字表名会带引号，如 "\"ORDER\""；数据库实际名字不带） */
/** 各方言的标识符引号对（开 / 闭）。`[` 是 SQL Server 形态，`\`` 是 MySQL 形态。 */
const QUOTES: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ['`', '`'],
  ['[', ']'],
];

/**
 * 上游标识符 → 数据库里的**物理名**。
 *
 * ts-grm 的 `toTableName()` 是 `quoteIdentifier(toSnakeCase(...))`（`core/src/impl/entity.ts:206`），
 * 而它的 `quoteIdentifier` **只对 SQL 关键字加引号**，其余原样返回
 * （`sql/src/driver/abstract_drivier.ts:60`）。于是：
 *
 * - 带引号（如 `"ORDER"`）：按字面解析，物理名就是引号里的内容
 * - **不带引号（如 `AUTHOR`）：PG 会把未加引号的标识符折叠为小写，物理名是 `author`**
 *
 * 必须复刻这条折叠规则：否则模型侧会拿 `AUTHOR` 与 introspect 读到的 `author` 比较，
 * diff 永远不相等；更严重的是 DDL 再加引号就会真的建出大写表，
 * 而 ts-grm 运行时用无引号查询（折叠为小写）根本找不到它。
 *
 * 折叠规则属于方言知识（PG 折叠小写；MySQL/SQLite 不折叠），
 * 将来支持多方言时应下移到方言层。
 *
 * **导出**给邻居 `descriptors.ts` 用：那条路把「建不出模型的描述符」投影成目标态，
 * 名字折叠规则必须与这里逐字相同 —— 否则同一张表经两条投影会得到两个名字，
 * differ 会判成「一多一少」。复制一份实现是最容易发生的事，所以这里开放导出。
 */
export function toPhysicalName(value: string, dialect: DialectName): string {
  const quote = QUOTES.find(([open, close]) => value.startsWith(open) && value.endsWith(close));
  if (quote != null) {
    const body = value.slice(1, -1).replaceAll(`${quote[1]}${quote[1]}`, quote[1]);
    // ⚠️ 剥掉引号**不等于**保留了原始大小写。
    //
    // ts-grm 的 `quoteIdentifier()` 只在「列名是 SQL 关键字」时才加引号
    // （`if (KEYWORDS.has(value.toLowerCase())) return `"${value}"``），
    // 它**不是**「需要保留大小写」的信号 —— 相反，被加引号的 `"KEY"` 来自一个
    // 本来就叫 `key` 的属性名。剥掉引号后必须继续按方言折叠，否则会得到大写
    // 的物理名 `KEY`，而库里（未加引号建表时被 PG 折叠过）是 `key`。
    //
    // 上游在这里直接 `return value.slice(1, -1)`，于是每条含关键字列名的表
    // 都会被判成「多出一个 KEY 列、缺一个 key 列」。本仓的 `infra_config.key`
    // 正是这个形状，实测命中。
    //
    // 反过来的情况（用户真的建了区分大小写的列）本仓不存在：`entity-model`
    // 的列名全部是小写蛇形，`tgm-ext` 的 `namingOverrides` 也只产出小写。
    // 因此「剥引号后一律折叠」在本仓是安全且必要的。
    return dialect === 'postgres' ? body.toLowerCase() : body;
  }
  // 未加引号的标识符：PG 折叠为小写；SQLite 原样保留（见上方注释）
  return dialect === 'postgres' ? value.toLowerCase() : value;
}

/** ts-grm 的 CascadeType（ORM 语义）→ 数据库 ON DELETE 动作 */
function toOnDelete(cascade: string): OnDelete {
  switch (cascade) {
    case 'DELETE':
      return 'CASCADE';
    case 'SET_NULL':
      return 'SET_NULL';
    // NONE / GRM_DELETE / GRM_SET_NULL：数据库层面无动作（GRM_* 为 ORM 预留语义）
    default:
      return 'NO_ACTION';
  }
}

/** 原生 CHECK（column + values）→ 表达式原文（与 ts-grm constraintCreationSql 同构） */
function checkExpression(constraint: Extract<ConstraintDef, { readonly kind: 'CHECK' }>): string {
  const values = constraint.values
    .map((v) => (typeof v === 'number' ? v.toString() : `'${v.replaceAll("'", "''")}'`))
    .join(', ');
  return `${constraint.column.name} in (${values})`;
}

function toColumn(
  columnDef: ColumnDef,
  ordinal: number,
  driver: SchemaDriver,
  dialect: DialectName,
  tableName: string,
  defaultManaged: boolean,
): Column {
  const name = toPhysicalName(columnDef.name, dialect);
  let patch: ReturnType<typeof readColumnPatch>;
  try {
    patch = readColumnPatch(columnDef.prop);
  } catch (error) {
    throw diagnostic('schema_adapter_1', tableName, name, asError(error));
  }
  const autoIncrement = patch.autoIncrementManaged && patch.autoIncrement;
  if (autoIncrement && patch.default !== undefined) {
    throw diagnostic('schema_adapter_2', tableName, name);
  }
  return {
    name,
    type: driver.typeName(columnDef),
    nullable: columnDef.nullable,
    length: columnDef.length,
    // 自增列由数据库生成：不表达默认值。补丁管理时未声明 default = 目标态无默认值
    // （"" 是 differ 的「删除默认值」约定，见 src/differ.ts）。
    // `undefined` = 不管理（现状保留）；`''` = 明确要删；其余 = 明确要设。
    // 三态缺一不可：把「不管理」压成 `''` 就是「模型没写 ⇒ 删掉库里的默认值」。
    default:
      !defaultManaged || autoIncrement || !patch.defaultManaged
        ? undefined
        : patch.default === undefined
          ? ''
          : renderColumnDefault(patch.default, { table: tableName, column: name }),
    autoIncrement,
    // 补丁已安装时 autoIncrement 参与 diff；否则不管理（false 只表示「未声明」）
    ...(patch.autoIncrementManaged ? { autoIncrementManaged: true } : {}),
    ordinal,
    comment: undefined,
  };
}

function toConstraint(constraint: ConstraintDef, dialect: DialectName): Constraint {
  const name: string | undefined = undefined;
  switch (constraint.kind) {
    case 'PRIMARY_KEY':
      return {
        kind: 'PRIMARY_KEY',
        name,
        columns: constraint.columns.map((c) => toPhysicalName(c.name, dialect)),
        implicit: constraint.implicit,
      };
    case 'UNIQUE':
      return {
        kind: 'UNIQUE',
        name,
        columns: constraint.columns.map((c) => toPhysicalName(c.name, dialect)),
        implicit: constraint.implicit,
      };
    case 'FOREIGN_KEY': {
      return {
        kind: 'FOREIGN_KEY',
        name,
        columns: constraint.columns.map((c) => toPhysicalName(c.name, dialect)),
        referencedTable: toPhysicalName(
          constraint.referencedColumns[0]!.declaringTable.name,
          dialect,
        ),
        referencedColumns: constraint.referencedColumns.map((c) => toPhysicalName(c.name, dialect)),
        onDelete: toOnDelete(constraint.cascade),
        deferrable: false,
        cascade: constraint.cascade,
        implicit: constraint.implicit,
      };
    }
    case 'CHECK': {
      const check: CheckConstraint = {
        kind: 'CHECK',
        name,
        values: constraint.values,
        expression: checkExpression(constraint),
        implicit: constraint.implicit,
      };
      return check;
    }
    default:
      // 原生联合中的 "INDEX" 类型存在但 ts-grm 从不创建，防御处理
      throw diagnostic('schema_adapter_3', String((constraint as { kind?: unknown }).kind));
  }
}

function toTable(
  tableDef: TableDef,
  driver: SchemaDriver,
  dialect: DialectName,
  defaultManaged: boolean,
): Table {
  const name = toPhysicalName(tableDef.name, dialect);
  const constraints = tableDef.constraints.map((c) => toConstraint(c, dialect));
  return {
    name,
    columns: tableDef.columns.map((c, i) => toColumn(c, i + 1, driver, dialect, name, defaultManaged)),
    constraints,
    // ts-grm 模型无索引概念，migrate 侧补充声明 / introspection 另行填充
    indexes: [],
    indexesManaged: false,
    // **只声明模型真能表达的种类**。ts-grm 的模型只有 `primary: true` 一个约束声明位，
    // 没有外键 / 唯一 / CHECK 的位置 —— 所以 `tableDef.constraints` 里的 FK/UNIQUE/CHECK
    // 全部来自**隐式**生成（m2o 的 `implicit: 'INHERITANCE'`、中间表的 `MIDDLE_TABLE`），
    // 它们描述的是「模型这样推理」，不是「这一列必须有一个外键」。
    //
    // 若不写这一行，differ 会把库里那 16 个外键判成「模型要求删除」，混进自动迁移
    // 就是拆线上外键。实测一次 compare 是 20 余条 DROP_CONSTRAINT。
    managedConstraintKinds: MANAGED_CONSTRAINT_KINDS,
  };
}

/**
 * `tableDefsToSchema` 产出的表**能表达**的约束种类。
 *
 * 只有主键：`prop.primary` 是 ts-grm 唯一的约束声明位。外键由 `m2o` 属性**间接**推出，
 * 而本仓的 `entity-model` 不声明关联（读侧全手写投影，见 `traits.ts` 的 `AUDIT_STAFF`
 * 注释），所以模型里连外键都没有来源。
 *
 * 主键必须比：实测本仓两处真漂移 —— `iot_aggregate_telemetry` 模型 `[id]` / 库
 * `[id, sampled_at]`，`iot_connection_collection_state` 模型 `[device_node_id]` / 库
 * `[connection_id, device_node_id]`。这两处**不能**放过，否则规划器会漏报真实缺口。
 */
const MANAGED_CONSTRAINT_KINDS: ReadonlyArray<ConstraintKind> = ['PRIMARY_KEY'];

/**
 * 目标态适配选项。
 */
export interface TableDefsToSchemaOptions {
  readonly dialect?: DialectName;
  /**
   * 是否把「模型声明的列默认值」当权威（默认 `true`，与上游一致）。
   *
   * ## 为什么本仓要关掉它
   *
   * 装了 `ts-grm-patches` 之后，`prop.default` 这个读取器存在（`defaultManaged = true`），
   * 于是上游语义是：「模型没声明 default」= 「目标态无默认值」= **删掉库里现有的 default**。
   *
   * 那个语义对「模型是唯一真相」的工程成立。本仓不成立：
   * `entity-model` 的 `ColumnSpec.default` 只有 `deleted` 一处用过（`LOGICAL_DELETED`），
   * 而库里 400 余条迁移写下了大量 `DEFAULT 5000` / `DEFAULT now()` / `DEFAULT '{}'::jsonb`。
   * 上游口径会把它们全部判成「该删」，实测一次 `check` 就是 30 余条 `drop default`。
   *
   * 关掉之后：default **不参与 diff**（现状保留）—— 这是「不管理」，不是「一定要有」。
   * 真正想让模型管某列的默认值时，在模型里显式声明，届时它的差异会体现为
   * `ADD/DROP DEFAULT` 之外的列级变更（本包的 `defaultManaged` 逻辑仍然保留，
   * 只是默认入口不启用它）。
   */
  readonly columnDefaultsManaged?: boolean;
}

/**
 * TableDef[] → Schema。
 *
 * @param tableDefs createSchema() 的产物
 * @param driver    createSchema 所用 sqlClient 的 driver（提供方言类型映射）
 */
export function tableDefsToSchema(
  tableDefs: ReadonlyArray<TableDef>,
  driver: SchemaDriver,
  options: TableDefsToSchemaOptions = {},
): Schema {
  // 标识符折叠规则属于方言知识，默认按 PG（当前唯一端到端可用的方言）
  const dialect = options.dialect ?? 'postgres';
  // 默认 `true` 保持上游语义；宿主（model-registry 那条路）显式传 false，
  // 理由见 `TableDefsToSchemaOptions.columnDefaultsManaged`。
  const defaultsManaged = options.columnDefaultsManaged ?? true;
  return {
    tables: tableDefs.map((td) => toTable(td, driver, dialect, defaultsManaged)),
  };
}
