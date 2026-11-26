-- SQLite 基线里 request_url 已是 TEXT，只需补与 PostgreSQL 侧一致的索引。
CREATE INDEX IF NOT EXISTS "idx_infra_api_access_log_begin_time"
  ON "infra_api_access_log" ("begin_time" DESC);
CREATE INDEX IF NOT EXISTS "idx_infra_api_access_log_tenant_deleted"
  ON "infra_api_access_log" ("tenant_id", "deleted");
CREATE INDEX IF NOT EXISTS "idx_infra_api_access_log_trace_id"
  ON "infra_api_access_log" ("trace_id");
CREATE INDEX IF NOT EXISTS "idx_infra_api_error_log_exception_time"
  ON "infra_api_error_log" ("exception_time" DESC);
CREATE INDEX IF NOT EXISTS "idx_infra_api_error_log_tenant_deleted"
  ON "infra_api_error_log" ("tenant_id", "deleted");
CREATE INDEX IF NOT EXISTS "idx_infra_api_error_log_trace_id"
  ON "infra_api_error_log" ("trace_id");
