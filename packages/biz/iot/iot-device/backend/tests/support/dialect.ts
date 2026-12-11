/**
 * 装配域的**双方言**测试夹具：同一份用例分别跑在 sql.js 与真实 PostgreSQL 上。
 *
 * 为什么不能只跑 SQLite：本域有大量只在 PG 分支执行的语句（JSONB cast、
 * `now()`、`jsonb_typeof`、`extract(epoch …)`、分区目录），SQLite 全绿说明不了
 * PG 上能跑。反过来只跑 PG 也挡不住 sql.js 的 `prepare/bind` 不吃 boolean、
 * 19 位 bigint 被舍成 double 这两类缺陷。
 *
 * PG 用独立的 `TS_IOT_DIALECT_PG_URL`（不要用 `TS_PG_URL`）：本夹具会先 `DROP TABLE
 * IF EXISTS` 自己那几张表，指向共用测试库会打断其他套件的用例。未设时调用方
 * `describe.skip`，本地与浏览器交付都能直接 `bun test`。
 */
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { Db, type DbDriver } from '@zjarlin/tgm-ext/backend'
import { dialectOf } from '../../sql.ts'

export interface DialectDatabase {
  readonly db: Db
  /** 用 `?` 写语句，由夹具按当前方言改写占位符。 */
  exec(text: string, params?: readonly unknown[]): Promise<void>
  dispose(): Promise<void>
}

const SQLITE_SCHEMA = `
CREATE TABLE iot_node (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  source_type TEXT,
  source_id INTEGER,
  tenant_id INTEGER,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_device (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_product (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE iot_component_catalog (
  id INTEGER PRIMARY KEY,
  component_key TEXT NOT NULL,
  title TEXT NOT NULL,
  protocol_configuration TEXT NOT NULL
);
CREATE TABLE base_node_relation (
  id INTEGER PRIMARY KEY,
  from_node_id INTEGER,
  to_node_id INTEGER,
  relation TEXT NOT NULL,
  graph_id INTEGER,
  graph_version INTEGER NOT NULL DEFAULT 1,
  slot TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  create_time INTEGER
);
CREATE TABLE iot_assembly_state (
  owner_id INTEGER PRIMARY KEY,
  revision TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  connection_id INTEGER,
  protocol_configuration TEXT,
  private_model TEXT
);
CREATE TABLE iot_connection (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  driver_id TEXT,
  protocol_code TEXT,
  connection_string TEXT,
  timeout_millis INTEGER,
  interval_millis INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE iot_interaction_instance (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  identifier TEXT NOT NULL
);
CREATE TABLE iot_interaction_binding (
  id INTEGER PRIMARY KEY,
  read_address TEXT,
  write_address TEXT,
  scale REAL,
  offset_value REAL,
  quadratic REAL,
  configuration TEXT
);
CREATE TABLE iot_aggregate_telemetry (
  id INTEGER PRIMARY KEY,
  sampled_at INTEGER NOT NULL,
  property_id INTEGER NOT NULL,
  device_node_id INTEGER NOT NULL,
  configuration_revision TEXT NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT,
  raw_value TEXT,
  quality TEXT,
  source_time INTEGER,
  error TEXT,
  tenant_id INTEGER
);
CREATE TABLE iot_alarm_event_outbox (
  id INTEGER PRIMARY KEY,
  tenant_id INTEGER,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`

/** PG 的语句必须逐条发：`pg` 的 `query()` 不接受多语句串。 */
const POSTGRES_SCHEMA = [
  `DROP TABLE IF EXISTS iot_aggregate_telemetry, iot_alarm_event_outbox, iot_interaction_binding,
    iot_interaction_instance, iot_connection, iot_assembly_state, base_node_relation,
    iot_component_catalog, iot_product, iot_device, iot_node CASCADE`,
  `CREATE TABLE iot_node (
    id BIGINT PRIMARY KEY,
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id BIGINT,
    tenant_id BIGINT,
    archived BOOLEAN NOT NULL DEFAULT FALSE
  )`,
  `CREATE TABLE iot_device (id BIGINT PRIMARY KEY, tenant_id BIGINT, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE iot_product (id BIGINT PRIMARY KEY, tenant_id BIGINT, deleted INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE iot_component_catalog (
    id BIGINT PRIMARY KEY,
    component_key TEXT NOT NULL,
    title TEXT NOT NULL,
    protocol_configuration JSONB NOT NULL
  )`,
  `CREATE TABLE base_node_relation (
    id BIGINT PRIMARY KEY,
    from_node_id BIGINT,
    to_node_id BIGINT,
    relation TEXT NOT NULL,
    graph_id BIGINT,
    graph_version INTEGER NOT NULL DEFAULT 1,
    slot TEXT,
    sort INTEGER NOT NULL DEFAULT 0,
    create_time TIMESTAMPTZ
  )`,
  `CREATE TABLE iot_assembly_state (
    owner_id BIGINT PRIMARY KEY,
    revision TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    connection_id BIGINT,
    protocol_configuration JSONB,
    private_model TEXT
  )`,
  `CREATE TABLE iot_connection (
    id BIGINT PRIMARY KEY,
    name TEXT NOT NULL,
    driver_id TEXT,
    protocol_code TEXT,
    connection_string TEXT,
    timeout_millis INTEGER,
    interval_millis INTEGER,
    enabled BOOLEAN NOT NULL DEFAULT TRUE
  )`,
  `CREATE TABLE iot_interaction_instance (id BIGINT PRIMARY KEY, kind TEXT NOT NULL, identifier TEXT NOT NULL)`,
  `CREATE TABLE iot_interaction_binding (
    id BIGINT PRIMARY KEY,
    read_address TEXT,
    write_address TEXT,
    scale DOUBLE PRECISION,
    offset_value DOUBLE PRECISION,
    quadratic DOUBLE PRECISION,
    configuration JSONB
  )`,
  `CREATE TABLE iot_aggregate_telemetry (
    id BIGSERIAL PRIMARY KEY,
    sampled_at TIMESTAMPTZ NOT NULL,
    property_id BIGINT NOT NULL,
    device_node_id BIGINT NOT NULL,
    configuration_revision TEXT NOT NULL,
    identifier TEXT NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality TEXT,
    source_time TIMESTAMPTZ,
    error TEXT,
    tenant_id BIGINT
  )`,
  `CREATE TABLE iot_alarm_event_outbox (
    id BIGSERIAL PRIMARY KEY,
    tenant_id BIGINT,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL
  )`,
]

function wrap(db: Db, dispose: () => Promise<void>): DialectDatabase {
  const dialect = dialectOf(db)
  return {
    db,
    exec: async (text, params = []) => {
      await db.connection().query(dialect.sql(text), params)
    },
    dispose,
  }
}

/** 纯内存 sql.js 库 + 最小 schema。 */
export async function openDialectSqlite(): Promise<DialectDatabase> {
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: createMemoryDatabase().native },
  })
  const db = root.grmDb
  await db.ready()
  const fixture = wrap(db, async () => { await fiber.dispose() })
  for (const statement of SQLITE_SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await fixture.exec(trimmed)
  }
  return fixture
}

/** 真实 PostgreSQL；`driver` 由调用方注入（根入口不含 `pg`，避免浏览器产物打包驱动）。 */
export async function openDialectPostgres(url: string, driver: DbDriver): Promise<DialectDatabase> {
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'postgres',
    options: { url },
  })
  const db = root.grmDb
  db.useDriver(driver)
  await db.ready()
  const fixture = wrap(db, async () => { await fiber.dispose() })
  for (const statement of POSTGRES_SCHEMA) await fixture.exec(statement)
  return fixture
}

/** 供测试文件按环境决定是否 `describe.skip`。 */
export function iotDialectPgUrl(): string | undefined {
  return process.env.TS_IOT_DIALECT_PG_URL
}
