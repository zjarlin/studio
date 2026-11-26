CREATE SEQUENCE IF NOT EXISTS "system_notice_scope_id_seq";

CREATE TABLE IF NOT EXISTS "system_notice_scope" (
  "id" BIGINT NOT NULL DEFAULT nextval('system_notice_scope_id_seq'::regclass),
  "notice_id" BIGINT NOT NULL,
  "scope_type" VARCHAR(32) NOT NULL,
  "scope_id" BIGINT NOT NULL,
  "creator" VARCHAR(64) DEFAULT '',
  "create_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updater" VARCHAR(64) DEFAULT '',
  "update_time" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted" SMALLINT NOT NULL DEFAULT 0,
  "tenant_id" BIGINT NOT NULL DEFAULT 0,
  "deleted_time" TIMESTAMP NOT NULL DEFAULT TIMESTAMP '1970-01-01 00:00:00',
  CONSTRAINT "system_notice_scope_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "uk_notice_scope" UNIQUE ("notice_id", "scope_type", "scope_id")
);

CREATE INDEX IF NOT EXISTS "idx_notice_id" ON "system_notice_scope" ("notice_id");
CREATE INDEX IF NOT EXISTS "idx_scope" ON "system_notice_scope" ("scope_type", "scope_id");
