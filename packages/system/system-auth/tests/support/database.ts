import { Context, type Fiber } from '@deepseek-ai/cordis'
import initSqlJs from 'sql.js'
import {
  AuthSmsCode,
  DictData,
  Post,
  SmsTemplate,
  RoleMenuMapping,
  SystemDept,
  SystemMenu,
  SystemRole,
  SystemUser,
  SystemUserDept,
  SystemUserPost,
  SystemUserRole,
  grmModelOf,
} from '@zjarlin/entity-model/backend'
import {
  Db,
  namingOverridesOfDescriptors,
  placeholderOf,
  splitModelsOfDescriptors,
  type DbDriver,
  type ModelDescriptor,
} from '@zjarlin/grm-db/backend'
import {
  assertFixtureSchema,
  fixtureSchemaName,
  withFixtureSearchPath,
} from '@zjarlin/grm-db/fixture-schema'

/**
 * 两份用例共用的**真库**夹具 —— 连的是 ts-grm。
 *
 * ## 为什么夹具本身也换了 ORM
 *
 * 迁移前这里是 `platform-db` 的 `sqljsDriver.connect()` + `db.setEntities(...)`
 * （TypeORM 元数据）。被测仓储已经不再 import TypeORM，夹具若还绑着它，会造成两种假象：
 *
 * 1. 「测试全绿」里有一半的语句走的是**另一条**连接上的另一套命名规则 ——
 *    `db.query('INSERT INTO system_menu …')` 成功不证明 `db.queries('SystemMenu')`
 *    找得到那张表；
 * 2. 删 `typeorm` 依赖时夹具先红，而这与「仓储迁完了吗」是两件事。
 *
 * 所以夹具照抄 `system-foundation/tests/support/database.ts`：真 `Context` +
 * `root.plugin(Db, …)` + `registerModels()` + `ready()`，断言的是**被测仓储手里
 * 那条连接**。
 *
 * ## 九张表
 *
 * 五张主表有模型（`system_users` / `system_role` / `system_dept` / `system_post` /
 * `system_menu`），四张边表是**复合主键**（`system_user_role` / `system_user_dept` /
 * `system_user_post` / `role_menu_mapping`）→ `splitModelsOfDescriptors()` 会把它们
 * 登记描述符但跳过建模型，仓储因此走 `db.selects()`。这条差异正是要验的东西：
 * 夹具必须与装配层走同一条路径，否则「边表读得到」在夹具里对、在真应用里报
 * 「没有名为 SystemUserRole 的模型」。
 *
 * ## DDL 逐字对齐迁移
 *
 * 列集合照 `V20260926_110001__system_user_baseline.sql`（以及同批 SQLite 基线）。
 * 只建用得到的列：一旦有人让仓储读整行，这里会立刻以 `no such column` 炸掉 ——
 * 这正是想要的信号（读侧是显式投影，不是 `SELECT *`）。
 */
const SYSTEM_DESCRIPTORS: readonly ModelDescriptor[] = [
  grmModelOf(SystemUser),
  grmModelOf(SystemRole),
  grmModelOf(SystemDept),
  grmModelOf(Post),
  grmModelOf(SystemMenu),
  grmModelOf(SystemUserRole),
  grmModelOf(SystemUserDept),
  grmModelOf(SystemUserPost),
  grmModelOf(RoleMenuMapping),
  // 字典（部门 / 角色 / 用户的状态翻译要读；菜单侧已无 status 列）；这里**不建表**，
  // 只在描述符清单里出现 —— 见文件头「只建用得到的列」。
  //
  // 短信两张（`system_sms_code` / `system_sms_template`）同样是给
  // `tests/auth-sms.test.ts` 用的：三条短信认证端点要落码、要核销，而
  // `SmsCodeStore.send()` 发码之后还要问一次「模板存在吗」。两张表都建，
  // 但**模板一行不插** —— 那正是 JVM 探针库的现状（`p1.py` 的 `scene=22`
  // 成功、日志不写：模板缺失被 `sendIfTemplateExistsInSession` 吞掉）。
  // `SmsLog` / `SmsChannel` 只在模板存在时才被读，本夹具不建。
  grmModelOf(AuthSmsCode),
  grmModelOf(SmsTemplate),
]

const SCHEMA = `
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, name TEXT NOT NULL, permission TEXT,
  type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id INTEGER, path TEXT,
  icon TEXT, component TEXT, component_name TEXT,
  visible INTEGER, keep_alive INTEGER, always_show INTEGER
);
CREATE TABLE system_role (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, code TEXT NOT NULL, sort INTEGER,
  name TEXT, tenant_id INTEGER, remark TEXT, status INTEGER NOT NULL,
  type INTEGER, data_scope INTEGER, data_scope_dept_ids TEXT
);
CREATE TABLE system_users (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, tenant_id INTEGER, remark TEXT,
  status INTEGER NOT NULL, username TEXT NOT NULL, password TEXT,
  nickname TEXT, dept_id INTEGER, email TEXT, mobile TEXT, sex TEXT,
  avatar TEXT, login_ip TEXT, login_date TEXT, current_area_id INTEGER,
  detail_address TEXT, entry_date TEXT, id_card TEXT, nation TEXT,
  native_place TEXT, realname TEXT, work_no TEXT, user_type INTEGER
);
CREATE TABLE system_dept (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, name TEXT, sort INTEGER, parent_id INTEGER,
  tenant_id INTEGER, status INTEGER NOT NULL, leaf_flag INTEGER,
  email TEXT, phone TEXT, leader_user_id INTEGER
);
CREATE TABLE system_post (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, code TEXT, name TEXT, sort INTEGER, status INTEGER,
  remark TEXT
);
CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id));
CREATE TABLE system_user_dept (user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id));
CREATE TABLE system_user_post (user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
CREATE TABLE role_menu_mapping (role_id INTEGER NOT NULL, menu_id INTEGER NOT NULL, PRIMARY KEY (role_id, menu_id));
CREATE TABLE system_sms_code (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, tenant_id INTEGER,
  mobile TEXT NOT NULL, code TEXT NOT NULL, create_ip TEXT NOT NULL,
  scene INTEGER NOT NULL, today_index INTEGER NOT NULL, used INTEGER NOT NULL,
  used_time TEXT, used_ip TEXT
);
CREATE TABLE system_sms_template (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, api_template_id TEXT, code TEXT NOT NULL,
  content TEXT NOT NULL, name TEXT, remark TEXT, status INTEGER, type INTEGER,
  params TEXT, channel_id INTEGER
);
`

/**
 * PostgreSQL 的同列集合版本。
 *
 * 三处**必须**与 sql.js 那份不同，都是真库的硬约束：
 *
 * - `id BIGINT`：19 位雪花编号装不进 `INTEGER`（`value out of range for type integer`）；
 * - `visible / keep_alive / always_show / leaf_flag BOOLEAN`：PG 上必须是真 `boolean`，
 *   否则「传布尔参数」会报 `column is boolean but expression is integer`；
 * - `create_time TIMESTAMP`：`pg` 会把它解析成 `Date`，而 `timestampOf()` 对
 *   `Date` 与字符串都接得住 —— 这条路径因此两侧都覆盖到。
 */
const POSTGRES_SCHEMA: readonly string[] = [
  'DROP TABLE IF EXISTS system_menu',
  'DROP TABLE IF EXISTS system_role',
  'DROP TABLE IF EXISTS system_users',
  'DROP TABLE IF EXISTS system_dept',
  'DROP TABLE IF EXISTS system_post',
  'DROP TABLE IF EXISTS system_user_role',
  'DROP TABLE IF EXISTS system_user_dept',
  'DROP TABLE IF EXISTS system_user_post',
  'DROP TABLE IF EXISTS role_menu_mapping',
  `CREATE TABLE system_menu (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    creator BIGINT, updater BIGINT, name VARCHAR(255) NOT NULL, permission VARCHAR(255),
    type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id BIGINT, path VARCHAR(255),
    icon VARCHAR(255), component VARCHAR(255), component_name VARCHAR(255),
    visible BOOLEAN, keep_alive BOOLEAN, always_show BOOLEAN
  )`,
  `CREATE TABLE system_role (
    create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, id BIGINT PRIMARY KEY,
    updater BIGINT, creator BIGINT, code VARCHAR(255) NOT NULL, sort INTEGER,
    name VARCHAR(255), tenant_id BIGINT, remark VARCHAR(255), status INTEGER NOT NULL,
    type INTEGER, data_scope INTEGER, data_scope_dept_ids VARCHAR(255)
  )`,
  `CREATE TABLE system_users (
    create_time TIMESTAMP NOT NULL, update_time TIMESTAMP, id BIGINT PRIMARY KEY,
    updater BIGINT, creator BIGINT, tenant_id BIGINT, remark VARCHAR(255),
    status INTEGER NOT NULL, username VARCHAR(255) NOT NULL, password VARCHAR(255),
    nickname VARCHAR(255), dept_id BIGINT, email VARCHAR(255), mobile VARCHAR(255),
    sex VARCHAR(255), avatar VARCHAR(255), login_ip VARCHAR(255), login_date VARCHAR(255),
    current_area_id INTEGER, detail_address VARCHAR(255), entry_date VARCHAR(255),
    id_card VARCHAR(255), nation VARCHAR(255), native_place VARCHAR(255),
    realname VARCHAR(255), work_no VARCHAR(255), user_type INTEGER
  )`,
  `CREATE TABLE system_dept (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    creator BIGINT, updater BIGINT, name VARCHAR(255), sort INTEGER, parent_id BIGINT,
    tenant_id BIGINT, status INTEGER NOT NULL, leaf_flag BOOLEAN,
    email VARCHAR(255), phone VARCHAR(255), leader_user_id BIGINT
  )`,
  `CREATE TABLE system_post (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    creator BIGINT, updater BIGINT, code VARCHAR(255), name VARCHAR(255),
    sort INTEGER, status INTEGER, remark VARCHAR(255)
  )`,
  'CREATE TABLE system_user_role (user_id BIGINT NOT NULL, role_id BIGINT NOT NULL, PRIMARY KEY (user_id, role_id))',
  'CREATE TABLE system_user_dept (user_id BIGINT NOT NULL, dept_id BIGINT NOT NULL, PRIMARY KEY (user_id, dept_id))',
  'CREATE TABLE system_user_post (user_id BIGINT NOT NULL, post_id BIGINT NOT NULL, PRIMARY KEY (user_id, post_id))',
  'CREATE TABLE role_menu_mapping (role_id BIGINT NOT NULL, menu_id BIGINT NOT NULL, PRIMARY KEY (role_id, menu_id))',
  'DROP TABLE IF EXISTS system_sms_code',
  'DROP TABLE IF EXISTS system_sms_template',
  `CREATE TABLE system_sms_code (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    creator BIGINT, updater BIGINT, tenant_id BIGINT,
    mobile VARCHAR(255) NOT NULL, code VARCHAR(255) NOT NULL, create_ip VARCHAR(64) NOT NULL,
    scene INTEGER NOT NULL, today_index INTEGER NOT NULL, used BOOLEAN NOT NULL,
    used_time VARCHAR(255), used_ip VARCHAR(64)
  )`,
  `CREATE TABLE system_sms_template (
    id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
    creator BIGINT, updater BIGINT, api_template_id VARCHAR(255), code VARCHAR(255) NOT NULL,
    content VARCHAR(255) NOT NULL, name VARCHAR(255), remark VARCHAR(255), status INTEGER,
    type INTEGER, params VARCHAR(255), channel_id BIGINT
  )`,
]

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface AuthDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/**
 * 打开一个**纯内存** sql.js 库并把它接进 ts-grm。
 *
 * 五个顺序点都不能换（与 `system-foundation` / `system-post` / `system-tenant`
 * 的夹具同一份理由）：
 *
 * 1. `root.plugin(Db, …)` 时就要给 `naming`：表名例外（`Post → system_post`、
 *    `SystemUser → system_users`）挂在**命名策略**上，晚给会得到
 *    `no such table: post`；
 * 2. `registerModels()` 必须在 `ready()` **之前**：`ready()` 会
 *    `createGlobalFilterManager(entities())` 建一次过滤器快照；
 * 3. `ready()` 必须在任何 `client()` / `transaction()` 之前，否则报
 *    `grm-db: 过滤器尚未初始化，装配层必须先 await db.ready()`；
 * 4. 建表语句**逐条**执行：sql.js 的 `prepare()` 只执行串里的第一条，其余静默丢弃；
 * 5. `registerModels()` 之后才 `ready()`，且三者都在「第一次 `db.queries()`」之前
 *    —— 端口在构造时就对描述符校验投影属性名（`grm-db/backend/query.ts`）。
 */
export async function openAuthSqlite(): Promise<AuthDatabase> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'sqljs',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors(SYSTEM_DESCRIPTORS),
    },
  })
  const db = root.grmDb
  const { models } = splitModelsOfDescriptors(SYSTEM_DESCRIPTORS)
  db.registerModels('system-auth-tests', models)
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * PostgreSQL 夹具（`TS_PG_URL` 门控由调用方决定）。
 *
 * 每个用例前都 `DROP TABLE`：PG 是**持久**的，不清表会让重复跑测试的行数翻倍。
 * 反过来说 sql.js 那份不需要（每次都是新的内存库）。
 *
 * `postgresDriver` 由**调用方**注入，不在这里静态 import：`grm-db` 的根入口不含
 * `pg`（那会让浏览器产物整片失败），本夹具也照装配层的同一方式显式注册驱动。
 *
 * ## 它跑在自己的 schema 里，因为清单里有**生产表名**
 *
 * `system_menu` / `system_role` / `system_users` / `system_dept` / `system_post` 在真库里
 * 都是生产表。这份夹具与它们同 schema（`public`）时，「把 `TS_PG_URL` 指到真库跑测试」
 * 就等于删生产表 —— 2026-12-03 另一个包已经这么删过两次（`wt_imp_jvm.runtime_resource`
 * 的 12 条 iot 登记）。隔离的做法与那两条判据在 `@zjarlin/grm-db/fixture-schema`，
 * **只写一份**：四个包各抄一遍等于给「四条各自漂移的机会」。
 */
/** 每次 `openAuthPostgres()` 各用一个 schema 名（`pid` 之外再串一个序号）。 */
let fixtureSequence = 0

export async function openAuthPostgres(url: string, driver: DbDriver): Promise<AuthDatabase> {
  const schema = fixtureSchemaName(++fixtureSequence)
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: {
      // `search_path` 只能由连接串带进去：池里的会话按需签出，`SET` 只改当前那一条。
      url: withFixtureSearchPath(url, schema),
      naming: namingOverridesOfDescriptors(SYSTEM_DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.useDriver(driver)
  const { models } = splitModelsOfDescriptors(SYSTEM_DESCRIPTORS)
  db.registerModels('system-auth-tests', models)
  await db.ready()
  // 顺序是硬要求：建 schema、验隔离、**之后**才允许出现任何 DROP / CREATE。
  await db.connection().query(`CREATE SCHEMA IF NOT EXISTS ${schema}`)
  try {
    await assertFixtureSchema(db.connection(), schema)
  } catch (error) {
    // 守卫自己抛错时漏一条空 schema：那时 `dispose` 还没构造出来，收尾写在这里。
    await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
    await fiber.dispose()
    throw error
  }
  // `pg` 的多语句 `query()` 报 `42601`（`system-tenant` 的实测账），逐条发。
  for (const statement of POSTGRES_SCHEMA) {
    await db.connection().query(statement)
  }
  return {
    db,
    dispose: async () => {
      // 先拆 schema 再关池：反过来的话 `DROP SCHEMA` 要重新签一条会话，而池已经关了。
      await db.connection().query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => undefined)
      await fiber.dispose()
    },
  }
}

/**
 * 走夹具连接执行一条**参数化**语句。
 *
 * 占位符风格从连接取（`$1` vs `?`），不由调用方写死：写死 `?` 会在 PG 上报
 * `42601 syntax error at or near ","`，而那个报错离「调用方传错了风格」隔着驱动层。
 * 调用方写 `?`，这里按连接风格翻一遍。
 */
export async function query(
  db: Db,
  text: string,
  params: readonly unknown[] = [],
): Promise<void> {
  const conn = db.connection()
  let index = 0
  const rewritten = conn.placeholder === 'numbered'
    // 只翻**不在单引号串里**的 `?`：整串盲替换会埋一颗「以后某个字面量带了问号就错位」的雷。
    ? rewriteQuestionMarks(text, () => `$${++index}`)
    : text
  await conn.query(rewritten, params)
}

/** 把 `?`（跳过单引号串，含 `''` 转义）逐个交给 `next()`。 */
function rewriteQuestionMarks(text: string, next: () => string): string {
  let out = ''
  let inString = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === "'") {
      // SQL 里的 `''` 是转义后的单引号，不是串的结束 —— 连读两个。
      if (inString && text[index + 1] === "'") {
        out += "''"
        index += 1
        continue
      }
      inString = !inString
      out += char
      continue
    }
    out += char === '?' && !inString ? next() : char
  }
  return out
}

/**
 * 走夹具连接执行一条**参数化**查询并取回行。
 *
 * 与 {@link query} 同一套占位符改写，区别只在返回值。用例的断言需要读回写进去的
 * 值（`SELECT password …`），写死 `?` 的读语句在 PG 上会报
 * `42601 syntax error at or near "$"` —— 那条报错离「调用方传错了风格」隔着驱动层。
 */
export async function rows<T extends object = Record<string, unknown>>(
  db: Db,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const conn = db.connection()
  let index = 0
  const rewritten = conn.placeholder === 'numbered'
    ? rewriteQuestionMarks(text, () => `$${++index}`)
    : text
  const result = await conn.query<T>(rewritten, params)
  return result.rows
}

/** 占位符辅助：给用例拼 `values (?, ?, ?)` 时用（风格由连接决定）。 */
export function placeholders(db: Db, count: number): string {
  const style = db.connection().placeholder
  return Array.from({ length: count }, (_, index) => placeholderOf(style, index + 1)).join(', ')
}
