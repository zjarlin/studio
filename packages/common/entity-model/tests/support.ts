import { postgresDriver, sqljsDriver } from "@zjarlin/platform-db/drivers"
import type { DbConnection } from "@zjarlin/platform-db/backend"
import { SYSTEM_ENTITIES } from "../backend/entities.ts"

/**
 * 两种方言各一份真库夹具。
 *
 * 为什么不用「记录式假连接」：本包要证明的正是**方言之间的差异**（bigint 精度、
 * `ILIKE` vs `UPPER() LIKE`、`IN ()` 的报错面、boolean 与 timestamp 的形状）。
 * 假连接只会把 SQL 文本抄一遍再断言它等于自己 —— 上面每一条都拦不住。
 *
 * PostgreSQL 用例默认跳过（不给 `TS_PG_URL`），因为本包要在 Mac、CI、嵌入式
 * 交付里都能 `bun test` 通过。
 */
export const PG_URL: string | undefined = process.env.TS_PG_URL

const BASE = {
  host: "127.0.0.1",
  port: 5432,
  database: "",
  user: "",
  password: "",
  logging: false,
  connectTimeoutMillis: 20_000,
}

/** 内存 sql.js 连接，已建好系统域的全部表。 */
export async function openSqljs(): Promise<DbConnection> {
  const db = await sqljsDriver.connect(BASE)
  for (const statement of SQLJS_SCHEMA.split(";")) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/** PostgreSQL 真库连接，已建好系统域的全部表并清空。 */
export async function openPostgres(): Promise<DbConnection> {
  if (PG_URL === undefined) {
    throw new Error("openPostgres 需要 TS_PG_URL")
  }
  const db = await postgresDriver.connect({ ...BASE, url: PG_URL })
  for (const statement of PG_SCHEMA.split(";")) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/**
 * sql.js 的 DDL：列集合逐字对齐 `migration-sqlite` 的基线。
 *
 * 用 `INTEGER` 而不是 `BIGINT`：sql.js 底层的 SQLite 不区分整数宽度，写什么都被
 * 当成 64 位整数解析，而**解析结果按 double 交给 JS** —— 这正是本包要治的病。
 * 夹具照抄真实 DDL 的列名与 NOT NULL 约束，不改类型去「让测试好过」。
 */
const SQLJS_SCHEMA = `
CREATE TABLE system_dept (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, email TEXT, leaf_flag INTEGER NOT NULL,
  name TEXT, phone TEXT, sort INTEGER, status INTEGER NOT NULL,
  tenant_id INTEGER, parent_id INTEGER, leader_user_id INTEGER
);
CREATE TABLE system_users (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, avatar TEXT, detail_address TEXT, email TEXT,
  entry_date TEXT, id_card TEXT, login_date TEXT, login_ip TEXT, mobile TEXT,
  nation TEXT, native_place TEXT, nickname TEXT, password TEXT, realname TEXT,
  remark TEXT, sex TEXT, status INTEGER NOT NULL, tenant_id INTEGER,
  user_type INTEGER NOT NULL, username TEXT NOT NULL, work_no TEXT, current_area_id INTEGER
);
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, always_show INTEGER, component TEXT,
  component_name TEXT, icon TEXT, keep_alive INTEGER, name TEXT NOT NULL,
  path TEXT, permission TEXT, sort INTEGER NOT NULL, status INTEGER NOT NULL,
  type INTEGER NOT NULL, visible INTEGER, parent_id INTEGER
);
CREATE TABLE system_role (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, code TEXT NOT NULL, data_scope INTEGER,
  name TEXT, remark TEXT, data_scope_dept_ids TEXT, sort INTEGER,
  status INTEGER NOT NULL, tenant_id INTEGER, type INTEGER
);
CREATE TABLE system_area (
  id INTEGER PRIMARY KEY, name TEXT, type INTEGER NOT NULL, parent_id INTEGER
);
CREATE TABLE system_post (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, code TEXT NOT NULL, name TEXT,
  remark TEXT, sort INTEGER, status INTEGER NOT NULL
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  color_type TEXT, css_class TEXT, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  remark TEXT, sort INTEGER, status INTEGER NOT NULL, value TEXT NOT NULL
);
CREATE TABLE system_dict_type (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, deleted INTEGER NOT NULL DEFAULT 0,
  enum_output_mode TEXT, enum_output_package TEXT, enum_target_module TEXT,
  name TEXT NOT NULL, owner_package TEXT, remark TEXT, status INTEGER NOT NULL,
  type TEXT NOT NULL
);
CREATE TABLE infra_config (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  updater INTEGER, creator INTEGER, category TEXT NOT NULL,
  config_key TEXT NOT NULL, name TEXT NOT NULL, remark TEXT,
  type INTEGER NOT NULL DEFAULT 2, visible INTEGER NOT NULL, value TEXT NOT NULL
);
CREATE TABLE system_menu_metadata (
  id TEXT PRIMARY KEY, application TEXT NOT NULL, menu_id INTEGER NOT NULL UNIQUE,
  defaults TEXT NOT NULL, overrides TEXT NOT NULL, applied TEXT NOT NULL,
  active INTEGER NOT NULL
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY, target_module TEXT NOT NULL, route_config TEXT, contract_config TEXT
);
CREATE TABLE runtime_resource (code TEXT PRIMARY KEY, definition TEXT NOT NULL);
CREATE TABLE role_menu_mapping (role_id INTEGER NOT NULL, menu_id INTEGER NOT NULL, PRIMARY KEY (role_id, menu_id));
CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id));
CREATE TABLE system_user_dept (user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id));
CREATE TABLE system_user_post (user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
`

/**
 * PostgreSQL 的 DDL：类型宽度照 PostgreSQL 真库（`BIGINT` / `BOOLEAN` / `JSONB`）。
 *
 * `IF NOT EXISTS` + 每个用例自己清表：真库是共享的，反复跑不能靠 drop 重建
 * （并发跑两份测试时 drop 会把对方正在用的表抽走）。
 */
const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS system_dept (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, email VARCHAR(255), leaf_flag BOOLEAN NOT NULL,
  name VARCHAR(255), phone VARCHAR(255), sort INTEGER, status INTEGER NOT NULL,
  tenant_id BIGINT, parent_id BIGINT, leader_user_id BIGINT
);
CREATE TABLE IF NOT EXISTS system_users (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, avatar VARCHAR(255), detail_address VARCHAR(255),
  email VARCHAR(255), entry_date DATE, id_card VARCHAR(255), login_date TIMESTAMP,
  login_ip VARCHAR(255), mobile VARCHAR(255), nation VARCHAR(255),
  native_place VARCHAR(255), nickname VARCHAR(255), password VARCHAR(255),
  realname VARCHAR(255), remark VARCHAR(255), sex VARCHAR(255), status INTEGER NOT NULL,
  tenant_id BIGINT, user_type INTEGER NOT NULL, username VARCHAR(255) NOT NULL,
  work_no VARCHAR(255), current_area_id INTEGER
);
CREATE TABLE IF NOT EXISTS system_menu (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, always_show BOOLEAN, component VARCHAR(255),
  component_name VARCHAR(255), icon VARCHAR(255), keep_alive BOOLEAN,
  name VARCHAR(255) NOT NULL, path VARCHAR(255), permission VARCHAR(255),
  sort INTEGER NOT NULL, status INTEGER NOT NULL, type INTEGER NOT NULL,
  visible BOOLEAN, parent_id BIGINT
);
CREATE TABLE IF NOT EXISTS system_role (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, code VARCHAR(255) NOT NULL, data_scope INTEGER,
  name VARCHAR(255), remark VARCHAR(255), data_scope_dept_ids JSONB, sort INTEGER,
  status INTEGER NOT NULL, tenant_id BIGINT, type INTEGER
);
CREATE TABLE IF NOT EXISTS system_area (
  id INTEGER PRIMARY KEY, name VARCHAR(255), type INTEGER NOT NULL, parent_id INTEGER
);
CREATE TABLE IF NOT EXISTS system_post (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, code VARCHAR(255) NOT NULL, name VARCHAR(255),
  remark VARCHAR(255), sort INTEGER, status INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS system_dict_data (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
  color_type VARCHAR(255), css_class VARCHAR(255), dict_type VARCHAR(255) NOT NULL,
  label VARCHAR(255) NOT NULL, remark VARCHAR(255), sort INTEGER,
  status INTEGER NOT NULL, value VARCHAR(255) NOT NULL
);
CREATE TABLE IF NOT EXISTS system_dict_type (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, deleted INTEGER NOT NULL DEFAULT 0,
  enum_output_mode VARCHAR(255), enum_output_package VARCHAR(255),
  enum_target_module VARCHAR(255), name VARCHAR(255) NOT NULL,
  owner_package VARCHAR(255), remark VARCHAR(255), status INTEGER NOT NULL,
  type VARCHAR(255) NOT NULL
);
CREATE TABLE IF NOT EXISTS infra_config (
  id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, update_time TIMESTAMP,
  updater BIGINT, creator BIGINT, category VARCHAR(255) NOT NULL,
  config_key VARCHAR(255) NOT NULL, name VARCHAR(255) NOT NULL, remark VARCHAR(255),
  type INTEGER NOT NULL DEFAULT 2, visible BOOLEAN NOT NULL, value VARCHAR(255) NOT NULL
);
CREATE TABLE IF NOT EXISTS system_menu_metadata (
  id VARCHAR(512) PRIMARY KEY, application VARCHAR(128) NOT NULL,
  menu_id BIGINT NOT NULL UNIQUE, defaults TEXT NOT NULL, overrides TEXT NOT NULL,
  applied TEXT NOT NULL, active BOOLEAN NOT NULL
);
CREATE TABLE IF NOT EXISTS lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY, target_module TEXT NOT NULL, route_config TEXT, contract_config TEXT
);
CREATE TABLE IF NOT EXISTS runtime_resource (code TEXT PRIMARY KEY, definition TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS role_menu_mapping (role_id BIGINT NOT NULL, menu_id BIGINT NOT NULL, PRIMARY KEY (role_id, menu_id));
CREATE TABLE IF NOT EXISTS system_user_role (user_id BIGINT NOT NULL, role_id BIGINT NOT NULL, PRIMARY KEY (user_id, role_id));
CREATE TABLE IF NOT EXISTS system_user_dept (user_id BIGINT NOT NULL, dept_id BIGINT NOT NULL, PRIMARY KEY (user_id, dept_id));
CREATE TABLE IF NOT EXISTS system_user_post (user_id BIGINT NOT NULL, post_id BIGINT NOT NULL, PRIMARY KEY (user_id, post_id));
`

/** 每张业务表都清一遍；关联表跟着清。 */
export async function truncateAll(db: DbConnection): Promise<void> {
  for (const table of [
    "system_dept", "system_users", "system_menu", "system_role", "system_area",
    "system_post", "system_dict_data", "system_dict_type", "infra_config",
    "system_menu_metadata", "lowcode_runtime_contract", "runtime_resource",
    "role_menu_mapping", "system_user_role", "system_user_dept", "system_user_post",
  ]) {
    await db.query(`DELETE FROM ${table}`)
  }
}

/**
 * 182 真库里有 19 位雪花编号；夹具用**同一量级**的值，小于 2^53 的整数测不出精度丢失。
 * `2080523674778288146` 是 `system_dict_data` 的真实 id。
 */
export const SNOWFLAKE = "2080523674778288146"

/** `bigint` 的最大值：任何经过 double 的路径都会把它舍成 `...76000`。 */
export const MAX_LONG = "9223372036854775807"
