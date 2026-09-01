-- 通知公告类型仍使用 system_notice_type 字典，
-- 但取值必须与 system_user_message_type 中的 notice / announcement 一致。
DELETE FROM "system_dict_data" target
USING "system_dict_data" legacy
WHERE target."dict_type" = 'system_notice_type'
  AND legacy."dict_type" = 'system_notice_type'
  AND (
      (legacy."value" = '1' AND target."value" = 'notice')
      OR (legacy."value" = '2' AND target."value" = 'announcement')
  );

UPDATE "system_dict_data"
SET
    "value" = CASE "value"
        WHEN '1' THEN 'notice'
        WHEN '2' THEN 'announcement'
        ELSE "value"
    END,
    "sort" = CASE "value"
        WHEN '1' THEN 10
        WHEN '2' THEN 20
        ELSE "sort"
    END,
    "label" = CASE "value"
        WHEN '1' THEN '通知'
        WHEN '2' THEN '公告'
        ELSE "label"
    END,
    "color_type" = CASE "value"
        WHEN '1' THEN 'primary'
        WHEN '2' THEN 'success'
        ELSE "color_type"
    END,
    "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'system_notice_type'
  AND "value" IN ('1', '2');

WITH items(id, dict_type, value, label, sort, color_type) AS (
    VALUES
        (9210001, 'system_notice_type', 'notice',       '通知', 10, 'primary'),
        (9210002, 'system_notice_type', 'announcement', '公告', 20, 'success')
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
SELECT id, sort, label, value, dict_type, 0, color_type, '', NULL, NULL, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP, 0
FROM items
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "color_type" = EXCLUDED."color_type",
    "update_time" = CURRENT_TIMESTAMP;
