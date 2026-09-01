-- 统一补齐字典类型的 jdbc2enum 生成上下文。
-- 约定：本迁移全部使用“所属业务包”模式，目标模块决定源码落点，所属业务包决定 Kotlin 包名。
WITH exact_configs(dict_type, enum_target_module, owner_package) AS (
    VALUES
        -- 天津电力应用字典：保持现有 cn.iocoder.yudao.shared 枚举包，避免改动已有业务引用。
        ('power_run_status', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('power_rule_type', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('power_risk_level', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('power_dispatch_plan_status', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('power_dispatch_planner_source', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('device_work_status', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('running_status', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),

        -- AI 知识库字典：落到知识库业务包。
        ('ai_knowledge_document_status', ':lib:ai-agent', 'cn.iocoder.yudao.module.ai.agent.rag.knowledge.enums'),
        ('ai_knowledge_task_status', ':lib:ai-agent', 'cn.iocoder.yudao.module.ai.agent.rag.knowledge.enums'),
        ('ai_knowledge_task_type', ':lib:ai-agent', 'cn.iocoder.yudao.module.ai.agent.rag.knowledge.enums'),
        ('ai_knowledge_file_type_category', ':lib:ai-agent', 'cn.iocoder.yudao.module.ai.agent.rag.knowledge.enums'),

        -- IoT 通用、设备、产品、规则与工单字典。
        ('iot_tree_drop_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.common.enums'),
        ('iot_device_work_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_device_enable_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_device_message_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_device_points', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_device_state', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_device_category_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.devicecategory.enums'),
        ('iot_alert_level', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.alarm.enums'),
        ('iot_alert_receive_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.alarm.enums'),
        ('iot_ota_task_device_scope', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.ota.enums'),
        ('iot_ota_task_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.ota.enums'),
        ('iot_ota_task_record_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.ota.enums'),
        ('iot_location_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_data_format', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_net_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_product_device_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_product_driver_bind_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_product_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_protocol_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_validate_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_codec_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.protocol.enums'),
        ('iot_thing_model_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.thingmodel.enums'),
        ('iot_thing_model_unit', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.thingmodel.enums'),
        ('iot_data_sink_type_enum', ':apps:iot-new:server', 'cn.iocoder.yudao.module.iot.rule.enums'),
        ('iot_rule_scene_trigger_type_enum', ':apps:iot-new:server', 'cn.iocoder.yudao.module.iot.rule.enums'),
        ('iot_device_message_type_enum', ':apps:iot-new:server', 'cn.iocoder.yudao.module.iot.rule.enums'),
        ('iot_rule_scene_action_type_enum', ':apps:iot-new:server', 'cn.iocoder.yudao.module.iot.rule.enums'),
        ('iot_work_order_category', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.work_order.enums'),
        ('iot_work_order_status', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.work_order.enums'),
        ('iot_maintenance_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.work_order.enums'),
        ('iot_fault_type', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.work_order.enums'),

        -- 无本地独立业务模块的历史模板字典：统一落到字典模块 legacy 包，保证 jdbc2enum 上下文不为空。
        ('common_status', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),
        ('infra_boolean_string', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),
        ('date_interval', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),
        ('terminal', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),
        ('user_type', ':lib:biz:user:server', 'cn.iocoder.yudao.module.system.user.enums'),
        ('gender', ':lib:biz:user:server', 'cn.iocoder.yudao.module.system.user.enums'),
        ('system_data_scope', ':lib:biz:permission:model', 'cn.iocoder.yudao.module.system.permission.enums')
), prefix_configs(dict_type_prefix, enum_target_module, owner_package) AS (
    VALUES
        -- 系统基础业务字典。
        ('system_user_', ':lib:biz:user:server', 'cn.iocoder.yudao.module.system.user.enums'),
        ('system_role_', ':lib:biz:role:server', 'site.addzero.crud.model.system.role.enums'),
        ('system_menu_', ':lib:biz:menu:server', 'cn.iocoder.yudao.module.system.menu.enums'),
        ('system_notice_', ':apps:tianjin:server', 'cn.iocoder.yudao.shared'),
        ('system_notify_', ':lib:biz:message:model', 'cn.iocoder.yudao.module.system.notify.enums'),
        ('system_sms_', ':lib:biz:sms:model', 'cn.iocoder.yudao.module.system.sms.enums'),
        ('system_mail_', ':lib:biz:mail:model', 'cn.iocoder.yudao.module.system.mail.enums'),
        ('system_oauth2_', ':lib:biz:oauth2:model', 'cn.iocoder.yudao.module.system.oauth2.enums'),
        ('system_social_', ':lib:biz:social:model', 'cn.iocoder.yudao.module.system.social.enums'),
        ('system_login_', ':lib:biz:logger:model', 'cn.iocoder.yudao.module.system.logger.enums'),
        ('system_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),

        -- Infra 字典按当前拆分后的系统业务模块承接。
        ('infra_config_', ':lib:biz:config:model', 'cn.iocoder.yudao.module.system.config.enums'),
        ('infra_codegen_', ':lib:biz:codegen:model', 'cn.iocoder.yudao.module.system.codegen.enums'),
        ('infra_file_', ':lib:biz:file:model', 'cn.iocoder.yudao.module.system.file.enums'),
        ('infra_operate_', ':lib:biz:logger:model', 'cn.iocoder.yudao.module.system.logger.enums'),
        ('infra_api_error_', ':lib:biz:logger:model', 'cn.iocoder.yudao.module.system.logger.enums'),
        ('infra_job_', ':lib:biz:logger:model', 'cn.iocoder.yudao.module.system.logger.enums'),
        ('infra_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.enums'),

        -- 已存在本地模块的非 system 前缀业务字典。
        ('member_', ':lib:biz:member:model', 'cn.iocoder.yudao.module.system.member.enums'),
        ('mp_', ':lib:biz:wechat:model', 'cn.iocoder.yudao.module.system.wechat.enums'),
        ('ai_', ':lib:ai-agent', 'cn.iocoder.yudao.module.ai.agent.generated.enums'),
        ('iot_work_order_', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.work_order.enums'),
        ('iot_product_', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.product.enums'),
        ('iot_device_', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.device.enums'),
        ('iot_', ':lib:biz:iot:model', 'cn.iocoder.yudao.module.iot.common.enums'),

        -- 当前仓库没有独立模块的历史模板字典，保留在 dict 模块 legacy 包。
        ('bpm_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.bpm.enums'),
        ('pay_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.pay.enums'),
        ('product_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.product.enums'),
        ('promotion_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.promotion.enums'),
        ('trade_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.trade.enums'),
        ('brokerage_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.brokerage.enums'),
        ('crm_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.crm.enums'),
        ('erp_', ':lib:biz:dict:model', 'cn.iocoder.yudao.module.system.dict.legacy.erp.enums')
), resolved_configs AS (
    SELECT
        dict_type."type" AS dict_type,
        COALESCE(exact_configs.enum_target_module, matched_prefix.enum_target_module, ':lib:biz:dict:model') AS enum_target_module,
        COALESCE(exact_configs.owner_package, matched_prefix.owner_package, 'cn.iocoder.yudao.module.system.dict.enums') AS owner_package
    FROM "system_dict_type" dict_type
    LEFT JOIN exact_configs
        ON exact_configs.dict_type = dict_type."type"
    LEFT JOIN LATERAL (
        SELECT
            prefix_configs.enum_target_module,
            prefix_configs.owner_package
        FROM prefix_configs
        WHERE left(dict_type."type", length(prefix_configs.dict_type_prefix)) = prefix_configs.dict_type_prefix
        ORDER BY length(prefix_configs.dict_type_prefix) DESC
        LIMIT 1
    ) matched_prefix ON TRUE
)
UPDATE "system_dict_type" dict_type
SET
    "enum_target_module" = resolved_configs.enum_target_module,
    "owner_package" = resolved_configs.owner_package,
    "enum_output_mode" = 'source',
    "enum_output_package" = NULL,
    "update_time" = CURRENT_TIMESTAMP
FROM resolved_configs
WHERE dict_type."type" = resolved_configs.dict_type
  AND (
      dict_type."enum_target_module" IS DISTINCT FROM resolved_configs.enum_target_module
      OR dict_type."owner_package" IS DISTINCT FROM resolved_configs.owner_package
      OR dict_type."enum_output_mode" IS DISTINCT FROM 'source'
      OR dict_type."enum_output_package" IS NOT NULL
  );
