ALTER TABLE "system_login_log"
  ADD COLUMN IF NOT EXISTS "request_method" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "request_url" VARCHAR(255);
