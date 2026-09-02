-- 为 system_user_message_type 设置 jdbc2enum 生成上下文，
-- 枚举将生成到 :lib:biz:message:model 模块的 cn.iocoder.yudao.module.system.notify.enums.generated 包。
UPDATE "system_dict_type"
SET
    "enum_target_module" = ':lib:biz:message:model',
    "owner_package"        = 'cn.iocoder.yudao.module.system.notify.enums.generated',
    "enum_output_mode"     = 'source',
    "enum_output_package"  = NULL,
    "update_time"          = CURRENT_TIMESTAMP
WHERE "type" = 'system_user_message_type'
  AND (
      "enum_target_module" IS DISTINCT FROM ':lib:biz:message:model'
      OR "owner_package" IS DISTINCT FROM 'cn.iocoder.yudao.module.system.notify.enums.generated'
      OR "enum_output_mode" IS DISTINCT FROM 'source'
      OR "enum_output_package" IS NOT NULL
  );
