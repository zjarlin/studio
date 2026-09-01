ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "dept_ids";
ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "role_ids";
ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "user_ids";
CREATE TABLE IF NOT EXISTS "biz_mapping" (
  "from_id" BIGINT NOT NULL,
  "to_id" BIGINT NOT NULL,
  PRIMARY KEY ("from_id", "to_id")
);
