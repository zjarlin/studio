CREATE TABLE IF NOT EXISTS "iot_project_do_user_mapping" (
  "iot_project_do_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  PRIMARY KEY ("iot_project_do_id", "user_id")
);
ALTER TABLE "iot_project_do_user_mapping" ADD COLUMN IF NOT EXISTS "iot_project_do_id" BIGINT NOT NULL;
ALTER TABLE "iot_project_do_user_mapping" ADD COLUMN IF NOT EXISTS "user_id" BIGINT NOT NULL;
