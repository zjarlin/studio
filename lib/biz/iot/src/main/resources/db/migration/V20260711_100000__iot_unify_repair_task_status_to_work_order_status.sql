-- 将 iot_repair_task_status 统一为 iot_work_order_status，并为 iot_work_order_status 字典项补充颜色。
-- 1. 重新启用 iot_work_order_status 字典类型（历史禁用迁移中曾被关闭）。
UPDATE "system_dict_type"
SET "status" = 0,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 'iot_work_order_status'
  AND "status" IS DISTINCT FROM 0;

-- 2. 更新 iot_work_order_status 字典项：统一标签文案、添加颜色、补齐 sort。
WITH items(value, label, sort, color_type) AS (
    VALUES
        ('0', '待处理', 10, 'info'),
        ('1', '处理中', 20, 'primary'),
        ('2', '已完成', 30, 'success'),
        ('3', '已逾期', 40, 'warning'),
        ('4', '已取消', 50, 'danger')
)
UPDATE "system_dict_data" target
SET
    "label"   = items.label,
    "sort"    = items.sort,
    "color_type" = items.color_type,
    "update_time" = CURRENT_TIMESTAMP
FROM items
WHERE target."dict_type" = 'iot_work_order_status'
  AND target."value" = items.value;

-- 3. 删除旧的 iot_repair_task_status 字典项和字典类型。
DELETE FROM "system_dict_data"
WHERE "dict_type" = 'iot_repair_task_status';

DELETE FROM "system_dict_type"
WHERE "type" = 'iot_repair_task_status';
