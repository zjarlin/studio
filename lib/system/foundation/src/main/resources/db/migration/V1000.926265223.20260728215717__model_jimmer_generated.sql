ALTER TABLE "infra_config" ALTER COLUMN "category" DROP DEFAULT;
ALTER TABLE "infra_config"
  ALTER COLUMN "category" TYPE TEXT
  USING "category"::TEXT;
ALTER TABLE "infra_config" ALTER COLUMN "config_key" DROP DEFAULT;
ALTER TABLE "infra_config"
  ALTER COLUMN "config_key" TYPE TEXT
  USING "config_key"::TEXT;
ALTER TABLE "infra_config" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "infra_config"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "infra_config" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "infra_config"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "infra_config" ALTER COLUMN "value" DROP DEFAULT;
ALTER TABLE "infra_config"
  ALTER COLUMN "value" TYPE TEXT
  USING "value"::TEXT;
