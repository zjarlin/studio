ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "owner_package" VARCHAR(255);
COMMENT ON COLUMN "system_dict_type"."owner_package" IS '
 所属业务包。
';
COMMENT ON COLUMN "system_dict_type"."type" IS '
 字典类型/编码。
';
