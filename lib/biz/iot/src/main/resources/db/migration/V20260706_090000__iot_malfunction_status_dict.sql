ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "fault_location" VARCHAR(255) DEFAULT '';
UPDATE "iot_malfunction" SET "fault_location" = '' WHERE "fault_location" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "fault_location" DROP DEFAULT;

ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "urgent_status" VARCHAR(255) DEFAULT 'NORMAL';
UPDATE "iot_malfunction" SET "urgent_status" = 'NORMAL' WHERE "urgent_status" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "urgent_status" DROP DEFAULT;

ALTER TABLE "iot_malfunction" ADD COLUMN IF NOT EXISTS "task_status" VARCHAR(255) DEFAULT 'PENDING';
UPDATE "iot_malfunction" SET "task_status" = 'PENDING' WHERE "task_status" IS NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "task_status" SET NOT NULL;
ALTER TABLE "iot_malfunction" ALTER COLUMN "task_status" DROP DEFAULT;

COMMENT ON COLUMN "iot_malfunction"."fault_location" IS '故障位置。 ';
COMMENT ON COLUMN "iot_malfunction"."urgent_status" IS '紧急状态。 ';
COMMENT ON COLUMN "iot_malfunction"."task_status" IS '任务状态。 ';

WITH dict_types(id, name, type, remark, owner_package) AS (
    VALUES
        (9400025, '故障上报紧急状态', 'iot_malfunction_urgent_status', 'IoT 故障上报紧急状态字典', 'iot'),
        (9400026, '故障上报任务状态', 'iot_malfunction_task_status', 'IoT 故障上报任务状态字典', 'iot')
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

WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_malfunction_urgent_status', 'NORMAL', '普通', 10, 'info'),
        ('iot_malfunction_urgent_status', 'URGENT', '紧急', 20, 'danger'),
        ('iot_malfunction_task_status', 'PENDING', '待处理', 10, 'info'),
        ('iot_malfunction_task_status', 'PROCESSING', '处理中', 20, 'primary'),
        ('iot_malfunction_task_status', 'PROCESSED', '已处理', 30, 'success'),
        ('iot_malfunction_task_status', 'CANCELLED', '已取消', 40, 'danger')
), numbered AS (
    SELECT
        9412000 + row_number() OVER (ORDER BY dict_type, sort, value) AS id,
        dict_type,
        value,
        label,
        sort,
        color_type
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
    color_type,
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
    "color_type" = EXCLUDED."color_type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
