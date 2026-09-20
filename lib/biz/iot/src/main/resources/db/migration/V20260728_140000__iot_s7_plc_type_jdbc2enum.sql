-- 将 S7 PLC 型号字典纳入 IoT model 的 jdbc2enum 生成链路。
INSERT INTO "system_dict_type" (
    "id",
    "name",
    "type",
    "status",
    "remark",
    "owner_package",
    "enum_target_module",
    "enum_output_mode",
    "enum_output_package",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted",
    "deleted_time"
)
VALUES (
    2080500291277635584,
    'S7 PLC 型号',
    'iot_s7_plc_type',
    1,
    'IoT 模块枚举 EnumIotS7PlcType',
    'cn.iocoder.yudao.module.iot.device.enums',
    ':lib:biz:iot:model',
    'source',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0,
    NULL
)
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "status" = EXCLUDED."status",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "enum_target_module" = EXCLUDED."enum_target_module",
    "enum_output_mode" = EXCLUDED."enum_output_mode",
    "enum_output_package" = EXCLUDED."enum_output_package",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(id, value, label, sort) AS (
    VALUES
        (2080500465722933248, 'S200', 'S200', 0),
        (2080500546995961856, 'S200_SMART', 'S200_SMART', 1),
        (2080500688067182592, 'S300', 'S300', 2),
        (2080500766387421184, 'S400', 'S400', 3),
        (2080523606163668992, 'S1200', 'S1200', 4),
        (2080523674778288128, 'S1500', 'S1500', 5)
)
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
SELECT
    id,
    sort,
    label,
    value,
    'iot_s7_plc_type',
    1,
    '',
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM items
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
