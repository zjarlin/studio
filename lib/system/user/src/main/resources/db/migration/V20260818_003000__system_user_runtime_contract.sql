ALTER TABLE "system_users"
    ADD COLUMN IF NOT EXISTS "user_type" INTEGER;

UPDATE "system_users"
SET "user_type" = 2
WHERE "user_type" IS NULL;

ALTER TABLE "system_users"
    ALTER COLUMN "user_type" SET NOT NULL;

ALTER TABLE "system_users"
    ALTER COLUMN "sex" TYPE VARCHAR(32)
        USING "sex"::VARCHAR;

COMMENT ON COLUMN "system_users"."user_type" IS '用户类型。';
