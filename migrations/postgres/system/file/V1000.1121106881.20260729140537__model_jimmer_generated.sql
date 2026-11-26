ALTER TABLE "infra_file" DROP COLUMN IF EXISTS "config_id";
ALTER TABLE "infra_file" DROP COLUMN IF EXISTS "deleted";
ALTER TABLE "infra_file" ALTER COLUMN "creator" DROP DEFAULT;
ALTER TABLE "infra_file"
  ALTER COLUMN "creator" TYPE BIGINT
  USING CASE
  WHEN "creator" IS NULL OR btrim("creator"::text) = '' THEN NULL
  WHEN btrim("creator"::text) ~ '^[+-]?[0-9]+$' THEN btrim("creator"::text)::BIGINT
  ELSE NULL
END;
ALTER TABLE "infra_file" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "infra_file" ALTER COLUMN "update_time" DROP DEFAULT;
ALTER TABLE "infra_file" ALTER COLUMN "updater" DROP DEFAULT;
ALTER TABLE "infra_file"
  ALTER COLUMN "updater" TYPE BIGINT
  USING CASE
  WHEN "updater" IS NULL OR btrim("updater"::text) = '' THEN NULL
  WHEN btrim("updater"::text) ~ '^[+-]?[0-9]+$' THEN btrim("updater"::text)::BIGINT
  ELSE NULL
END;
