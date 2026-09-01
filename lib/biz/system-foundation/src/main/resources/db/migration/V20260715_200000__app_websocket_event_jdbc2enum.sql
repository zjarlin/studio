WITH dict_types(id, name, type, remark, owner_package, enum_target_module) AS (
    VALUES
        (
            9900001,
            '应用 WebSocket 事件编码',
            'app_web_socket_event',
            '应用 WebSocket topic、客户端 command、服务端 eventType 统一编码 EnumAppWebSocketEvent',
            'site.addzero.websocket',
            ':lib:crud-base'
        )
)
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
SELECT
    id,
    name,
    type,
    0,
    remark,
    owner_package,
    enum_target_module,
    'source',
    NULL,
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
    "enum_target_module" = EXCLUDED."enum_target_module",
    "enum_output_mode" = EXCLUDED."enum_output_mode",
    "enum_output_package" = EXCLUDED."enum_output_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(id, value, label, sort, color_type, remark) AS (
    VALUES
        (9900101, 'power.plan', '方案制定主题', 10, 'primary', '方案制定 WebSocket 主题'),
        (9900102, 'power.plan.started', '方案生成开始', 20, 'primary', '方案制定开始事件'),
        (9900103, 'power.plan.updated', '方案已更新', 30, 'success', '方案制定内容更新事件'),
        (9900104, 'power.plan.completed', '方案生成完成', 40, 'success', '方案制定完成事件'),
        (9900105, 'power.plan.failed', '方案生成失败', 50, 'danger', '方案制定失败事件'),
        (9900106, 'power.plan.input.required', '方案制定需要补充输入', 60, 'warning', '方案 MCP 工具需要客户端补充设备、规则方案或规则配置时推送的事件'),
        (9900201, 'power.execution-progress', '方案执行进度主题', 110, 'primary', '方案执行进度 WebSocket 主题'),
        (9900202, 'power.execution-progress.subscribe', '订阅方案执行进度', 120, 'primary', '客户端订阅或取消订阅方案执行进度'),
        (9900203, 'power.execution-progress.updated', '方案执行进度已更新', 130, 'info', '方案执行进度定时快照更新事件'),
        (9900204, 'power.execution-progress.subscribed', '方案执行进度订阅成功', 140, 'success', '方案执行进度订阅成功事件'),
        (9900205, 'power.execution-progress.unsubscribed', '方案执行进度已取消订阅', 150, 'warning', '方案执行进度取消订阅事件'),
        (9900301, 'ai.run', 'AI 运行主题', 210, 'primary', 'AI Agent 运行 WebSocket 主题'),
        (9900302, 'ai.run.start', '启动 AI 运行', 220, 'primary', '客户端发起 AI Agent 运行'),
        (9900303, 'ai.run.cancel', '取消 AI 运行', 230, 'warning', '客户端取消 AI Agent 运行'),
        (9900304, 'ai.run.started', 'AI 运行已开始', 240, 'primary', 'AI Agent 运行开始事件'),
        (9900305, 'ai.run.message.delta', 'AI 运行消息增量', 250, 'info', 'AI Agent 流式消息增量事件'),
        (9900306, 'ai.run.event', 'AI 运行通用事件', 260, 'info', 'AI Agent 通用流式事件'),
        (9900307, 'ai.run.structured.output', 'AI 运行结构化输出', 270, 'success', 'AI Agent 结构化输出事件'),
        (9900308, 'ai.run.input.required', 'AI 运行需要补充输入', 280, 'warning', 'AI Agent 需要用户补充输入事件'),
        (9900309, 'ai.run.completed', 'AI 运行已完成', 290, 'success', 'AI Agent 运行完成事件'),
        (9900310, 'ai.run.failed', 'AI 运行失败', 300, 'danger', 'AI Agent 运行失败事件'),
        (9900311, 'ai.run.cancelled', 'AI 运行已取消', 310, 'warning', 'AI Agent 运行取消事件'),
        (9900401, 'notify.message', '站内信主题', 410, 'primary', '站内信 WebSocket 主题'),
        (9900402, 'notify.message.created', '站内信已创建', 420, 'success', '站内信创建后推送给用户的事件'),
        (9900501, 'iot.fault-alarm', 'IoT 故障告警主题', 510, 'primary', 'IoT 故障告警 WebSocket 主题'),
        (9900502, 'iot.fault-alarm.subscribe', '订阅 IoT 故障告警', 520, 'primary', '客户端订阅或取消订阅 IoT 故障告警'),
        (9900503, 'iot.fault-alarm.created', 'IoT 故障告警已创建', 530, 'danger', 'IoT 故障告警创建事件'),
        (9900504, 'iot.fault-alarm.subscribed', 'IoT 故障告警订阅成功', 540, 'success', 'IoT 故障告警订阅成功事件'),
        (9900505, 'iot.fault-alarm.unsubscribed', 'IoT 故障告警已取消订阅', 550, 'warning', 'IoT 故障告警取消订阅事件')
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
    'app_web_socket_event',
    0,
    color_type,
    '',
    remark,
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
    "color_type" = EXCLUDED."color_type",
    "remark" = EXCLUDED."remark",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

UPDATE "system_dict_type"
SET
    "owner_package" = NULL,
    "enum_target_module" = NULL,
    "enum_output_mode" = NULL,
    "enum_output_package" = NULL,
    "remark" = CONCAT(COALESCE(NULLIF(TRIM("remark"), ''), "name"), '；已统一迁移到 app_web_socket_event，仅保留运行时字典'),
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" IN (
    'power_plan_event_topic',
    'power_plan_event_type'
)
  AND (
      NULLIF(TRIM(COALESCE("owner_package", '')), '') IS NOT NULL
      OR NULLIF(TRIM(COALESCE("enum_target_module", '')), '') IS NOT NULL
      OR NULLIF(TRIM(COALESCE("enum_output_mode", '')), '') IS NOT NULL
      OR NULLIF(TRIM(COALESCE("enum_output_package", '')), '') IS NOT NULL
  );
