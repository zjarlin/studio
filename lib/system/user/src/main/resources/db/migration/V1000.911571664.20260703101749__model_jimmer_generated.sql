ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "current_area_id" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "detail_address" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "entry_date" DATE;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "id_card" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "nation" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "native_place" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "realname" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "work_no" VARCHAR(255);
COMMENT ON COLUMN "system_users"."current_area_id" IS '
 现住地区域。
';
COMMENT ON COLUMN "system_users"."detail_address" IS '
 详细地址。
';
COMMENT ON COLUMN "system_users"."entry_date" IS '
 入职日期。
';
COMMENT ON COLUMN "system_users"."id_card" IS '
 身份证号。
';
COMMENT ON COLUMN "system_users"."mobile" IS '
 手机/电话号码
';
COMMENT ON COLUMN "system_users"."nation" IS '
 民族。
';
COMMENT ON COLUMN "system_users"."native_place" IS '
 籍贯。
';
COMMENT ON COLUMN "system_users"."realname" IS '
 真实姓名。
';
COMMENT ON COLUMN "system_users"."work_no" IS '
 工号。
';
