ALTER TABLE "system_tenant" ALTER COLUMN "contact_mobile" DROP DEFAULT;
ALTER TABLE "system_tenant"
  ALTER COLUMN "contact_mobile" TYPE TEXT
  USING "contact_mobile"::TEXT;
ALTER TABLE "system_tenant" ALTER COLUMN "contact_name" DROP DEFAULT;
ALTER TABLE "system_tenant"
  ALTER COLUMN "contact_name" TYPE TEXT
  USING "contact_name"::TEXT;
ALTER TABLE "system_tenant" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_tenant"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_tenant_package" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_tenant_package"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_tenant_package" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_tenant_package"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
