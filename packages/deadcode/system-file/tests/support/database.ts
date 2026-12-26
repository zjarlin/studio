import { Context, type Fiber } from '@deepseek-ai/cordis'
import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { StoredFile, grmModelOf } from '@zjarlin/entity-model/backend'
import {

  Db,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  type ModelDescriptor,
} from '@zjarlin/tgm-ext/backend'

/**
 * `/infra/file` 的服务层夹具：一条**真 sql.js** 连接 + ts-grm。
 *
 * 与 `system-foundation` / `system-post` 的夹具同一份形态（`root.plugin(Db, …)`
 * → `registerModels()` → `ready()` → 逐条建表），理由见那两处：功能包已经不再
 * import TypeORM，夹具若还绑着它，「测试全绿」里就有一半的语句走的是另一套命名规则。
 *
 * ## 两张表
 *
 * | 表 | 谁写 | 守的是什么 |
 * | --- | --- | --- |
 * | `infra_file` | `FileApplicationService`（经 ts-grm） | 路径生成、三条幂等判据、物理删 |
 * | `platform_object_storage` | `PlatformFileStorageServiceImpl`（裸 SQL） | 字节本身、`bytea`/`BLOB` 的绑定、upsert 覆盖 |
 * | `platform_cache_entry` | `PlatformCacheStore`（裸 SQL） | 上传进度的短期快照：TTL、过期判定、覆盖同一键 |
 *
 * ## DDL 逐字对齐迁移
 *
 * `infra_file` 的列集合取自 `studio/lib/system/file/src/main/resources/db/migration/**`
 * 走完 `V20260825_130100__drop_stored_file_url.sql` 之后的形状：`config_id`、
 * `url`、`deleted` 都已删掉，剩下 `public_access`（`V20260811_190000`）与
 * `content_sha256`（`V20260818_203000`）两列后加的。
 *
 * 两条唯一索引也照建：`uk_infra_file_content_sha256_access`（部分唯一，`content_sha256
 * IS NOT NULL`）与 `uk_infra_file_path`。它们不是「顺手加的约束」——
 * `upload()` 的第三条幂等判据（并发冲突后重放）正是靠撞这两个索引才走到，
 * 少了索引，那条分支在夹具里永远测不出来。
 *
 * `platform_cache_entry` 取自 `impl-cache-ktor` 的
 * `migration-sqlite/V20260926_100100__platform_cache.sql`：`expires_at` 是
 * **`INTEGER`（unix 秒）**，不是 PG 那份的 `TIMESTAMPTZ` —— `PlatformCacheStore`
 * 的读侧因此有两种写法（`unixepoch()` / `CURRENT_TIMESTAMP`），夹具里这一份必须与
 * SQLite 迁移链逐字一致，否则「夹具绿、真 SQLite 部署红」。
 *
 * `public_access` 用 `INTEGER`：sql.js 没有布尔类型，读侧的 `boolOf()` 认 `0/1`，
 * 写侧由 ts-grm 绑定布尔 —— 与 `system_foundation` 的 `infra_config.visible` 同一处置。
 */
const SCHEMA = `
CREATE TABLE infra_file (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, name TEXT, path TEXT NOT NULL,
  type TEXT, size INTEGER NOT NULL, public_access INTEGER NOT NULL DEFAULT 1,
  content_sha256 TEXT
);
CREATE UNIQUE INDEX uk_infra_file_content_sha256_access
  ON infra_file (content_sha256, public_access) WHERE content_sha256 IS NOT NULL;
CREATE UNIQUE INDEX uk_infra_file_path ON infra_file (path);
-- 逐字对齐迁移 common/object-storage/impl-object-storage-sqlite/
-- V20261216_100000__platform_object_storage.sql。这张表曾经是「迁移链没有它、
-- 夹具自己建一份」的形状 —— 于是「夹具绿、真 SQLite 上传 500」活了很久
-- （no such table: platform_object_storage，见该迁移的文件头）。现在有迁移了，
-- 夹具这份的职责只剩「单包能在不跑全链的情况下快跑」，不再充当建表依据。
CREATE TABLE platform_object_storage (
  object_key TEXT NOT NULL PRIMARY KEY, content BLOB NOT NULL,
  content_length INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_platform_object_storage_content_length CHECK (content_length >= 0)
);
CREATE TABLE platform_cache_entry (
  namespace TEXT NOT NULL, cache_key TEXT NOT NULL,
  cache_value TEXT NOT NULL, expires_at INTEGER,
  PRIMARY KEY (namespace, cache_key)
);
CREATE INDEX idx_platform_cache_entry_expires_at
  ON platform_cache_entry(expires_at) WHERE expires_at IS NOT NULL;
`

/**
 * 夹具的描述符 —— 从**实体声明**投影，不在夹具里手写列名。
 *
 * 手写会与装配层注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」。
 * 生产路径上这张表由宿主的 `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册。
 */
const DESCRIPTORS: readonly ModelDescriptor[] = [grmModelOf(StoredFile)]

/** 夹具打开的一条连接 + 它的回收函数。 */
export interface FileDatabase {
  readonly db: Db
  dispose(): Promise<void>
}

/** 打开一个**纯内存** sql.js 库并接进 ts-grm（顺序点见 `system-foundation` 的同名夹具）。 */
export async function openFileSqlite(): Promise<FileDatabase> {
  const raw = createMemoryDatabase()
  const root = new Context()
  const fiber: Fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw.native,
      naming: namingOverridesOfDescriptors(DESCRIPTORS),
    },
  })
  const db = root.grmDb
  db.registerModels('system-file-tests', DESCRIPTORS.map(modelOfDescriptor))
  await db.ready()
  // sql.js 的 `prepare()` 只执行串里的**第一条**语句，其余静默丢弃 —— 必须逐条。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.connection().query(trimmed)
    }
  }
  return {
    db,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/**
 * 直接发一条参数化 SQL（夹具准备与断言用）。
 *
 * 用被测代码（`saveModel` / `queries`）作前置会让它们一坏所有用例一起红，而红的
 * 地方看起来是用例自己的夹具。`?` 占位符按连接的风格翻成 `$n`：`DbConnection.query()`
 * 是驱动原语，sql.js 只认 `?`。
 */
export async function query<Row extends object = Record<string, unknown>>(
  db: Db,
  sql: string,
  params: readonly unknown[] = [],
): Promise<{ rows: Row[]; rowCount: number }> {
  const connection = db.connection()
  const text = connection.placeholder === 'numbered' ? numberedPlaceholders(sql) : sql
  return await connection.query<Row>(text, params)
}

/** 把 SQL 里的 `?` 逐个换成 `$1`、`$2`……（跳过单引号串，`''` 是转义）。 */
function numberedPlaceholders(sql: string): string {
  let next = 0
  let inString = false
  let out = ''
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index]
    if (char === "'") {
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
