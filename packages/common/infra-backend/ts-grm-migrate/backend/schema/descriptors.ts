/**
 * 描述符 → 目标态 Schema。
 *
 * ## 这一层补的是什么缺口
 *
 * `tableDefsToSchema()` 的目标态来自 `sqlClient.createSchema()`，而 `createSchema()`
 * 只能看到**建成 ts-grm 模型**的那些表。本仓有 7 张表建不出模型：
 *
 * | 表 | 为什么不建 |
 * | --- | --- |
 * | `role_menu_mapping` / `system_user_role` / `system_user_dept` / `system_user_post` | 复合主键（`model()` 只收一个 `idKey`） |
 * | `system_user_preference` / `device_category_mapping` / `iot_scada_page_release` | 同上，三张与两张复合键 |
 *
 * 这 7 张表**有实体声明**（`modelDescriptors()` 里就有），只是被
 * `splitModelsOfDescriptors()` 跳过了。于是「目标态 = createSchema 的产物」这件事
 * 会把它们判成**库里多出来的表** —— `allowDestructive: true` 时就是 7 条 `drop table`。
 *
 * 实测（`wt_grm_bridge_test`，59 张模型表 / 52 张建成模型）：`DROP_TABLE` 清单里
 * 正好是这 7 张 + 8 张被前缀误纳入的历史表。前缀那半已由 `ManagedScope` 修掉，
 * 这半靠本文件。
 *
 * ## 为什么不改 `createSchema()`，而是另开一个投影
 *
 * `createSchema()` 是上游 ts-grm 的实现，它拒绝复合主键是有理由的（写侧只能定位半个键，
 * 那是静默写错行）。让规划器去「绕过」它等于把那个理由作废。
 *
 * 规划器要的却只是**结构**：主键是几列、哪几列 —— 这正是描述符里已经写着的事实
 * （`primary: true` 可以标多列）。所以这里做的事是「把描述符投影成结构」，
 * 不碰模型的构造，也不改变「这 7 张表不建模型」这条运行时决定。
 *
 * ## 类型怎么来
 *
 * 不自己写一张「描述符类型 → 方言类型」的表：那会与 ts-grm 的建表行为分叉
 * （`tableDefsToSchema` 的注释专门记过这一点 —— 类型必须由 `driver.typeName()`
 * 给出，否则「模型建的表」与「目标态」永不相等）。
 *
 * 所以这里构造一个**最小**的 `ColumnDef` 形状（只有 `type` / `length` / `nullable`），
 * 交给同一个 `driver.typeName()`。`ScalarType` 的构造对 `STR` 之外的种类不读别的字段，
 * 而 `STR` 只看 `length` —— 这两点决定了「五个字段够用」。
 */
import type { DialectName } from '../dialect.ts';
import type { ConstraintKind, Column, Schema, Table } from './model.ts';
import { toPhysicalName, type SchemaDriver } from './adapter.ts';

/**
 * 一列的声明 —— 与 `@zjarlin/entity-model` 的 `GrmDescriptorColumn` 结构等价。
 *
 * 本包不 import 那个类型：`ts-grm-migrate` 是通用基础设施，而 `entity-model` 属于
 * 业务实体层（依赖方向反了会成环）。靠结构匹配，调用方直接把手上的描述符传进来即可
 * —— TS 的结构化类型让「形状相同」就等于「类型相容」。
 */
export interface DescriptorColumn {
  readonly type: string;
  readonly name: string;
  readonly nullable?: boolean;
  readonly primary?: boolean;
}

/** 一张表的声明 —— 与 `entity-model` 的 `GrmModelDescriptor` 结构等价。 */
export interface ModelTableDescriptor {
  readonly name: string;
  readonly tableName: string;
  readonly columns: Readonly<Record<string, DescriptorColumn>>;
}

export interface DescriptorsToSchemaOptions {
  readonly dialect?: DialectName;
  /**
   * 只投影这些表（全名）。省略 = 全部。
   *
   * 存在的理由：调用方通常**已经**用 `tableDefsToSchema()` 处理了建成模型的那批，
   * 这里只补跳过的。两边合起来去重比「投影全部再合并」简单 —— 后者要处理
   * 「同一张表两个来源不一致」这种本不该发生的情况。
   */
  readonly tables?: ReadonlyArray<string>;
  /**
   * 是否把描述符里的列默认值当权威。默认 **false**，与 `tableDefsToSchema` 的
   * `columnDefaultsManaged` 同一口径（理由见那里）。
   *
   * 关掉时 `Column.default` 恒 `undefined` = 「不管理」= 现状保留。
   */
  readonly columnDefaultsManaged?: boolean;
}

/**
 * 描述符 → 目标态 Schema。
 *
 * 主键按「多个 `primary: true` 合并成一条 `PRIMARY_KEY` 约束」处理 —— 这正是
 * differ 认的形状（`constraintKey()` 按**列集合**匹配，不按约束名）。
 */
export function descriptorsToSchema(
  descriptors: ReadonlyArray<ModelTableDescriptor>,
  driver: SchemaDriver,
  options: DescriptorsToSchemaOptions = {},
): Schema {
  const dialect = options.dialect ?? 'postgres';
  const wanted = options.tables == null ? undefined : new Set(options.tables);
  const defaultsManaged = options.columnDefaultsManaged ?? false;
  const tables: Array<Table> = [];
  for (const descriptor of descriptors) {
    const tableName = physicalName(descriptor.tableName, dialect);
    if (wanted != null && !wanted.has(tableName)) continue;
    tables.push(toTable(descriptor, tableName, driver, dialect, defaultsManaged));
  }
  return { tables };
}

function toTable(
  descriptor: ModelTableDescriptor,
  tableName: string,
  driver: SchemaDriver,
  dialect: DialectName,
  defaultsManaged: boolean,
): Table {
  const columns: Array<Column> = [];
  const primaryKey: Array<string> = [];
  let ordinal = 0;
  for (const [prop, spec] of Object.entries(descriptor.columns)) {
    const name = physicalName(spec.name, dialect);
    ordinal += 1;
    columns.push({
      name,
      type: driver.typeName(columnDefOf(spec)),
      nullable: spec.nullable === true,
      length: undefined,
      default: defaultsManaged ? renderDefault(spec) : undefined,
      autoIncrement: false,
      ordinal,
      comment: undefined,
    });
    if (spec.primary === true) primaryKey.push(name);
    // prop 只用于诊断；本投影不带它，但保留这条注释说明「为什么不需要」：
    // `Column` 的 prop 字段已在上游 `Omit` 里去掉（introspection 读出的列没有它）。
    void prop;
  }
  return {
    name: tableName,
    columns,
    constraints:
      primaryKey.length === 0
        ? []
        : [{ kind: 'PRIMARY_KEY', name: undefined, columns: primaryKey, implicit: undefined }],
    indexes: [],
    indexesManaged: false,
    // 与 `tableDefsToSchema` 同一口径：描述符只表达主键。
    managedConstraintKinds: MANAGED_CONSTRAINT_KINDS,
  };
}

/** 描述符投影出来能表达的约束种类 —— 只有主键，理由见 `adapter.ts` 的同名常量。 */
const MANAGED_CONSTRAINT_KINDS: ReadonlyArray<ConstraintKind> = ['PRIMARY_KEY'];

/**
 * 描述符的列类型 → `driver.typeName()` 要的最小 `ColumnDef`。
 *
 * `length` 给 255 是刻意的：`entity-model` 里 `varchar` 的长度**不进 DDL**
 * （`tgm-ext` 的 `propOf()` 注释：「写 255 而不是真实长度，因为描述符里没有长度位」）。
 * 这里复刻同一个数，于是「模型建的表」与「本投影」在 `STR` 上得到同一个类型字符串。
 */
function columnDefOf(spec: DescriptorColumn): Parameters<SchemaDriver['typeName']>[0] {
  return {
    declaringTable: undefined,
    prop: undefined,
    name: spec.name,
    type: { kind: scalarKindOf(spec.type), length: 255 },
    nullable: spec.nullable === true,
    length: 255,
    precision: undefined,
    scale: undefined,
    when: undefined,
  } as unknown as Parameters<SchemaDriver['typeName']>[0];
}

/**
 * 描述符类型词 → ts-grm 的 `ScalarType.kind`。
 *
 * 与 `tgm-ext` 的 `basePropOf()` 逐条对应（那是**唯一**决定「描述符怎么变成 prop」的地方）：
 *
 * | 描述符 | tgm-ext 的 prop | ScalarKind |
 * | --- | --- | --- |
 * | `bigint` | `prop.i64().asString()` | `I64` |
 * | `integer` | `prop.i32()` | `I32` |
 * | `varchar` / `simple-json` | `prop.str(255)` | `STR` |
 * | `boolean` | `prop.bool()` 或 `ScalarProvider(BOOL)` | `BOOL` |
 * | `double precision` | `prop.f64()` | `F64` |
 *
 * 未知类型直接抛错而不是回落成 `text`：回落会把「模型声明了一个本投影不认识的类型」
 * 变成「目标态是 text」，从而生成一条把列改成 text 的迁移 —— 静默改类型是最坏的一类。
 */
function scalarKindOf(type: string): string {
  switch (type) {
    case 'bigint':
      return 'I64';
    case 'integer':
      return 'I32';
    case 'varchar':
    case 'simple-json':
      return 'STR';
    case 'boolean':
      return 'BOOL';
    case 'double precision':
      return 'F64';
    default:
      throw new Error(
        `ts-grm-migrate: 描述符里的列类型 "${type}" 没有对应的 ts-grm ScalarKind。`
          + '本投影只认 bigint / integer / varchar / simple-json / boolean / double precision —— '
          + '与 tgm-ext 的 basePropOf() 保持同一份清单。新增类型时两边要一起改。',
      );
  }
}

/** 描述符里的默认值 → DDL 片段（只处理字面量；模型侧也只允许字面量）。 */
function renderDefault(spec: DescriptorColumn): string | undefined {
  const value = (spec as { readonly default?: unknown }).default;
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  return undefined;
}

// 标识符 → 物理名：**复用** `adapter.ts` 的 `toPhysicalName()`，不复制实现。
// 复制一份最容易发生的后果是「同一张表经两条投影得到两个名字」，
// differ 会把它判成「库里多一张、目标少一张」。
const physicalName = toPhysicalName;
