ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_target_module" VARCHAR(255);
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_output_mode" VARCHAR(32);
ALTER TABLE "system_dict_type" ADD COLUMN IF NOT EXISTS "enum_output_package" VARCHAR(255);

COMMENT ON COLUMN "system_dict_type"."enum_target_module" IS '
 jdbc2enum 目标模块 Gradle 路径或相对路径。
';
COMMENT ON COLUMN "system_dict_type"."enum_output_mode" IS '
 jdbc2enum 输出位置：source=模块源码目录，build=模块构建生成目录。
';
COMMENT ON COLUMN "system_dict_type"."enum_output_package" IS '
 jdbc2enum 输出 Kotlin 包名。
';
