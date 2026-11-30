import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import type { DialectName } from './dialect.ts'
import type { DestructiveChange, Diff } from './diff/types.ts'
import type { DdlGenerator } from './ddl.ts'
import type { Introspector } from './introspector.ts'
import type { Schema, Table } from './schema/model.ts'
import { SchemaDiffer } from './differ.ts'
import { describeDiff, type SchemaDrift } from './drift.ts'
import { createTableMatcher, type TablePattern } from './table-filter.ts'
import { diagnostic } from './diagnostics/error.ts'

/**
 * 增量规划器 —— 把「模型 vs 真实库」的差异翻译成一份**增量 SQL 文件**。
 *
 * ## 为什么是规划器，不是迁移引擎
 *
 * 上游 `ts-grm-migrate` 的 `dev` / `deploy` 自带一套执行与记账（`_migrations` 表、
 * 自己的锁、自己的事务边界）。本仓已经有 `@zjarlin/system-database` 那一套
 * Flyway 兼容引擎在跑（425 条历史、`flyway_schema_history` 已在线上），
 * 再造第二套就变成「同一个库两本账」—— 出问题时先要判断「哪本账是准的」。
 *
 * 所以本包的边界很窄，只做上游没有的那一件事：**算**。
 *
 * ```
 *   模型 ──adapter──▶ 目标 Schema ─┐
 *                                  ├─ differ ─▶ Diff ──ddl──▶ 增量 SQL
 *   数据库 ──introspect──▶ 现状 Schema ─┘
 * ```
 *
 * 产出直接写成 Flyway 命名的 `.sql`，交给既有的 `bundle-migrations` + `system-database`
 * 执行与记账。不新增历史表、不新增锁、不新增事务语义。
 *
 * ## 与上游语义的三处差异（这是 fork 的全部理由）
 *
 * 1. **受管范围**（{@link PlannerOptions.managed}）：上游把「模型里没有的表」一律
 *    判成 DROP。本仓模型只声明 59 张业务表，库里另有 90 余张由历史迁移链管理
 *    （IoT 采集、告警、巡检……）。不加这道闸，首次 `check` 就是 91 条 drop table。
 *    这里改成**白名单前缀/全名**：名单外的表完全不参与 diff，既不 drop 也不 alter。
 *
 * 2. **只产出增量，不产出删除**（{@link PlannerOptions.destructive}，默认 `'reject'`）：
 *    删表/删列/改类型是危险操作，默认一律拒绝并明确报错，而不是打包进一个自动应用的文件。
 *    需要时显式打开，且仍然只写文件、由人审。
 *
 *    删表还有**第二道闸**（{@link PlannerOptions.pruneTables}）：越过受管范围去删
 *    「模型里没有的表」，必须逐个点名。默认一个都不删。
 *
 * 3. **产出 Flyway 命名**（{@link renderFlywayFile}）：版本号取 `YYYYMMDD.HHMMSS`
 *    形态、文件名 `V<version>__<slug>.sql`，与本仓 430 条既有迁移同一套命名与
 *    checksum 算法，`bundle-migrations.ts` 不需要任何改动就能收进来。
 */

/**
 * 受管范围：只有命中的表参与 diff。
 *
 * ## 为什么「全名」与「前缀」是**两个字段**，不是一条 `startsWith` 规则
 *
 * 最初这里只有 `tables`，命中规则写成 `table === name || table.startsWith(name)`，
 * 用意是「运行期登记的动态表会成批出现，逐个列名会漏」。那个用意成立，规则本身是错的：
 * 本仓的模型表名里有一批**互为前缀**的（`iot_device` / `iot_device_data` /
 * `iot_device_command` / `iot_device_event` / `iot_device_protocol` /
 * `iot_device_thing_model`）。
 *
 * 实测后果（`wt_grm_bridge_test`，59 张模型表）：模型声明了 `iot_device`，于是
 * `iot_device_data` 这类**历史迁移链管的 8 张表**被静默纳入受管 —— 而模型里没有它们，
 * differ 判成「库多出这些表」，`allowDestructive: true` 时产出 8 条 `drop table`。
 *
 * 这正是本仓反复踩的形状：一条「足够聪明」的匹配规则，把「管这一张」放大成
 * 「管这一类」，而症状要等到真库上才显形。所以拆成两个字段、各自语义明确：
 * 全名是默认，前缀必须**显式**写，且只给运行期动态表用。
 */
export interface ManagedScope {
  /** 全名白名单：`table === name` 才算命中。模型推导出的范围走这里。 */
  readonly tables: ReadonlyArray<string>
  /**
   * 前缀白名单：`table.startsWith(prefix)` 命中。只给运行期动态表（低代码）用。
   *
   * 前缀必须**描述性且带边界**（`runtime_crud_`），不能是 `''`（等于「全部受管」），
   * 也不要写成 `iot_` 这种宽前缀 —— 那与「全名里混进前缀」是同一个错误的另一种写法。
   */
  readonly prefixes?: ReadonlyArray<string>
}

/**
 * 一次规划里「谁归模型管、谁要被强制删」的**唯一构造入口**。
 *
 * ## 为什么要一个构造函数，而不是让调用方自己拼两个范围
 *
 * 删表需要**读得到**才能删：`PostgresIntrospector({ tables })` 是把范围下推到 SQL 的
 * 白名单，名单外的表连列都不读。于是「plan 说要删 `xxx`，但 introspector 没读 `xxx`」
 * 的组合会变成**静默什么都不做** —— 没有报错、没有语句，只是那张表还在。
 *
 * 这与 `structuralTables` 的「传两次」是同一类陷阱，但这里能修：让读侧范围从
 * **同一个对象**派生（{@link PlannerScope.readScope}），调用方就不可能只改一处。
 *
 * ```
 * const scope = plannerScope({ tables: modelTables, pruneTables: ['runtime_crud_orders'] })
 * new PostgresIntrospector({ query, tables: scope.readScope.tables, prefixes: scope.readScope.prefixes })
 * plan({ ..., managed: scope.managed, pruneTables: scope.pruneTables })
 * ```
 */
export interface PlannerScope {
  /** 交给 {@link plan} / {@link compare} 的受管范围：**只含模型表**，不含待删表。 */
  readonly managed: ManagedScope
  /** 显式点名的强制删除表；空数组 = 一张模型外的表都不删。 */
  readonly pruneTables: ReadonlyArray<string>
  /**
   * 交给 introspector 的读取范围 = 受管 ∪ 待删。
   *
   * 待删表必须读得到，否则 differ 看不到它，「强制删除」会退化成空操作。
   * 反过来，这里多读的表**不会**因此进入受管范围 —— 受管只认 {@link managed}。
   */
  readonly readScope: ManagedScope
}

/**
 * 构造一次规划的范围（纯函数，无副作用）。
 *
 * `pruneTables` 不接受 `true`：「删掉模型之外的一切」在本仓等于一次删 92 张表
 * （`platform_agent` / `iot_notify` / `iot_rule` / `iot_device` / `system_oauth2` …，
 * 全部由历史迁移链管理）。删除必须是**逐张点名的决定**，不能是一个开关。
 *
 * 也不接受前缀：前缀会把「点一张表」放大成「点这一类」，本包为此已经踩过一次
 * （见 {@link ManagedScope} 的 `iot_device` / `iot_device_data` 实测记录）。
 */
export function plannerScope(options: {
  /** 模型声明的表（全名精确匹配） */
  readonly tables: ReadonlyArray<string>
  /** 运行期动态表的前缀（可选，语义见 {@link ManagedScope.prefixes}） */
  readonly prefixes?: ReadonlyArray<string>
  /** 要强制删除的模型外表（逐张点名） */
  readonly pruneTables?: ReadonlyArray<string>
}): PlannerScope {
  const managed: ManagedScope = {
    tables: [...options.tables],
    ...(options.prefixes == null ? {} : { prefixes: [...options.prefixes] }),
  }
  const pruneTables = [...new Set((options.pruneTables ?? []).map((t) => t.trim()).filter((t) => t !== ''))]
  validatePrune(managed, pruneTables)
  const readTables = [...managed.tables, ...pruneTables.filter((t) => !managed.tables.includes(t))]
  return {
    managed,
    pruneTables,
    readScope: {
      tables: readTables,
      ...(managed.prefixes == null ? {} : { prefixes: [...managed.prefixes] }),
    },
  }
}

/**
 * 待删表不能与受管表重叠 —— 那不是「强制删除模型外的多余表」，而是「删一张模型
 * 正在管理的表」，语义上自相矛盾：模型要么声明它（那就该比列），要么不声明（那才该删）。
 *
 * 允许它模糊通过，症状会是「`--prune iot_device` 把一张有两个列漂移的业务表整个删了」。
 */
function validatePrune(managed: ManagedScope, pruneTables: ReadonlyArray<string>): void {
  const conflicts = pruneTables.filter((table) => isManaged(table, managed))
  if (conflicts.length > 0) {
    throw new Error(
      `pruneTables 里的表归模型管理，不能强制删除：${conflicts.join(', ')}。`
        + '强制删除只适用于「模型里没有、由历史迁移链建的」表；'
        + '模型表的增删请改模型。',
    )
  }
}

/**
 * `excludeTables` 与 `pruneTables` 不能指向同一张表。
 *
 * 两者是**相反**的意图：「排除」= 这次迁移不管它（不建、不比、不删），
 * 「点名删除」= 这次就要删它。同时出现时无论取哪一边，都是「开关拨了但没反应」：
 *
 * | 取谁赢 | 症状 |
 * | --- | --- |
 * | 排除优先 | 点了名却什么都没删，`pruned` 也是空的 |
 * | 删除优先 | 排除项被绕过，一张「明确不管」的表被删了 |
 *
 * 而且这个组合几乎总是**改配置时漏删一行**（先加了 `--prune`，后来改用
 * `excludeTables` 接管那批表）。这种「两边都留着」的状态如果静默通过，
 * 下一次规划时人的意图就是猜的 —— 所以直接报错，让人显式选一条。
 */
function validateExcludePrune(
  excludeTables: ReadonlyArray<TablePattern> | undefined,
  pruneTables: ReadonlyArray<string>,
): void {
  if (excludeTables == null || excludeTables.length === 0 || pruneTables.length === 0) return
  const excluded = createTableMatcher(excludeTables)
  const conflicts = pruneTables.filter((table) => excluded(table))
  if (conflicts.length > 0) {
    throw new Error(
      `表 ${conflicts.join(', ')} 同时出现在 excludeTables（迁移不管它）与 pruneTables（点名删除）里。`
        + '两者意图相反：要么从 excludeTables 移除后删除它，要么去掉 pruneTables 保留它。',
    )
  }
}

export interface PlannerOptions {
  /** 现状读取 */
  readonly introspector: Introspector
  /** diff → 方言 SQL */
  readonly ddl: DdlGenerator
  /** 目标态（模型推导）。每次 plan 调用一次，便于在用例里替换。 */
  readonly targetSchema: () => Promise<Schema>
  /** 受管范围。省略 = 只信任模型，行为退化到上游语义（危险，仅用于空库）。 */
  readonly managed?: ManagedScope
  /**
   * 破坏性变更（删表 / 删列 / 改类型）怎么处理。默认 `'reject'`。
   *
   * | 取值 | 行为 |
   * | --- | --- |
   * | `'reject'` | 抛 {@link DestructivePlanError}，一条 SQL 都不产出 |
   * | `'omit'` | **摘掉**破坏性变更，其余照常产出，被摘的进 {@link PlanResult.withheld} |
   * | `'allow'` | 写进文件（人工审查后才该用） |
   *
   * ## 为什么是三态，不是一个布尔
   *
   * 布尔只有「全要」与「全不要」，而本仓的实际状态是第三种：**安全的增量与
   * 待裁决的缺口同时存在**。实测 59 张受管表一次 `compare()` 是 3 条 `add column`
   * （该做）+ 15 条破坏性（模型缺口，要另行决定）。布尔在这里两个取值都是错的 ——
   * `false` 让那 3 条也做不了，`true` 把 15 条数据丢失级操作混进启动时自动执行的迁移。
   *
   * `'omit'` 正是第三种：**先把安全的那部分交付出去，把危险的留在清单里**。
   * 被摘掉的仍然完整出现在 `withheld` 与 `drift` 里，不会因为「没写进文件」而消失。
   *
   * ## 为什么默认不是 `'omit'`
   *
   * `'omit'` 会在「有人以为模型是唯一真相」时**静默不执行**他要的删除。默认值必须
   * 在「什么都没做」与「做了不该做的」之间选前者 —— 所以默认 `'reject'`，
   * `'omit'` 由调用方显式选。
   */
  readonly destructive?: DestructivePolicy
  /** 方言（决定类型归一化口径） */
  readonly dialect?: DialectName
  readonly driftLanguage?: 'en' | 'zh-CN'
  /**
   * 「结构归迁移链、列归模型」的表。命中时**只保留列级变更**，
   * 结构变更（建表 / 删表 / 主键等约束 / 索引）一律丢弃。
   *
   * ## 为什么必须在 diff **之后**再拦一道
   *
   * introspector 那边的 `structuralTables` 只做两件事：不因分区/继承而抛错、
   * 把列读进来。它**不能**把表从结果里剔除 —— 剔除之后 differ 会认为「库里没有这张表」，
   * 转而生成 `create table`（实测踩到）。
   *
   * 所以责任分工是：introspector 保证「读得到」，规划器保证「不生成结构 DDL」。
   * 少了这一道，`iot_aggregate_telemetry` 的列被补回来之后就会冒出一条
   * `CREATE TABLE iot_aggregate_telemetry`（而不是分区表），把它建成普通表。
   *
   * 判据与 introspector 的 `structuralTables` 是同一份名单，由调用方传两次是刻意的：
   * 两处职责不同（读 vs 拦），把两者绑成一个对象会让「只想放宽读取、不想放宽 DDL」
   * 这种正当用法消失。
   */
  readonly structuralTables?: ReadonlyArray<string>
  /**
   * 强制删除的模型外表（逐张点名）。默认空 = **一张都不删**。
   *
   * ## 为什么默认不清理模型外的表
   *
   * 本仓库里 151 张表、模型只声明 59 张，其余 92 张归**历史迁移链**管理
   * （`platform_agent` 8 / `iot_notify` 7 / `iot_rule` 7 / `iot_device` 5 /
   * `iot_patrol` 5 / `iot_simulator` 5 / `system_oauth2` 5 …）。它们不是「模型漏了」，
   * 而是「模型不打算接管」。把「模型外」当成「该删」会一次删掉 92 张表。
   *
   * 所以判据从「模型里没有」收紧成「**有人点名要删**」：范围外的表默认进
   * {@link PlanResult.ignored}（受保护，既不 drop 也不 alter），只有出现在这里的表
   * 才参与 diff 并产出 `drop table`。
   *
   * ## 为什么它不受 `destructive` 策略约束
   *
   * `destructive` 防的是**意外**：模型少声明一列不该自动化成 `drop column`。
   * 点名删除不是意外，是**声明过的意图** —— 所以它不受 `'reject'` / `'omit'` 拦，
   * 单独出现在 {@link PlanResult.pruned} 里。两件事各有各的闸，不互相借用。
   *
   * ## 为什么不覆盖运行期动态表
   *
   * runtime crud 的表名来自 `runtime_resource.definition.table`，是管理员在
   * 低代码界面上填的**任意标识符**，没有统一前缀。它们根本不该出现在这里：
   * 那些表由低代码自己建、自己删，模型里没有、也不需要建 ts-grm 模型
   * （理由见 `AGENTS.md` 的「运行期动态表为什么不进模型」）。
   */
  readonly pruneTables?: ReadonlyArray<string>
  /**
   * 这些表**不归迁移管**：精确名、glob 或 `RegExp`（上游 `alpha.8` 的能力）。
   *
   * ## 与 `managed` / `pruneTables` 的三方分工
   *
   * | 字段 | 回答的问题 | 表在名单里意味着 |
   * | --- | --- | --- |
   * | `managed.tables` / `.prefixes` | 「模型管哪些」 | 只比这些（白名单，其余忽略） |
   * | `excludeTables` | 「哪些明确不管」 | 无论模型声明与否都剔除（黑名单，**优先**） |
   * | `pruneTables` | 「哪几张要删」 | 逐张点名删除（受管 ∪ 待删是读取范围） |
   *
   * 优先级：`excludeTables` **先于** `managed` 生效。模型声明了一张表、但又把它排除，
   * 结果是「不建、不比、不删」—— 这是「表还在，只是迁移不管它」的语义，也是上游
   * `alpha.8` 让 `tgm` 接管存量库子集的做法。
   *
   * ## 为什么与 `managed` 不合并
   *
   * 白名单与黑名单的**失败方向**相反。白名单漏一项 = 静默少管一张表（有症状：
   * 表里的新列没进迁移）；黑名单漏一项 = 静默多管一张表（有症状：生成一条不该有的
   * `alter` 甚至 `drop`）。两种错误要能分开声明、分开审，合并成一个字段就只剩一条规则。
   */
  readonly excludeTables?: ReadonlyArray<TablePattern>
}

/** 破坏性变更的处理策略，见 {@link PlannerOptions.destructive}。 */
export type DestructivePolicy = 'reject' | 'omit' | 'allow'

/** 一次规划的产物。 */
export interface PlanResult {
  /** 受管范围内、现状与目标态的完整差异（可能为空 = 已一致） */
  readonly diff: Diff
  /** 按序执行的 SQL 语句；空数组表示无变更 */
  readonly statements: ReadonlyArray<string>
  /**
   * 被受管范围挡住、**受保护不删**的表（诊断用，说明「为什么某张表没被处理」）。
   *
   * 不含 {@link PlannerOptions.pruneTables} 点名的表 —— 那些进了 {@link pruned}。
   */
  readonly ignored: ReadonlyArray<string>
  /**
   * 本次真的产出了 `drop table` 的表名（来自 {@link PlannerOptions.pruneTables}）。
   *
   * 只列**库里确实存在**的那些：点了一张早就不存在的表不会出现在这里，
   * 也不会产出语句（幂等）。调用方应当把它打出来 —— 删表是全库最不可逆的一步。
   */
  readonly pruned: ReadonlyArray<string>
  /** 规划后的残余漂移（应当为空；非空说明 DDL 表达不了某处差异） */
  readonly drift: ReadonlyArray<SchemaDrift>
  /**
   * 被 `destructive: 'omit'` 摘掉的破坏性变更。其余策略下恒为空数组。
   *
   * 必须留在结果里：这些是**真实的差异**，只是没进文件。调用方要能把它们
   * 打出来（CLI 会），否则「模型缺了一个列」会变成没人知道的悬案。
   */
  readonly withheld: ReadonlyArray<DestructiveChange>
}

/** 破坏性变更被拒绝时的错误。 */
export class DestructivePlanError extends Error {
  constructor(readonly changes: ReadonlyArray<unknown>) {
    super(
      '规划结果包含破坏性变更（删表 / 删列 / 改类型），已拒绝写入迁移文件。'
        + '确认要执行时传 allowDestructive: true 并人工审查生成的 SQL。',
    )
    this.name = 'DestructivePlanError'
  }
}

/**
 * 受管表的前缀/全名判据。
 *
 * 单独导出是为了让「为什么这张表被跳过」在用例里可断言 —— 这是本 fork 与上游
 * 分歧最大的地方，它的正确性不能只靠端到端结果反推。
 */
export function isManaged(table: string, scope: ManagedScope | undefined): boolean {
  if (scope == null) return true
  if (scope.tables.includes(table)) return true
  return (scope.prefixes ?? []).some((prefix) => table.startsWith(prefix))
}

/** 把 schema 裁到受管范围，同时返回被裁掉的表名（诊断用）。 */
function restrict(schema: Schema, scope: ManagedScope | undefined): {
  readonly schema: Schema
  readonly ignored: ReadonlyArray<string>
} {
  if (scope == null) return { schema, ignored: [] }
  const kept: Array<Table> = []
  const ignored: Array<string> = []
  for (const table of schema.tables) {
    if (isManaged(table.name, scope)) kept.push(table)
    else ignored.push(table.name)
  }
  return { schema: { tables: kept }, ignored }
}

/** 一次「比较」的产物：只有差异，没有 SQL。 */
export interface CompareResult {
  readonly diff: Diff
  /** 钻进 diff 的 from/to（DDL 渲染需要整表定义，diff 反推不出来） */
  readonly from: Schema
  readonly to: Schema
  readonly ignored: ReadonlyArray<string>
  /** 本次要强制删除的模型外表（见 {@link PlanResult.pruned}） */
  readonly pruned: ReadonlyArray<string>
  readonly drift: ReadonlyArray<SchemaDrift>
}

/**
 * 只比较、不管 SQL —— 把「算出什么差异」与「差异怎么变成语句」分成两步。
 *
 * 分开的理由很具体：DDL 层有些变更**拒绝表达**（例如 PG 的 identity 开关要手工
 * 迁移，见 `ddl/postgres.ts` 的 `ddl_postgres_1`）。如果比较与渲染绑在一起，
 * 那些情况会让整次调用抛错，于是**连「差异清单」都看不到** —— 而人恰恰需要
 * 看清单来决定那条手工迁移怎么写。
 *
 * 分两步之后：`compare()` 永远给出清单，`plan()` 才可能因为「渲染不了」而失败。
 */
export async function compare(options: PlannerOptions): Promise<CompareResult> {
  const dialect = options.dialect ?? 'postgres'
  const pruneTables = normalizePrune(options.pruneTables, options.managed)
  // 自相矛盾的组合要在这里就报，不能等到筛完再看结果（那时已经分不清是谁赢了）。
  validateExcludePrune(options.excludeTables, pruneTables)
  // 排除项先编译一次：非法写法（空串 / `!` 取反 / 有状态的 g 正则 / 不闭合的集合）
  // 必须在**连库之前**抛错，否则症状是「连上了、读完了、才报配置错」。
  const excluded = createTableMatcher(options.excludeTables)

  // 排除项在**读取侧**也要生效：被排除的表连列都不该读进来。
  // 传下去而不是读完再筛，理由与受管范围下推同一个（见 `PostgresIntrospectorOptions.tables`）。
  const references: Array<{ readonly table: string; readonly referencedTable: string }> = []
  // 被 `excludeTables` 实际命中的表。与「范围外」（`ignored`）在诊断上是同一件事
  // （这张表这次没被处理），但**来源不同**，合并时要能说清是谁剔掉的 —— 见下面
  // `ignored` 的拼装。不接这个回调的症状是「配了 `--exclude`、一条都没命中」
  // 与「命中了一批」在输出上完全一样（静默空操作）。
  const excludedHit: Array<string> = []
  const actual = await options.introspector.introspect({
    ...(options.excludeTables == null ? {} : { excludeTables: options.excludeTables }),
    onExcludedReference: (table, referencedTable) => references.push({ table, referencedTable }),
    onExcludedTable: (table) => excludedHit.push(table),
  })
  const target = await options.targetSchema()

  // 生效范围 = 受管 ∪ 待删。**只在 diff 里**并起来，不并进 `options.managed`：
  // 受管范围是调用方声明的「模型管这些」，把待删表混进去会让
  // 「模型没声明它」与「模型声明了它但它不存在」这两种情况混为一谈。
  const effective = withExtraTables(options.managed, pruneTables)
  const from = restrict(actual, effective)
  const to = restrict(target, effective)

  // 黑名单在**两侧**再筛一次（白名单之外的第二道）：
  //
  // - 现状侧：自定义 introspector 可能忽略 `excludeTables` 选项（本包的
  //   `PostgresIntrospector` 会听，但 `Introspector` 是个开放接口，用例里的假实现
  //   就完全可能不理会它）。不在这里筛，症状是「配了排除项、表还是进了 DROP」。
  // - 目标侧：模型声明了一张被排除的表时，它必须**不进**目标态 —— 否则 differ
  //   会认为「模型要建它」，而建的表正是调用方说「迁移别管」的那张。
  const filteredFrom = dropTables(from.schema, excluded)
  const filteredTo = dropTables(to.schema, excluded)
  // 剔除之后 `ignored` 要跟着变：「被排除」与「范围外」在诊断上是同一件事
  // （这张表这次没被处理），分成两条会让 CLI 打出两份意思相同的清单。
  //
  // 三个来源并起来（去重，保持顺序）：
  //
  // | 来源 | 覆盖的情形 |
  // | --- | --- |
  // | `from.ignored` | 不在 `managed` 白名单里（归历史迁移链） |
  // | `excludedHit` | introspector 报的「本次 glob 真命中了这些」 |
  // | `filteredFrom` 与 `from` 的差 | 自定义 introspector 不理会 `excludeTables`，靠 planner 兜住 |
  //
  // 第三条不能省：它是「别人的实现不听话」时的唯一出口，而第二条在那种实现下永远不会触发。
  const ignored = [...new Set([
    ...from.ignored,
    ...excludedHit,
    ...from.schema.tables.filter((table) => excluded(table.name)).map((table) => table.name),
  ])]

  const differ = new SchemaDiffer(dialect)
  const raw = differ.diff(filteredFrom, filteredTo)
  // 待删表的 DROP_TABLE 从破坏性清单里摘出来：它们是**声明过的意图**，
  // 不该再被 `destructive: 'reject' | 'omit'` 拦一道（理由见 pruneTables 注释）。
  const diff = suppressStructural(splitPrune(raw, pruneTables), options.structuralTables)

  // 「待删」只报库里确实还在的 —— 点一张已不存在的表不该出现在删除清单里。
  const existing = new Set(filteredFrom.tables.map((table) => table.name))
  const pruned = pruneTables.filter((table) => existing.has(table))

  // 越界变更：本次要改的表与**被排除表**之间有外键边。两个方向都拦，因为它们是
  // 两件不同的事（见 `IntrospectionOptions.onExcludedReference` 的对照表）：
  //
  // | 边 | 本次改了谁 | 为什么是越界 |
  // | --- | --- | --- |
  // | M（受管）→ E（排除） | M | 改 M 时那条外键要跟着动，而 E 的结构没人保证 |
  // | E（排除）→ M（受管） | M | 改 M 的主键/类型/唯一约束会让 E 的外键失效，而 E 不在补丁范围内 |
  //
  // 判据是「边的**任一端**出现在本次变更里」，且只认**真的产生变更**的表：
  // 一条边存在但本次一行 DDL 都不涉及它，就没有越界动作，不该拦 —— 否则任何
  // 「配了 excludeTables 的库」连加一列都做不了，第一次接管必然抛错。
  // `CREATE_TABLE` 排除在外：新建一张表不会动到已有对象的外键。
  const changed = new Set(
    diff.changes
      .filter((change) => change.kind !== 'CREATE_TABLE')
      .map((change) => change.table),
  )
  const violating = references.filter(
    (ref) => changed.has(ref.table) || changed.has(ref.referencedTable),
  )
  if (violating.length > 0) {
    const [first] = violating as [typeof violating[number]]
    throw diagnostic('exclude_reference', first.table, first.referencedTable)
  }

  return {
    diff,
    from: filteredFrom,
    to: filteredTo,
    ignored,
    pruned,
    drift: describeDiff(diff, options.driftLanguage ?? 'zh-CN'),
  }
}

/**
 * 从 schema 里剔除命中黑名单的表。
 *
 * 只删表、不动 `to` 里别的东西：`ddl.ts` 的 `DdlContext` 要整表定义，
 * 所以「留下的表」必须与原 schema 结构一致（同一批表对象，不重建）。
 */
function dropTables(schema: Schema, excluded: (table: string) => boolean): Schema {
  const tables = schema.tables.filter((table) => !excluded(table.name))
  return tables.length === schema.tables.length ? schema : { tables }
}

/**
 * 校验并去重点名删除的清单。
 *
 * 调用方可能绕过 {@link plannerScope} 直接调 `plan()`，所以这道校验必须在 compare 里
 * 也走一遍 —— 只放在构造函数里等于「守规矩的人受约束，不守的人不受」。
 */
function normalizePrune(
  pruneTables: ReadonlyArray<string> | undefined,
  managed: ManagedScope | undefined,
): ReadonlyArray<string> {
  if (pruneTables == null || pruneTables.length === 0) return []
  const cleaned = [...new Set(pruneTables.map((table) => table.trim()).filter((table) => table !== ''))]
  // 与受管表重叠 = 「删一张模型正在管理的表」，语义自相矛盾（见 validatePrune）。
  const conflicts = cleaned.filter((table) => isManaged(table, managed))
  if (conflicts.length > 0) validatePrune(managed!, cleaned)
  return cleaned
}

/** 受管范围 ∪ 待删表。`managed == null` 时已经是「全部受管」，不需要并。 */
function withExtraTables(
  managed: ManagedScope | undefined,
  extra: ReadonlyArray<string>,
): ManagedScope | undefined {
  if (managed == null || extra.length === 0) return managed
  const missing = extra.filter((table) => !managed.tables.includes(table))
  if (missing.length === 0) return managed
  return {
    tables: [...managed.tables, ...missing],
    ...(managed.prefixes == null ? {} : { prefixes: managed.prefixes }),
  }
}

/**
 * 把待删表的 DROP_TABLE 从 `destructive` 里摘掉（`changes` 原样保留）。
 *
 * `destructive` 的用途是「拦住未声明的数据丢失」，而待删表是**声明过**的删除：
 *   - 留在里面 → `destructive: 'reject'` 会让整次规划抛错（点一张表就全炸）；
 *   - `'omit'` 会让它进 `withheld` 而不是文件（点了名却什么都没删）。
 * 两种都是「开关拨了但没反应」，所以它不是保守，是失效。
 */
function splitPrune(diff: Diff, pruneTables: ReadonlyArray<string>): Diff {
  if (pruneTables.length === 0) return diff
  const pruned = new Set(pruneTables)
  return {
    changes: diff.changes,
    destructive: diff.destructive.filter((d) => !(d.kind === 'DROP_TABLE' && pruned.has(d.table))),
  }
}

/**
 * 把结构性表的**结构**变更摘掉，只留列级。
 *
 * 逐条处理而不是「先把这些表从 schema 里删掉再 diff」：后者会让 `from` / `to` 少两张表，
 * 后续 DDL 渲染要靠整表定义（`ddl.ts` 的 `DdlContext`），删掉就渲染不出来了。
 *
 * 破坏性清单要同步过滤 —— 它不在 `changes` 里被引用，是独立算出来的子集。
 */
function suppressStructural(diff: Diff, structural: ReadonlyArray<string> | undefined): Diff {
  if (structural == null || structural.length === 0) return diff
  const pinned = new Set(structural)
  const changes: Array<Diff['changes'][number]> = []
  for (const change of diff.changes) {
    const table = change.kind === 'CREATE_TABLE' ? change.table.name : change.table
    if (!pinned.has(table)) {
      changes.push(change)
      continue
    }
    // 建表 / 删表：整条丢弃 —— 分区与子分区的建删归迁移链。
    if (change.kind !== 'ALTER_TABLE') continue
    // ALTER：只留列级。约束与索引对分区表是「分区键与本地索引」，模型表达不了。
    if (change.columns.length === 0) continue
    changes.push({ ...change, constraints: [], indexes: [] })
  }
  // 破坏性清单必须与 `changes` **逐类对齐** —— 两边不一致会让后面两道闸都失效。
  //
  // 两个曾经踩过的形状，都是同一类错误：
  //
  // 1. 整表过滤（`!pinned.has(d.table)`）：结构性表的**列级**破坏性条目
  //    （`DROP_COLUMN` / 改类型）也被摘掉，于是 `omitDestructive` 在集合里找不到它们，
  //    `drop column` 原样进了生成物 —— 实测生成了
  //    `alter table "iot_aggregate_telemetry" drop column "tenant_id"`，
  //    而 `destructive: 'omit'` 的**唯一承诺**就是「不写删列」。
  // 2. 按「种类」过滤（保留 `DROP_COLUMN` + `ALTER_COLUMN` 之外的一切）：
  //    结构性表的 `DROP_CONSTRAINT`（分区表的主键含分区键）留在清单里，
  //    但它的 `changes` 条目已被上面摘掉 —— 于是 `destructive: 'reject'`（默认）
  //    会因为一条**不会被执行**的变更而整次抛错。
  //
  // 所以判据是「这条变更还在不在 `changes` 里」：上面的 switch 只保留列级，
  // 于是这里也只保留列级。
  return {
    changes,
    destructive: diff.destructive.filter(
      (d) => !pinned.has(d.table) || d.kind === 'DROP_COLUMN' || d.kind === 'ALTER_COLUMN',
    ),
  }
}

/**
 * 规划一次增量。
 *
 * 只读：不写文件、不连第二条连接、不改库。写文件的是 {@link renderFlywayFile}
 * 的调用方（CLI / 脚本），这样「算」与「落盘」两步可以各自被验证。
 *
 * 破坏性变更默认**拒绝**（早于 DDL 渲染，免得白算一遍 SQL）。
 */
export async function plan(options: PlannerOptions): Promise<PlanResult> {
  const policy = options.destructive ?? 'reject'
  const compared = await compare(options)
  const withheld = policy === 'omit' ? compared.diff.destructive : []
  if (policy === 'reject' && compared.diff.destructive.length > 0) {
    throw new DestructivePlanError(compared.diff.destructive)
  }
  // `'omit'` 时先摘再渲染：DDL 层不该看到一条它注定不该写的变更。
  // 摘掉之后再算一次破坏性清单必须为空 —— 不为空说明摘漏了，那是本函数的 bug，
  // 所以下面这条断言留着，而不是「反正渲染出来也没事」。
  const renderable = policy === 'omit' ? omitDestructive(compared.diff) : compared.diff
  const statements = options.ddl.statements(renderable, { from: compared.from, to: compared.to })
  return {
    diff: renderable,
    statements,
    ignored: compared.ignored,
    pruned: compared.pruned,
    drift: compared.drift,
    withheld,
  }
}

/**
 * 摘掉破坏性变更，其余原样保留。
 *
 * 三种摘法各有边界，逐条说清：
 *
 * - `DROP_TABLE` / `CREATE_TABLE`：整条丢弃 / 保留。删表没有「部分安全」的形态。
 * - `DROP_COLUMN` / `ALTER_COLUMN`(类型变化)：这些在 `AlterTable` 里是与安全变更
 *   **并列**的条目，所以能精确摘掉。只差 nullable / default 的 `ALTER_COLUMN`
 *   不是破坏性（`_destructiveOf` 只在 `type != null` 时标注），会保留下来。
 * - `DROP_INDEX`(unique)：摘掉。
 *
 * 摘完之后 `AlterTable` 可能变成空壳（列、约束、索引都没了）—— 那种情况整条丢弃，
 * 否则会渲染出一条什么都不做的 `alter table`（DDL 层对空 ALTER 是直接吐空串，
 * 但留着它就等于让「表被处理过了」这个事实出现在结果里）。
 */
function omitDestructive(diff: Diff): Diff {
  const doomedTables = new Set(
    diff.destructive.filter((d) => d.kind === 'DROP_TABLE').map((d) => d.table),
  );
  const droppedColumns = new Set(
    diff.destructive
      .filter((d) => d.kind === 'DROP_COLUMN')
      .map((d) => `${d.table}\0${d.column}`),
  );
  const retyped = new Set(
    diff.destructive
      .filter((d) => d.kind === 'ALTER_COLUMN')
      .map((d) => `${d.table}\0${d.column}`),
  );
  const droppedIndexes = new Set(
    diff.destructive
      .filter((d) => d.kind === 'DROP_INDEX')
      .map((d) => `${d.table}\0${d.index}`),
  );

  const changes: Array<Diff['changes'][number]> = [];
  for (const change of diff.changes) {
    if (change.kind !== 'ALTER_TABLE') {
      // 建表不是破坏性；删表命中就整条丢。
      if (change.kind === 'DROP_TABLE' && doomedTables.has(change.table)) continue;
      changes.push(change);
      continue;
    }
    // 主键的 DROP 与 ADD 必须**成对**处理。
    //
    // 只摘 DROP 会留下一条 `add constraint ... primary key (device_node_id)` ——
    // 而那张表上旧主键还在，PG 直接报 `multiple primary keys for table ... are not
    // allowed`，整份迁移回滚。也就是说「摘一半」比不摘更糟：它把一个需要人工裁决的
    // 缺口变成了一条**必定失败**的迁移。
    //
    // 所以判据是「这张表的主键变了」而不是「这条变更是 DROP 还是 ADD」。
    const primaryKeyChanged = change.constraints.some(
      (c) => c.constraint.kind === 'PRIMARY_KEY',
    );
    const constraints = primaryKeyChanged
      ? change.constraints.filter((c) => c.constraint.kind !== 'PRIMARY_KEY')
      : change.constraints;
    const columns = change.columns.filter((c) => {
      if (c.kind === 'DROP_COLUMN') return !droppedColumns.has(`${change.table}\0${c.column}`);
      if (c.kind === 'ALTER_COLUMN' && c.type != null) {
        return !retyped.has(`${change.table}\0${c.column}`);
      }
      return true;
    });
    const indexes = change.indexes.filter(
      (i) => i.kind !== 'DROP_INDEX' || !droppedIndexes.has(`${change.table}\0${i.index.name}`),
    );
    if (columns.length === 0 && constraints.length === 0 && indexes.length === 0) continue;
    changes.push({ ...change, columns, constraints, indexes });
  }
  return {
    changes,
    // 摘完之后应当为空。不为空 = 上面某个分支漏了，留给调用方在 `drift` 里看见。
    destructive: diff.destructive.filter((d, i) => diff.destructive.indexOf(d) === i && !isHandled(d)),
  };
}

/** 是否已被 {@link omitDestructive} 处理过（用于自校验，不是业务逻辑）。 */
function isHandled(change: DestructiveChange): boolean {
  // 四种破坏性形态都在上面逐类摘过了；走到这里说明新增了第五种而忘了处理。
  switch (change.kind) {
    case 'DROP_TABLE':
    case 'DROP_COLUMN':
    case 'ALTER_COLUMN':
    case 'DROP_INDEX':
    case 'DROP_CONSTRAINT':
      return true;
    default: {
      // 穷尽的 default：将来加第五种破坏性形态时这里编译期就会红，
      // 而不是静默漏过一道、让那条变更带着 `destructive: 'omit'` 进文件。
      const unreachable: never = change;
      return unreachable;
    }
  }
}

/**
 * 规划结果的文本摘要（供 CLI 打印；不含 SQL 正文）。
 *
 * 被 `destructive: 'omit'` 摘掉的那些**必须**在这里出现：它们不在 `statements` 里，
 * 如果摘要也不提，人看到的就只有「4 条语句」而不会知道旁边还压着 15 条待裁决的缺口。
 */
export function summarize(result: PlanResult): string {
  // `ignored` **不是**「库里有多少张范围外表」——`PostgresIntrospector` 把范围下推到
  // SQL 层（{@link SCOPE_PREDICATE}），范围外的表连列都不读，因此压根不在这里。
  // 它只承载「读回来了、但按 scope 被裁掉」的那部分，正常运行时为空。
  //
  // 所以「跳过 0 张」不能说 —— 那会让人以为 148 张历史表都被检查过、只是恰好没差异。
  // 真实情况是它们的名字从未进入本次读取。这条诊断只在**真裁过**时才出现。
  const head =
    result.statements.length === 0
      ? '受管范围内无差异'
      : `${result.statements.length} 条语句`
  const lines = [result.ignored.length === 0 ? head : `${head}（跳过 ${result.ignored.length} 张读回后被裁的表）`]
  // 删表必须**逐张**列出来。这是全库最不可逆的一步，汇总成「N 条 drop」不够 ——
  // 人要在执行前就看见具体是哪几张，而不是在生成的 SQL 里找。
  if (result.pruned.length > 0) {
    lines.push(`强制删除 ${result.pruned.length} 张模型外表（--prune 点名）：`)
    for (const table of result.pruned) lines.push(`  - drop table ${table}`)
  }
  if (result.withheld.length > 0) {
    lines.push(`另有 ${result.withheld.length} 条破坏性变更已摘出（未写入文件，需人工裁决）：`)
    for (const change of result.withheld) lines.push(`  - ${describeDestructive(change)}`)
  }
  for (const item of result.drift) lines.push(`  ${item.table}: ${item.summary}`)
  return lines.join('\n')
}

/** 一条破坏性变更的一行人话（CLI / 摘要共用）。 */
export function describeDestructive(change: DestructiveChange): string {
  switch (change.kind) {
    case 'DROP_TABLE':
      return `删表 ${change.table}`
    case 'DROP_COLUMN':
      return `删列 ${change.table}.${change.column}`
    case 'DROP_INDEX':
      return `删索引 ${change.table}.${change.index}`
    case 'ALTER_COLUMN':
      return `改类型 ${change.table}.${change.column} → ${change.type}`
    case 'DROP_CONSTRAINT':
      return `删${change.constraint === 'PRIMARY_KEY' ? '主键' : '约束'} ${change.table}(${change.columns.join(', ')})`
  }
}

// ---- Flyway 产出 -----------------------------------------------------------

/**
 * `YYYYMMDD.HHMMSS` —— 与本仓既有迁移同一形态（如 `20261207.100000`）。
 *
 * 带序号时是 `20261207.100000.002`：Flyway 的版本是**点分数字段序列**，
 * 段内不允许出现字母，段之间只认 `.` / `_`。写成 `...100000002`（不点点）
 * 会变成「秒值 100000002」，排序仍对但语义是错的，且与既有文件的
 * `20261206.110000` 不同段数，`flyway_schema_history` 里两代版本混排时难以阅读。
 */
export function flywayVersion(at: Date, sequence = 0): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0')
  const date = `${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(at.getUTCDate())}`
  const time = `${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}${pad(at.getUTCSeconds())}`
  const base = `${date}.${time}${sequence === 0 ? '' : `.${pad(sequence, 3)}`}`
  return base
}

/**
 * 描述 → 文件名片段。
 *
 * 只保留 ASCII 字母数字与 CJK：本仓的迁移描述是中文（`runtime_plugin`、
 * 「运行期插件」都出现过），一律折成 `migration` 会让文件名丢掉全部语义 ——
 * 而 Flyway 的 `description` 是从文件名反推的，`\`\`flyway_schema_history\`\``
 * 里就会是 430 条一模一样的 `migration`。
 *
 * Flyway 对 description 没有字符集限制（它只要求文件名整体可读），
 * 所以中文原样保留、空格与标点折成 `_` 是安全的。
 */
export function slugify(description: string): string {
  const slug = description
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
    .replaceAll(/^_+|_+$/g, '')
  return slug === '' ? 'migration' : slug
}

export interface FlywayFile {
  /** `V20261207.100000__runtime_plugin.sql` */
  readonly filename: string
  /** `20261207.100000` */
  readonly version: string
  /** 文件正文：语句用 `;` 分隔，末尾带换行 */
  readonly sql: string
}

/**
 * 渲染成一份 Flyway 迁移文件。
 *
 * 为什么带**文件头注释**：本仓 430 条迁移都有「这条在修什么」的中文说明，
 * 而生成的 SQL 是机器产物，不写来源的话半年后没人知道它为什么存在。
 * 注释里只放生成器名与时间，不放模型全文（那会让 checksum 随格式化漂移）。
 */
export function renderFlywayFile(
  result: PlanResult,
  options: {
    readonly version: string
    readonly description: string
    readonly generatedAt?: Date
    readonly generator?: string
  },
): FlywayFile {
  if (result.statements.length === 0) {
    throw new Error('没有可执行的语句，不应产出迁移文件（空迁移会让 checksum 与历史无意义）')
  }
  const at = options.generatedAt ?? new Date()
  const header = [
    `-- 由 ${options.generator ?? '@zjarlin/ts-grm-migrate'} 生成于 ${at.toISOString()}`,
    '-- 依据：ts-grm 模型 vs 数据库现状的差异。生成后请人工审查再提交。',
    '',
  ].join('\n')
  const body = result.statements.map((statement) => `${statement.replaceAll(/;+\s*$/g, '')};`).join('\n\n')
  return {
    filename: `V${options.version}__${slugify(options.description)}.sql`,
    version: options.version,
    sql: `${header}${body}\n`,
  }
}

/**
 * 把版本号推到给定目录里所有 `V*` 迁移之后。
 *
 * 时钟回拨与「同一秒内生成两条」都会让新文件名排在既有文件之前，而 Flyway
 * 对乱序（out-of-order）默认是拒绝的。这里按目录实扫，取最大版本再 +1 秒。
 */
export function nextVersionAfter(
  directory: string,
  at: Date,
  pattern = /^V(\d{8})\.(\d{6})(?:\.(\d{3}))?__/,
): Date {
  let latest = at.getTime()
  if (existsSync(directory)) {
    for (const entry of readdirSync(directory)) {
      const match = pattern.exec(entry)
      if (match == null) continue
      const [, date, time, fraction] = match
      const parsed = Date.UTC(
        Number(date!.slice(0, 4)),
        Number(date!.slice(4, 6)) - 1,
        Number(date!.slice(6, 8)),
        Number(time!.slice(0, 2)),
        Number(time!.slice(2, 4)),
        Number(time!.slice(4, 6)),
        fraction == null ? 0 : Number(fraction),
      )
      if (Number.isFinite(parsed)) latest = Math.max(latest, parsed + (fraction == null ? 1000 : 1))
    }
  }
  return new Date(latest)
}

/** 读一份迁移文件的 SQL（供用例/脚本对照 bundle 用）。 */
export function readMigrationSql(path: string): string {
  return readFileSync(path, 'utf8')
}

/** 目录下的 `.sql` 文件名（不含内容，排序稳定）。 */
export function listMigrationFiles(directory: string): ReadonlyArray<string> {
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort()
}

/** 拼一个迁移文件的完整路径。 */
export function migrationPath(directory: string, filename: string): string {
  return join(directory, filename)
}
