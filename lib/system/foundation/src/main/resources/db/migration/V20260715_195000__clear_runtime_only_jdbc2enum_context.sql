-- 清空运行时字典的 jdbc2enum 生成上下文。
-- 这些字典不再由 jdbc2enum 生成 Kotlin 枚举；字典表仅保留前端翻译、颜色、排序等运行时能力。
-- 如业务确实需要强类型判断，应在对应业务模块维护代码优先的 EnumXxx，并让字典只承载展示元数据。
WITH runtime_only_dict_types(dict_type) AS (
    VALUES
        -- 天津应用/历史共享字典：当前 Kotlin 业务未引用对应 jdbc2enum 枚举。
        ('device_work_status'),
        ('power_dispatch_plan_status'),
        ('power_risk_level'),
        ('power_rule_type'),
        ('power_run_status'),
        ('running_status'),
        ('system_notice_level'),
        ('system_notice_type'),
        ('system_user_sex'),

        -- system 基础运行时字典。
        ('common_status'),
        ('terminal'),
        ('user_type'),
        ('system_user_message_type'),

        -- IoT 表单/展示类字典：业务判断不依赖 jdbc2enum 生成枚举。
        ('iot_data_format'),
        ('iot_device_category'),
        ('iot_device_category_type'),
        ('iot_device_enable_status'),
        ('iot_device_state'),
        ('iot_net_type'),
        ('iot_product_category_type'),
        ('iot_product_device_type'),
        ('iot_product_driver_bind_status'),
        ('iot_product_status'),
        ('iot_thing_model_type'),
        ('iot_validate_type'),
        ('iot_work_order_category')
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
