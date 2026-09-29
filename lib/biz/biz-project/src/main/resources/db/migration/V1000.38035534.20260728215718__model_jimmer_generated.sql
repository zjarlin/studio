ALTER TABLE "iot_project" ALTER COLUMN "description" DROP DEFAULT;
ALTER TABLE "iot_project"
  ALTER COLUMN "description" TYPE TEXT
  USING "description"::TEXT;
ALTER TABLE "iot_project" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "iot_project"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
