import { asError, diagnostic } from '../diagnostics/error.ts';
import type { Dialect, IntrospectionOptions, Introspector, SqlQueryable } from '../introspector.ts';
import type { Column, Constraint, Index, OnDelete, Schema } from '../schema/model.ts';
import { createTableMatcher } from '../table-filter.ts';
/**
 * Postgres Introspector —— 从 pg_catalog 读取数据库现状，产出 migrate 的 `Schema`。
 *
 * 对应 prisma-engines 的 `sql-schema-describer`（Postgres 实现）。
 *
 * 设计要点：
 *
 * 1. **类型字符串必须与 ts-grm 的 `PostgresDriver.typeName()` 对齐**
 *    （`packages/sql/src/driver/postgres_driver.ts:293`）。否则「模型建的表」与
 *    introspection 结果永不相等，diff 每次都会误判成类型变更。实测 `format_type()`
 *    有两处写法差异需要归一化：
 *    - `timestamp with time zone` vs ts-grm 的 `timestamptz`
 *    - `numeric(10,2)` vs ts-grm 的 `numeric(10, 2)`（逗号后有空格）
 *
 * 2. 只读目标 schema（默认 `public`），不碰系统 catalog。
 *
 * 3. 索引只收「独立索引」：主键索引与约束背后的索引由约束表达，不重复计入 `Index`
 *    （否则 UNIQUE 约束会同时以约束和索引出现两次，diff 每次都误判）。
 *
 * 4. 错误处理：introspection 是外部输入路径，查询失败包成带 schema 名的可读错误
 *    （见 docs/design.md 设计决策，不 fail-fast）。
 *
 * 5. pg 驱动只对已注册解析器的类型做数组解析：`array_agg(attname)` 的类型是 `name[]`，
 *    会被原样返回成 `"{A,B}"` 字符串（实测）。SQL 里统一 `::text` 转型规避，
 *    `asStringArray` 再兜一层（见该函数注释）。
 *
 * CHECK 比较时，对已支持的字面量成员判断形式做保守的规范化。
 * 不支持的生成列、分区表结构和约束语义会被拒绝。
 */
import type { CascadeType } from '../vendor/ts-grm.ts';

export interface PostgresIntrospectorOptions {
  /** 数据库查询能力（通常传 pg 的 Pool / Client） */
  readonly query: SqlQueryable;
  /** 目标 schema 名，默认 "public" */
  readonly schema?: string;
  /**
   * 只读这些表（**全名精确匹配**）。省略 = 全部读。
   *
   * ## 为什么这不是优化，而是正确性前提
   *
   * 「不能同步的结构」在本仓是**常态**而非异常：`iot_aggregate_telemetry` 是声明式
   * 分区表（`relkind = 'p'`），`flyway_schema_history` 是账本，另有 4 个视图。
   * 上游遇到这些直接抛错，因为它假设「库里的每张表都归模型管」。
   *
   * 本仓的模型只管 59 张业务表，其余 90 余张归历史迁移链。不加这道过滤，
   * 「读取现状」这一步就整个失败，后面的 scope 过滤根本没有机会生效。
   *
   * 过滤放在 **SQL 层**（`and relname like any(...)`）而不是取回后在内存里筛：
   * 被排除的表**连列与约束都不该读**，否则「读到了但不用」的中间态会诱使
   * 后面的代码去信任它。
   *
   * 被排除的表不会出现在返回的 `Schema` 里 —— 因此调用方不能用它做
   * 「库里一共有什么」的清单，那是 `bundle-migrations` 与 `pg_class` 的职责。
   */
  readonly tables?: ReadonlyArray<string>;
  /**
   * 只读前缀命中的表（`table.startsWith(prefix)`）。与 {@link tables} 取并集。
   *
   * 与 {@link tables} 分开是刻意的，理由见 `planner.ts` 的 `ManagedScope`：
   * 本仓有一批互为前缀的模型表（`iot_device` / `iot_device_data` / …），
   * 把全名也当 `startsWith` 会让「管这张」变成「管这一类」。
   */
  readonly prefixes?: ReadonlyArray<string>;
  /**
   * 允许这些表带「模型表达不了的结构」（声明式分区 / 继承），只比列、不报错。
   *
   * ## 为什么必须显式列出来，而不是默认放过
   *
   * 分区表在本仓是**真实存在**的：`iot_aggregate_telemetry` 是
   * `partition by range (sampled_at)`，还有个 `_202611` 子分区。模型里确实声明了
   * 这张表（列一样），但**分区键与子分区的创建归迁移链**，ts-grm 表达不了。
   *
   * 上游对这种情况一律抛错，理由是「DDL 会把分区表当普通表重建，丢掉分区语义」。
   * 那个理由成立 —— 所以本包的做法不是「假装它不是分区表」，而是：
   *
   * 1. 允许读它的列（`columns` 查询本来就有它）；
   * 2. **不**把它算进 `tables`（于是 differ 看不到它 → 不会 CREATE/DROP/ALTER）；
   * 3. 由调用方自己声明「这张表的列我负责，分区我不管」。
   *
   * 换句话说：进入这个名单 = 「跳过这张表的结构同步」，而不是「把它当普通表」。
   * 这就是为什么它是显式名单，默认空。
   */
  readonly structuralTables?: ReadonlyArray<string>;
}

export class PostgresIntrospector implements Introspector {
  readonly dialect: Dialect = 'postgres';

  constructor(private readonly _options: PostgresIntrospectorOptions) {}

  async introspect(options: IntrospectionOptions = {}): Promise<Schema> {
    const schemaName = this._options.schema ?? 'public';
    const { query } = this._options;
    // 受管范围：参数恒定三个（`$1` schema、`$2` 全名数组、`$3` 前缀数组），空数组 = 不限。
    // 四条 SQL 都带同一个谓词（见 {@link SCOPE_PREDICATE}），于是「有没有范围」只影响
    // 参数值，不影响 SQL 文本与参数个数 —— 没有任何拼接，表名始终走参数绑定。
    //
    // 为什么不是「全读回来再在内存里筛」：见选项注释 —— 范围外的表连列与约束都不该读。
    //
    // 为什么全名与前缀是两个数组：`planner.ts` 的 `ManagedScope` 记了完整的踩坑经过。
    // 一句话 —— 本仓有 `iot_device` 与 `iot_device_data` 这类互为前缀的表名，
    // 全名也走 `startsWith` 会把历史迁移链管的表一起卷进来。
    const [fullNames, prefixes] = scopeParams(this._options.tables, this._options.prefixes)
    const params = [schemaName, fullNames, prefixes];
    const excluded = createTableMatcher(options.excludeTables);
    try {
      // 串行执行：调用方可能传单个连接（pg 的 Client），并发查同一连接是未定义行为
      // （pg 会警告 "client is already executing a query"）。introspection 是低频操作，
      // 串行换取「不要求调用方必须提供连接池」的健壮性。
      //
      // **两阶段读取**（上游 alpha.8 的 `excludeTables` 落到本包的下推形态）：
      //
      // 1. 先只读表名（`TABLES_SQL` 本来就只 select 名字、kind 与继承位）；
      // 2. 按 glob / RegExp 筛掉排除项，把**剩下的名单**当 `$2` 传给后三条查询。
      //
      // 为什么不「先全读再内存筛」：那会让被排除的表**连列与约束都被读进进程**，
      // 于是「读到了但不用」的中间态诱使后面的代码去信任它 —— 本包的
      // `scope` 下推当初就是为这个理由做的（见 `PostgresIntrospectorOptions.tables`）。
      //
      // 为什么不把 glob 翻成 `LIKE` 下推：见 `table-filter.ts` 文件头（`%` / `_` /
      // `escape` 三处语义对齐 + `standard_conforming_strings` 会让同一个模板发出不同 SQL）。
      //
      // 没有排除项时**原样复用** `params`（只查一次表名）：多传一个精确名单在语义上
      // 等价，但会把「范围由调用方声明」变成「范围由本次读到的表拍平」——
      // 两者的差别在「读表名」与「读列」之间有并发建表时可见。
      const narrowed = hasExclusions(options.excludeTables);
      const scopedRows = (await query.query(TABLES_SQL, params)).rows;
      const tableRows = narrowed
        ? scopedRows.filter((row) => !excluded(asString(row['name'])))
        : scopedRows;
      const keptNames = narrowed ? tableRows.map((row) => asString(row['name'])) : [];
      /**
       * 被 `excludeTables` **显式点名**排除的表名。
       *
       * ⚠️ 这与「不在 `keptNames` 里」**不是**同一个集合，而本包第一版把它们当成
       * 同一个，于是真库上立刻炸（`--exclude iot_device` 报
       * `iot_collection_state -> iot_driver_binding` 跨边界）。原因是本仓有两层范围：
       *
       * | 层 | 谁声明的 | 表数（真库） | 语义 |
       * | --- | --- | --- | --- |
       * | `tables` / `prefixes`（构造器） | 装配层 | 61 | 「模型管这些」 |
       * | `excludeTables`（调用参数） | 本次调用 | 61 里减去点名的 | 「这批连模型管的也不管」 |
       *
       * 61 张之外还有 92 张归**历史迁移链**，它们从头到尾没进过 `keptNames`。
       * 若把「不在 keptNames 里」当边界，那 92 张身上的外键全部算越界 ——
       * 实测真库有 6 条这样的边，于是**任何一次带 `--exclude` 的规划都必然抛错**，
       * 包括这次只是想排除一张表。跨边界闸于是从「保护」退化成「功能不可用」。
       *
       * 只有「本来在范围内、被这次调用点名剔除」才是真正需要闸的边界：那是调用方
       * 明确表达的「别管它」，而模型仍可能要求改它。
       */
      const excludedNames = narrowed
        ? scopedRows
            .map((row) => asString(row['name']))
            .filter((name) => excluded(name))
        : [];
      // 命中的表逐张报出去：调用方要能把它们并进 `ignored`，否则「配了排除项但
      // 一条都没命中」与「命中了一批」在输出上完全一样（见 `onExcludedTable` 注释）。
      if (options.onExcludedTable != null) {
        for (const name of excludedNames) options.onExcludedTable(name)
      }
      // ⚠️ 空数组在 `SCOPE_PREDICATE` 里的语义是「**该维度不限**」，不是「一张都不要」。
      // 于是「排除项把所有表都排掉了」会退化成「读全部表」—— 方向正好相反。
      // 这个形状只在调用方把 `excludeTables` 写成 `['*']` 一类时出现，但它一旦出现，
      // 症状是「说好不读的表全读进来了、还进了 diff」，比报错难查得多。
      if (narrowed && keptNames.length === 0) {
        return { tables: [] };
      }
      // 排除项落地成 `$2` 的**精确名单**（前缀维度置空）：`keptNames` 已经含前缀命中，
      // 再把前缀传下去只会重复命中同一批表。
      const scoped: ReadonlyArray<unknown> = narrowed ? [schemaName, keptNames, []] : params;
      const columns = await query.query(COLUMNS_SQL, scoped);
      const constraints = await query.query(CONSTRAINTS_SQL, scoped);
      const indexes = await query.query(INDEXES_SQL, scoped);
      // 跨出管理范围的外键边有**两个方向**，危险的也是两件不同的事
      // （见 `IntrospectionOptions.onExcludedReference` 的对照表）。分别取证：
      //
      // | 方向 | 从哪里读到 | 为什么不能从同一份结果里取 |
      // | --- | --- | --- |
      // | 受管表 M → 被排除表 E | 上面 `constraints.rows`（持有方 M 在 `keptNames` 里，本来就读了） | 不需要额外查询 |
      // | 被排除表 E → 受管表 M | **必须另查**：`CONSTRAINTS_SQL` 按持有方（`c.relname`）下推范围，E 不在 `keptNames` 里，所以 E 身上的约束一条都没读 |
      //
      // 第二行是本包第一版漏掉的：只报了 M→E，于是「别人指着你」这条边完全不可见。
      // 补查**不拉宽** `CONSTRAINTS_SQL` 的谓词（那会把被排除表的全部约束读进进程，
      // 与本文件一直坚持的「范围外的表连列都不该读」相悖），只单独取它需要的两列。
      //
      // 两张名单都必须是**显式排除的那批**，不是「不在 keptNames 里的一切」——
      // 后者的真库后果见 `excludedNames` 的注释。
      if (excludedNames.length > 0 && options.onExcludedReference != null) {
        const excludedSet = new Set(excludedNames);
        // 正向：持有方在范围内（`constraints.rows` 只含 keptNames 的持有方），
        // 被指向方**被显式排除**。
        for (const row of constraints.rows) {
          const referenced = row['referenced_table'];
          if (referenced != null && excludedSet.has(asString(referenced))) {
            options.onExcludedReference(asString(row['table_name']), asString(referenced));
          }
        }
        // 反向：持有方**被显式排除**、指向的表在范围内。
        // 谓词用两份精确名单（`$2` = 被排除、`$3` = 保留），于是**不需要**把 glob
        // 翻成 SQL（`excludeTables` 支持 RegExp，翻不过去）—— glob 只在挑名单时用了一次。
        const inbound = await query.query(INBOUND_REFERENCES_SQL, [schemaName, excludedNames, keptNames]);
        for (const row of inbound.rows) {
          options.onExcludedReference(asString(row['table_name']), asString(row['referenced_table']));
        }
      }
      const structural = new Set(this._options.structuralTables ?? []);
      for (const row of tableRows) {
        if (row['kind'] === 'p' || row['inherited'] === true) {
          // 显式声明的结构性表：跳过结构同步（不参与 diff），但仍可读它的列。
          if (structural.has(asString(row['name']))) continue;
          throw diagnostic('unsupported_structure', row['name'], diagnostic('structure_table'));
        }
      }
      for (const row of columns.rows) {
        if (row['generated'] || row['custom_collation'] === true) {
          throw diagnostic(
            'unsupported_structure',
            `${row['table_name']}.${row['name']}`,
            diagnostic('structure_column'),
          );
        }
      }
      for (const row of constraints.rows) {
        const unsupportedForeignKey =
          row['kind'] === 'f' &&
          ((row['referenced_schema'] && row['referenced_schema'] !== schemaName) ||
            (row['update_action'] && row['update_action'] !== 'a') ||
            row['initially_deferred'] === true);
        const unsupported =
          row['kind'] === 'x' ||
          row['validated'] === false ||
          (row['kind'] === 'c' && row['no_inherit'] === true) ||
          row['nulls_not_distinct'] === true ||
          unsupportedForeignKey ||
          (row['kind'] !== 'f' && row['deferrable'] === true);
        if (unsupported) {
          throw diagnostic(
            'unsupported_structure',
            `${row['table_name']}.${row['name']}`,
            diagnostic('structure_constraint'),
          );
        }
      }
      // 结构性表**仍在结果里**：它必须参与列级对比，否则 differ 会把它当成
      // 「库里没有这张表」而生成 crate table（实测踩到：`iot_aggregate_telemetry`
      // 被排除后，规划器要重建它）。排除的只有「结构校验」与「DDL 里的建/删表」，
      // 后者由 planner 的 `structuralTables` 在 diff 之后拦下。
      return assemble(tableRows, columns.rows, constraints.rows, indexes.rows);
    } catch (e) {
      throw diagnostic('introspector_postgres_1', schemaName, asError(e));
    }
  }
}

// ---- SQL -------------------------------------------------------------------

/**
 * 受管范围谓词 —— 四条 catalog 查询共用，且**必须共用**。
 *
 * `$2` 是全名数组（空数组 = 该维度不限）、`$3` 是前缀数组（同上）。各自独立判断，
 * 而不是把两者合成一个数组再 `startsWith`：本仓有 `iot_device` 与 `iot_device_data`
 * 这类互为前缀的表名，合成之后「管 `iot_device`」会静默变成「管 `iot_device*`」。
 * 完整的踩坑经过见 `planner.ts` 的 `ManagedScope`。
 *
 * 这里也不做通配符：谓词用的是 `=` 与 `starts_with()`，没有 LIKE 的 `%` / `_` 语义。
 * 这同时避开了 `escape '\\'` 在 `standard_conforming_strings` 开关之间行为不一致的坑
 * （同一个模板字符串在两种配置下会发出不同的 SQL，实测踩到 `syntax error at or near "escape"`）。
 *
 * 谓词引用 `c.relname`：四条 SQL 都用 `c` 作目标表的别名，改名时要一起改。
 */
const SCOPE_PREDICATE = `(cardinality($2::text[]) = 0 or c.relname = any($2::text[]))
  and (cardinality($3::text[]) = 0
       or exists (select 1 from unnest($3::text[]) as p(prefix) where starts_with(c.relname, p.prefix)))`;

/** 查询包含分区表以便明确拒绝；视图不在模型管理范围内。 */
const TABLES_SQL = `
select c.relname as name, c.relkind as kind,
       exists (select 1 from pg_inherits inh where inh.inhrelid = c.oid or inh.inhparent = c.oid) as inherited
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = $1
  and ${SCOPE_PREDICATE}
  and c.relkind in ('r', 'p')
order by c.relname
`;

const COLUMNS_SQL = `
select
  c.relname as table_name,
  a.attname as name,
  format_type(a.atttypid, a.atttypmod) as type,
  not a.attnotnull as nullable,
  a.attnum as ordinal,
  pg_get_expr(d.adbin, d.adrelid) as default_expr,
  a.attidentity as identity,
  coalesce(to_jsonb(a)->>'attgenerated', '') as generated,
  a.attcollation <> typ.typcollation as custom_collation,
  col_description(c.oid, a.attnum) as comment
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_type typ on typ.oid = a.atttypid
join pg_namespace n on n.oid = c.relnamespace
left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where n.nspname = $1
  and ${SCOPE_PREDICATE}
  -- 'r' 普通表 + 'p' 分区父表。**不能只写 'r'**：声明式分区表的父表 relkind 是 'p'，
  -- 只认 'r' 会让它的列一条都读不到，于是「库里有这张表、但一列都没有」——
  -- differ 会据此生成 9 条 add column（实测 iot_aggregate_telemetry 全部 13 列被重加）。
  and c.relkind in ('r', 'p')
  and a.attnum > 0
  and not a.attisdropped
order by c.relname, a.attnum
`;

/**
 * contype: p=主键 u=唯一 f=外键 c=CHECK（x=排他，暂不纳入）
 * confdeltype: a=no action r=restrict c=cascade n=set null d=set default
 */
const CONSTRAINTS_SQL = `
select
  c.relname as table_name,
  con.conname as name,
  con.contype as kind,
  con.condeferrable as deferrable,
  con.condeferred as initially_deferred,
  con.convalidated as validated,
  con.connoinherit as no_inherit,
  coalesce((to_jsonb(ci)->>'indnullsnotdistinct')::boolean, false) as nulls_not_distinct,
  con.confupdtype as update_action,
  fn.nspname as referenced_schema,
  con.confdeltype as delete_action,
  pg_get_constraintdef(con.oid) as definition,
  (
    select array_agg(a.attname::text order by k.ord)
    from unnest(con.conkey) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
  ) as columns,
  fc.relname as referenced_table,
  (
    select array_agg(a.attname::text order by k.ord)
    from unnest(con.confkey) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum
  ) as referenced_columns
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_class fc on fc.oid = con.confrelid
left join pg_namespace fn on fn.oid = fc.relnamespace
left join pg_index ci on ci.indexrelid = con.conindid
where n.nspname = $1
  and ${SCOPE_PREDICATE}
  and con.contype in ('p', 'u', 'f', 'c', 'x')
order by c.relname, con.conname
`;

/** 跨边界的入向外键：持有方**在范围外**、被指向方**在范围内**。
 *
 * 只在配了 `excludeTables` 时执行（见 `introspect()` 的注释：另一个方向本来就读到了）。
 * `$2` 是筛选后的精确表名名单；持有方用 `<> all($2)` 取补集，所以不必把 glob 翻成 SQL。
 */
const INBOUND_REFERENCES_SQL = `
select c.relname as table_name, fc.relname as referenced_table
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
join pg_class fc on fc.oid = con.confrelid
join pg_namespace fn on fn.oid = fc.relnamespace
where n.nspname = $1
  and fn.nspname = $1
  and con.contype = 'f'
  and c.relname = any($2::text[])
  and fc.relname = any($3::text[])
order by c.relname
`;

/** 独立索引：排除主键索引与约束背后的索引（那些由约束表达） */
const INDEXES_SQL = `
select
  c.relname as table_name,
  i.relname as name,
  ix.indisunique as is_unique,
  (am.amname <> 'btree' or ix.indexprs is not null or ix.indnkeyatts <> ix.indnatts
   or not ix.indisvalid or not ix.indisready
   or coalesce((to_jsonb(ix)->>'indnullsnotdistinct')::boolean, false)
   or exists (select 1 from unnest(ix.indoption) opt where opt <> 0)
   or exists (select 1 from unnest(ix.indclass) as cls(class_oid) join pg_opclass op on op.oid = cls.class_oid where not op.opcdefault)
   or exists (select 1 from unnest(ix.indkey, ix.indcollation) as k(attnum, coll_oid) join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum where k.coll_oid <> a.attcollation)) as unsupported,
  pg_get_expr(ix.indpred, ix.indrelid) as predicate,
  (
    select array_agg(a.attname::text order by k.ord)
    from unnest(ix.indkey) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum
  ) as columns
from pg_index ix
join pg_class i on i.oid = ix.indexrelid
join pg_am am on am.oid = i.relam
join pg_class c on c.oid = ix.indrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = $1
  and ${SCOPE_PREDICATE}
  and c.relkind in ('r', 'p')
  and not ix.indisprimary
  and not exists (
    select 1 from pg_constraint con where con.conindid = ix.indexrelid
  )
order by c.relname, i.relname
`;

// ---- 组装 -------------------------------------------------------------------

type Row = Record<string, unknown>;

function assemble(
  tableRows: ReadonlyArray<Row>,
  columnRows: ReadonlyArray<Row>,
  constraintRows: ReadonlyArray<Row>,
  indexRows: ReadonlyArray<Row>,
): Schema {
  const columnsByTable = new Map<string, Array<Column>>();
  for (const row of columnRows) {
    const table = asString(row['table_name']);
    const list = columnsByTable.get(table) ?? [];
    list.push(toColumn(row));
    columnsByTable.set(table, list);
  }

  const constraintsByTable = new Map<string, Array<Constraint>>();
  for (const row of constraintRows) {
    const constraint = toConstraint(row);
    if (constraint == null) {
      continue;
    }
    const table = asString(row['table_name']);
    const list = constraintsByTable.get(table) ?? [];
    list.push(constraint);
    constraintsByTable.set(table, list);
  }

  const indexesByTable = new Map<string, Array<Index>>();
  for (const row of indexRows) {
    const table = asString(row['table_name']);
    const list = indexesByTable.get(table) ?? [];
    list.push(toIndex(row));
    indexesByTable.set(table, list);
  }

  return {
    tables: tableRows.map((row) => {
      const name = asString(row['name']);
      return {
        name,
        columns: columnsByTable.get(name) ?? [],
        constraints: constraintsByTable.get(name) ?? [],
        indexes: indexesByTable.get(name) ?? [],
      };
    }),
  };
}

function toColumn(row: Row): Column {
  const defaultExpr = row['default_expr'] == null ? undefined : asString(row['default_expr']);
  const identity = asString(row['identity']);
  return {
    name: asString(row['name']),
    type: normalizeType(asString(row['type'])),
    nullable: row['nullable'] === true,
    // 长度/精度已编码在 type 字符串里（"varchar(50)" / "numeric(10, 2)"），不重复承载
    length: undefined,
    default: defaultExpr,
    // identity 列（generated ... as identity）或 serial（默认值 nextval）都算自增
    autoIncrement:
      identity === 'a' || identity === 'd' || (defaultExpr?.startsWith('nextval(') ?? false),
    ordinal: Number(row['ordinal']),
    comment: row['comment'] == null ? undefined : asString(row['comment']),
  };
}

function toConstraint(row: Row): Constraint | null {
  const name = asString(row['name']);
  const columns = asStringArray(row['columns']);
  switch (asString(row['kind'])) {
    case 'p':
      return { kind: 'PRIMARY_KEY', name, columns, implicit: undefined };
    case 'u':
      return { kind: 'UNIQUE', name, columns, implicit: undefined };
    case 'f': {
      const onDelete = toOnDelete(asString(row['delete_action']));
      return {
        kind: 'FOREIGN_KEY',
        name,
        columns,
        referencedTable: asString(row['referenced_table']),
        referencedColumns: asStringArray(row['referenced_columns']),
        onDelete,
        deferrable: row['deferrable'] === true,
        // ORM 侧级联语义在数据库里不可见，由 ON DELETE 反推（diff 只比较 onDelete）
        cascade: toCascade(onDelete),
        implicit: undefined,
      };
    }
    case 'c':
      return {
        kind: 'CHECK',
        name,
        // PG 的 CHECK 是任意表达式，不是「列 in 值集」；values 无对应来源
        values: [],
        expression: checkExpression(asString(row['definition'])),
        implicit: undefined,
      };
    default:
      // 排他约束等：migrate 的 IR 不表达，跳过
      return null;
  }
}

function toIndex(row: Row): Index {
  return {
    name: asString(row['name']),
    ...(row['unsupported'] === true ? { unsupported: 'POSTGRES_SPECIAL_INDEX' } : {}),
    columns: asStringArray(row['columns']),
    unique: row['is_unique'] === true,
    predicate: row['predicate'] == null ? undefined : asString(row['predicate']),
  };
}

/**
 * 受管范围 → SQL 过滤用的参数。
 *
 * 判据必须与规划器内存侧的 `isManaged()` **逐字相同**：全名用 `=`、前缀用 `startsWith`。
 * 两边同源是刻意的 —— 若这里多筛掉一张、那里少筛掉一张，症状是「planner 认为受管、
 * introspector 却没读到」，diff 会把它当成「库里没有这张表」而生成 create table。
 *
 * 返回定长二元组 `[全名数组, 前缀数组]`，与 {@link SCOPE_PREDICATE} 的 `$2` / `$3` 对应。
 * 定长（而不是返回可选参数）是为了让「多筛一个维度却少绑一个参数」在类型层就报错。
 */
/**
 * 调用点是否给了排除项 —— 决定走不走两阶段读取。
 *
 * 单独判一次而不是看 `createTableMatcher()` 的结果：匹配器是「表名 → 是否排除」的
 * 函数，没有「一共排不排除任何东西」的等价可判定形式（空数组与 `undefined` 都表示
 * 不排除，但一个调用了 compile、一个没有）。
 */
function hasExclusions(patterns: ReadonlyArray<unknown> | undefined): boolean {
  return patterns != null && patterns.length > 0;
}

export function scopeParams(
  tables: ReadonlyArray<string> | undefined,
  prefixes: ReadonlyArray<string> | undefined,
): readonly [ReadonlyArray<string>, ReadonlyArray<string>] {
  return [[...(tables ?? [])], [...(prefixes ?? [])]];
}


// ---- 归一化 -----------------------------------------------------------------

/**
 * 把 `format_type()` 的输出规范成与 ts-grm `PostgresDriver.typeName()` 一致的写法。
 * 只做「等价写法」归一化，不改变语义 —— 见文件头注释第 1 点。
 */
export function normalizeType(raw: string): string {
  if (raw === 'timestamp with time zone') {
    return 'timestamptz';
  }
  const numeric = /^numeric\((\d+),(\d+)\)$/.exec(raw);
  if (numeric != null) {
    return `numeric(${numeric[1]}, ${numeric[2]})`;
  }
  return raw;
}

/** `${'CHECK ((expr))'}` → `expr`（剥掉前缀与最外层括号） */
function checkExpression(definition: string): string {
  const prefix = 'CHECK ';
  if (!definition.startsWith(prefix)) {
    return definition;
  }
  const body = definition.slice(prefix.length).trim();
  if (body.startsWith('(') && body.endsWith(')')) {
    return body.slice(1, -1);
  }
  return body;
}

/** pg 的 confdeltype → migrate 的 OnDelete */
function toOnDelete(code: string): OnDelete {
  switch (code) {
    case 'c':
      return 'CASCADE';
    case 'n':
      return 'SET_NULL';
    case 'd':
      return 'SET_DEFAULT';
    case 'r':
      return 'RESTRICT';
    default:
      return 'NO_ACTION';
  }
}

/** migrate 的 OnDelete → ts-grm 的 ORM 级联语义（introspection 只能反推） */
function toCascade(onDelete: OnDelete): CascadeType {
  switch (onDelete) {
    case 'CASCADE':
      return 'DELETE';
    case 'SET_NULL':
      return 'SET_NULL';
    default:
      return 'NONE';
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function asStringArray(value: unknown): Array<string> {
  if (Array.isArray(value)) {
    return value.map((v) => asString(v));
  }
  // 实测：pg 只对已注册解析器的数组类型（如 text[]）返回 JS 数组；
  // array_agg(attname) 的类型是 name[]，会被原样返回成 "{a,b}" 字符串。
  // SQL 里已用 ::text 规避，这里再兜一层（introspection 是外部输入路径）。
  if (typeof value === 'string') {
    return parsePgArrayLiteral(value);
  }
  return [];
}

/** 解析 PG 数组字面量（`{a,b}` / `{"a b",c}`）；空数组 `{}` → [] */
function parsePgArrayLiteral(raw: string): Array<string> {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return [];
  }
  const body = trimmed.slice(1, -1);
  if (body === '') {
    return [];
  }
  return body.split(',').map((item) => {
    const s = item.trim();
    return s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replaceAll('""', '"') : s;
  });
}
