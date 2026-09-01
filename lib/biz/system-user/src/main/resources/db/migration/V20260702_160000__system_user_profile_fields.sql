ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "realname" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "id_card" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "work_no" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "entry_date" DATE;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "nation" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "native_place" VARCHAR(255);
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "current_area_id" BIGINT;
ALTER TABLE "system_users" ADD COLUMN IF NOT EXISTS "detail_address" VARCHAR(255);

COMMENT ON COLUMN "system_users"."realname" IS '真实姓名。';
COMMENT ON COLUMN "system_users"."id_card" IS '身份证号。';
COMMENT ON COLUMN "system_users"."work_no" IS '工号。';
COMMENT ON COLUMN "system_users"."entry_date" IS '入职日期。';
COMMENT ON COLUMN "system_users"."nation" IS '民族。';
COMMENT ON COLUMN "system_users"."native_place" IS '籍贯。';
COMMENT ON COLUMN "system_users"."current_area_id" IS '现住地区域。';
COMMENT ON COLUMN "system_users"."detail_address" IS '详细地址。';

DO $$
BEGIN
  IF to_regclass('system_user_ext') IS NOT NULL THEN
    WITH ext AS (
      SELECT
        "user_id",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'realname') AS "realname",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'currentArea') AS "current_area",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'detailAddress') AS "detail_address",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'entryDate') AS "entry_date",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'nation') AS "nation",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'nativePlace') AS "native_place",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'idCard') AS "id_card",
        MAX("attr_value") FILTER (WHERE "attr_key" = 'workNo') AS "work_no"
      FROM "system_user_ext"
      GROUP BY "user_id"
    )
    UPDATE "system_users" users
    SET
      "realname" = COALESCE(NULLIF(users."realname", ''), NULLIF(ext."realname", ''), users."nickname", users."username"),
      "id_card" = COALESCE(NULLIF(users."id_card", ''), NULLIF(ext."id_card", '')),
      "work_no" = COALESCE(NULLIF(users."work_no", ''), NULLIF(ext."work_no", '')),
      "entry_date" = COALESCE(
        users."entry_date",
        CASE
          WHEN NULLIF(BTRIM(ext."entry_date"), '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN BTRIM(ext."entry_date")::DATE
          ELSE NULL
        END
      ),
      "nation" = COALESCE(NULLIF(users."nation", ''), NULLIF(ext."nation", '')),
      "native_place" = COALESCE(NULLIF(users."native_place", ''), NULLIF(ext."native_place", '')),
      "current_area_id" = COALESCE(
        users."current_area_id",
        CASE
          WHEN NULLIF(BTRIM(ext."current_area"), '') ~ '^[0-9]+$' THEN BTRIM(ext."current_area")::BIGINT
          WHEN NULLIF(BTRIM(ext."current_area"), '') LIKE '{%' THEN NULLIF((ext."current_area"::jsonb ->> 'id'), '')::BIGINT
          ELSE NULL
        END
      ),
      "detail_address" = COALESCE(NULLIF(users."detail_address", ''), NULLIF(ext."detail_address", ''))
    FROM ext
    WHERE users."id" = ext."user_id";
  END IF;

  IF to_regclass('biz_user_ext') IS NOT NULL THEN
    UPDATE "system_users" users
    SET
      "realname" = COALESCE(NULLIF(users."realname", ''), NULLIF(ext."realname", ''), users."nickname", users."username"),
      "id_card" = COALESCE(NULLIF(users."id_card", ''), NULLIF(ext."id_card", '')),
      "work_no" = COALESCE(NULLIF(users."work_no", ''), NULLIF(ext."work_no", '')),
      "entry_date" = COALESCE(users."entry_date", ext."entry_date"),
      "nation" = COALESCE(NULLIF(users."nation", ''), NULLIF(ext."nation", '')),
      "native_place" = COALESCE(NULLIF(users."native_place", ''), NULLIF(ext."native_place", '')),
      "current_area_id" = COALESCE(users."current_area_id", ext."current_district_id"::BIGINT),
      "detail_address" = COALESCE(NULLIF(users."detail_address", ''), NULLIF(ext."detail_address", ''))
    FROM "biz_user_ext" ext
    WHERE users."id" = ext."user_id";
  END IF;
END $$;

UPDATE "system_users"
SET "realname" = COALESCE(NULLIF("realname", ''), "nickname", "username")
WHERE "realname" IS NULL OR "realname" = '';
