import { Context, type Fiber } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import { RuntimeResource, grmModelOf } from '@zjarlin/entity-model/backend'
import {
  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  type DbSession,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import { postgresDriver } from '@zjarlin/grm-db/postgres'

/**
 * 运行时 CRUD 的用例夹具：一条**真的** ts-grm 连接 + 真 sql.js / 真 PostgreSQL。
 *
 * ## 为什么夹具现在也走 ts-grm
 *
 * 迁移前这里是 `platform-db` 的 `sqljsDriver.connect()` + `setEntities(...)`
 * （TypeORM 元数据）。功能包已经不再 import TypeORM，夹具若还绑着它会造成两种假象：
 *
 * 1. 「测试全绿」里有一半的语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO example_record …')` 成功不证明 `db.pages()` 找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「功能包迁完了吗」是两件事，混在一起
 *    会让人以为还有业务代码在用 TypeORM。
 *
 * 所以照抄 `system-post/tests/support/database.ts` 的 `openPostSqlite()`：
 * 真 `Context` + `root.plugin(Db, …)` + `registerModels()` + `ready()`，
 * 断言的是**被测服务手里那条连接**。
 *
 * ## 三个必须成立的顺序点
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：列名例外挂在**命名策略**上，
 *    `prop` 没有列名入口，晚给会得到「驼峰属性被当列名」的 `no such column`；
 * 2. 登记表的模型（`RuntimeResource`）与一个不参与被测逻辑的静态模型必须在
 *    `ready()` **之前**注册 —— `ready()` 会 `createGlobalFilterManager(entities())`
 *    建一次过滤器快照，而 `db.transaction()` 对「零模型」是显式抛错
 *    （`grm-db: 没有任何已注册模型，无法构造客户端`）；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `grm-db: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃；
 *    PostgreSQL 的 `query()` 也不接受一整个串里的多条语句（实测 `42601`）。
 *
 * ## `Database` 为什么不是裸 `Db`
 *
 * 用例要准备夹具（灌种子行、读回原始行、查行数），那些都是**裸 SQL** —— 而生产代码
 * 不许写裸 SQL 正是本轮的目标之一。所以夹具包一层：`db` 是被测的 ts-grm 服务，
 * `query()` 是**夹具专用**的裸 SQL 入口（占位符按方言翻译），`dialect` / `close` 同理。
 * 把这两件事分开，用例里的 `db.query` 一眼就能认出是「准备 / 断言」，不是被测行为。
 */
export interface RuntimeDatabase {
  /** 被测的 ts-grm 服务（`new RuntimeCrud(db)` 吃的就是它）。 */
  readonly db: Db
  /** 夹具专用的裸 SQL（`?` 占位符按方言翻成 `$n`）。**不经过被测代码**。 */
  query<R extends object = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ rows: R[]; rowCount: number }>
  /** 方言名（断言里要按方言分支时用，例如 sql.js 上 `numeric` 只有 double 精度）。 */
  readonly dialect: 'postgres' | 'sqlite'
  /** 事务会话（断言「同一会话能看到未提交的写」时用）。 */
  transaction<T>(fn: (session: DbSession) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/**
 * `runtime_resource` 与其余四张夹具表。
 *
 * `runtime_resource` 逐字对齐 `V20261112_170000__runtime_resource.sql`（SQLite 方言）。
 * 其余四张是**夹具专用表**：只承载「六种字段类型 × 租户 × 只读列」的组合，生产里没有
 * 这几张表，所以没有迁移可抄 —— 但列类型（`TEXT` / `INTEGER` / `NUMERIC` / `TIMESTAMP`）
 * 与真实表的写法一致，sql.js 的类型亲和性行为才与线上相同。
 *
 * 命名不叫 `orders`：`backend-ts` 的契约夹具已经用了那个名字，两处同名会让
 * 「读这份 DDL 猜生产表结构」的人多一次误判。
 */
const SCHEMA = `
CREATE TABLE runtime_resource (
  code TEXT PRIMARY KEY,
  definition TEXT NOT NULL
);

CREATE TABLE example_record (
  id TEXT NOT NULL,
  tenant_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  serial BIGINT NOT NULL,
  readonly_value TEXT,
  nested_owner TEXT,
  flag INTEGER,
  happen_at TIMESTAMP,
  PRIMARY KEY (id)
);

CREATE TABLE decimal_record (
  id INTEGER NOT NULL,
  amount NUMERIC,
  PRIMARY KEY (id)
);

CREATE TABLE datetime_record (
  id INTEGER NOT NULL,
  happen_at TIMESTAMP,
  start_date DATE,
  start_time TIME,
  PRIMARY KEY (id)
);

CREATE TABLE serial_record (
  id INTEGER NOT NULL,
  label TEXT,
  PRIMARY KEY (id)
);

CREATE TABLE generated_record (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT
);

-- 带**守卫触发器**的表：更新与删除都被库拒绝，对齐生产里 iot_rule_version /
-- iot_model_document 的形状（发布后的版本不许改）。触发器在
-- openRuntimeSqlite() / openRuntimePostgres() 里**单独**建 —— 它的函数体里
-- 带语句分隔符，放进这段按分隔符切开的 DDL 会被切成两半。
-- 注意：本段在模板字符串里 —— 不要写反引号，也不要写语句分隔符。
CREATE TABLE guarded_record (
  id INTEGER NOT NULL,
  label TEXT,
  PRIMARY KEY (id)
);

-- 对齐生产 system_mail_account 的形状：BIGINT 主键没有 DEFAULT 也没有
-- AUTOINCREMENT（Kotlin 侧靠应用层雪花号发号），外加一个「能写不能读」的口令列。
-- 这两条正是运行期 CRUD 之前表达不了的两件事。
-- 注意：本段在模板字符串里，不要写反引号。
CREATE TABLE snowflake_record (
  id INTEGER NOT NULL,
  host TEXT NOT NULL,
  password TEXT,
  create_time TIMESTAMP NOT NULL,
  PRIMARY KEY (id)
);

-- 对齐生产 iot_repair_task / iot_maintenance_plan 的形状：一批 NOT NULL 且
-- **没有库侧默认值**的技术列（JVM 时代由 service 在 insert 前填）。
-- 这是「服务端补值」那一组用例的夹具 —— 没有这些列就复现不出那个死角。
CREATE TABLE tech_column_record (
  id INTEGER NOT NULL,
  label TEXT,
  status INTEGER,
  version INTEGER NOT NULL,
  deleted INTEGER NOT NULL,
  create_time TIMESTAMP NOT NULL,
  creator INTEGER NOT NULL,
  tenant_id INTEGER,
  PRIMARY KEY (id)
);
`

/**
 * 登记表的描述符 —— 从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 * 生产路径上这张表由 `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册，
 * 所以夹具走 `grmModelOf(RuntimeResource)` 与生产同源。
 */
const REGISTRY_DESCRIPTOR: ModelDescriptor = grmModelOf(RuntimeResource)

/** 夹具给 `registerModels()` 用的 owner 名（与生产装配层的不同，但语义相同）。 */
const MODEL_OWNER = 'system-runtime-crud-tests'

/**
 * 把一条 ts-grm 服务包成 {@link RuntimeDatabase}。
 *
 * `dispose` 是 Cordis fiber 的卸载函数：它关掉池、摘掉模型（`Db` 的构造函数里
 * `ctx.effect()` 挂着那两条），比手工 `close()` 更接近真实生命周期。
 */
function databaseOf(db: Db, dialect: 'postgres' | 'sqlite', dispose: () => Promise<void>): RuntimeDatabase {
  return {
    db,
    dialect,
    query<R extends object = Record<string, unknown>>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<{ rows: R[]; rowCount: number }> {
      // 夹具自己写 `?`（与迁移前那份夹具逐字相同），按方言翻成 `$n`。
      // `Db.connection().query()` 是驱动原语，**不做**这层翻译。
      const connection = db.connection()
      return connection.query<R>(
        connection.placeholder === 'numbered' ? numberedPlaceholders(text) : text,
        params,
      )
    },
    transaction: (fn) => db.transaction(fn),
    close: dispose,
  }
}

/**
 * 把一条 SQL 里的 `?` 逐个换成 `$1`、`$2`……
 *
 * 只看**代码位**，跳过单引号串：夹具的 DDL 与 INSERT 里都有 `'` 括起来的字面量，
 * 把判定写成「整串盲替换」就等于埋一颗「以后某个字面量带了问号就错位」的雷。
 * SQL 的单引号转义是 `''`，这里照它处理。
 *
 * 为什么不直接 import `@zjarlin/grm-db/shared` 的 `toDialectPlaceholders()`：
 * 那是个只按方言名分支的纯函数，而本包的目标是「夹具与被测代码用**同一条**连接」。
 * 连接自己已经声明了 `placeholder`（`'numbered' | 'positional'`），照它翻就是夹具与
 * 驱动同源；抄一份方言判断则要维护第二份「postgres 用 $n」的知识。
 * 这一段与 `system-foundation/tests/support/database.ts` 的 `numberedPlaceholders()`
 * 同一件事（那边先写，本夹具照抄）。
 */
function numberedPlaceholders(sql: string): string {
  let next = 0
  let inString = false
  let out = ''
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index]
    if (char === "'") {
      // `''` 是转义的单引号，两个字符一起跳过（否则闭合状态会翻错）。
      if (inString && sql[index + 1] === "'") {
        out += "''"
        index += 1
        continue
      }
      inString = !inString
      out += char
      continue
    }
    if (char === '?' && !inString) {
      next += 1
      out += `$${next}`
      continue
    }
    out += char
  }
  return out
}

/**
 * 纯内存 sql.js 库，接进 ts-grm。
 *
 * 描述符登记两处都不能漏：
 * - `REGISTRY_DESCRIPTOR` 走 `registerModels()`（登记表有静态模型，`queries()` 要它）；
 * - `SYSTEM_POST_PROBE` 那份「只为让 `transaction()` 不报零模型」的替身也走
 *   `registerModels()`（`db.transaction()` 的 `openContext()` 要至少一个模型）。
 *
 * 运行期表（`example_record` 之类）**不登记** —— 它们由被测的 `RuntimeCrud`
 * 在第一次查库时按登记自己 `useDescriptors()`，那正是要验的行为。
 */
export async function openRuntimeSqlite(): Promise<RuntimeDatabase> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors([REGISTRY_DESCRIPTOR]),
    },
  })
  const db = root.grmDb
  // `registerDescriptors()` 给「有模型的那份」补描述符：`modelOfDescriptor()` 自己会登记，
  // 但 `registerModels()` 收的是模型，不经过它 —— 少这一步 `queries()` 会报「没有对应的描述符」。
  registerDescriptors([REGISTRY_DESCRIPTOR])
  db.registerModels(MODEL_OWNER, [modelOfDescriptor(REGISTRY_DESCRIPTOR)])
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  /**
   * 守卫触发器**单独**建：函数体里有分号，塞进上面那段按 `;` 切分的 DDL 会被切断
   * （`BEGIN SELECT RAISE(ABORT,'…');` 会被切成两段，语法错）。
   *
   * 这一条是**判据**，不是布景：没有它，「库里的守卫拒绝了一次写」这件事在
   * sql.js 这一侧根本发生不了，`SQLITE_CONSTRAINT_TRIGGER` 也就永远测不到 ——
   * 而 PG 侧那一格（`P0001`）在修前是 500。两边必须同时有这个守卫，
   * 对拍才是在比同一件事（见 `dialect-parity.test.ts` 的「守卫」那一节）。
   */
  // 用 `raw.exec()` 而不是 `db.connection().query()`：驱动那条路走 `prepare()`，
  // 而 sql.js 的 `prepare()` **只准备第一条语句**（`BEGIN SELECT RAISE(…)` 之后
  // 的 `END` 被丢掉），报的是 `Nothing to prepare`。`exec()` 会按分号切分整段。
  //
  // **两条触发器，不是一条**：`BEFORE UPDATE OR DELETE` 是 PostgreSQL 的扩展，
  // SQLite 的 `CREATE TRIGGER` 只收**一个**事件（文法
  // `{BEFORE|AFTER|INSTEAD OF} {DELETE|INSERT|UPDATE}`）。写成一条会报
  // `near "OR": syntax error` —— 实测。生产里的 SQLite 迁移也是分开写的
  // （`trg_iot_rule_version_no_update` / `_no_delete`）。
  for (const event of ['UPDATE', 'DELETE'] as const) {
    raw.exec(
      `CREATE TRIGGER trg_guarded_record_no_${event.toLowerCase()} BEFORE ${event} ON guarded_record
       BEGIN SELECT RAISE(ABORT,'Published guarded records are immutable'); END`,
    )
  }
  return databaseOf(db, 'sqlite', () => fiber.dispose())
}

/** 夹具自己那套 schema 的名字前缀。见 {@link openRuntimePostgres} 的文件头。 */
const FIXTURE_SCHEMA = 'rt_fixture'

/**
 * 同一份夹具的 **PostgreSQL** 版本（`TS_PG_URL` 门控）。
 *
 * ## 这个函数会 `DROP TABLE`，所以它**不能**跑在 public 上
 *
 * 2026-12-03 的事故：把 `TS_PG_URL` 指到共享对拍库 `wt_imp_jvm` 跑了一遍本包的
 * `bun test tests`，那份库里的 `runtime_resource` 当场只剩 7 条测试夹具 ——
 * **12 条 iot 生产登记全没了**（`iot_rule_version` / `iot_scada_asset` / `simulator`
 * / `iot_patrol_*` / `iot_maintenance_*` / `iot_malfunction` / `iot_repair_task` /
 * `iot_work_order`）。
 *
 * 原因有两层，两层都要修：
 *
 * 1. `DROP` 清单里有 `runtime_resource` —— 那是**生产表**，不是夹具表。它的建表语句
 *    在 `V20261112_170000__runtime_resource.sql` 里，夹具抄的是**同一张表的名字与形状**；
 * 2. 名字同、schema 也同（都是 `current_schema()` = `public`），于是「抄一份形状」与
 *    「毁掉原件」在 SQL 层面完全无法区分。
 *
 * 只修第 1 点（把 `runtime_resource` 从清单里去掉、改成 `CREATE TABLE IF NOT EXISTS`）
 * 是**不够**的：那条资源要能被写入，用例会往里插行、也会删行，指向真库时它仍在改
 * 生产数据。真正的隔离是第 2 点：**整份夹具跑在自己的 schema 里**。
 *
 * ## 隔离怎么做
 *
 * 建一条 `rt_fixture_<pid>_<n>` 的 schema，把 `search_path` 钉成「它 + `public`」：
 * - 建表落在它里面（`CREATE TABLE` 不带 schema 限定时按 `search_path` 第一项走）；
 * - `DROP TABLE` 也只可能落在它里面；
 * - `information_schema` 与 `pg_constraint` 的内省查询全用 `current_schema()`，
 *   于是内省看的是**这份夹具自己的表**，与 `public` 里同名的生产表无关。
 *
 * 调用方仍然可能把这个 URL 指到任意库（包括共享对拍库）—— 那时夹具只碰自己那套
 * schema，`public` 一个字节都不动。这一条由 {@link assertIsolatedSchema} 在**任何
 * 建表语句之前**验一次：`current_schema()` 必须是我们刚建的那个，否则直接抛错。
 * 「先验隔离、后动数据」是顺序上的硬要求 —— 反过来就又是同一场事故。
 *
 * ## 为什么不「每次跑都新建一个库」
 *
 * 建库要 `CREATEDB` 权限，而本仓的对拍账号（`water_treatment`）没有（实测
 * `rolcreatedb = false`）。schema 只需要 `CREATE` 权限，那个它有。
 *
 * ## 表名带 `rt_` 前缀是不够的
 *
 * 上一版注释写着「表名带上 `rt_` 前缀：测试库可能同时被别的包的对拍用着」——
 * 而清单里 `runtime_resource` / `example_record` 一个都没带前缀。注释描述的是意图，
 * `DROP` 清单才是事实；两者不一致时，出事的永远是清单。
 */
export async function openRuntimePostgres(url: string): Promise<RuntimeDatabase> {
  const schema = `${FIXTURE_SCHEMA}_${process.pid}_${++fixtureSequence}`
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      // `search_path` 必须由**连接串**带进去，不能建完连接再 `SET`：池里的会话是
      // 按需签出的，`SET` 只改当前那一份，下一条语句换一条会话就回到 `public`。
      url: withSearchPath(url, schema),
      // 池只开两个：夹具与用例共用一个进程，开大了会把本机 `pg-tst-252` 的
      // `max_connections` 吃满（其他包的用例同时在跑）。
      max: 2,
      connectionTimeoutMillis: 5_000,
      statementTimeoutMillis: 10_000,
      naming: namingOverridesOfDescriptors([REGISTRY_DESCRIPTOR]),
    },
  })
  const db = root.grmDb
  // postgres 不是内置驱动（根入口不能静态 import `pg`，否则浏览器产物整片失败）。
  db.useDriver(postgresDriver)
  registerDescriptors([REGISTRY_DESCRIPTOR])
  db.registerModels(MODEL_OWNER, [modelOfDescriptor(REGISTRY_DESCRIPTOR)])
  await db.ready()
  // 顺序是硬要求：先建 schema、再验「真的落在里面」，**之后**才允许出现任何
  // `DROP` / `CREATE`。反过来做就又是 2026-12-03 那场事故。
  //
  // 建完到验完之间抛错时会漏一条 schema：那时 `dispose` 还没被构造出来（它要
  // `schema` 已经验过才敢交给调用方），所以收尾必须写在这里。变异验证时实测过 ——
  // 把 `public` 加回 `search_path`，守卫正确报错，但留下一个空的
  // `rt_fixture_<pid>_1`。空的、没人用的 schema 不毁数据，但它会让下一次跑复用
  // 同一个名字（`fixtureSequence` 是新进程从 1 开始的），于是「干净起步」这件事
  // 不再成立。
  await db.connection().query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
  try {
    await assertIsolatedSchema(db, schema)
  } catch (error) {
    await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
    await fiber.dispose()
    throw error
  }
  const statements = [
    // 这份清单里 `runtime_resource` 是**生产表**的名字 —— 能这么写只有一个前提：
    // 上面那条 `assertIsolatedSchema()` 已经证明这条连接落在 `rt_fixture_*` 里。
    // 去掉这条 `DROP` 不是更安全的选择：`CREATE TABLE` 会在残留 schema 上直接撞
    // 「已存在」，而那让「重跑测试」变成手工清库。
    'DROP TABLE IF EXISTS example_record',
    'DROP TABLE IF EXISTS decimal_record',
    'DROP TABLE IF EXISTS datetime_record',
    'DROP TABLE IF EXISTS serial_record',
    'DROP TABLE IF EXISTS runtime_resource',
    `CREATE TABLE runtime_resource (
      code VARCHAR(255) PRIMARY KEY,
      definition TEXT NOT NULL
    )`,
    `CREATE TABLE example_record (
      id VARCHAR(255) NOT NULL,
      tenant_id BIGINT NOT NULL,
      name VARCHAR(255) NOT NULL,
      amount NUMERIC NOT NULL,
      serial BIGINT NOT NULL,
      readonly_value VARCHAR(255),
      -- **JSONB，不是 TEXT**：这一位是刻意与 SQLite 那一侧（TEXT）不同的。
      -- 用 TEXT 的话 pg 交回的就是文本，「驱动先 JSON.parse 一遍」那条差异
      -- 永远测不到 —— 真实缺陷（iot_scada_asset.content 存 "hello" 时整页 500）
      -- 正是在 JSONB 这一格现形的。见 backend/database-runtime.ts 的 descriptorOf。
      nested_owner JSONB,
      flag BOOLEAN,
      happen_at TIMESTAMP,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE decimal_record (
      id BIGINT NOT NULL,
      amount NUMERIC,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE datetime_record (
      id BIGINT NOT NULL,
      happen_at TIMESTAMP,
      start_date DATE,
      start_time TIME,
      PRIMARY KEY (id)
    )`,
    `CREATE TABLE serial_record (
      id BIGINT NOT NULL,
      label VARCHAR(255),
      PRIMARY KEY (id)
    )`,
    // 主键由库生成的那张表：PostgreSQL 走序列、sql.js 走 rowid。`returning`
    // 一条语句覆盖两种方言（`grm-db/tests/returning.test.ts` 各跑一遍）。
    `DROP TABLE IF EXISTS generated_record`,
    `CREATE TABLE generated_record (
      id BIGSERIAL PRIMARY KEY,
      label VARCHAR(255)
    )`,
    // 与 SQLite 侧同名同形，但主键**没有**序列：PostgreSQL 里 `BIGINT PRIMARY KEY`
    // 不会自增，不交值就撞 NOT NULL —— 这正是 `system_mail_account` 的行为，
    // 与 SQLite 的 rowid 别名语义形成对照（那是一处真实方言差异，不是夹具缺陷）。
    `DROP TABLE IF EXISTS tech_column_record`,
    `CREATE TABLE tech_column_record (
      id BIGINT NOT NULL,
      label VARCHAR(255),
      status INTEGER,
      version INTEGER NOT NULL,
      deleted INTEGER NOT NULL,
      create_time TIMESTAMP NOT NULL,
      creator BIGINT NOT NULL,
      tenant_id BIGINT,
      PRIMARY KEY (id)
    )`,
    `DROP TABLE IF EXISTS guarded_record`,
    `CREATE TABLE guarded_record (
      id BIGINT NOT NULL,
      label VARCHAR(255),
      PRIMARY KEY (id)
    )`,
    `DROP TABLE IF EXISTS snowflake_record`,
    `CREATE TABLE snowflake_record (
      id BIGINT NOT NULL,
      host VARCHAR(255) NOT NULL,
      password VARCHAR(255),
      create_time TIMESTAMP NOT NULL,
      PRIMARY KEY (id)
    )`,
  ]
  for (const statement of statements) {
    await db.connection().query(statement)
  }
  /**
   * 守卫触发器：与 sql.js 侧**逐字同义**（见 `openRuntimeSqlite()` 里那段注释）。
   * 生产里对得上的是 `V20260930_120000__iot_general_rule_engine.sql` 的
   * `iot_rule_version_immutable()` —— `plpgsql RAISE EXCEPTION`，默认 SQLSTATE `P0001`。
   */
  await db.connection().query(
    `CREATE OR REPLACE FUNCTION guarded_record_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'Published guarded records are immutable'; END; $$`,
  )
  await db.connection().query(
    `CREATE TRIGGER trg_guarded_record_immutable BEFORE UPDATE OR DELETE ON guarded_record
     FOR EACH ROW EXECUTE FUNCTION guarded_record_immutable()`,
  )
  return databaseOf(db, 'postgres', async () => {
    // 先拆自己那套 schema 再关池：反过来的话 `DROP SCHEMA` 要重新签一条会话，
    // 而池已经关了 —— `dispose()` 会以「连接已释放」失败，留下一条脏 schema。
    // 拆不掉也不是缺陷（`DROP … CASCADE` 对空 schema 同样安全），所以吞掉错误：
    // 夹具的失败应当由用例断言报出来，不该被收尾阶段的一条 `DROP` 掩盖。
    await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
    await fiber.dispose()
  })
}

/** 每次 `openRuntimePostgres()` 各用一个 schema 名（`pid` 之外再串一个序号）。 */
let fixtureSequence = 0

/**
 * 把 `search_path=<schema>,public` 并进连接串的 `options`，**不覆盖**已有的 `-c`。
 *
 * ## 为什么不用 `SET search_path`
 *
 * 池里的会话是按需签出的：`SET` 只改签出时那一条，下一条语句换一条会话就回到
 * `public`。夹具的 `DROP TABLE` 一旦在那条会话上执行，落点就是生产表 ——
 * 这正是事故的形状。
 *
 * ## `public` **不能**留在 `search_path` 里 —— 这是第二次踩同一颗雷
 *
 * 第一版写的是 `search_path=<schema>,public`，理由是「同名时第一项先命中」。
 * 那个理由对 `SELECT` / `CREATE` 成立，对 **`DROP TABLE IF EXISTS` 不成立**：
 * 未限定的表名会**逐个 schema 搜过去**，第一个不存在就继续往后找。
 *
 * 实测（2026-12-03，第二次事故）：schema 是空的，所以
 *
 * ```sql
 * DROP TABLE IF EXISTS runtime_resource   -- search_path = rt_fixture_1_1, public
 * ```
 *
 * `rt_fixture_1_1.runtime_resource` 不存在 → 继续找 `public.runtime_resource` →
 * **存在** → 删掉。`assertIsolatedSchema()` 那一关是**通过**的
 * （`current_schema()` 确实是 `rt_fixture_1_1`），于是守卫没拦住。
 *
 * 教训与上面那条守卫是同一件事的两半：**「写进哪里」和「删掉哪里」是两个问题**。
 * `current_schema()` 只回答前者。后者要求 `search_path` 里**根本不存在** `public`，
 * 让「往后找」无处可去。
 *
 * 去掉 `public` 不影响任何东西：`pg_catalog` 与 `information_schema` 是
 * PostgreSQL **隐式**搜索的，不在 `search_path` 里也一直可用（内省语句全靠它们）。
 *
 * ## 为什么不用 `--search_path=`
 *
 * 实测（`pg` 8.23 + 本机 PG）两种写法都能设进去，但 `-cname=value`（不带空格）
 * 是 libpq 文档里的**短选项**形式，`--name=value` 在某些 libpq 版本上不被接受。
 * 不用空格是为了避免走 `URLSearchParams` 的 `+` 编码那一层（`options` 按 shell
 * 分词，`+` 不是空格 —— 这条坑 `sessionTimeZoneOf()` 已经踩过一次）。
 */
function withSearchPath(url: string, schema: string): string {
  try {
    const parsed = new URL(url)
    const current = parsed.searchParams.get('options') ?? ''
    const addition = `-csearch_path=${schema}`
    parsed.searchParams.set('options', current.length === 0 ? addition : `${current} ${addition}`)
    // 只把 `options` 那一段的 `+` 换回 `%20`：其余的 `+`（base64、正则）不动。
    return parsed.toString().replace(/([?&]options=[^&]*)/, (segment) => segment.replaceAll('+', '%20'))
  } catch {
    // 连接串不合法时让 `pg` 自己报（它的错误带参数名与位置），这里不吞错、不改写。
    return url
  }
}

/**
 * 在**任何** `DROP` / `CREATE` 之前验一次：这条连接真的落在隔离 schema 里。
 *
 * ## 两条判据，缺一条就有一次真实事故
 *
 * | 判据 | 挡的是 | 只用前一条时漏掉的 |
 * | --- | --- | --- |
 * | `current_schema() == schema` | 设置没生效 / schema 还没建出来 | —— |
 * | `search_path` 里**没有** `public` | `DROP TABLE IF EXISTS` 顺着 search_path 往后找到生产表 | 第一次事故 |
 *
 * 实测第一次事故（2026-12-03）：`search_path = rt_fixture_1_1, public` 且
 * `current_schema()` 正确返回 `rt_fixture_1_1`，**第一条判据通过**；随后
 * `DROP TABLE IF EXISTS runtime_resource` 在空 schema 里找不到、继续往后找，
 * 把 `public.runtime_resource` 删掉了。
 *
 * `current_schema()` 回答的是「**写**到哪」，`DROP` 问的是「**能找到**哪」——
 * 这两个问题的答案在有后备 schema 时**不同**。所以这里必须分开验。
 *
 * 断言 `public` 不在列表里（而不是「第一项是 schema」）：`search_path` 里
 * 再多几个别的 schema 也无害 —— 只要生产表所在的那个不在里面。
 */
async function assertIsolatedSchema(db: Db, schema: string): Promise<void> {
  const result = await db.connection().query<{ current_schema: unknown; search_path: unknown }>(
    'select current_schema() as current_schema, current_setting(\'search_path\') as search_path',
  )
  const actual = String(result.rows[0]?.current_schema)
  const searchPath = String(result.rows[0]?.search_path ?? '')
  const entries = searchPath.split(',').map((entry) => entry.trim().replace(/^"|"$/g, ''))
  if (actual !== schema) {
    throw new Error(
      `system-runtime-crud 夹具：隔离 schema 没生效（期望 ${schema}，实际 ${actual}）。`
      + '夹具会 DROP TABLE，绝不能落在 public 上 —— 拒绝继续。',
    )
  }
  if (entries.includes('public')) {
    throw new Error(
      `system-runtime-crud 夹具：search_path 里有 public（${searchPath}）。`
      + '`DROP TABLE IF EXISTS` 会顺着 search_path 往后找到 public 里的生产表 —— 拒绝继续。',
    )
  }
}

/**
 * 登记表**自身**作为一种资源（生产迁移 `runtime_resource` 那条登记的同形副本）。
 *
 * 夹具需要它才能验证两件事：`runtime_resource` 的写入会先校验 definition
 * （{@link parseResource} 与编码一致性），以及删除登记行会摘掉对应的动态实体。
 * 生产登记的 `delete` 是空串（元数据管理页不提供删除，见 `bundle.ts` 里那条 `INSERT`）。
 * 空权限在 {@link allowed} 里是「该操作不提供」，连 `*:*` 都不放行 —— 所以夹具这里必须给一个
 * **真实权限值**，否则「删除登记行 → 摘掉动态实体」那条分支根本走不到。
 */
export const REGISTRY_RESOURCE = {
  code: 'runtime_resource',
  table: 'runtime_resource',
  id: 'code',
  permissions: {
    read: 'runtime_resource:read',
    create: 'runtime_resource:create',
    update: 'runtime_resource:update',
    // 与生产登记的差别只有这一处，理由见上方注释。
    delete: 'runtime_resource:delete',
  },
  option: {
    title: '元数据管理',
    rowKey: 'code',
    column: [
      {
        prop: 'code',
        type: 'input',
        storage: { column: 'code', type: 'string', nullable: false, create: true, update: false },
      },
      {
        prop: 'definition',
        type: 'textarea',
        storage: { column: 'definition', type: 'string', nullable: false, create: true, update: true },
      },
    ],
  },
} as const

/**
 * 主键**由数据库生成**的资源（登记里 `id` 的 `create` 为 false，客户端交不了它）。
 *
 * 存在的唯一理由是覆盖 `insertRow()` 里那条方言分支：PostgreSQL 用 `.returning()`
 * 取回序列值、sql.js 用 `last_insert_rowid()`（`InsertQueryBuilder.returning()`
 * 在 sql.js 上被 ORM 拒绝，见 `database-runtime.ts` 文件头第 1 条）。别的资源都显式
 * 提交主键，两条分支一条都走不到。
 */
export const GENERATED_RESOURCE = {
  code: 'GeneratedRecord',
  table: 'generated_record',
  id: 'id',
  permissions: {
    read: 'GET:/generated',
    create: 'POST:/generated',
    update: '',
    delete: '',
  },
  option: {
    title: '自增主键记录',
    column: [
      { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false } },
      { prop: 'label', type: 'input', storage: { column: 'label', type: 'string', nullable: true } },
    ],
  },
} as const

/**
 * 「long 主键 + 无默认值 + 隐藏列」的资源，对齐 `system_mail_account`。
 *
 * 三件事必须同时成立才能复现生产形状：主键是 `long`（不是 string，所以走不到 UUID
 * 那条补号分支）、登记为 `create: false`（客户端提交不了）、库里没有 DEFAULT/自增
 * （所以不补就是撞 NOT NULL）。`password` 则是「能写不能读」那一轴。
 */
export const SNOWFLAKE_RESOURCE = {
  code: 'SnowflakeRecord',
  table: 'snowflake_record',
  id: 'id',
  permissions: {
    read: 'GET:/snowflake',
    create: 'POST:/snowflake',
    update: 'PUT:/snowflake',
    delete: 'DELETE:/snowflake',
  },
  option: {
    title: '发号主键记录',
    column: [
      { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: false, update: false, generate: true } },
      { prop: 'host', type: 'input', storage: { column: 'host', type: 'string', nullable: false } },
      // 能写（新建账号要提交口令）但永不回显。
      { prop: 'password', type: 'password', storage: { column: 'password', type: 'string', nullable: true, read: false } },
      { prop: 'createTime', type: 'datetime', storage: { column: 'create_time', type: 'datetime', nullable: false } },
    ],
  },
} as const

/** 带租户列、六种字段类型齐全的示例资源。 */
export const EXAMPLE_RESOURCE = {
  code: 'ExampleRecord',
  table: 'example_record',
  id: 'id',
  tenantColumn: 'tenant_id',
  permissions: {
    read: 'GET:/example-record',
    create: 'POST:/example-record',
    update: 'PUT:/example-record',
    delete: 'DELETE:/example-record',
  },
  option: {
    title: '示例记录',
    column: [
      {
        prop: 'id',
        type: 'string',
        storage: { type: 'string', nullable: false, create: false, update: false },
      },
      { prop: 'name', type: 'input', storage: { type: 'string', nullable: false } },
      { prop: 'amount', type: 'number', storage: { type: 'decimal', nullable: false } },
      { prop: 'serial', type: 'number', storage: { type: 'long', nullable: false } },
      { prop: 'flag', type: 'switch', storage: { type: 'boolean', nullable: true } },
      {
        prop: 'happenAt',
        type: 'datetime',
        storage: { column: 'happen_at', type: 'datetime', nullable: true },
      },
      {
        prop: 'readonlyValue',
        type: 'input',
        storage: { column: 'readonly_value', type: 'string', nullable: true, create: false, update: false },
      },
      {
        // 嵌套对象列：Avue 用 `children` 描述子字段，落库只是一个 JSON 列。
        // 这里同时承担两件事：children 里的 storage 用来验证 metadata 的**递归**剥离，
        // 列本身的 json 类型用来验证查询筛选里的非法 JSON 被翻成 400。
        prop: 'nestedOwner',
        type: 'dynamic',
        storage: { column: 'nested_owner', type: 'json', nullable: true },
        children: [
          { prop: 'nestedCode', type: 'string', storage: { type: 'string', nullable: true } },
        ],
      },
    ],
  },
} as const

/** 无租户列的资源：验证「非租户资源不要求租户上下文」。 */
export const UNBOUND_RESOURCE = {
  code: 'UnboundRecord',
  table: 'serial_record',
  id: 'id',
  permissions: {
    read: 'GET:/unbound',
    create: 'POST:/unbound',
    update: 'PUT:/unbound',
    delete: 'DELETE:/unbound',
  },
  option: {
    title: '无租户记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
    ],
  },
} as const

/** 只读资源（没有写权限）：验证写接口在权限层就被拒，不会走到库。 */
export const READONLY_RESOURCE = {
  code: 'ReadonlyRecord',
  table: 'serial_record',
  id: 'id',
  permissions: { read: 'GET:/readonly', create: '', update: '', delete: '' },
  option: {
    title: '只读记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: false, update: false } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
    ],
  },
} as const

/** 十进制精度资源：验证 `numeric` 不在 sql.js 上被 CAST 成科学计数法。 */
/**
 * 对齐 `iot_repair_task` / `iot_maintenance_plan` 的**技术列**资源。
 *
 * 那批列的形态是「`NOT NULL` + 没有库侧默认值 + 客户端不该填」，JVM 时代由 service
 * 在 `insert` 前补（`version=0` / `deleted=0` / `create_time=now` / `creator=登录用户`）。
 * runtime CRUD 原来只有「库补」与「宿主发号」两条路，第三条没有 —— 于是这批表
 * 卡在「不开 create 就只读、开 create 就 400、挪成 create:true 就得用户瞎填」的死角。
 *
 * 这份登记用 `storage.default` / `storage.defaultFrom` 把四位声明出来。
 */
export const TECH_COLUMN_RESOURCE = {
  code: 'TechColumnRecord',
  table: 'tech_column_record',
  id: 'id',
  permissions: { read: 'GET:/tech', create: 'POST:/tech', update: 'PUT:/tech', delete: '' },
  option: {
    title: '技术列记录',
    column: [
      { prop: 'id', type: 'input', storage: { type: 'long', nullable: false, create: false, update: false, generate: true } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
      // 这一列三条属性同时成立：客户端**能**提交（`create: true`）、服务端也声明了默认值。
      // 用它钉住「客户端提交了就不覆盖」——`version` 那列是 `create: false`，
      // 客户端根本提交不了，测不到那个顺序。
      { prop: 'status', type: 'input', storage: { column: 'status', type: 'long', nullable: true, create: true, update: true, default: 1 } },
      { prop: 'version', type: 'input', storage: { type: 'long', nullable: false, create: false, update: false, default: 0 } },
      { prop: 'deleted', type: 'input', storage: { type: 'long', nullable: false, create: false, update: false, default: 0 } },
      { prop: 'createTime', type: 'datetime', storage: { column: 'create_time', type: 'datetime', nullable: false, create: false, update: false, defaultFrom: 'now' } },
      { prop: 'creator', type: 'input', storage: { column: 'creator', type: 'long', nullable: false, create: false, update: false, defaultFrom: 'userId' } },
      { prop: 'tenantId', type: 'input', storage: { column: 'tenant_id', type: 'long', nullable: true, create: false, update: false, defaultFrom: 'visitTenantId' } },
    ],
  },
} as const

/**
 * 带**库侧守卫**的资源：`update` / `delete` 一定被触发器拒绝。
 *
 * 存在的唯一理由是让「库里拒绝了一次写」这件事在**两种方言上同时发生**。
 * 生产里对得上的是 `iot_rule_version` 与 `iot_model_document`（发布后的版本不许改）：
 *
 * | 方言 | 拒绝方式 | 抛出的码 |
 * | --- | --- | --- |
 * | PostgreSQL | `plpgsql RAISE EXCEPTION` | `P0001` |
 * | SQLite | `RAISE(ABORT, …)` | `SQLITE_CONSTRAINT_TRIGGER` |
 *
 * 这两个码在修前给出**两个不同答案**（PG → 500，sqlite → 409），而 JVM 给的是
 * 第三个（400）。三个答案对应同一件事，见 `grm-db/backend/errors.ts` 的
 * `isTriggerGuardCode()`。
 */
export const GUARDED_RESOURCE = {
  code: 'GuardedRecord',
  table: 'guarded_record',
  id: 'id',
  permissions: {
    read: 'GET:/guarded',
    create: 'POST:/guarded',
    update: 'PUT:/guarded',
    delete: 'DELETE:/guarded',
  },
  option: {
    title: '带库侧守卫的记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'label', type: 'input', storage: { type: 'string', nullable: true } },
    ],
  },
} as const

export const DECIMAL_RESOURCE = {
  code: 'DecimalRecord',
  table: 'decimal_record',
  id: 'id',
  permissions: { read: 'GET:/decimal', create: 'POST:/decimal', update: '', delete: '' },
  option: {
    title: '小数记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'amount', type: 'number', storage: { type: 'decimal', nullable: true } },
    ],
  },
} as const

/** 三种时间列（`datetime` / `date` / `time`）：验证读回文本的形状。 */
export const DATETIME_RESOURCE = {
  code: 'DatetimeRecord',
  table: 'datetime_record',
  id: 'id',
  permissions: { read: 'GET:/datetime', create: 'POST:/datetime', update: '', delete: '' },
  option: {
    title: '时间记录',
    column: [
      { prop: 'id', type: 'number', storage: { type: 'long', nullable: false, create: true, update: false } },
      { prop: 'happenAt', type: 'datetime', storage: { column: 'happen_at', type: 'datetime', nullable: true } },
      { prop: 'startDate', type: 'date', storage: { column: 'start_date', type: 'datetime', nullable: true } },
      { prop: 'startTime', type: 'time', storage: { column: 'start_time', type: 'datetime', nullable: true } },
    ],
  },
} as const

/** 登记表的一行；`definition` 是整段 Avue option（JSON 文本）。 */
export async function registerResource(
  db: RuntimeDatabase,
  definition: { readonly code: string },
): Promise<void> {
  await db.query(
    'INSERT INTO runtime_resource (code, definition) VALUES (?, ?)',
    [definition.code, JSON.stringify(definition)],
  )
}

/**
 * `example_record` 的一行（断言「库里到底留下了什么」用，不经过被测代码）。
 *
 * `serial` 必须 `CAST(... AS TEXT)`：sql.js 的驱动把 INTEGER 列交回 JS number，
 * 超过 2^53 的编号在这一步就被四舍五入了（实测 `9223372036854775807` 读成
 * `9223372036854776000`）。不 CAST 的话，这条断言测的是驱动精度而不是写入精度 ——
 * 它会在写入正确时也失败。`amount` 故意不 CAST：`numeric` 列本来就是 double 语义。
 */
export async function exampleRow(
  db: RuntimeDatabase,
  id: string,
): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT id, tenant_id, name, amount, CAST(serial AS TEXT) AS serial,
            readonly_value, nested_owner, flag, happen_at
     FROM example_record WHERE id = ?`,
    [id],
  )
  return result.rows[0] ?? null
}

/** 某张表的行数。 */
export async function rowCount(db: RuntimeDatabase, table: string): Promise<number> {
  const result = await db.query<{ total: unknown }>(`SELECT COUNT(*) AS total FROM ${table}`)
  return Number(result.rows[0]?.total ?? 0)
}

