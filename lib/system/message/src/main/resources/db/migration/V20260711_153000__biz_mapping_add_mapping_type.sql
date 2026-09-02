ALTER TABLE "biz_mapping" ADD COLUMN IF NOT EXISTS "mapping_type" VARCHAR(255);
CREATE INDEX IF NOT EXISTS "idx_biz_mapping_mapping_type" ON "biz_mapping" ("mapping_type");
