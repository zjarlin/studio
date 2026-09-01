WITH dict_types(id, name, type, remark, owner_package) AS (
    VALUES
        (9400021, 'IoT 故障告警等级', 'iot_fault_alarm_level', 'IoT 模块枚举 EnumIotFaultAlarmLevel', 'iot'),
        (9400022, 'IoT 故障告警状态', 'iot_fault_alarm_status', 'IoT 模块枚举 EnumIotFaultAlarmStatus', 'iot'),
        (9400023, 'IoT 故障告警触发来源', 'iot_fault_alarm_trigger_source', 'IoT 模块枚举 EnumIotFaultAlarmTriggerSource', 'iot'),
        (9400024, 'IoT 故障告警处理状态', 'iot_fault_alarm_process_status', 'IoT 模块枚举 EnumIotFaultAlarmProcessStatus', 'iot')
)
INSERT INTO "system_dict_type" (
    "id",
    "name",
    "type",
    "status",
    "remark",
    "owner_package",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted",
    "deleted_time"
)
SELECT
    id,
    name,
    type,
    0,
    remark,
    owner_package,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0,
    NULL
FROM dict_types
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(dict_type, value, label, sort) AS (
    VALUES
        ('iot_fault_alarm_level', 'SERIOUS', '严重', 10),
        ('iot_fault_alarm_level', 'NORMAL', '一般', 20),
        ('iot_fault_alarm_status', 'ACTIVE', '告警中', 10),
        ('iot_fault_alarm_status', 'RECOVERED', '已恢复', 20),
        ('iot_fault_alarm_status', 'CLOSED', '已关闭', 30),
        ('iot_fault_alarm_trigger_source', 'RULE_ENGINE', '规则引擎', 10),
        ('iot_fault_alarm_trigger_source', 'DEVICE_REPORT', '设备上报', 20),
        ('iot_fault_alarm_trigger_source', 'MANUAL', '人工', 30),
        ('iot_fault_alarm_process_status', 'PENDING', '未处理', 10),
        ('iot_fault_alarm_process_status', 'PROCESSING', '处理中', 20),
        ('iot_fault_alarm_process_status', 'PROCESSED', '已处理', 30)
), numbered AS (
    SELECT
        9411000 + row_number() OVER (ORDER BY dict_type, sort, value) AS id,
        dict_type,
        value,
        label,
        sort
    FROM items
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
    dict_type,
    0,
    '',
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM numbered
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
