-- Jimmer ManyToMany associations in NoticeDO share biz_mapping and distinguish rows by mapping_type.
-- PostgreSQL ON CONFLICT must match a unique/exclusion constraint, so the conflict target
-- has to include mapping_type as well as from_id/to_id.
ALTER TABLE "biz_mapping" ADD COLUMN IF NOT EXISTS "mapping_type" VARCHAR(255);

UPDATE "biz_mapping"
SET "mapping_type" = 'unknown'
WHERE "mapping_type" IS NULL;

DELETE FROM "biz_mapping" a
USING "biz_mapping" b
WHERE a.ctid < b.ctid
  AND a."from_id" = b."from_id"
  AND a."to_id" = b."to_id"
  AND a."mapping_type" = b."mapping_type";

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'biz_mapping'::regclass
          AND conname = 'biz_mapping_pkey'
    ) THEN
        ALTER TABLE "biz_mapping" DROP CONSTRAINT "biz_mapping_pkey";
    END IF;
END $$;

ALTER TABLE "biz_mapping" ALTER COLUMN "mapping_type" SET NOT NULL;

ALTER TABLE "biz_mapping"
    ADD CONSTRAINT "biz_mapping_pkey" PRIMARY KEY ("from_id", "to_id", "mapping_type");
