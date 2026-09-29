UPDATE lowcode_field
SET kotlin_type = CASE field_code
        WHEN 'deviceId' THEN 'Long'
        WHEN 'description' THEN 'String'
        ELSE kotlin_type
    END,
    update_time = TIMESTAMP '2026-09-06 10:15:00'
WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData')
  AND field_code IN ('deviceId', 'description');
