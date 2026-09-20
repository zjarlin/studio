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
VALUES (
    9411012,
    40,
    '平台系统',
    'SYSTEM',
    'iot_fault_alarm_trigger_source',
    0,
    '',
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
)
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
