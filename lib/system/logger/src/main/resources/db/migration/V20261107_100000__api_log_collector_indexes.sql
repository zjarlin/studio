-- API 访问/错误日志采集上线：放宽 request_url 并补分页/追踪索引。
-- 历史：V1000.152481621.20260728215719 已把多数 VARCHAR 列改成 TEXT，
-- 但 V20260716_153000 撤销 JOINED 继承时把 request_url 重新加回 VARCHAR(255)，
-- 带 query 的 URL 很容易超限；这里统一放宽，其余长文本列保持现状。
ALTER TABLE "infra_api_access_log"
  ALTER COLUMN "request_url" TYPE TEXT USING "request_url"::TEXT;
ALTER TABLE "infra_api_error_log"
  ALTER COLUMN "request_url" TYPE TEXT USING "request_url"::TEXT;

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
