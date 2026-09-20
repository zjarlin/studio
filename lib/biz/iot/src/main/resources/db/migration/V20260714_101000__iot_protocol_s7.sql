-- 新增 IoT 接入网关协议：S7（西门子）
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
    9420005,
    60,
    'S7',
    '5',
    'iot_protocol_type',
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
    "label" = EXCLUDED."label",
    "sort" = EXCLUDED."sort",
    "status" = EXCLUDED."status",
    "update_time" = CURRENT_TIMESTAMP;
