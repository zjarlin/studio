UPDATE system_menu
SET permission = CASE id
        WHEN 5013 THEN 'GET:/iot/scene-rule/**'
        WHEN 5014 THEN 'POST:/iot/scene-rule/**'
        WHEN 5015 THEN 'PUT:/iot/scene-rule/**'
        WHEN 5016 THEN 'DELETE:/iot/scene-rule/**'
        WHEN 5023 THEN 'GET:/iot/alert-config/**'
        WHEN 5024 THEN 'POST:/iot/alert-config/**'
        WHEN 5025 THEN 'PUT:/iot/alert-config/**'
        WHEN 5026 THEN 'DELETE:/iot/alert-config/**'
        WHEN 5030 THEN 'GET:/iot/fault-alarm/**'
        WHEN 5031 THEN 'POST:/iot/fault-alarm/**'
    END,
    update_time = TIMESTAMP '2026-08-18 20:42:00'
WHERE id IN (5013, 5014, 5015, 5016, 5023, 5024, 5025, 5026, 5030, 5031);

UPDATE system_menu
SET status = 0,
    update_time = TIMESTAMP '2026-08-18 20:42:00'
WHERE id = 5017;
