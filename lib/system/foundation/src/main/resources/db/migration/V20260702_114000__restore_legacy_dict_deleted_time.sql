ALTER TABLE "system_dict_type"
  ADD COLUMN IF NOT EXISTS "deleted_time" TIMESTAMP;
