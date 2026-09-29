UPDATE "system_dict_data"
SET
    "sort" = CASE "value"
        WHEN 'substation' THEN 0
        WHEN 'low_voltage' THEN 1
        WHEN 'switch' THEN 2
        WHEN 'cable' THEN 3
        WHEN 'cabinet' THEN 4
        WHEN 'device' THEN 5
    END,
    "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'node_type'
  AND "value" IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet', 'device');
