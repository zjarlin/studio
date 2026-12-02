-- 对象存储表：SQLite 单机版此前**没有这张表**。
--
-- ## 缺陷（实测，不是推断）
--
-- `PlatformFileStorageServiceImpl.put()` 的无条件 `INSERT INTO platform_object_storage …`
-- 在单机版上必然报 `no such table: platform_object_storage`：
--
-- ```
-- $ DB_DIALECT=sqlite SQLITE_LOCATION=/tmp/wt-e2e.sqlite bun src/main.ts
-- $ curl -X POST localhost:48301/admin-api/infra/file/upload-with-id -F file=@x.jpg
-- {"code":500,"msg":"服务器内部错误","data":null}
-- 日志: errorMessage: "no such table: platform_object_storage"
-- ```
--
-- 迁移链回放 107 条之后 `sqlite_master` 里只有 `infra_file`，没有存储表：
-- 平台侧这张表只有 PG 的那一条迁移
-- （`common/object-storage/impl-object-storage-postgresql/V20260808_150000__platform_object_storage.sql`），
-- SQLite 目录 `common/` 下只有 `cache` 与 `lowcode` 两个孩子。于是
-- 「文件上传 → 落库 → 读回」这条主链路在单机版上从来没有通过过，
-- 而所有单机验证都绕开了它：`system-file` 的 84 条用例用手写 DDL 夹具
-- （`packages/system/system-file/tests/support/database.ts` 自己建了这张表），
-- 宿主侧真正跑迁移链的用例只断言表数量与 `infra_file`，不看存储表。
-- 夹具自建 DDL 正是因为「迁移链没有它」，两者互为循环证据。
--
-- ## 为什么是「补迁移」而不是改服务层
--
-- 服务层这一层是 `bytea` / `BLOB` 的裸 SQL，两种方言**必须**走同一张表、
-- 同一个 upsert 语义（`ON CONFLICT (object_key) DO UPDATE`），否则
-- 「同一次上传在 PG 与 SQLite 上给出不同结果」。缺的是建表，不是逻辑。
-- 也不选「SQLite 回落到本地目录」：单机交付形态里文件与库必须一起搬走
-- （`.sqlite` 一个文件即全量数据），拆成目录会让备份/复制漏掉字节。
--
-- ## 与 PG 那份的方言差异（只有三处，全部是列类型）
--
-- | 列 | PostgreSQL | SQLite |
-- | --- | --- | --- |
-- | `content` | `BYTEA` | `BLOB` |
-- | `content_length` | `BIGINT` | `INTEGER` |
-- | `created_at` / `updated_at` | `TIMESTAMPTZ` | `TIMESTAMP`（SQLite 无时区类型） |
--
-- 键、非空约束、`CHECK (content_length >= 0)`、`DEFAULT CURRENT_TIMESTAMP`
-- 与 PG 逐字同形；`platform_object_storage` 的读侧只按 `object_key` 定位、
-- 只对 `content` 取子串，不依赖时区语义。
--
-- ## 幂等
--
-- `IF NOT EXISTS`：已经手工补过这张表的库（排障时 `sqlite3` 里建过）不会被拦，
-- 重复执行也不会报。这条与 PG 那份同一形状。
CREATE TABLE IF NOT EXISTS platform_object_storage (
    object_key TEXT NOT NULL PRIMARY KEY,
    content BLOB NOT NULL,
    content_length INTEGER NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_platform_object_storage_content_length CHECK (content_length >= 0)
);
