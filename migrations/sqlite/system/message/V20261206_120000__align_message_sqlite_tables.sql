-- 与 PostgreSQL 的交付末态对齐（PG 侧这两张表已由前序迁移建全，SQLite 侧
-- 的 baseline `V20260926_110005__system_message_baseline.sql` 落后了两处）：
--
-- 1. `system_notify_template` 缺 `type` / `nickname` 两列
--    （PG 在 `V20260715_191400` / `V20260715_191600` 里已经把它们补齐并把
--    `type` 的默认值摘掉，末态是 `type INTEGER NOT NULL` 无默认）；
-- 2. `system_notice_scope` 只有 `(notice_id, scope_id)` 复合主键
--    （PG 在 `V20260730_043000__system_notice_scope.sql` 里把它重建成了
--    序列主键 + `scope_type` + 五个审计列）。
--
-- 两处都是 `entity-model-bridge.test.ts` 的 sql.js 分支实测报出来的：
--
--   NotifyTemplate.system_notify_template: 缺列 type, nickname
--   NoticeScope.system_notice_scope: 缺列 id, create_time, deleted, scope_type, creator, updater, update_time, tenant_id, deleted_time
--
-- SQLite 不能给已有列补 `NOT NULL` / 改主键，按「建新表 → 复制 → 改名」重建
-- （与 `foundation` 的 `V20261112_170100__system_config_type_default.sql` 同一处置）。
-- 两张表都没有被触发器或视图引用，只声明了索引，所以重建后把索引补回来。

-- ── system_notify_template：补 type / nickname ──────────────────────────────
CREATE TABLE "system_notify_template_rebuild" (
  "id" INTEGER NOT NULL,
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "updater" INTEGER,
  "creator" INTEGER,
  "code" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "name" TEXT,
  "remark" TEXT,
  "status" INTEGER NOT NULL,
  "type" INTEGER NOT NULL,
  "nickname" TEXT,
  "params" TEXT,
  PRIMARY KEY ("id")
);
-- `type` 的旧值无处可取（SQLite 侧从来没有这一列）⇒ 按 0 回填，与 PG 的
-- `DEFAULT 0` 期一致。`nickname` 同理回 NULL。
INSERT INTO "system_notify_template_rebuild"
  (id, create_time, update_time, updater, creator, code, content, name, remark, status, type, nickname, params)
SELECT
  id, create_time, update_time, updater, creator, code, content, name, remark, status, 0, NULL, params
FROM "system_notify_template";
DROP TABLE "system_notify_template";
ALTER TABLE "system_notify_template_rebuild" RENAME TO "system_notify_template";
CREATE UNIQUE INDEX IF NOT EXISTS "uk_system_notify_template_code"
  ON "system_notify_template" ("code");

-- ── system_notice_scope：序列主键 + scope_type + 五个审计列 ─────────────────
CREATE TABLE "system_notice_scope_rebuild" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "notice_id" INTEGER NOT NULL,
  "scope_type" TEXT NOT NULL,
  "scope_id" INTEGER NOT NULL,
  "creator" TEXT DEFAULT '',
  "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updater" TEXT DEFAULT '',
  "update_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted" INTEGER NOT NULL DEFAULT 0,
  "tenant_id" INTEGER NOT NULL DEFAULT 0,
  "deleted_time" TIMESTAMP NOT NULL DEFAULT '1970-01-01 00:00:00'
);
-- 旧表只有 `(notice_id, scope_id)`，`scope_type` 无处可取 ⇒ 统一回填
-- `notice_user`（PG 那边三组的 `scope_type` 字面量由写入侧给，读侧只按它分组）。
-- 旧主键是 `(notice_id, scope_id)` 复合主键，`id` 按插入序发号。
INSERT INTO "system_notice_scope_rebuild"
  (notice_id, scope_type, scope_id)
SELECT notice_id, 'notice_user', scope_id FROM "system_notice_scope";
DROP TABLE "system_notice_scope";
ALTER TABLE "system_notice_scope_rebuild" RENAME TO "system_notice_scope";
CREATE UNIQUE INDEX IF NOT EXISTS "uk_notice_scope"
  ON "system_notice_scope" ("notice_id", "scope_type", "scope_id");
CREATE INDEX IF NOT EXISTS "idx_notice_id" ON "system_notice_scope" ("notice_id");
CREATE INDEX IF NOT EXISTS "idx_scope" ON "system_notice_scope" ("scope_type", "scope_id");
