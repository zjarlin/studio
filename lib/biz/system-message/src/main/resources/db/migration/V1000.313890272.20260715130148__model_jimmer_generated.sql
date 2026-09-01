ALTER TABLE "system_notice" DROP COLUMN IF EXISTS "source_name";
ALTER TABLE "system_notify_template" ALTER COLUMN "name" DROP NOT NULL;
