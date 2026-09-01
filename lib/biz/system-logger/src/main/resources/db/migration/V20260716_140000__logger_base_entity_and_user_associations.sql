DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'system_login_log'
      AND column_name = 'user_name'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'system_login_log'
        AND column_name = 'username'
    ) THEN
      UPDATE "system_login_log"
      SET "username" = COALESCE(NULLIF(BTRIM("username"), ''), "user_name");

      ALTER TABLE "system_login_log"
        DROP COLUMN "user_name";
    ELSE
      ALTER TABLE "system_login_log"
        RENAME COLUMN "user_name" TO "username";
    END IF;
  END IF;
END $$;

ALTER TABLE "system_login_log"
  ALTER COLUMN "result" DROP DEFAULT,
  ALTER COLUMN "result" TYPE INTEGER USING CASE
    WHEN "result" IS NULL OR BTRIM("result"::TEXT) = '' THEN 0
    WHEN BTRIM("result"::TEXT) ~ '^[+-]?[0-9]+$' THEN BTRIM("result"::TEXT)::INTEGER
    ELSE 10
  END,
  ALTER COLUMN "result" SET NOT NULL;

UPDATE "system_log_record"
SET "user_id" = NULL
WHERE "user_id" <= 0;

UPDATE "infra_api_error_log"
SET "process_user_id" = NULL
WHERE "process_user_id" <= 0;

ALTER TABLE "system_log_record"
  ALTER COLUMN "creator" DROP DEFAULT,
  ALTER COLUMN "updater" DROP DEFAULT,
  ALTER COLUMN "deleted" DROP DEFAULT;

ALTER TABLE "system_log_record"
  ALTER COLUMN "creator" TYPE BIGINT USING CASE
    WHEN "creator" IS NULL OR BTRIM("creator") = '' THEN NULL
    WHEN BTRIM("creator") ~ '^[+-]?[0-9]+$' THEN BTRIM("creator")::BIGINT
    ELSE NULL
  END,
  ALTER COLUMN "updater" TYPE BIGINT USING CASE
    WHEN "updater" IS NULL OR BTRIM("updater") = '' THEN NULL
    WHEN BTRIM("updater") ~ '^[+-]?[0-9]+$' THEN BTRIM("updater")::BIGINT
    ELSE NULL
  END,
  ALTER COLUMN "deleted" TYPE INTEGER USING CASE WHEN "deleted" THEN 1 ELSE 0 END;

ALTER TABLE "system_log_record"
  DROP COLUMN IF EXISTS "user_type";

CREATE INDEX IF NOT EXISTS "idx_system_log_record_user_id"
  ON "system_log_record" ("user_id");

CREATE INDEX IF NOT EXISTS "idx_infra_api_error_log_process_user_id"
  ON "infra_api_error_log" ("process_user_id");

COMMENT ON COLUMN "system_log_record"."user_id" IS '操作用户';
COMMENT ON COLUMN "system_login_log"."username" IS '用户账号';
COMMENT ON COLUMN "system_login_log"."result" IS '登录结果';
COMMENT ON COLUMN "infra_api_error_log"."process_user_id" IS '处理用户';
