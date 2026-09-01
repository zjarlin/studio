ALTER TABLE "system_dict_data" ALTER COLUMN "color_type" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "color_type" TYPE TEXT
  USING "color_type"::TEXT;
ALTER TABLE "system_dict_data" ALTER COLUMN "css_class" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "css_class" TYPE TEXT
  USING "css_class"::TEXT;
ALTER TABLE "system_dict_data" ALTER COLUMN "dict_type" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "dict_type" TYPE TEXT
  USING "dict_type"::TEXT;
ALTER TABLE "system_dict_data" ALTER COLUMN "label" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "label" TYPE TEXT
  USING "label"::TEXT;
ALTER TABLE "system_dict_data" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "system_dict_data" ALTER COLUMN "value" DROP DEFAULT;
ALTER TABLE "system_dict_data"
  ALTER COLUMN "value" TYPE TEXT
  USING "value"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "enum_output_mode" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "enum_output_mode" TYPE TEXT
  USING "enum_output_mode"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "enum_output_package" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "enum_output_package" TYPE TEXT
  USING "enum_output_package"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "enum_target_module" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "enum_target_module" TYPE TEXT
  USING "enum_target_module"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "name" TYPE TEXT
  USING "name"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "owner_package" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "owner_package" TYPE TEXT
  USING "owner_package"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "remark" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "remark" TYPE TEXT
  USING "remark"::TEXT;
ALTER TABLE "system_dict_type" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "system_dict_type"
  ALTER COLUMN "type" TYPE TEXT
  USING "type"::TEXT;
