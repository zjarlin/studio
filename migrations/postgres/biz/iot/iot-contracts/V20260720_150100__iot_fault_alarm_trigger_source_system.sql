-- 为 iot_fault_alarm_trigger_source 字典追加 SYSTEM（平台系统）枚举值
INSERT INTO "system_dict_data" (
    "id",
    "sort",
    "label",
    "value",
    "dict_type",
    "status",
    "color_type",
    "css_class",
    "remark",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted"
)
SELECT 9411012, 40, '平台系统', 'SYSTEM', 'iot_fault_alarm_trigger_source', 0, '', '', NULL, NULL, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP, 0
WHERE NOT EXISTS (
    SELECT 1 FROM "system_dict_data"
    WHERE "dict_type" = 'iot_fault_alarm_trigger_source' AND "value" = 'SYSTEM'
);
