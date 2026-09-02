-- 清空仅作为运行时字典使用、尚未被 Kotlin 枚举类型引用的 jdbc2enum 生成上下文。
-- 字典本身保持启用，前端字典翻译和 @Dict 运行时能力不受影响。
WITH runtime_only_dict_types(dict_type) AS (
    VALUES
        ('iot_fault_type')
)
UPDATE "system_dict_type" dict_type
SET
    "owner_package" = NULL,
    "enum_target_module" = NULL,
    "enum_output_mode" = NULL,
    "enum_output_package" = NULL,
    "update_time" = CURRENT_TIMESTAMP
FROM runtime_only_dict_types
WHERE dict_type."type" = runtime_only_dict_types.dict_type
  AND (
      dict_type."owner_package" IS NOT NULL
      OR dict_type."enum_target_module" IS NOT NULL
      OR dict_type."enum_output_mode" IS NOT NULL
      OR dict_type."enum_output_package" IS NOT NULL
  );
