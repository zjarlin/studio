ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_output_mode" VARCHAR(255);
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_output_package" VARCHAR(255);
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_target_module" VARCHAR(255);
COMMENT ON COLUMN "system_dict_data"."dict_type" IS '
 字典类型/编码。
';
COMMENT ON COLUMN "system_dict_type"."enum_output_mode" IS '
 jdbc2enum 输出位置。
';
COMMENT ON COLUMN "system_dict_type"."enum_output_package" IS '
 jdbc2enum 输出包名。
';
COMMENT ON COLUMN "system_dict_type"."enum_target_module" IS '
 jdbc2enum 目标模块。
';
